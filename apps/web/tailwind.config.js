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
        line: "#E8ECF2",
        ink: { DEFAULT: "#111827", muted: "#525A68" },
      },
      fontFamily: { sans: ["Inter", "system-ui", "sans-serif"] },
      borderRadius: { card: "14px", control: "10px" },
    },
  },
  plugins: [],
};
