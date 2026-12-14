import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useApi } from "../api/ApiContext";
import { filterDevices } from "../domain/devices";
import { Button } from "../ui/Button";
import { NEEDS_SERVICE, sessionPath } from "./common";

/**
 * Тёмная карточка «Подключиться»: находит компьютер по ID или имени и открывает сеанс.
 * compact — вариант для экрана «Устройства» (ссылки вместо кнопок).
 */
export function ConnectCard({ compact = false }: { compact?: boolean }) {
  const api = useApi();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");

  const connect = async (event: FormEvent) => {
    event.preventDefault();
    const text = query.trim();
    if (!text) return setMessage("Введите ID, имя компьютера или код клиента.");
    try {
      const [found] = filterDevices(await api.listDevices(), { query: text });
      if (found) return navigate(sessionPath(found.id));
      setMessage(
        /^\d{3}\s?\d{3}$/.test(text)
          ? "Это код клиента — сеанс откроется сам, когда клиент его введёт."
          : "Компьютер не найден. Проверьте ID или создайте код для клиента.",
      );
    } catch (error) {
      setMessage(`Не удалось найти компьютер: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  return (
    <section className="col-span-full flex flex-col gap-3 rounded-card border border-ink bg-ink p-[18px] text-white sm:col-span-2">
      <label htmlFor="connect-id" className="text-[13px] font-semibold text-gray-300">
        {compact ? "Быстрое подключение" : "Подключиться"}
      </label>
      <form className="flex flex-wrap gap-2" onSubmit={connect}>
        <input
          id="connect-id"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={compact ? "ID устройства" : "ID устройства, имя ПК или код клиента"}
          className="h-[46px] min-w-[180px] flex-1 rounded-control border border-gray-700 bg-gray-800 px-3 text-[15px] text-white placeholder:text-gray-400"
        />
        <Button type="submit" variant="primary" className="min-h-[46px]">
          Подключиться
        </Button>
      </form>
      {message && (
        <p role="status" className="text-[13px] text-emerald-200">
          {message}
        </p>
      )}
      {compact ? (
        <div className="flex flex-wrap gap-4 text-[13px]">
          <button type="button" className="text-emerald-300 hover:text-emerald-200" onClick={() => navigate("/quick")}>
            Пригласить клиента по ссылке
          </button>
          <span className="text-gray-400" title={NEEDS_SERVICE}>
            Прямой IP — скоро
          </span>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2.5">
          <Button variant="dark" onClick={() => navigate("/quick")}>Создать код для клиента</Button>
          <Button variant="dark" onClick={() => navigate("/quick?method=view-only")}>Только показ экрана</Button>
          <Button variant="dark" disabled title={NEEDS_SERVICE}>Прямой IP</Button>
        </div>
      )}
    </section>
  );
}
