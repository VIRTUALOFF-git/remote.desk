import indexHtml from "../index.html?raw";

describe("шрифт консоли", () => {
  // Шрифт Inter встроен в сборку (src/index.css), как в Service Desk. Если тянуть его с внешнего сайта,
  // при закрытом интернете браузер молча подставит системный шрифт — он заметно крупнее.
  it("не тянется с внешних сайтов", () => {
    expect(indexHtml).not.toMatch(/fonts\.googleapis|fonts\.gstatic/);
  });
});
