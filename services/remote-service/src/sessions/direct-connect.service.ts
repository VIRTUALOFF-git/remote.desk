import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";
import { and, desc, eq, gt, isNull } from "drizzle-orm";
import type { CurrentEngineer } from "../auth/auth.service";
import type { LoginLimiter } from "../auth/login-limiter";
import { type ConsentOverride, devices, directPasses, organizations, quickCodes, remoteSessions } from "../db/schema";
import type { Clock, Db } from "../db/types";
import {
  type EnginePassFailure,
  EnginePassError,
  type EnginePassIssuer,
  type IssuePassOptions,
} from "../devices/engine-sync/engine-pass-client";
import { liveDevice } from "../devices/devices.service";
import { isOnline, resolveAskConsent } from "../devices/views";
import { appendJournal, type JournalAction } from "../journal/journal";
import { type SessionView, selectSession } from "./session-view";
import { type SessionsService, UNATTENDED_DENY_MESSAGES, unattendedDenyReason } from "./sessions.service";

/** Не больше 10 пропусков в минуту на инженера. */
export const DIRECT_PASS_LIMIT = 10;
export const DIRECT_PASS_WINDOW_MS = 60 * 1000;
/** И не больше 3 пропусков за 2 минуты на пару «инженер + устройство». */
export const DIRECT_PAIR_LIMIT = 3;
export const DIRECT_PAIR_WINDOW_MS = 2 * 60 * 1000;
export const DIRECT_PASS_LIMITERS = Symbol("DIRECT_PASS_LIMITERS");
/** Пропуск к разовому ПК без итога согласия моложе этого — ждём ответа клиента, второй не выдаём. */
export const QUICK_PASS_PENDING_MS = 2 * 60 * 1000;

/** Счётчики выдач пропуска (в памяти): на инженера и на пару «инженер + устройство». */
export interface DirectPassLimiters {
  readonly perEngineer: LoginLimiter;
  readonly perDevice: LoginLimiter;
}

export interface DirectConnectInput {
  readonly ticket?: string | null;
  readonly unattended?: boolean;
}

export interface DirectConnectResult {
  readonly engineId: string;
  /** Пароль для веб-клиента: `invite:<код>`. Только в ответе, нигде не хранится. */
  readonly pass: string;
  readonly expiresAt: string;
  readonly session: SessionView;
  /** На ПК появится окно «Разрешить / Отклонить» — консоль показывает «Ждём разрешения». */
  readonly consentRequired: boolean;
}

export interface QuickConnectResult {
  readonly engineId: string;
  /** Пароль для веб-клиента: `invite:<код>`. Только в ответе, нигде не хранится. */
  readonly pass: string;
  readonly expiresAt: string;
  readonly sessionId: string;
  /** Для разового ПК всегда true: подключение только после «Разрешить» на ПК. */
  readonly consentRequired: true;
}

const BY_ID_AND_PASSWORD = "подключайтесь по ID и паролю";

type ExceptionClass = new (body: { message: string; code: string }) => HttpException;

const TooManyRequests: ExceptionClass = class extends HttpException {
  constructor(body: { message: string; code: string }) {
    super(body, HttpStatus.TOO_MANY_REQUESTS);
  }
};

/**
 * Отказ: причина для журнала + ответ инженеру. Причина уходит и в ответ полем `code`,
 * чтобы консоль различала «не в сети» и «сервер соединения не знает ПК» без разбора текста.
 */
class Denied extends Error {
  readonly response: HttpException;

  constructor(
    readonly reason: string,
    Exception: ExceptionClass,
    message: string,
  ) {
    super(reason);
    this.response = new Exception({ message, code: reason });
  }
}

const denied = {
  disabled: () => new Denied("disabled", ServiceUnavailableException, `Прямое подключение выключено на сервере — ${BY_ID_AND_PASSWORD}`),
  notAssigned: () => new Denied("not-assigned", ForbiddenException, `ПК не привязан к клиенту — ${BY_ID_AND_PASSWORD}`),
  archived: () =>
    new Denied("organization-archived", ForbiddenException, `Организация в архиве — прямое подключение недоступно, ${BY_ID_AND_PASSWORD}`),
  notAgent: () => new Denied("not-agent", ConflictException, `ПК добавлен вручную, программа на нём не отмечалась — ${BY_ID_AND_PASSWORD}`),
  offline: () => new Denied("offline", ConflictException, "ПК не в сети — прямое подключение возможно, только когда ПК в сети"),
  rateLimited: () => new Denied("rate-limited", TooManyRequests, "Слишком много подключений за минуту — подождите немного"),
  deviceRateLimited: () =>
    new Denied("rate-limited-device", TooManyRequests, "Слишком часто — подождите минуту или введите пароль"),
  // Старый сервер соединения не умеет спрашивать согласие — без окна на ПК пускать нельзя.
  consentUnsupported: () =>
    new Denied(
      "engine-consent-unsupported",
      ConflictException,
      `Сервер соединения не умеет спрашивать разрешение у пользователя ПК — ${BY_ID_AND_PASSWORD}`,
    ),
};

/** Отказы «Открыть сеанс» по коду разовой программы. */
const quickDenied = {
  notRedeemed: () => new Denied("not-redeemed", ConflictException, "Клиент ещё не ввёл код"),
  noProgram: () =>
    new Denied(
      "no-program",
      ConflictException,
      "Код введён не в разовой программе — попросите клиента скачать программу и ввести новый код",
    ),
  closed: () => new Denied("session-closed", ConflictException, "Сеанс по этому коду уже закрыт — создайте новый код"),
  pending: () =>
    new Denied("consent-pending", ConflictException, "Ждём ответа клиента в окне «Разрешить» — подождите минуту и попробуйте снова"),
};

const ENGINE_DENIALS: Readonly<Record<EnginePassFailure, readonly [ExceptionClass, string]>> = {
  "not-found": [ConflictException, `Сервер соединения не знает этот ПК — ${BY_ID_AND_PASSWORD}`],
  conflict: [ConflictException, `Сервер соединения не может выдать пропуск для этого ПК — ${BY_ID_AND_PASSWORD}`],
  "rate-limited": [ServiceUnavailableException, "Сервер соединения временно не выдаёт пропуска — попробуйте через минуту"],
  unauthorized: [ServiceUnavailableException, `Прямое подключение не настроено на сервере — ${BY_ID_AND_PASSWORD}`],
  unavailable: [ServiceUnavailableException, `Сервер соединения недоступен — попробуйте позже или ${BY_ID_AND_PASSWORD}`],
  "bad-response": [ServiceUnavailableException, `Сервер соединения недоступен — попробуйте позже или ${BY_ID_AND_PASSWORD}`],
};

interface DeviceForDirect {
  readonly engineId: string;
  readonly kind: "workstation" | "server";
  readonly source: "agent" | "manual";
  readonly lastSeenAt: Date | null;
  readonly organizationId: string | null;
  readonly archived: boolean | null;
  readonly consentMode: "always" | "unattended-servers" | null;
  readonly consentOverride: ConsentOverride;
  readonly organizationAskConsent: boolean | null;
}

/**
 * Прямое подключение к привязанному ПК: проверки → пропуск у сервера соединения →
 * в одной транзакции сеанс и запись `device.direct_pass_issued`. Нет пропуска — нет сеанса.
 */
export class DirectConnectService {
  private readonly logger = new Logger("DirectConnect");

  constructor(
    private readonly db: Db,
    private readonly clock: Clock,
    private readonly sessions: SessionsService,
    private readonly issuer: EnginePassIssuer | null,
    private readonly limiters: DirectPassLimiters,
  ) {}

  async connect(engineer: CurrentEngineer, deviceId: string, input: DirectConnectInput, ip: string | null): Promise<DirectConnectResult> {
    const device = await this.loadDevice(deviceId);
    // Сервер — всегда «без присмотра»: те же правила, что у POST /sessions.
    const unattended = input.unattended === true || device.kind === "server";
    try {
      const issuer = this.check(engineer, deviceId, device, unattended);
      const askConsent = resolveAskConsent(device.consentOverride, device.organizationAskConsent);
      const pass = await this.issue(issuer, device.engineId, askConsent ? { consentEngineer: engineer.name } : undefined);
      if (askConsent && !pass.consentRequired) throw denied.consentUnsupported();
      return await this.db.transaction(async (tx) => {
        // Свой незакрытый сеанс с этим ПК — новый пропуск в него, второй сеанс не открываем.
        const [open] = await tx
          .select({ id: remoteSessions.id })
          .from(remoteSessions)
          .where(
            and(eq(remoteSessions.engineerId, engineer.id), eq(remoteSessions.deviceId, deviceId), isNull(remoteSessions.endedAt)),
          )
          .orderBy(desc(remoteSessions.startedAt))
          .limit(1);
        const reused = open !== undefined;
        const session = reused
          ? await selectSession(tx, open.id)
          : await this.sessions.openInTx(tx, engineer, { deviceId, ticket: input.ticket, unattended }, ip);
        // По этой строке фоновая проверка узнаёт у сервера соединения итог запроса согласия.
        await tx.insert(directPasses).values({
          passId: pass.passId,
          sessionId: session.id,
          deviceId,
          engineerId: engineer.id,
          consentRequired: pass.consentRequired,
          issuedAt: this.clock.now(),
        });
        await appendJournal(tx, {
          engineerId: engineer.id,
          action: "device.direct_pass_issued",
          targetType: "device",
          targetId: deviceId,
          details: {
            sessionId: session.id,
            passId: pass.passId,
            expiresAt: pass.expiresAt.toISOString(),
            unattended,
            reused,
            consentRequired: pass.consentRequired,
          },
          ip,
        });
        return {
          engineId: device.engineId,
          pass: `invite:${pass.code}`,
          expiresAt: pass.expiresAt.toISOString(),
          session,
          consentRequired: pass.consentRequired,
        };
      });
    } catch (error) {
      if (!(error instanceof Denied)) throw error;
      const target = { type: "device", id: deviceId, action: "device.direct_pass_denied" } as const;
      await this.journalDenied(engineer, target, { reason: error.reason, unattended }, ip);
      throw error.response;
    }
  }

  /**
   * «Открыть сеанс» по коду, введённому в разовой программе: пропуск всегда с согласием
   * (решение владельца 17.12.2026), строка в `direct_passes` без устройства — итог согласия
   * разбирает та же фоновая проверка. Повторное нажатие — новый пропуск в тот же сеанс.
   */
  async connectQuickCode(engineer: CurrentEngineer, codeId: string, ip: string | null): Promise<QuickConnectResult> {
    const target = await this.loadQuickCode(engineer, codeId);
    try {
      if (this.issuer === null) throw denied.disabled();
      if (target.sessionId === null) throw quickDenied.notRedeemed();
      if (target.endedAt !== null) throw quickDenied.closed();
      if (target.engineId === null) throw quickDenied.noProgram();
      const { engineId, sessionId } = target;
      const issuer = this.issuer;
      // Строка сеанса заблокирована на всё время выдачи: два нажатия подряд не дадут два пропуска,
      // а закрытие сеанса (инженером или фоновой проверкой) не разминётся с новым пропуском.
      const pass = await this.db.transaction(async (tx) => {
        const [session] = await tx
          .select({ endedAt: remoteSessions.endedAt })
          .from(remoteSessions)
          .where(eq(remoteSessions.id, sessionId))
          .for("update");
        if (session === undefined || session.endedAt !== null) throw quickDenied.closed();
        const recent = new Date(this.clock.now().getTime() - QUICK_PASS_PENDING_MS);
        const [pending] = await tx
          .select({ id: directPasses.id })
          .from(directPasses)
          .where(and(eq(directPasses.sessionId, sessionId), isNull(directPasses.consentResult), gt(directPasses.issuedAt, recent)))
          .limit(1);
        if (pending !== undefined) throw quickDenied.pending();
        this.takeAttempt(engineer.id, `engine:${engineId}`);
        const issued = await this.issue(issuer, engineId, { consentEngineer: engineer.name });
        if (!issued.consentRequired) throw denied.consentUnsupported();
        await tx.insert(directPasses).values({
          passId: issued.passId,
          sessionId,
          engineId,
          engineerId: engineer.id,
          consentRequired: true,
          issuedAt: this.clock.now(),
        });
        await appendJournal(tx, {
          engineerId: engineer.id,
          action: "quick_code.connect_pass_issued",
          targetType: "quick_code",
          targetId: codeId,
          details: { sessionId, engineId, passId: issued.passId, expiresAt: issued.expiresAt.toISOString() },
          ip,
        });
        return issued;
      });
      return { engineId, pass: `invite:${pass.code}`, expiresAt: pass.expiresAt.toISOString(), sessionId, consentRequired: true };
    } catch (error) {
      if (!(error instanceof Denied)) throw error;
      await this.journalDenied(engineer, { type: "quick_code", id: codeId, action: "quick_code.connect_pass_denied" }, { reason: error.reason }, ip);
      throw error.response;
    }
  }

  private async loadQuickCode(engineer: CurrentEngineer, codeId: string) {
    const [row] = await this.db
      .select({ engineId: quickCodes.engineId, sessionId: remoteSessions.id, endedAt: remoteSessions.endedAt })
      .from(quickCodes)
      .leftJoin(remoteSessions, eq(remoteSessions.quickCodeId, quickCodes.id))
      .where(and(eq(quickCodes.id, codeId), eq(quickCodes.engineerId, engineer.id)))
      .limit(1);
    if (row === undefined) throw new NotFoundException("Код не найден");
    return row;
  }

  /** Сбой записи отказа в журнал — в лог; инженер всё равно получает исходный понятный ответ. */
  private async journalDenied(
    engineer: CurrentEngineer,
    target: { readonly type: string; readonly id: string; readonly action: JournalAction },
    details: Record<string, unknown>,
    ip: string | null,
  ) {
    const reason = String(details.reason);
    try {
      await appendJournal(this.db, {
        engineerId: engineer.id,
        action: target.action,
        targetType: target.type,
        targetId: target.id,
        details,
        ip,
      });
    } catch (error) {
      const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
      this.logger.error(`Не удалось записать отказ (${target.action}, ${reason}) в журнал: ${text}`);
    }
  }

  private async loadDevice(deviceId: string): Promise<DeviceForDirect> {
    const [device] = await this.db
      .select({
        engineId: devices.engineId,
        kind: devices.kind,
        source: devices.source,
        lastSeenAt: devices.lastSeenAt,
        organizationId: devices.organizationId,
        archived: organizations.archived,
        consentMode: organizations.consentMode,
        consentOverride: devices.consentOverride,
        organizationAskConsent: organizations.askConsent,
      })
      .from(devices)
      .leftJoin(organizations, eq(organizations.id, devices.organizationId))
      .where(liveDevice(deviceId))
      .limit(1);
    if (device === undefined) throw new NotFoundException("Устройство не найдено");
    return device;
  }

  /** Все условия по порядку; последним занимается попытка в лимите (до похода на сервер). */
  private check(engineer: CurrentEngineer, deviceId: string, device: DeviceForDirect, unattended: boolean): EnginePassIssuer {
    if (this.issuer === null) throw denied.disabled();
    if (device.organizationId === null) throw denied.notAssigned();
    if (device.archived === true) throw denied.archived();
    if (device.source !== "agent") throw denied.notAgent();
    if (!isOnline(device.lastSeenAt, this.clock.now())) throw denied.offline();
    const reason = unattended ? unattendedDenyReason(engineer, device) : null;
    if (reason !== null) throw new Denied(reason, ForbiddenException, UNATTENDED_DENY_MESSAGES[reason]);
    this.takeAttempt(engineer.id, deviceId);
    return this.issuer;
  }

  /** Сначала проверяем оба счётчика, потом занимаем попытку в обоих — отказ не съедает чужой лимит. */
  private takeAttempt(engineerId: string, target: string): void {
    const engineerKey = [`engineer:${engineerId}`];
    const pairKey = [`engineer:${engineerId}:device:${target}`];
    if (this.limiters.perDevice.isBlocked(pairKey)) throw denied.deviceRateLimited();
    if (this.limiters.perEngineer.attempt(engineerKey) === null) throw denied.rateLimited();
    this.limiters.perDevice.recordFailure(pairKey);
  }

  private async issue(issuer: EnginePassIssuer, engineId: string, options: IssuePassOptions | undefined) {
    try {
      return await issuer.issuePass(engineId, options);
    } catch (error) {
      if (!(error instanceof EnginePassError)) throw error;
      // В тексте ошибки клиента нет ни ключа, ни кода — его можно в лог.
      if (error.reason === "unauthorized") this.logger.error(`${error.message}: проверьте ENGINE_SERVICE_TOKEN`);
      else this.logger.warn(error.message);
      const [Exception, message] = ENGINE_DENIALS[error.reason];
      throw new Denied(`engine-${error.reason}`, Exception, message);
    }
  }
}
