import {
  Building2,
  History,
  Inbox,
  LayoutGrid,
  Monitor,
  MonitorPlay,
  ScrollText,
  Settings,
  Users,
  Zap,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  readonly path: string;
  readonly label: string;
  /** Значок в меню (как в Service Desk). */
  readonly icon: LucideIcon;
  /** Раздел ещё не сделан — показываем заглушку. */
  readonly soon?: boolean;
  /** Пункт виден только администратору. */
  readonly adminOnly?: boolean;
  /** Рядом с пунктом — счётчик «Неразобранных». */
  readonly showsUnassigned?: boolean;
}

export type SettingsSection = "policies" | "roles" | "installers" | "integrations" | "servers" | "appearance";

/** Разделы настроек: в меню их нет — только вкладки на странице «Настройки». */
export const SETTINGS_SECTIONS: readonly { readonly id: SettingsSection; readonly label: string }[] = [
  { id: "policies", label: "Правила по клиентам" },
  { id: "roles", label: "Права и безопасность" },
  { id: "installers", label: "Установщики" },
  { id: "integrations", label: "Интеграции" },
  { id: "servers", label: "Серверы" },
  { id: "appearance", label: "Оформление" },
];

export function isSettingsSection(value: string | undefined): value is SettingsSection {
  return SETTINGS_SECTIONS.some((section) => section.id === value);
}

export function settingsPath(section: SettingsSection): string {
  return `/settings/${section}`;
}

/** Старые адреса разделов настроек — ведут на нужную вкладку (закладки и ссылки не ломаются). */
export const LEGACY_SETTINGS_PATHS: Readonly<Record<string, SettingsSection>> = {
  "/policies": "policies",
  "/users": "roles",
  "/installers": "installers",
  "/integrations": "integrations",
  "/servers": "servers",
  "/appearance": "appearance",
};

export const MAIN_NAV: readonly NavItem[] = [
  { path: "/", label: "Главная", icon: LayoutGrid },
  { path: "/quick", label: "Быстрое подключение", icon: Zap },
  { path: "/devices", label: "Устройства", icon: Monitor },
  { path: "/unassigned", label: "Неразобранные", icon: Inbox, showsUnassigned: true },
  { path: "/sessions", label: "Сеансы", icon: History },
  { path: "/wall", label: "Стена экранов", icon: MonitorPlay, soon: true },
  { path: "/organizations", label: "Организации", icon: Building2 },
];

export const ADMIN_NAV: readonly NavItem[] = [
  { path: "/engineers", label: "Инженеры", icon: Users, adminOnly: true },
  { path: "/audit", label: "Журнал и записи", icon: ScrollText, soon: true },
  { path: "/settings", label: "Настройки", icon: Settings },
];

export const ALL_NAV: readonly NavItem[] = [...MAIN_NAV, ...ADMIN_NAV];
