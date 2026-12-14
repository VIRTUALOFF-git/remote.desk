export type Role = "engineer" | "senior" | "admin";

export type Permission =
  | "view"
  | "connect"
  | "manage-devices"
  | "connect-unattended"
  | "manage-engineers"
  | "manage-policies";

const BASE: readonly Permission[] = ["view", "connect", "manage-devices"];

/** Таблица прав из спецификации. Менять только вместе с ней. */
const PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  engineer: BASE,
  senior: [...BASE, "connect-unattended"],
  admin: [...BASE, "connect-unattended", "manage-engineers", "manage-policies"],
};

export function can(role: Role, permission: Permission): boolean {
  return PERMISSIONS[role].includes(permission);
}
