import { z } from "zod";

/**
 * Номер заявки Service Desk: 1…999 999 999, не с нуля. Единственный шаблон в сервисе —
 * для пропуска входа (next), номера в сеансе и тел запросов.
 */
export const TICKET_NUMBER = "[1-9]\\d{0,8}";

const WHOLE = new RegExp(`^${TICKET_NUMBER}$`);

/** Номер заявки в теле запроса: целое по тому же шаблону. */
export const ticketNumberSchema = z
  .number()
  .int()
  .refine((value) => WHOLE.test(String(value)), "неверный номер заявки");
