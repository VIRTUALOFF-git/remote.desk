import { nextSort, sortRows } from "./sort";

interface Row {
  name: string;
  count: number;
  seen?: number;
}

const rows: Row[] = [
  { name: "ПК-10", count: 3, seen: 200 },
  { name: "пк-2", count: 10 },
  { name: "Альфа", count: 3, seen: 100 },
];

const accessors = {
  name: (r: Row) => r.name,
  count: (r: Row) => r.count,
  seen: (r: Row) => r.seen,
};

describe("sortRows", () => {
  it("keeps the original order when nothing is chosen", () => {
    expect(sortRows(rows, null, accessors)).toEqual(rows);
  });

  it("sorts text alphabetically ignoring case and with numbers in natural order", () => {
    expect(sortRows(rows, { key: "name", dir: "asc" }, accessors).map((r) => r.name)).toEqual(["Альфа", "пк-2", "ПК-10"]);
    expect(sortRows(rows, { key: "name", dir: "desc" }, accessors).map((r) => r.name)).toEqual(["ПК-10", "пк-2", "Альфа"]);
  });

  it("sorts numbers and keeps equal rows in their original order", () => {
    expect(sortRows(rows, { key: "count", dir: "asc" }, accessors).map((r) => r.name)).toEqual(["ПК-10", "Альфа", "пк-2"]);
    expect(sortRows(rows, { key: "count", dir: "desc" }, accessors).map((r) => r.name)).toEqual(["пк-2", "ПК-10", "Альфа"]);
  });

  it("puts empty values last in both directions", () => {
    expect(sortRows(rows, { key: "seen", dir: "asc" }, accessors).map((r) => r.name)).toEqual(["Альфа", "ПК-10", "пк-2"]);
    expect(sortRows(rows, { key: "seen", dir: "desc" }, accessors).map((r) => r.name)).toEqual(["ПК-10", "Альфа", "пк-2"]);
  });

  it("does not change the list it was given", () => {
    const copy = [...rows];
    sortRows(rows, { key: "name", dir: "asc" }, accessors);
    expect(rows).toEqual(copy);
  });
});

describe("nextSort", () => {
  it("starts a new column ascending and flips direction on repeat clicks", () => {
    expect(nextSort(null, "name")).toEqual({ key: "name", dir: "asc" });
    expect(nextSort({ key: "name", dir: "asc" }, "name")).toEqual({ key: "name", dir: "desc" });
    expect(nextSort({ key: "name", dir: "desc" }, "name")).toEqual({ key: "name", dir: "asc" });
    expect(nextSort({ key: "name", dir: "desc" }, "count")).toEqual({ key: "count", dir: "asc" });
  });
});
