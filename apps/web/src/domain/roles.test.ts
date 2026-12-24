import { describe, expect, it } from "vitest";
import type { PermissionTable } from "../api/types";
import type { SessionRecord } from "./sessions";
import { engineerStats, roleRights } from "./roles";

describe("roleRights", () => {
  it("берёт права роли из таблицы сервиса", () => {
    const table: PermissionTable = {
      roles: [{ id: "admin", label: "Админ" }, { id: "engineer", label: "Инженер" }],
      permissions: [
        { id: "view", label: "Видеть", roles: ["admin", "engineer"] },
        { id: "manage-policies", label: "Менять правила", roles: ["admin"] },
      ],
    };
    expect(roleRights(table, "admin").map((r) => r.allowed)).toEqual([true, true]);
    expect(roleRights(table, "engineer")).toEqual([
      { id: "view", label: "Видеть", allowed: true },
      { id: "manage-policies", label: "Менять правила", allowed: false },
    ]);
  });
});

const NOW = new Date(2026, 11, 20, 12).getTime();
const s = (engineer: string, startedAt: number, durationMin: number, rating?: number): SessionRecord => ({ id: `${engineer}-${startedAt}`, startedAt, durationMin, engineer, device: "PC", org: "Пример", unattended: false, recorded: false, rating });

describe("engineerStats", () => {
  const sessions = [s("Иван", NOW - 1000, 10, 5), s("Иван", NOW - 2000, 20, 4), s("Иван", new Date(2026, 9, 1).getTime(), 90, 1), s("Мария", NOW - 1000, 5)];

  it("считает сеансы, среднюю длительность и оценку за месяц", () => {
    expect(engineerStats("Иван", sessions, NOW)).toMatchObject({ sessionsMonth: 2, avgMinutes: 15, rating: 4.5 });
  });

  it("без оценок и сеансов — null вместо нуля", () => {
    expect(engineerStats("Мария", sessions, NOW)).toMatchObject({ sessionsMonth: 1, avgMinutes: 5, rating: null });
    expect(engineerStats("Новый", sessions, NOW)).toMatchObject({ sessionsMonth: 0, avgMinutes: null, rating: null, recent: [] });
  });
});
