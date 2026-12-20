import { createHash, timingSafeEqual } from "node:crypto";

const MAX_KEY_LENGTH = 256;

/** Ключ из заголовка Authorization: Bearer <ключ>; null — нет или не похоже на ключ. */
export function bearerKey(header: string | undefined): string | null {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? "");
  if (match === null || match[1].length > MAX_KEY_LENGTH) return null;
  return match[1];
}

/** Сравнение SHA-256 ключа с хешем из настроек за постоянное время. */
export function keyMatches(key: string, expectedHash: string): boolean {
  const actual = createHash("sha256").update(key).digest();
  const expected = Buffer.from(expectedHash, "hex");
  return expected.length === actual.length && timingSafeEqual(actual, expected);
}
