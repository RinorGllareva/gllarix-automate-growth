import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

export interface SelectChipOption {
  value: string;
  label: string;
  /** Shown before the label: a colour dot, an avatar… */
  lead?: ReactNode;
}

interface SelectChipProps {
  label: string;
  options: SelectChipOption[];
  value: string;
  onChange: (value: string) => void;
  /** The value that means "no filter". Any other value tints the chip like an active filter. */
  allValue?: string;
}

/**
 * Single-choice filter chip: the look of FilterChip (Leads), for filters where one value applies at a time.
 * Keyboard: Enter, Space or ↓ opens; ↑ ↓ Home End move; Enter picks; Esc closes; typing jumps to a label.
 */
const SelectChip = ({ label, options, value, onChange, allValue = "" }: SelectChipProps) => {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [alignRight, setAlignRight] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const id = useId();
  const selected = options.find((o) => o.value === value) ?? options[0];
  const filtering = value !== allValue;

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  // Open toward the side with room, and keep the highlighted option in view.
  useLayoutEffect(() => {
    if (!open || !list.current || !ref.current) return;
    const left = ref.current.getBoundingClientRect().left;
    setAlignRight(left + list.current.offsetWidth > window.innerWidth - 12);
    list.current.focus({ preventScroll: true });
  }, [open]);
  useEffect(() => {
    if (open) list.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const show = () => {
    setActive(Math.max(0, options.findIndex((o) => o.value === value)));
    setOpen(true);
  };
  const pick = (v: string) => {
    onChange(v);
    setOpen(false);
    trigger.current?.focus();
  };

  const onTriggerKey = (e: KeyboardEvent) => {
    if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
      e.preventDefault();
      show();
    }
  };
  const onListKey = (e: KeyboardEvent) => {
    const last = options.length - 1;
    const move: Record<string, number> = { ArrowDown: Math.min(last, active + 1), ArrowUp: Math.max(0, active - 1), Home: 0, End: last, PageDown: last, PageUp: 0 };
    if (e.key in move) {
      e.preventDefault();
      setActive(move[e.key]);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      pick(options[active].value);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      trigger.current?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    } else if (e.key.length === 1 && /\S/.test(e.key)) {
      const ch = e.key.toLowerCase();
      const order = [...options.slice(active + 1), ...options.slice(0, active + 1)];
      const hit = order.find((o) => o.label.toLowerCase().startsWith(ch));
      if (hit) setActive(options.indexOf(hit));
    }
  };

  return (
    <div ref={ref} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        aria-label={`${label}: ${selected?.label ?? ""}`}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onTriggerKey}
        className={`flex h-9 items-center gap-2 rounded-full border px-3.5 text-[12.5px] font-medium transition-all duration-200 ${
          filtering ? "border-lime/45 bg-lime/15 text-lime" : "border-line-strong bg-glass text-text-2 hover:border-line-button hover:text-text"
        }`}
      >
        <span className="text-[12px] font-medium opacity-80">{label}</span>
        {filtering && selected?.lead ? <span className="flex shrink-0 items-center">{selected.lead}</span> : null}
        <span className="max-w-40 truncate">{selected?.label}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`opacity-70 transition-transform duration-200 ${open ? "rotate-180" : ""}`}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <div
          ref={list}
          id={id}
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          aria-activedescendant={`${id}-${active}`}
          onKeyDown={onListKey}
          className={`pop-surface pop-in absolute top-11 z-30 flex max-h-80 min-w-56 flex-col gap-0.5 overflow-y-auto rounded-[18px] border border-line-strong p-1.5 focus:outline-none ${
            alignRight ? "right-0 origin-top-right" : "left-0 origin-top-left"
          }`}
        >
          {options.map((o, i) => {
            const on = o.value === value;
            return (
              <div
                key={o.value}
                id={`${id}-${i}`}
                data-i={i}
                role="option"
                aria-selected={on}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o.value)}
                className={`flex h-9 shrink-0 cursor-pointer items-center gap-2.5 rounded-[12px] px-3 text-[13px] transition-colors duration-150 ${i === active ? "bg-glass-2" : ""} ${on ? "text-text" : "text-text-2"}`}
              >
                {o.lead ? <span className="flex w-[18px] shrink-0 items-center justify-center">{o.lead}</span> : null}
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={`shrink-0 text-lime ${on ? "" : "invisible"}`}>
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              </div>
            );
          })}
        </div>
      ) : null}
    </div>
  );
};

/** A small colour dot for an option's lead. */
export const HueDot = ({ hue }: { hue: string }) => <span aria-hidden="true" className="h-2 w-2 rounded-full" style={{ background: `var(--${hue})` }} />;

export default SelectChip;
