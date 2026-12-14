import { createHash, randomBytes } from "node:crypto";

/** 32 случайных байта: угадать нельзя. */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
