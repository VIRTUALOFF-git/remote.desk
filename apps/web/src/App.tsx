import { Route, Routes } from "react-router-dom";
import { AppLayout } from "./layout/AppLayout";
import { ALL_NAV } from "./layout/navigation";
import { OrgProvider } from "./layout/OrgContext";
import { DevicesPage } from "./pages/DevicesPage";
import { DownloadPage } from "./pages/DownloadPage";
import { HomePage } from "./pages/HomePage";
import { PlaceholderPage } from "./pages/PlaceholderPage";
import { QuickConnectPage } from "./pages/QuickConnectPage";
import { SessionsPage } from "./pages/SessionsPage";
import { SessionWindowPage } from "./pages/session/SessionWindowPage";
import { SettingsPage } from "./pages/settings/SettingsPage";
import { WallPage } from "./pages/WallPage";

export function App() {
  return (
    <OrgProvider>
      <Routes>
        {/* Окно сеанса — на весь экран, без меню. */}
        <Route path="session/:deviceId" element={<SessionWindowPage />} />
        {/* Открытая страница для клиентов — без меню консоли. */}
        <Route path="download" element={<DownloadPage />} />
        <Route element={<AppLayout />}>
          <Route index element={<HomePage />} />
          <Route path="quick" element={<QuickConnectPage />} />
          <Route path="devices" element={<DevicesPage />} />
          <Route path="sessions" element={<SessionsPage />} />
          <Route path="wall" element={<WallPage />} />
          {ALL_NAV.filter((item) => item.section).map((item) => (
            <Route key={item.path} path={item.path.slice(1)} element={<SettingsPage section={item.section} />} />
          ))}
          {ALL_NAV.filter((item) => item.soon).map((item) => (
            <Route key={item.path} path={item.path.slice(1)} element={<PlaceholderPage title={item.label} />} />
          ))}
          <Route path="*" element={<PlaceholderPage title="Страница не найдена" />} />
        </Route>
      </Routes>
    </OrgProvider>
  );
}
