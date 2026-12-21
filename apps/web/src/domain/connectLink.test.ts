import { connectTargetUrl, readConnectLink } from "./connectLink";

const DEVICE = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";

describe("ссылка «Подключиться» из Service Desk", () => {
  it("uuid ПК и номер заявки", () => {
    expect(readConnectLink(DEVICE, "1024")).toEqual({ deviceId: DEVICE, ticket: 1024 });
    expect(readConnectLink(DEVICE.toUpperCase(), null)).toEqual({ deviceId: DEVICE, ticket: null });
  });

  it.each([["184220517"], [""], [`${DEVICE}x`]])("не uuid — null (%s)", (value) => {
    expect(readConnectLink(value, null)).toBeNull();
  });

  it("кривой номер заявки — без заявки", () => {
    expect(readConnectLink(DEVICE, "abc")).toEqual({ deviceId: DEVICE, ticket: null });
  });

  it("адрес окна сеанса — по ID ПК, с заявкой или без", () => {
    expect(connectTargetUrl("730 118 442", 1024)).toBe("/session/730%20118%20442?ticket=1024");
    expect(connectTargetUrl("730 118 442", null)).toBe("/session/730%20118%20442");
  });
});
