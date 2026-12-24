import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgEnum, pgTable, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { engineers } from "./core";
import { devices } from "./devices";

export const sessionKind = pgEnum("session_kind", ["agent", "one-time"]);

/**
 * Итог сеанса для Service Desk: none — не отправлялся (нет заявки), queued — в очереди,
 * sent — время списано и комментарий в заявке, failed — деск отказал (причина в desk_error),
 * own_account — учётка инженера не из деска, итог не отправляется; legacy — сеанс закончился
 * до связки с деском (миграция 0008), время списывается в деске вручную.
 */
export const DESK_STATES = ["none", "queued", "sent", "failed", "own_account", "legacy"] as const;
export type DeskState = (typeof DESK_STATES)[number];
export const sessionDeskState = pgEnum("session_desk_state", DESK_STATES);

/** Вид текущей попытки: с номером заявки (session.finished) или «создать заявку» (session.create_ticket). */
export const DESK_ATTEMPT_KINDS = ["session.finished", "session.create_ticket"] as const;
export type DeskAttemptKind = (typeof DESK_ATTEMPT_KINDS)[number];

/**
 * Коды быстрого подключения: 6 цифр, 15 минут, один раз. Хранится только HMAC кода.
 * Двух неиспользованных кодов с одним хешем быть не может (уникальный частичный индекс);
 * истёкшие неиспользованные с тем же хешем сервис удаляет перед выдачей нового.
 */
export const quickCodes = pgTable(
  "quick_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    codeHash: text("code_hash").notNull(),
    engineerId: uuid("engineer_id")
      .notNull()
      .references(() => engineers.id),
    ticket: text("ticket"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    /** ID ядра и имя ПК, которые прислала разовая программа при вводе кода (страница «только показ» их не шлёт). */
    engineId: text("engine_id"),
    hostname: text("hostname"),
  },
  (table) => [
    uniqueIndex("quick_codes_unused_hash_uq").on(table.codeHash).where(sql`${table.usedAt} is null`),
    index("quick_codes_engineer_idx").on(table.engineerId),
  ],
);

/** Сеансы подключения. Для разового ПК (по коду) устройства нет. Закончить можно один раз. */
export const remoteSessions = pgTable(
  "remote_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    deviceId: uuid("device_id").references(() => devices.id),
    engineerId: uuid("engineer_id")
      .notNull()
      .references(() => engineers.id),
    kind: sessionKind("kind").notNull().default("agent"),
    quickCodeId: uuid("quick_code_id")
      .unique()
      .references(() => quickCodes.id),
    ticket: text("ticket"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    billMinutes: integer("bill_minutes"),
    note: text("note"),
    deskState: sessionDeskState("desk_state").notNull().default("none"),
    /** Почему деск отказал (для failed), до 300 знаков. */
    deskError: text("desk_error"),
    /** Списано 240 минут из большего — «проверьте время». */
    billCapped: boolean("bill_capped").notNull().default(false),
    /** Начат вне рабочих часов — по правилу на момент старта; null — сеанс до миграции 0010. */
    outsideHours: boolean("outside_hours"),
    /**
     * Текущая попытка отправки в деск (attemptId последнего элемента очереди). Итог от переходника
     * с другим attemptId — по устаревшей попытке, он игнорируется. Наружу не отдаётся.
     */
    deskAttemptId: uuid("desk_attempt_id"),
    /** Вид текущей попытки: для session.finished номер в итоге переходника должен совпасть с привязанным. */
    deskAttemptKind: text("desk_attempt_kind").$type<DeskAttemptKind>(),
  },
  (table) => [
    check("remote_sessions_bill_minutes_check", sql`${table.billMinutes} >= 0`),
    check("remote_sessions_desk_error_length", sql`char_length(${table.deskError}) <= 300`),
    // В очереди для деска сеанс всегда знает текущую попытку: по ней сверяется итог переходника.
    check("remote_sessions_queued_attempt", sql`${table.deskState} <> 'queued' OR ${table.deskAttemptId} IS NOT NULL`),
    check(
      "remote_sessions_desk_attempt_kind_check",
      sql`${table.deskAttemptKind} IS NULL OR ${table.deskAttemptKind} IN ('session.finished', 'session.create_ticket')`,
    ),
    check(
      "remote_sessions_desk_state_check",
      sql`${table.deskState} IN ('none', 'queued', 'sent', 'failed', 'own_account', 'legacy')`,
    ),
    index("remote_sessions_started_idx").on(table.startedAt),
    index("remote_sessions_device_idx").on(table.deviceId),
    index("remote_sessions_engineer_idx").on(table.engineerId),
  ],
);

/**
 * Итоги ожидания согласия пользователя ПК: cancelled — инженер ушёл, не дождавшись ответа;
 * unused — пропуск не предъявили, он истёк; unknown — сервер соединения пропуск не знает (404), больше не спрашиваем.
 */
export const CONSENT_RESULTS = ["allowed", "denied", "timeout", "unsupported", "cancelled", "unused", "unknown"] as const;
export type ConsentResult = (typeof CONSENT_RESULTS)[number];

/**
 * Выданные пропуска прямого подключения (сам код не хранится — только номер пропуска у сервера соединения).
 * По строкам с `consent_required` и без итога фоновая проверка спрашивает у сервера соединения, чем кончилось.
 */
export const directPasses = pgTable(
  "direct_passes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    passId: text("pass_id").notNull(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => remoteSessions.id),
    /** У разового ПК (по коду) устройства нет — тогда заполнен `engineId`. */
    deviceId: uuid("device_id").references(() => devices.id),
    engineId: text("engine_id"),
    engineerId: uuid("engineer_id")
      .notNull()
      .references(() => engineers.id),
    consentRequired: boolean("consent_required").notNull().default(false),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    consentResult: text("consent_result").$type<ConsentResult>(),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (table) => [
    check("direct_passes_target_check", sql`${table.deviceId} IS NOT NULL OR ${table.engineId} IS NOT NULL`),
    check(
      "direct_passes_consent_result_check",
      sql`${table.consentResult} IS NULL OR ${table.consentResult} IN ('allowed', 'denied', 'timeout', 'unsupported', 'cancelled', 'unused', 'unknown')`,
    ),
    // Только ждущие итога: их и перебирает фоновая проверка.
    index("direct_passes_pending_idx").on(table.issuedAt).where(sql`${table.consentRequired} AND ${table.consentResult} IS NULL`),
    index("direct_passes_session_idx").on(table.sessionId),
  ],
);

/**
 * Прерывания сеансов пользователем ПК, уже разобранные сервисом: сервер соединения отдаёт их сутки,
 * по номеру каждое обрабатывается один раз.
 */
export const sessionInterrupts = pgTable("session_interrupts", {
  id: text("id").primaryKey(),
  engineId: text("engine_id").notNull(),
  at: timestamp("at", { withTimezone: true }).notNull(),
});
