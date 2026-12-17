import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "dark" | "danger";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-brand border-brand text-white hover:bg-brand-dark hover:border-brand-dark",
  secondary: "bg-white border-line text-ink hover:bg-page",
  dark: "bg-gray-800 border-gray-700 text-line hover:bg-gray-700",
  danger: "bg-red-600 border-red-600 text-white hover:bg-red-700 hover:border-red-700",
};

/** Классы кнопки — и для ссылок, которые должны выглядеть как кнопка (например, «Скачать»). */
export function buttonClass(variant: Variant = "secondary", className = ""): string {
  return `inline-flex min-h-10 items-center justify-center gap-2 rounded-control border px-3.5 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant]} ${className}`;
}

export function Button({ variant = "secondary", className = "", type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type={type}
      className={buttonClass(variant, className)}
      {...props}
    />
  );
}

/** Кнопка-фильтр «Только в сети»: нажата — в цвете акцента. */
export function ChipToggle({ pressed, onToggle, children }: { pressed: boolean; onToggle: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onToggle}
      className={`inline-flex min-h-9 items-center rounded-full border px-3.5 text-[13px] font-medium ${
        pressed ? "border-brand/50 bg-brand-soft text-brand-darker" : "border-line bg-white text-ink hover:bg-page"
      }`}
    >
      {children}
    </button>
  );
}
