export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;

/** Считает неудачные входы по ключам (логин, адрес) в окне 15 минут. Хранит в памяти. */
export class LoginLimiter {
  private readonly failures = new Map<string, readonly number[]>();

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxFailures: number = LOGIN_MAX_FAILURES,
    private readonly windowMs: number = LOGIN_WINDOW_MS,
  ) {}

  isBlocked(keys: readonly string[]): boolean {
    return keys.some((key) => this.recent(key).length >= this.maxFailures);
  }

  recordFailure(keys: readonly string[]): void {
    const at = this.now();
    for (const key of keys) this.failures.set(key, [...this.recent(key), at]);
  }

  reset(keys: readonly string[]): void {
    for (const key of keys) this.failures.delete(key);
  }

  private recent(key: string): readonly number[] {
    const from = this.now() - this.windowMs;
    return (this.failures.get(key) ?? []).filter((at) => at > from);
  }
}
