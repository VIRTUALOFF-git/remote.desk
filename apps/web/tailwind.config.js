/** Цвета и шрифт — как у Service Desk (см. AGENTS.md). Акцент brand меняется в «Оформлении» (src/ui/accent.ts). */
/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: {
          DEFAULT: "rgb(var(--brand) / <alpha-value>)",
          dark: "rgb(var(--brand-dark) / <alpha-value>)",
          darker: "rgb(var(--brand-darker) / <alpha-value>)",
          soft: "rgb(var(--brand-soft) / <alpha-value>)",
        },
        page: "#F6F7F9",
        line: { DEFAULT: "#E8ECF2", soft: "#EEF1F5" },
        ink: { DEFAULT: "#111827", muted: "#525A68" },
      },
      fontFamily: { sans: ["Inter Variable", "Inter", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"] },
      borderRadius: { card: "14px", control: "10px", item: "12px" },
      boxShadow: { card: "0 1px 2px rgba(16, 24, 40, 0.04), 0 1px 3px rgba(16, 24, 40, 0.06)" },
    },
  },
  plugins: [],
};
