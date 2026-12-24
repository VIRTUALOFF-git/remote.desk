import { WEEK, type WorkHours, toggleDay } from "../../domain/rules";
import { ChipToggle } from "../../ui/Button";
import { TimeField } from "../../ui/TimeField";

interface WorkHoursFieldProps {
  readonly value: WorkHours;
  readonly disabled: boolean;
  readonly onChange: (value: WorkHours) => void;
}

/** Рабочие дни и время «с … до …» по Москве. */
export function WorkHoursField({ value, disabled, onChange }: WorkHoursFieldProps) {
  return (
    <div className="flex flex-col gap-2.5">
      <div role="group" aria-label="Рабочие дни" className="flex flex-wrap gap-1.5">
        {WEEK.map(({ day, short, full }) => (
          <ChipToggle key={day} label={full} pressed={value.days.includes(day)} disabled={disabled} onToggle={() => onChange(toggleDay(value, day))}>
            {short}
          </ChipToggle>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <TimeField label="Начало" value={value.from} disabled={disabled} onChange={(from) => onChange({ ...value, from })} className="w-40" />
        <TimeField label="Конец" value={value.to} allowMidnight disabled={disabled} onChange={(to) => onChange({ ...value, to })} className="w-40" />
        <span className="text-xs text-ink-muted">по московскому времени</span>
      </div>
    </div>
  );
}
