import { useNavigate } from "react-router-dom";
import { Button } from "../ui/Button";

export function Header() {
  const navigate = useNavigate();
  return (
    <header className="flex h-16 items-center gap-3 border-b border-line bg-white px-7">
      <Button>Все организации</Button>
      <label className="flex-1 max-w-[460px]">
        <span className="sr-only">Поиск</span>
        <input
          type="search"
          placeholder="Компьютер, ID, пользователь…"
          className="h-10 w-full rounded-control border border-line bg-gray-50 px-3 text-sm"
        />
      </label>
      <Button variant="primary" className="ml-auto" onClick={() => navigate("/quick")}>
        Быстрое подключение
      </Button>
      <div aria-label="Профиль" role="img" className="grid h-9 w-9 place-items-center rounded-full bg-violet-500 text-sm font-semibold text-white">
        И
      </div>
    </header>
  );
}
