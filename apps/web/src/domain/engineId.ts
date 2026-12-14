/** ID компьютера в движке соединения: только цифры, на экране — группами по три. */

const MIN_DIGITS = 8;
const MAX_DIGITS = 12;

const digitsOf = (value: string): string => value.replace(/[\s-]/g, "");

/** «184220517» → «184 220 517». Не цифровые ID (гость по коду) не трогаем. */
export function formatEngineId(value: string): string {
  const digits = digitsOf(value);
  if (!/^\d+$/.test(digits)) return value;
  return digits.replace(/(\d{3})(?=\d)/g, "$1 ");
}

/** То, что ввёл инженер, → ID для сервиса; null, если это не ID. */
export function normalizeEngineId(input: string): string | null {
  const digits = digitsOf(input.trim());
  if (!/^\d+$/.test(digits) || digits.length < MIN_DIGITS || digits.length > MAX_DIGITS) return null;
  return digits;
}

export function sameEngineId(a: string, b: string): boolean {
  return digitsOf(a) === digitsOf(b);
}
