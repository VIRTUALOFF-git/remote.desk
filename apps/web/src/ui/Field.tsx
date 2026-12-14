import type { InputHTMLAttributes } from "react";

/** Поле ввода с подписью в стиле консоли. */
export function TextField({ label, className = "", ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className={`flex flex-col gap-1 text-xs text-ink-muted ${className}`}>
      {label}
      <input className="h-10 rounded-control border border-line px-3 text-sm text-ink focus:border-brand focus:outline-none" {...props} />
    </label>
  );
}

/** Ошибка под формой или строкой. */
export function ErrorText({ children }: { children: string }) {
  if (!children) return null;
  return (
    <p role="alert" className="rounded-control bg-red-50 px-3 py-2 text-sm text-red-800">
      {children}
    </p>
  );
}

export const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));
