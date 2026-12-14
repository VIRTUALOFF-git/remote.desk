export interface NavItem {
  readonly path: string;
  readonly label: string;
  /** Раздел ещё не сделан — показываем заглушку. */
  readonly soon?: boolean;
  /** Раздел страницы настроек, к которому прокрутить. */
  readonly section?: SettingsSection;
  /** Пункт виден только администратору. */
  readonly adminOnly?: boolean;
  /** Рядом с пунктом — счётчик «Неразобранных». */
  readonly showsUnassigned?: boolean;
}

export type SettingsSection = "policies" | "roles" | "installers" | "servers";

export const MAIN_NAV: readonly NavItem[] = [
  { path: "/", label: "Главная" },
  { path: "/quick", label: "Быстрое подключение" },
  { path: "/devices", label: "Устройства" },
  { path: "/unassigned", label: "Неразобранные", showsUnassigned: true },
  { path: "/sessions", label: "Сеансы" },
  { path: "/wall", label: "Стена экранов" },
  { path: "/organizations", label: "Организации", soon: true },
];

export const ADMIN_NAV: readonly NavItem[] = [
  { path: "/engineers", label: "Инженеры", adminOnly: true },
  { path: "/audit", label: "Журнал и записи", soon: true },
  { path: "/users", label: "Пользователи и роли", section: "roles" },
  { path: "/policies", label: "Политики доступа", section: "policies" },
  { path: "/installers", label: "Установщики агента", section: "installers" },
  { path: "/integrations", label: "Интеграции", soon: true },
  { path: "/servers", label: "Серверы", section: "servers" },
];

export const ALL_NAV: readonly NavItem[] = [...MAIN_NAV, ...ADMIN_NAV];
