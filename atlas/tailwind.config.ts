import type { Config } from "tailwindcss";

// Every color maps to a token in src/styles/tokens.css — never hard-code hex values in components.
// color-mix with <alpha-value> makes opacity modifiers work on token colors (e.g. bg-bg-deep/80, border-amber/40).
const token = (name: string) => `color-mix(in srgb, var(--${name}) calc(<alpha-value> * 100%), transparent)`;
const names = [
  "chrome", "bg", "bg-deep", "surface", "surface-2", "inset", "pop", "glass", "glass-2", "glass-3", "line", "line-soft", "line-strong", "line-button",
  "text", "text-2", "text-3", "label", "dim", "accent", "accent-ink", "ice", "ice-ink",
  "cyan", "sky", "mint", "lavender", "amber", "coral", "blue", "teal", "orange", "pink", "lime", "peach", "peach-2", "lilac", "gold", "cream",
  "cyan-line", "amber-line", "app",
];

export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    // Glass rhythm: soft 10–14px small controls, 18px panels, 24–26px cards, pills for buttons and inputs.
    borderRadius: { none: "0", DEFAULT: "10px", sm: "8px", md: "10px", lg: "14px", xl: "20px", "2xl": "26px", "3xl": "28px", full: "9999px" },
    extend: {
      colors: {
        ...Object.fromEntries(names.map((n) => [n, token(n)])),
        // Status fills (already translucent; follow the theme).
        "cyan-tint": "var(--cyan-tint)",
        "mint-tint": "var(--mint-tint)",
        "lavender-tint": "var(--lavender-tint)",
        "amber-tint": "var(--amber-tint)",
        "coral-tint": "var(--coral-tint)",
        "lime-tint": "var(--lime-tint)",
        "blue-tint": "var(--blue-tint)",
      },
      boxShadow: { card: "var(--card-shadow)", pop: "var(--pop-shadow)", lift: "var(--card-hover-shadow)" },
      fontFamily: { sans: ["var(--font)"], display: ["var(--display)"], mono: ["var(--mono)"] },
      letterSpacing: { label: "var(--label-tracking)" },
      transitionDuration: { DEFAULT: "200ms" },
      transitionTimingFunction: { DEFAULT: "cubic-bezier(.2,.8,.2,1)", ease: "cubic-bezier(.2,.8,.2,1)", spring: "cubic-bezier(.34,1.56,.64,1)" },
    },
  },
  plugins: [],
} satisfies Config;
