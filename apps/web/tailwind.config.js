/** Цвета и шрифт — как у Service Desk (см. AGENTS.md). */
/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        brand: { DEFAULT: "#00A35E", dark: "#00854D", darker: "#00663B", soft: "#E6F9F1" },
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
