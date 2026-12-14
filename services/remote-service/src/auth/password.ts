import { hash, verify } from "@node-rs/argon2";

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

/** argon2id — алгоритм по умолчанию в @node-rs/argon2. */
export function hashPassword(password: string): Promise<string> {
  return hash(password);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    // Испорченный или чужой формат хеша: входа нет, но и падать незачем.
    return false;
  }
}
