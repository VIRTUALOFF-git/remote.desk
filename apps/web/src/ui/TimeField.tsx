import { timeOptions } from "../domain/rules";
import { Select } from "./Select";

interface TimeFieldProps {
  readonly label: string;
  /** «ЧЧ:ММ». */
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Можно выбрать «24:00» — до полуночи. */
  readonly allowMidnight?: boolean;
  readonly disabled?: boolean;
  readonly className?: string;
}

/** Единое поле времени консоли (не системное): выбор из списка с шагом 15 минут. */
export function TimeField({ label, value, onChange, allowMidnight = false, disabled, className }: TimeFieldProps) {
  const options = timeOptions(value, allowMidnight).map((time) => ({ value: time, label: time }));
  return <Select label={label} value={value} options={options} onChange={onChange} disabled={disabled} className={className} />;
}
