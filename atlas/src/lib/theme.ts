import { useEffect, useState } from "react";

/** Light / dark / follow the system. Stored per browser; index.html applies it before the first paint (no flash). */
export type ThemePref = "system" | "light" | "dark";
const KEY = "atlas-theme";
const EVENT = "atlas:theme";

const media = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia("(prefers-color-scheme: light)") : null);

export const readThemePref = (): ThemePref => {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
};

export const resolveTheme = (pref: ThemePref): "light" | "dark" => (pref === "system" ? (media()?.matches ? "light" : "dark") : pref);

export const applyTheme = (pref: ThemePref = readThemePref()) => {
  document.documentElement.dataset.theme = resolveTheme(pref);
};

const store = (pref: ThemePref) => {
  try {
    if (pref === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    // storage blocked: the choice lasts for this page load
  }
};

let busy = false;

/**
 * Save the choice and repaint. With an origin element the new theme wipes out from it in a circle (view transitions),
 * or a colour wash grows from it where view transitions are missing. Reduced motion swaps instantly.
 */
export const setThemePref = (pref: ThemePref, from?: Element | null) => {
  const H = document.documentElement;
  const before = H.dataset.theme;
  const after = resolveTheme(pref);
  const apply = () => {
    store(pref);
    applyTheme(pref);
    window.dispatchEvent(new Event(EVENT));
  };
  if (from instanceof HTMLElement) {
    from.classList.remove("thpop");
    void from.offsetWidth;
    from.classList.add("thpop");
  }
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (busy || before === after || reduced || typeof H.animate !== "function") {
    apply();
    return;
  }
  const light = after === "light";
  const r = from?.getBoundingClientRect();
  const x = r ? r.left + r.width / 2 : window.innerWidth - 60;
  const y = r ? r.top + r.height / 2 : 40;
  const R = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y)) + 40;
  const zero = `circle(0px at ${x}px ${y}px)`;
  const full = `circle(${R}px at ${x}px ${y}px)`;
  busy = true;
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } };
  if (doc.startViewTransition) {
    H.classList.add("vt-theme");
    if (!light) H.classList.add("vt-dark");
    const done = () => {
      H.classList.remove("vt-theme", "vt-dark");
      busy = false;
    };
    try {
      const t = doc.startViewTransition(apply);
      t.ready
        .then(() => {
          const o = { duration: light ? 760 : 680, easing: "cubic-bezier(.65,0,.35,1)" };
          if (light) H.animate({ clipPath: [zero, full] }, { ...o, pseudoElement: "::view-transition-new(root)" });
          else H.animate({ clipPath: [full, zero] }, { ...o, pseudoElement: "::view-transition-old(root)" });
        })
        .catch(() => undefined);
      t.finished.finally(done);
    } catch {
      apply();
      done();
    }
    return;
  }
  const w = document.createElement("div");
  w.className = "themewash";
  w.style.background = light ? "#ECE9E4" : "#151311";
  document.body.appendChild(w);
  w.animate({ clipPath: [zero, full] }, { duration: 620, easing: "cubic-bezier(.65,0,.35,1)", fill: "forwards" }).finished.then(() => {
    apply();
    w.remove();
    busy = false;
  });
};

/** Current preference and resolved theme; follows system changes while on "system". */
export const useTheme = () => {
  const [pref, setPref] = useState<ThemePref>(readThemePref);
  const [resolved, setResolved] = useState(() => resolveTheme(readThemePref()));
  useEffect(() => {
    const sync = () => {
      const p = readThemePref();
      setPref(p);
      setResolved(resolveTheme(p));
      applyTheme(p);
    };
    const m = media();
    m?.addEventListener?.("change", sync);
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      m?.removeEventListener?.("change", sync);
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  return { pref, resolved, setPref: setThemePref };
};
