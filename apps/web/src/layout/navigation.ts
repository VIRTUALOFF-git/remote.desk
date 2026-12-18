import {
  Building2,
  Download,
  History,
  Inbox,
  LayoutGrid,
  Monitor,
  MonitorPlay,
  Palette,
  Plug,
  ScrollText,
  Server,
  ShieldCheck,
  UserCog,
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
  /** Раздел страницы настроек, к которому прокрутить. */
  readonly section?: SettingsSection;
  /** Пункт виден только администратору. */
  readonly adminOnly?: boolean;
  /** Рядом с пунктом — счётчик «Неразобранных». */
  readonly showsUnassigned?: boolean;
}

export type SettingsSection = "policies" | "roles" | "installers" | "servers" | "appearance";

export const MAIN_NAV: readonly NavItem[] = [
  { path: "/", label: "Главная", icon: LayoutGrid },
  { path: "/quick", label: "Быстрое подключение", icon: Zap },
  { path: "/devices", label: "Устройства", icon: Monitor },
  { path: "/unassigned", label: "Неразобранные", icon: Inbox, showsUnassigned: true },
  { path: "/sessions", label: "Сеансы", icon: History },
  { path: "/wall", label: "Стена экранов", icon: MonitorPlay },
  { path: "/organizations", label: "Организации", icon: Building2 },
];

export const ADMIN_NAV: readonly NavItem[] = [
  { path: "/engineers", label: "Инженеры", icon: Users, adminOnly: true },
  { path: "/audit", label: "Журнал и записи", icon: ScrollText, soon: true },
  { path: "/users", label: "Пользователи и роли", icon: UserCog, section: "roles" },
  { path: "/policies", label: "Политики доступа", icon: ShieldCheck, section: "policies" },
  { path: "/installers", label: "Установщики агента", icon: Download, section: "installers" },
  { path: "/integrations", label: "Интеграции", icon: Plug, soon: true },
  { path: "/servers", label: "Серверы", icon: Server, section: "servers" },
  { path: "/appearance", label: "Оформление", icon: Palette, section: "appearance" },
];

export const ALL_NAV: readonly NavItem[] = [...MAIN_NAV, ...ADMIN_NAV];
