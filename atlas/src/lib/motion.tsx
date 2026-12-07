import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

const reduced = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Ripple on every pill button and segmented tab (installed once from main.tsx). */
export const installRipple = () => {
  const SELECTOR = ".btn, .btn-primary, .btn-outline, .btn-light, .btn-danger, .seg > button, [data-ripple]";
  document.addEventListener("pointerdown", (e) => {
    if (reduced() || e.button !== 0) return;
    const b = (e.target as Element | null)?.closest?.(SELECTOR) as HTMLElement | null;
    if (!b || (b as HTMLButtonElement).disabled) return;
    const r = b.getBoundingClientRect();
    const s = Math.max(r.width, r.height);
    const sp = document.createElement("span");
    sp.className = "rip";
    sp.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
    const cs = getComputedStyle(b);
    if (cs.position === "static") b.style.position = "relative";
    if (cs.overflow !== "hidden") b.style.overflow = "hidden";
    b.appendChild(sp);
    window.setTimeout(() => sp.remove(), 650);
  });
};

const NUM = /^([^\d-]*?)(-?[\d,]*\.?\d+)(.*)$/s;

/** Counts a number up from 0 (ease-out, 1.1 s after a 250 ms beat). Strings like "$1,240", "45%" or "3 h" keep their prefix and suffix. */
export const CountUp = ({ value, duration = 1100, delay = 250 }: { value: number | string; duration?: number; delay?: number }) => {
  const text = String(value);
  const m = text.match(NUM);
  const [shown, setShown] = useState(() => (m && !reduced() ? `${m[1]}0${m[3]}` : text));
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!m || reduced()) {
      setShown(text);
      return;
    }
    // Only animate the first time and when the value changes, not on every re-render. `last` is the value fully shown,
    // set when an animation finishes, so a cancelled run (StrictMode, fast updates) starts again.
    if (last.current === text) return;
    const from = last.current === null ? 0 : Number((last.current.match(NUM)?.[2] ?? "0").replace(/,/g, "")) || 0;
    const [, pre, raw, suf] = m;
    const target = Number(raw.replace(/,/g, ""));
    const dec = raw.includes(".") ? raw.split(".")[1].length : 0;
    const grouped = raw.includes(",");
    const fmt = (n: number) => (grouped ? n.toLocaleString("en-US", { minimumFractionDigits: dec, maximumFractionDigits: dec }) : n.toFixed(dec));
    const t0 = performance.now();
    const wait = from === 0 ? delay : 0;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, Math.max(0, (t - t0 - wait) / duration));
      const e = 1 - Math.pow(1 - p, 3);
      setShown(`${pre}${fmt(from + (target - from) * e)}${suf}`);
      if (p < 1) raf = requestAnimationFrame(tick);
      else last.current = text;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  return <>{shown}</>;
};

/** Wraps a value in CountUp when it is a plain number or number-like string; anything else passes through. */
export const maybeCount = (v: ReactNode): ReactNode => (typeof v === "number" || (typeof v === "string" && NUM.test(v) && v.length < 24) ? <CountUp value={v} /> : v);

/** SVG progress ring that fills on mount. */
export const Ring = ({ pct, size = 88, color = "var(--accent)", label, children }: { pct: number; size?: number; color?: string; label?: string; children?: ReactNode }) => {
  const C = 251.3;
  const [off, setOff] = useState(reduced() ? C * (1 - pct) : C);
  useEffect(() => {
    const t = window.setTimeout(() => setOff(C * (1 - Math.max(0, Math.min(1, pct)))), 300);
    return () => window.clearTimeout(t);
  }, [pct]);
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label={label}>
      <circle cx="50" cy="50" r="40" fill="none" stroke="var(--glass-3)" strokeWidth="10" />
      <circle
        cx="50"
        cy="50"
        r="40"
        fill="none"
        stroke={color}
        strokeWidth="10"
        strokeLinecap="round"
        strokeDasharray={C}
        strokeDashoffset={off}
        transform="rotate(-90 50 50)"
        style={{ transition: "stroke-dashoffset 1.4s var(--ease)" }}
      />
      {children}
    </svg>
  );
};

/** Inline style for the staggered rise: <div className="rv" style={rv(2)}> */
export const rv = (i: number) => ({ "--i": i }) as CSSProperties;
