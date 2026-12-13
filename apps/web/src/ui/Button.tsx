import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "dark";

const VARIANTS: Record<Variant, string> = {
  primary: "bg-brand border-brand text-white hover:bg-brand-dark hover:border-brand-dark",
  secondary: "bg-white border-line text-ink hover:bg-page",
  dark: "bg-gray-800 border-gray-700 text-line hover:bg-gray-700",
};

export function Button({ variant = "secondary", className = "", type = "button", ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  return (
    <button
      type={type}
      className={`inline-flex min-h-10 items-center justify-center gap-2 rounded-control border px-3.5 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${VARIANTS[variant]} ${className}`}
      {...props}
    />
  );
}
