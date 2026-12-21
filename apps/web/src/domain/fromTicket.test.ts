import { readTicketLink } from "./fromTicket";

const COMPANY = "11111111-2222-4333-8444-555555555555";

describe("readTicketLink: ссылка из заявки", () => {
  it("номер и uuid клиента", () => {
    expect(readTicketLink(new URLSearchParams(`ticket=1024&company=${COMPANY}`))).toEqual({ ticket: 1024, company: COMPANY });
  });
  it("заявка без клиента — только номер, company: null", () => {
    expect(readTicketLink(new URLSearchParams("ticket=1024"))).toEqual({ ticket: 1024, company: null });
  });
  it.each([["без номера", `company=${COMPANY}`], ["номер не число", `ticket=x&company=${COMPANY}`], ["клиент не uuid", "ticket=1024&company=abc"], ["пустой клиент", "ticket=1024&company="], ["пусто", ""]])(
    "повреждённая ссылка (%s) — null",
    (_title, search) => {
      expect(readTicketLink(new URLSearchParams(search))).toBeNull();
    },
  );
});
