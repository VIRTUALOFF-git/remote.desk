import { hashPassword, verifyPassword } from "./password";

test("хеш — argon2id и не содержит пароля", async () => {
  const hash = await hashPassword("правильный-пароль");
  expect(hash.startsWith("$argon2id$")).toBe(true);
  expect(hash).not.toContain("правильный-пароль");
});

test("верный пароль подходит, неверный — нет", async () => {
  const hash = await hashPassword("правильный-пароль");
  expect(await verifyPassword(hash, "правильный-пароль")).toBe(true);
  expect(await verifyPassword(hash, "неправильный")).toBe(false);
});

test("испорченный хеш — просто «не подходит»", async () => {
  expect(await verifyPassword("не-хеш", "что-угодно")).toBe(false);
});
