import { assertSafeSnapshot, SNAPSHOT_MIN_REMOVALS } from "./desk-sync.service";

test("без живых клиентов деска любой список, даже пустой, безопасен", () => {
  expect(() => assertSafeSnapshot(0, 0, 0)).not.toThrow();
});

test("пустой список при живых клиентах — отказ", () => {
  expect(() => assertSafeSnapshot(0, 3, 3)).toThrow("Пустой список клиентов из Service Desk — сверка отменена");
});

test("при малом числе можно удалить до SNAPSHOT_MIN_REMOVALS, больше — отказ", () => {
  expect(() => assertSafeSnapshot(1, SNAPSHOT_MIN_REMOVALS, 6)).not.toThrow();
  expect(() => assertSafeSnapshot(1, SNAPSHOT_MIN_REMOVALS + 1, 7)).toThrow("Сверка удалила бы 6 клиентов из 7");
});

test("при большом числе граница — 20% живых", () => {
  expect(() => assertSafeSnapshot(800, 200, 1000)).not.toThrow();
  expect(() => assertSafeSnapshot(799, 201, 1000)).toThrow("Сверка удалила бы 201 клиентов из 1000 — отменено, проверьте Service Desk");
});
