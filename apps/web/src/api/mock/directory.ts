import type { Engineer, JournalRecord, OrgRef, Profile, UnassignedDevice } from "../types";
import { MINUTE, ORGS } from "./devices";

// Учётки, организации и компьютеры — придуманные (репозиторий публичный).

export const DEMO_PROFILE: Profile = { name: "Иван Демо", firstName: "Иван", initials: "ИД", login: "demo", role: "admin" };

export function seedEngineers(now: number): Engineer[] {
  return [
    { id: "e-1", login: "demo", name: "Иван Демо", role: "admin", active: true, createdAt: now - 90 * 24 * 60 * MINUTE },
    { id: "e-2", login: "maria", name: "Мария Т.", role: "senior", active: true, createdAt: now - 60 * 24 * 60 * MINUTE },
    { id: "e-3", login: "oleg", name: "Олег П.", role: "engineer", active: true, createdAt: now - 30 * 24 * 60 * MINUTE },
    { id: "e-4", login: "old", name: "Пётр С.", role: "engineer", active: false, createdAt: now - 400 * 24 * 60 * MINUTE },
  ];
}

export const SEED_ORGS: readonly OrgRef[] = Object.values(ORGS).map((name, index) => ({ id: `org-${index + 1}`, name }));

export function seedUnassigned(now: number): UnassignedDevice[] {
  return [
    { id: "u-1", engineId: "620 431 118", name: "DESKTOP-7K2M", user: "Администратор", os: "Windows 11 Pro", online: true, lastSeen: now },
    { id: "u-2", engineId: "620 431 245", name: "LAPTOP-QW3", user: "", os: "Windows 10 Pro", online: false, lastSeen: now - 180 * MINUTE },
  ];
}

export function seedJournal(now: number): JournalRecord[] {
  return [
    { id: "j-3", at: now - 5 * MINUTE, engineer: "Иван Демо", action: "quick_code.issued", ip: "192.0.2.10" },
    { id: "j-2", at: now - 20 * MINUTE, engineer: "Мария Т.", action: "session.started", ip: "192.0.2.11" },
    { id: "j-1", at: now - 60 * MINUTE, engineer: "Иван Демо", action: "auth.login", ip: "192.0.2.10" },
  ];
}
