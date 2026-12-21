import { generateKeyPairSync, randomUUID, sign } from "node:crypto";

/** Пара ключей Ed25519 только для тестов: закрытый подписывает «как деск», открытый — в настройки Remote. */
const pair = generateKeyPairSync("ed25519");
export const PUBLIC_KEY_B64 = pair.publicKey.export({ format: "der", type: "spki" }).toString("base64");
export const PUBLIC_KEY = pair.publicKey;

const otherPair = generateKeyPairSync("ed25519");

const b64url = (data: Buffer | string) => Buffer.from(data).toString("base64url");

export interface TicketClaims {
  v: number;
  aud: string;
  jti: string;
  sub: string;
  tid: string;
  email: string;
  name: string;
  role: string;
  iat: number;
  exp: number;
  /** Куда перейти после входа; нет — поле не кладётся в пропуск. */
  next?: unknown;
}

/** Содержимое пропуска «как выдал бы деск» в момент nowMs; поля можно подменить. */
export function claimsAt(nowMs: number, overrides: Partial<TicketClaims> = {}): TicketClaims {
  const iat = Math.floor(nowMs / 1000);
  return {
    v: 1,
    aud: "virtualoff-remote",
    jti: randomUUID(),
    sub: "desk-user-1",
    tid: "tenant-1",
    email: "Ivanov@Example.test",
    name: "Иванов Иван",
    role: "engineer",
    iat,
    exp: iat + 60,
    ...overrides,
  };
}

/** Пропуск: base64url(JSON).base64url(подпись над первой частью). foreign — подписать чужим ключом. */
export function signTicket(claims: object, foreign = false): string {
  return signRaw(JSON.stringify(claims), foreign);
}

/** Подписать произвольный текст как первую часть пропуска. */
export function signRaw(text: string, foreign = false): string {
  const body = b64url(text);
  const key = foreign ? otherPair.privateKey : pair.privateKey;
  return `${body}.${b64url(sign(null, Buffer.from(body, "ascii"), key))}`;
}
