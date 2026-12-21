import { type KeyObject, verify } from "node:crypto";
import { z } from "zod";
import { TICKET_NUMBER } from "../common/ticket-number";
import type { Role } from "./roles";

/**
 * Пропуск входа через Service Desk: base64url(JSON).base64url(подпись Ed25519 над первой частью).
 * Деск подписывает закрытым ключом, Remote проверяет открытым. Здесь — только проверка
 * подписи, вида и сроков; одноразовость и включённость связки проверяет служба входа.
 */

export const TICKET_AUDIENCE = "virtualoff-remote";
/** Пропуск живёт не дольше минуты. */
export const TICKET_MAX_LIFETIME_S = 60;
/** Запас на расхождение часов деска и Remote. */
export const TICKET_CLOCK_SKEW_S = 30;
/** Длиннее настоящий пропуск не бывает: отсекаем мусор до разбора. */
const TICKET_MAX_LENGTH = 4096;
const NAME_MAX = 120;
const BASE64URL = /^[A-Za-z0-9_-]+$/;

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * Куда перейти после входа — только две страницы, ровно в таком виде:
 * «Подключение по заявке» — номер заявки (до 9 цифр, не с нуля) и, если есть, uuid клиента в деске;
 * окно сеанса ПК из деска — uuid ПК в Remote и, если есть, номер заявки.
 * Всё остальное игнорируется, вход ведёт на главную.
 */
export const DESK_NEXT = new RegExp(
  `^(?:/from-ticket\\?ticket=${TICKET_NUMBER}(?:&company=${UUID})?|/connect/${UUID}(?:\\?ticket=${TICKET_NUMBER})?)$`,
  "i",
);

/** Допустимый `next` или null. Неверный `next` пропуск не портит — он просто не используется. */
export function deskNext(value: unknown): string | null {
  return typeof value === "string" && DESK_NEXT.test(value) ? value : null;
}

export interface DeskTicketClaims {
  readonly jti: string;
  /** id сотрудника в деске. */
  readonly sub: string;
  readonly email: string;
  readonly name: string;
  readonly role: Role;
  /** Куда перейти после входа (см. DESK_NEXT); null — на главную. */
  readonly next: string | null;
}

/** Почему отказ — только для журнала; наружу всегда один общий текст. */
export type DeskTicketCause = "format" | "signature" | "claims" | "time";

export type DeskTicketCheck =
  | { readonly ok: true; readonly claims: DeskTicketClaims }
  | { readonly ok: false; readonly cause: DeskTicketCause };

const nonEmpty = (max: number) => z.string().trim().min(1).max(max);

const claimsSchema = z.object({
  v: z.literal(1),
  aud: z.literal(TICKET_AUDIENCE),
  jti: nonEmpty(128),
  sub: nonEmpty(200),
  email: nonEmpty(254),
  name: z.string().max(1000).optional(),
  role: z.enum(["engineer", "senior", "admin"]),
  // Тип не проверяем схемой: кривой next не должен отклонять весь пропуск.
  next: z.unknown().optional(),
  iat: z.number().int(),
  exp: z.number().int(),
});

/** Имя учётки из деска: обрезанное до 120 знаков, пустое — заменяется почтой. */
export function deskName(name: string | undefined, email: string): string {
  const trimmed = (name ?? "").trim().slice(0, NAME_MAX);
  return trimmed === "" ? email : trimmed;
}

function fail(cause: DeskTicketCause): DeskTicketCheck {
  return { ok: false, cause };
}

function parseJson(body: string): unknown {
  try {
    return JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
  } catch {
    return undefined;
  }
}

/** Сроки: 0 < exp − iat ≤ 60 и iat − 30 ≤ сейчас < exp + 30 (секунды Unix). */
function inTime(iat: number, exp: number, nowMs: number): boolean {
  const now = nowMs / 1000;
  const lifetime = exp - iat;
  if (lifetime <= 0 || lifetime > TICKET_MAX_LIFETIME_S) return false;
  return iat - TICKET_CLOCK_SKEW_S <= now && now < exp + TICKET_CLOCK_SKEW_S;
}

/** Проверяет пропуск. Чистая функция: ключ и текущее время приходят снаружи. */
export function verifyDeskTicket(ticket: string, publicKey: KeyObject, nowMs: number): DeskTicketCheck {
  if (ticket.length > TICKET_MAX_LENGTH) return fail("format");
  const parts = ticket.split(".");
  if (parts.length !== 2 || !parts.every((part) => BASE64URL.test(part))) return fail("format");
  const [body, signature] = parts;

  // Подпись — над первой частью как ASCII-строкой, ровно как пришла.
  if (!verify(null, Buffer.from(body, "ascii"), publicKey, Buffer.from(signature, "base64url"))) return fail("signature");

  const parsed = claimsSchema.safeParse(parseJson(body));
  if (!parsed.success) return fail("claims");
  const claims = parsed.data;
  if (!inTime(claims.iat, claims.exp, nowMs)) return fail("time");

  return {
    ok: true,
    claims: {
      jti: claims.jti,
      sub: claims.sub,
      email: claims.email,
      name: deskName(claims.name, claims.email),
      role: claims.role,
      next: deskNext(claims.next),
    },
  };
}
