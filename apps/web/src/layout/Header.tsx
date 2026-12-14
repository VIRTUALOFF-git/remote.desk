import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useLoad } from "../api/ApiContext";
import { useAuth } from "../auth/AuthContext";
import { Button } from "../ui/Button";
import { Select, withAll } from "../ui/Select";
import { useOrg } from "./OrgContext";

function OrgSwitcher() {
  const [org, setOrg] = useOrg();
  const state = useLoad((api) => api.getOverview().then((o) => o.organizations.map((x) => x.name)));
  const names = state.status === "ready" ? state.data : [];
  return (
    <Select
      label="Организация"
      value={org}
      options={withAll(names, "Все организации")}
      onChange={setOrg}
      buttonText={org || `Все организации · ${names.length}`}
      className="w-[230px] flex-none"
    />
  );
}

function Avatar() {
  const { profile } = useAuth();
  return (
    <div aria-label={profile ? `Профиль: ${profile.name}` : "Профиль"} role="img" className="grid h-9 w-9 flex-none place-items-center rounded-full bg-violet-500 text-sm font-semibold text-white">
      {profile?.initials ?? ""}
    </div>
  );
}

function SignOut() {
  const { logout } = useAuth();
  const [busy, setBusy] = useState(false);
  const signOut = () => {
    setBusy(true);
    // Ошибку выхода не показываем: консоль всё равно забывает вход и ведёт на экран входа.
    logout().catch(() => undefined);
  };
  return (
    <Button onClick={signOut} disabled={busy}>
      Выйти
    </Button>
  );
}

export function Header() {
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const search = (event: FormEvent) => {
    event.preventDefault();
    navigate(`/devices?q=${encodeURIComponent(query.trim())}`);
  };
  return (
    <header className="flex h-16 items-center gap-3 border-b border-line bg-white px-7">
      <OrgSwitcher />
      <form role="search" onSubmit={search} className="max-w-[460px] flex-1">
        <label>
          <span className="sr-only">Поиск компьютера</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Компьютер, ID, пользователь…"
            className="h-10 w-full rounded-control border border-line bg-gray-50 px-3 text-sm"
          />
        </label>
      </form>
      <Button variant="primary" className="ml-auto" onClick={() => navigate("/quick")}>
        Быстрое подключение
      </Button>
      <Avatar />
      <SignOut />
    </header>
  );
}
