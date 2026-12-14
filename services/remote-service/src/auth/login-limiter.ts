export const LOGIN_MAX_FAILURES = 5;
export const LOGIN_WINDOW_MS = 15 * 60 * 1000;
/** Сколько ключей держать, прежде чем выметать протухшие (защита памяти от случайных логинов). */
const PRUNE_THRESHOLD = 1000;
/** Выметать не чаще раза в минуту, чтобы при большом числе живых ключей не тратить время на каждом запросе. */
const PRUNE_INTERVAL_MS = 60 * 1000;

/**
 * Считает попытки по ключам (логин, адрес) в окне 15 минут. Хранит в памяти.
 *
 * Попытку нужно занимать через attempt() ДО любой медленной проверки: проверка и запись
 * идут синхронно, поэтому параллельные запросы не проскочат лимит. Удачную попытку
 * можно вернуть через forgive().
 */
export class LoginLimiter {
  private readonly failures = new Map<string, readonly number[]>();
  private readonly blockNotices = new Map<string, number>();
  private lastPrune = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxFailures: number = LOGIN_MAX_FAILURES,
    private readonly windowMs: number = LOGIN_WINDOW_MS,
  ) {}

  /** Сколько ключей сейчас в памяти. */
  get size(): number {
    return this.failures.size;
  }

  isBlocked(keys: readonly string[]): boolean {
    return keys.some((key) => this.recent(key).length >= this.maxFailures);
  }

  /** Занять попытку: null — лимит исчерпан; иначе метка, по которой попытку можно простить. */
  attempt(keys: readonly string[]): number | null {
    if (this.isBlocked(keys)) return null;
    return this.record(keys);
  }

  /** Вернуть одну занятую попытку (удачный вход не должен копиться против адреса). */
  forgive(keys: readonly string[], ticket: number): void {
    for (const key of keys) {
      const list = this.failures.get(key);
      if (list === undefined) continue;
      const index = list.indexOf(ticket);
      if (index < 0) continue;
      const rest = [...list.slice(0, index), ...list.slice(index + 1)];
      if (rest.length === 0) this.failures.delete(key);
      else this.failures.set(key, rest);
    }
  }

  recordFailure(keys: readonly string[]): void {
    this.record(keys);
  }

  reset(keys: readonly string[]): void {
    for (const key of keys) this.failures.delete(key);
  }

  /** true — первый блок по этому ключу в текущем окне (о нём стоит написать в журнал). */
  firstBlockNotice(key: string): boolean {
    const last = this.blockNotices.get(key);
    const at = this.now();
    if (last !== undefined && at - last <= this.windowMs) return false;
    this.blockNotices.set(key, at);
    return true;
  }

  /** Выбросить ключи, у которых все попытки старше окна. */
  prune(): void {
    this.lastPrune = this.now();
    const from = this.now() - this.windowMs;
    for (const [key, list] of this.failures) {
      if (!list.some((at) => at > from)) this.failures.delete(key);
    }
    for (const [key, at] of this.blockNotices) {
      if (at <= from) this.blockNotices.delete(key);
    }
  }

  private record(keys: readonly string[]): number {
    const crowded = this.failures.size >= PRUNE_THRESHOLD || this.blockNotices.size >= PRUNE_THRESHOLD;
    if (crowded && this.now() - this.lastPrune >= PRUNE_INTERVAL_MS) this.prune();
    const at = this.now();
    for (const key of keys) this.failures.set(key, [...this.recent(key), at]);
    return at;
  }

  private recent(key: string): readonly number[] {
    const from = this.now() - this.windowMs;
    return (this.failures.get(key) ?? []).filter((at) => at > from);
  }
}
