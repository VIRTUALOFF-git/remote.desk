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

/** Роли по старшинству — в этом порядке их показывает консоль. */
const ROLES: readonly { readonly id: Role; readonly label: string }[] = [
  { id: "admin", label: "Админ" },
  { id: "senior", label: "Старший" },
  { id: "engineer", label: "Инженер" },
];

const PERMISSION_LABELS: Readonly<Record<Permission, string>> = {
  view: "Видеть устройства и журнал",
  connect: "Подключаться к компьютерам",
  "manage-devices": "Привязывать и править компьютеры",
  "connect-unattended": "Подключаться к серверам без присмотра",
  "manage-engineers": "Заводить инженеров и менять роли",
  "manage-policies": "Менять правила подключения",
};

export interface PermissionTable {
  readonly roles: readonly { readonly id: Role; readonly label: string }[];
  readonly permissions: readonly { readonly id: Permission; readonly label: string; readonly roles: readonly Role[] }[];
}

/** Таблица прав для консоли: собирается из PERMISSIONS, своей копии у консоли нет. */
export function permissionTable(): PermissionTable {
  const ids = Object.keys(PERMISSION_LABELS) as Permission[];
  return {
    roles: ROLES,
    permissions: ids.map((id) => ({ id, label: PERMISSION_LABELS[id], roles: ROLES.map((role) => role.id).filter((role) => can(role, id)) })),
  };
}

export function can(role: Role, permission: Permission): boolean {
  return PERMISSIONS[role].includes(permission);
}
