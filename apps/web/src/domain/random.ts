/** Криптостойкое случайное число в [0, 1) — для кодов доступа нельзя использовать Math.random. */
export function secureRandom(): number {
  const buffer = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buffer);
  return buffer[0] / 2 ** 32;
}
