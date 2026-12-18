import { Check } from "lucide-react";
import { useState } from "react";
import { ACCENTS, applyAccent, readAccent, saveAccent, type AccentId } from "../../ui/accent";
import { Card } from "../../ui/Card";

/** «Оформление» — как в Service Desk: акцентный цвет кнопок и выделений, хранится в этом браузере. */
export function AppearanceCard() {
  const [chosen, setChosen] = useState<AccentId>(() => readAccent());
  const choose = (id: AccentId) => {
    setChosen(id);
    applyAccent(id);
    saveAccent(id);
  };
  return (
    <Card title="Акцентный цвет">
      <p className="-mt-1 text-[13px] text-ink-muted">Цвет кнопок, активных пунктов меню и выделений. Настройка сохраняется в этом браузере.</p>
      <div role="radiogroup" aria-label="Акцентный цвет" className="flex flex-wrap gap-2.5">
        {ACCENTS.map((accent) => {
          const selected = accent.id === chosen;
          return (
            <label
              key={accent.id}
              className={`flex min-w-[92px] cursor-pointer flex-col items-center gap-2 rounded-xl border px-3 py-3 text-[13px] transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand ${
                selected ? "border-brand bg-brand-soft" : "border-line bg-white hover:bg-page"
              }`}
            >
              <input type="radio" name="accent" value={accent.id} checked={selected} onChange={() => choose(accent.id)} className="sr-only" />
              <span className="grid h-9 w-9 place-items-center rounded-full text-white" style={{ backgroundColor: accent.base }} aria-hidden="true">
                {selected && <Check size={18} strokeWidth={3} />}
              </span>
              {accent.label}
            </label>
          );
        })}
      </div>
    </Card>
  );
}
