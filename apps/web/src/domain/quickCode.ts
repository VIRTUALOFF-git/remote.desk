/**
 * Код быстрого подключения: 6 цифр, 15 минут, одноразовый, привязан к инженеру.
 * Настоящий код выдаёт и проверяет remote-service; здесь — те же правила для экрана и тестовых данных.
 */
import type { IssuedCode, QuickCodeState } from "../api/types";
import { secureRandom } from "./random";

export const CODE_TTL_MS = 15 * 60 * 1000;
const CODE_SPACE = 1_000_000;

export interface QuickCode {
  /** id кода в сервисе; у кода из тестовых данных может не быть. */
  readonly id?: string;
  readonly value: string;
  readonly engineer: string;
  readonly ticket?: string;
  readonly createdAt: number;
  readonly expiresAt: number;
}

interface CreateOptions {
  engineer: string;
  ticket?: string;
  now?: number;
  /** Источник случайности в [0, 1); в тестах подменяется. */
  random?: () => number;
}

export function createQuickCode({ engineer, ticket, now = Date.now(), random = secureRandom }: CreateOptions): QuickCode {
  const value = String(Math.floor(random() * CODE_SPACE)).padStart(6, "0");
  return { value, engineer, ticket, createdAt: now, expiresAt: now + CODE_TTL_MS };
}

/** Код от сервиса → код для экрана. Сервис отдаёт срок; начало — за 15 минут до него. */
export function fromIssued({ id, value, ticket, expiresAt }: IssuedCode, engineer: string): QuickCode {
  return { id, value, engineer, ticket, createdAt: expiresAt - CODE_TTL_MS, expiresAt };
}

export function isExpired(code: QuickCode, now: number = Date.now()): boolean {
  return now >= code.expiresAt;
}

export function formatCode(value: string): string {
  return `${value.slice(0, 3)} ${value.slice(3)}`;
}

export function remainingLabel(code: Pick<QuickCode, "expiresAt">, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.ceil((code.expiresAt - now) / 1000));
  const mm = String(Math.floor(seconds / 60)).padStart(2, "0");
  const ss = String(seconds % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

/** Ссылка, которую получает клиент: адрес консоли + /c/ + код. */
export function clientLink(origin: string, value: string): string {
  return `${origin.replace(/\/+$/, "")}/c/${value}`;
}

/** Способ быстрого подключения: только показ в браузере, разовая программа или установить агент. */
export type QuickMethod = "view-only" | "program" | "keep";

export type StepState = "done" | "current" | "pending";

export interface ConnectionStep {
  readonly label: string;
  readonly state: StepState;
}

const STEP_LABELS: Record<QuickMethod, readonly string[]> = {
  "view-only": ["Код создан", "Клиент открыл ссылку", "Клиент выбирает, что показать", "Экран виден инженеру", "Сеанс записан в заявку"],
  program: ["Код создан", "Клиент ввёл код в программе", "Вы открыли сеанс", "Клиент нажал «Разрешить»"],
  keep: ["Код создан", "Клиент открыл ссылку", "Агент установлен", "Компьютер появился в списке", "Сеанс открыт во вкладке"],
};

/** Ход подключения: всё до текущего шага — сделано. */
export function connectionSteps(method: QuickMethod, current: number): ConnectionStep[] {
  return STEP_LABELS[method].map((label, index) => ({
    label,
    state: index < current ? "done" : index === current ? "current" : "pending",
  }));
}

/** Текущий шаг разовой программы по состоянию кода в сервисе и тому, открыл ли инженер сеанс. */
export function programStep(state: QuickCodeState, opened: boolean): number {
  if (state === "closed") return STEP_LABELS.program.length;
  if (state === "redeemed") return opened ? 3 : 2;
  return 1;
}
