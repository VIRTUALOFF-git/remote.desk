export interface NavItem {
  readonly path: string;
  readonly label: string;
  /** Раздел ещё не сделан — показываем заглушку. */
  readonly soon?: boolean;
}

export const MAIN_NAV: readonly NavItem[] = [
  { path: "/", label: "Главная" },
  { path: "/quick", label: "Быстрое подключение" },
  { path: "/devices", label: "Устройства" },
  { path: "/sessions", label: "Сеансы" },
  { path: "/wall", label: "Стена экранов", soon: true },
  { path: "/organizations", label: "Организации", soon: true },
];

export const ADMIN_NAV: readonly NavItem[] = [
  { path: "/audit", label: "Журнал и записи", soon: true },
  { path: "/users", label: "Пользователи и роли", soon: true },
  { path: "/policies", label: "Политики доступа", soon: true },
  { path: "/installers", label: "Установщики агента", soon: true },
  { path: "/integrations", label: "Интеграции", soon: true },
  { path: "/servers", label: "Серверы", soon: true },
];

export const ALL_NAV: readonly NavItem[] = [...MAIN_NAV, ...ADMIN_NAV];
