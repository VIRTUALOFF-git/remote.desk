import { AUTO_CLOSED_ERROR, BILL_CAP_MIN, billFor, deskStateOnEnd, ticketNumberOf } from "./desk-billing";

const START = new Date("2026-12-21T09:00:00Z");
const after = (ms: number) => new Date(START.getTime() + ms);
const MIN = 60_000;

describe("billFor: минуты к списанию", () => {
  test.each([
    ["ноль — 5 минут (минимум)", 0, 5],
    ["30 секунд — 5", 30_000, 5],
    ["ровно 5 минут — 5", 5 * MIN, 5],
    ["5 минут 1 секунда — 10", 5 * MIN + 1000, 10],
    ["ровно 30 минут — 30", 30 * MIN, 30],
    ["30 минут 1 мс — 35", 30 * MIN + 1, 35],
    ["ровно 240 минут — 240 без пометки", 240 * MIN, 240],
  ])("%s", (_title, elapsed, minutes) => {
    expect(billFor(START, after(elapsed))).toEqual({ minutes, capped: false });
  });

  test("дольше 4 часов — 240 и пометка «проверьте время»", () => {
    expect(billFor(START, after(240 * MIN + 1))).toEqual({ minutes: BILL_CAP_MIN, capped: true });
    expect(billFor(START, after(12 * 60 * MIN))).toEqual({ minutes: 240, capped: true });
  });

  test("конец раньше начала (сбой часов) — как ноль", () => {
    expect(billFor(START, after(-MIN))).toEqual({ minutes: 5, capped: false });
  });
});

describe("ticketNumberOf: номер заявки из строки", () => {
  test.each([
    ["1024", 1024],
    [" 1024 ", 1024],
    ["№1024", 1024],
    ["#7", 7],
    ["999999999", 999_999_999],
  ])("«%s» → %d", (ticket, number) => {
    expect(ticketNumberOf(ticket)).toBe(number);
  });

  test.each([[null], [""], ["SD-7"], ["0"], ["0123"], ["1234567890"], ["12a"], ["-5"]])("«%s» — не номер заявки деска", (ticket) => {
    expect(ticketNumberOf(ticket)).toBeNull();
  });
});

describe("deskStateOnEnd: что делать с итогом при завершении", () => {
  test("учётка из деска и номер заявки — в очередь", () => {
    expect(deskStateOnEnd("service-desk", 1024, false)).toBe("queued");
  });
  test("учётка из деска без номера — ждёт привязки", () => {
    expect(deskStateOnEnd("service-desk", null, false)).toBe("none");
  });
  test("своя учётка Remote — не отправляем, с заявкой или без, и при автозакрытии тоже", () => {
    expect(deskStateOnEnd("own", 1024, false)).toBe("own_account");
    expect(deskStateOnEnd("own", null, false)).toBe("own_account");
    expect(deskStateOnEnd("own", 1024, true)).toBe("own_account");
  });
  test("автозакрытие через 12 часов — в деск само не уходит: failed, привязать вручную", () => {
    expect(deskStateOnEnd("service-desk", 1024, true)).toBe("failed");
    expect(deskStateOnEnd("service-desk", null, true)).toBe("failed");
    expect(AUTO_CLOSED_ERROR).toBe("Сеанс закрыт автоматически — проверьте время");
  });
});
