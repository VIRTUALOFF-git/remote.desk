export const SESSION_COOKIE = "vo_session";

/** Без Max-Age: браузер забудет вход при закрытии, срок бездействия следит сервер. */
export function sessionCookie(token: string, secure: boolean): string {
  const parts = [`${SESSION_COOKIE}=${token}`, "Path=/api", "HttpOnly", "SameSite=Strict"];
  return (secure ? [...parts, "Secure"] : parts).join("; ");
}

export function clearedSessionCookie(secure: boolean): string {
  return `${sessionCookie("", secure)}; Max-Age=0`;
}

export function readCookie(header: string | undefined, name: string): string | null {
  if (header === undefined) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}
