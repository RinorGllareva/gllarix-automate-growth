import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Icon, ICONS } from "./primitives";

/** Closes on Escape and returns focus to whatever opened the overlay. */
const useOverlayFocus = (open: boolean, onClose: () => void) => {
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    const first = panelRef.current?.querySelector<HTMLElement>("input, button, [href], [tabindex]:not([tabindex='-1'])");
    first?.focus();
    return () => {
      window.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, [open, onClose]);
  return panelRef;
};

export const Modal = ({
  open,
  onClose,
  title,
  children,
  width = 560,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  width?: number;
}) => {
  const ref = useOverlayFocus(open, onClose);
  if (!open) return null;
  // Portalled to <body>: a lifted card or an animating page would otherwise become the containing block of this fixed layer.
  return createPortal(
    // Scrolls when the dialog is taller than the window (short screens), so every button stays reachable.
    <div className="overlay-in fixed inset-0 z-[90] flex items-start justify-center overflow-y-auto px-4 py-[min(6rem,8vh)] backdrop-blur-[6px]" style={{ background: "var(--scrim)" }} onMouseDown={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="modal-in pop-surface w-full shrink-0 rounded-[24px] border border-line-strong"
        style={{ maxWidth: width }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-4 px-6 pb-1 pt-6">
          <h2 className="m-0 text-[20px]">{title}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full text-text-2 transition-colors hover:bg-glass-2 hover:text-text">
            <Icon d={ICONS.close} size={17} />
          </button>
        </div>
        <div className="px-6 pb-6 pt-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
};

export const Drawer = ({
  open,
  onClose,
  title,
  children,
  width = 420,
  headerAction,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  width?: number;
  headerAction?: ReactNode;
}) => {
  const ref = useOverlayFocus(open, onClose);
  if (!open) return null;
  return createPortal(
    <div className="overlay-in fixed inset-0 z-[85]" style={{ background: "color-mix(in srgb, var(--scrim) 60%, transparent)" }} onMouseDown={onClose}>
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="drawer-in pop-surface absolute bottom-3 right-3 top-3 flex w-[calc(100%-24px)] flex-col overflow-hidden rounded-2xl border border-line-strong"
        style={{ maxWidth: width }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-line px-[22px] pb-4 pt-[22px]">
          <h2 className="m-0 min-w-0 truncate text-[20px]">{title}</h2>
          <div className="flex items-center gap-3">
            {headerAction}
            <button type="button" onClick={onClose} aria-label="Close" className="grid h-9 w-9 place-items-center rounded-full text-text-2 transition-colors hover:bg-glass-2 hover:text-text">
              <Icon d={ICONS.close} size={17} />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </div>
    </div>,
    document.body,
  );
};

type ToastTone = "info" | "good" | "error";
/** An optional button on the toast, e.g. Undo after a delete. Toasts with an action stay 10 s. */
export interface ToastAction {
  label: string;
  run: () => void | Promise<void>;
}
interface ToastItem {
  id: number;
  text: string;
  tone: ToastTone;
  action?: ToastAction;
}

const ToastContext = createContext<(text: string, tone?: ToastTone, action?: ToastAction) => void>(() => undefined);

export const ToastProvider = ({ children }: { children: ReactNode }) => {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const drop = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (text: string, tone: ToastTone = "info", action?: ToastAction) => {
      const id = Date.now() + Math.random();
      setToasts((t) => [...t, { id, text, tone, action }]);
      window.setTimeout(() => drop(id), action ? 10_000 : 4000);
    },
    [drop],
  );
  return (
    <ToastContext.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-24 left-1/2 z-[95] flex -translate-x-1/2 flex-col items-center gap-2 lg:bottom-6" aria-live="polite">
        {toasts.map((t) => (
          <Toast key={t.id} tone={t.tone}>
            <span className="min-w-0 flex-1">{t.text}</span>
            {t.action ? (
              <button
                type="button"
                className="shrink-0 rounded-full bg-[#141311] px-3 py-1.5 text-[12.5px] font-semibold text-[#C9F26B] transition-transform hover:scale-105"
                onClick={async () => {
                  drop(t.id);
                  await t.action!.run();
                }}
              >
                {t.action.label}
              </button>
            ) : null}
          </Toast>
        ))}
      </div>
    </ToastContext.Provider>
  );
};

export const useToast = () => useContext(ToastContext);

export const Toast = ({ tone = "info", children }: { tone?: ToastTone; children: ReactNode }) => {
  // Ink pill with a coloured check (the mockups' toast): lime for done, blue for info, peach for errors.
  const dot = { info: "#9BBEF5", good: "#C9F26B", error: "#E8957A" }[tone];
  return (
    <div className="toast-in pointer-events-auto flex max-w-[calc(100vw-24px)] items-center gap-2.5 rounded-full py-2.5 pl-3 pr-4 text-[13.5px] font-medium" style={{ background: "#F2F0EC", color: "#141311", boxShadow: "0 18px 40px rgba(0,0,0,.4)" }}>
      <span className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full" style={{ background: dot }} aria-hidden="true">
        {tone === "error" ? (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#141311" strokeWidth={3} strokeLinecap="round"><path d="M12 7v6M12 17h.01" /></svg>
        ) : (
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#141311" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
        )}
      </span>
      {children}
    </div>
  );
};
