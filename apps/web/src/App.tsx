import { Route, Routes } from "react-router-dom";
import { AuthProvider } from "./auth/AuthContext";
import { RequireAuth } from "./auth/RequireAuth";
import { AppLayout } from "./layout/AppLayout";
import { ALL_NAV } from "./layout/navigation";
import { OrgProvider } from "./layout/OrgContext";
import { DevicesPage } from "./pages/DevicesPage";
import { DownloadPage } from "./pages/DownloadPage";
import { EngineersPage } from "./pages/engineers/EngineersPage";
import { HomePage } from "./pages/HomePage";
import { LoginPage } from "./pages/LoginPage";
import { OrganizationsPage } from "./pages/organizations/OrganizationsPage";
import { PlaceholderPage } from "./pages/PlaceholderPage";
import { QuickConnectPage } from "./pages/QuickConnectPage";
import { SessionsPage } from "./pages/SessionsPage";
import { SessionWindowPage } from "./pages/session/SessionWindowPage";
import { SettingsPage } from "./pages/settings/SettingsPage";
import { UnassignedPage } from "./pages/unassigned/UnassignedPage";
import { WallPage } from "./pages/WallPage";

export function App() {
  return (
    <AuthProvider>
      <OrgProvider>
        <Routes>
          <Route path="login" element={<LoginPage />} />
          {/* Открытая страница для клиентов — без входа и без меню консоли. */}
          <Route path="download" element={<DownloadPage />} />
          {/* Всё остальное — только после входа. */}
          <Route element={<RequireAuth />}>
            {/* Окно сеанса — на весь экран, без меню. */}
            <Route path="session/:deviceId" element={<SessionWindowPage />} />
            <Route element={<AppLayout />}>
              <Route index element={<HomePage />} />
              <Route path="quick" element={<QuickConnectPage />} />
              <Route path="devices" element={<DevicesPage />} />
              <Route path="unassigned" element={<UnassignedPage />} />
              <Route path="sessions" element={<SessionsPage />} />
              <Route path="wall" element={<WallPage />} />
              <Route path="engineers" element={<EngineersPage />} />
              <Route path="organizations" element={<OrganizationsPage />} />
              {ALL_NAV.filter((item) => item.section).map((item) => (
                <Route key={item.path} path={item.path.slice(1)} element={<SettingsPage section={item.section} />} />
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
