import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { RequireAuth } from "./auth/RequireAuth";
import { AppLayout } from "./layout/AppLayout";
import { ALL_NAV, LEGACY_SETTINGS_PATHS, settingsPath } from "./layout/navigation";
import { OrgProvider } from "./layout/OrgContext";
import { DevicesPage } from "./pages/DevicesPage";
import { DownloadPage } from "./pages/DownloadPage";
import { EngineersPage } from "./pages/engineers/EngineersPage";
import { HomePage } from "./pages/HomePage";
import { DeskLoginPage } from "./pages/login/DeskLoginPage";
import { LoginPage } from "./pages/login/LoginPage";
import { OrganizationsPage } from "./pages/organizations/OrganizationsPage";
import { PlaceholderPage } from "./pages/PlaceholderPage";
import { QuickConnectPage } from "./pages/QuickConnectPage";
import { SessionsPage } from "./pages/SessionsPage";
import { SessionWindowPage } from "./pages/session/SessionWindowPage";
import { FromTicketPage } from "./pages/FromTicketPage";
import { ConnectFromDeskPage } from "./pages/ConnectFromDeskPage";
import { SettingsPage } from "./pages/settings/SettingsPage";
import { UnassignedPage } from "./pages/unassigned/UnassignedPage";
import { WallPage } from "./pages/WallPage";

export function App() {
  return (
    <AuthProvider>
      <OrgProvider>
        <Routes>
          <Route path="login" element={<LoginPage />} />
          {/* Вход по пропуску из Service Desk: /login/desk#ticket=… */}
          <Route path="login/desk" element={<DeskLoginPage />} />
          {/* Открытая страница для клиентов — без входа и без меню консоли. */}
          <Route path="download" element={<DownloadPage />} />
          {/* Всё остальное — только после входа. */}
          <Route element={<RequireAuth />}>
            {/* Окно сеанса — на весь экран, без меню. */}
            <Route path="session/:deviceId" element={<SessionWindowPage />} />
            <Route element={<AppLayout />}>
              <Route index element={<HomePage />} />
              <Route path="quick" element={<QuickConnectPage />} />
              {/* Из кнопки «Подключиться» в заявке Service Desk: /from-ticket?ticket=…[&company=…] */}
              <Route path="from-ticket" element={<FromTicketPage />} />
              {/* Из кнопки «Подключиться» в карточке оборудования или заявке деска: /connect/<uuid>[?ticket=…] */}
              <Route path="connect/:serviceId" element={<ConnectFromDeskPage />} />
              <Route path="devices" element={<DevicesPage />} />
              <Route path="unassigned" element={<UnassignedPage />} />
              <Route path="sessions" element={<SessionsPage />} />
              <Route path="wall" element={<WallPage />} />
              <Route path="engineers" element={<EngineersPage />} />
              <Route path="organizations" element={<OrganizationsPage />} />
              <Route path="settings" element={<SettingsPage />} />
              <Route path="settings/:section" element={<SettingsPage />} />
              {Object.entries(LEGACY_SETTINGS_PATHS).map(([path, section]) => (
                <Route key={path} path={path.slice(1)} element={<Navigate to={settingsPath(section)} replace />} />
              ))}
              {ALL_NAV.filter((item) => item.soon).map((item) => (
                <Route key={item.path} path={item.path.slice(1)} element={<PlaceholderPage title={item.label} />} />
              ))}
              <Route path="*" element={<PlaceholderPage title="Страница не найдена" />} />
            </Route>
          </Route>
        </Routes>
      </OrgProvider>
    </AuthProvider>
  );
}
