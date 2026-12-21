/** Карточка оборудования в Service Desk, к которой привязан ПК. */
export interface CmdbCard {
  readonly id: string;
  readonly name: string;
  readonly cardNo: number | null;
  readonly serialNumber: string | null;
}

/** Карточка клиента в окне выбора; linkedTo — имя ПК, к которому она уже привязана. */
export interface CmdbItem extends CmdbCard {
  readonly model: string | null;
  readonly typeName: string | null;
  readonly contactName: string | null;
  readonly linkedTo: string | null;
}

/** Почему кнопка «Привязать» недоступна. */
export const NEEDS_DESK_CLIENT = "Сначала отнесите ПК к клиенту из Service Desk";

const parts = (...values: (string | null)[]) => values.filter((value): value is string => Boolean(value)).join(" · ");

/** «№512 · БУХ-03» — для списка ПК и окна сеанса. */
export function cmdbShortLabel(card: CmdbCard): string {
  return parts(card.cardNo !== null ? `№${card.cardNo}` : null, card.name);
}

/** «№512 · БУХ-03 · PF2XK9L1» — для карточки ПК. */
export function cmdbLabel(card: CmdbCard): string {
  return parts(cmdbShortLabel(card), card.serialNumber);
}

const compact = (text: string) => text.toLowerCase().replace(/[\s№]+/g, "");

/** Поиск по имени, номеру карточки и серийному номеру; без учёта регистра, пробелов и «№». */
export function filterCmdbItems(items: readonly CmdbItem[], query: string): CmdbItem[] {
  const wanted = compact(query);
  if (!wanted) return [...items];
  return items.filter((item) => [item.name, item.cardNo === null ? "" : String(item.cardNo), item.serialNumber ?? ""].some((field) => compact(field).includes(wanted)));
}

/** «привязана к …», если карточка у другого ПК (не у того, который сейчас привязываем). */
export function linkedNote(item: CmdbItem, currentCardId: string | null): string | null {
  return item.linkedTo && item.id !== currentCardId ? `привязана к ${item.linkedTo}` : null;
}
