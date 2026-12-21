import { TICKET_NUMBER, ticketNumberSchema } from "./ticket-number";

describe("номер заявки Service Desk — один шаблон на весь сервис", () => {
  test("шаблон: 1…999 999 999, не с нуля", () => {
    const whole = new RegExp(`^${TICKET_NUMBER}$`);
    for (const good of ["1", "1024", "999999999"]) expect(whole.test(good)).toBe(true);
    for (const bad of ["0", "01", "1234567890", "-1", "1.5", ""]) expect(whole.test(bad)).toBe(false);
  });

  test("схема тела запроса принимает только такие целые", () => {
    expect(ticketNumberSchema.safeParse(1024).success).toBe(true);
    expect(ticketNumberSchema.safeParse(999_999_999).success).toBe(true);
    for (const bad of [0, -1, 1.5, 1_000_000_000, "1024"]) expect(ticketNumberSchema.safeParse(bad).success).toBe(false);
  });
});
