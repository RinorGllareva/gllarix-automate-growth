import { useRef } from "react";
import { Link } from "react-router-dom";
import { Icon, ICONS } from "@/components/ui/primitives";
import { isMac } from "@/lib/hotkeys";
import { useTheme } from "@/lib/theme";

export interface PageChrome {
  /** Context line next to the controls, e.g. "Tue 1 Dec · BDR shift 08:00–16:00 VET". */
  context?: string;
  action?: { label: string; to: string };
}

interface TopBarProps extends PageChrome {
  unread: number;
  onOpenPalette: (query?: string) => void;
  onOpenNotifications: () => void;
  /** Opens the sidebar drawer on small screens. */
  onOpenMenu?: () => void;
}

/** Round glass icon button (the mockups' .ib). */
export const iconButton =
  "relative grid h-[46px] w-[46px] shrink-0 place-items-center rounded-full border border-line bg-chrome/85 text-text transition-[transform,background-color,border-color] duration-200 ease-spring hover:-translate-y-0.5 hover:border-line-button hover:bg-surface-2 active:scale-[.92]";

/** Sun that turns into a moon (and back) with the theme. */
const SunMoon = () => (
  <svg className="thm-ic" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" aria-hidden="true">
    <defs>
      <mask id="atlas-sm-mask">
        <rect width="24" height="24" fill="#fff" />
        <circle className="sm-cut" cx="17" cy="7" r="6.5" fill="#000" />
      </mask>
    </defs>
    <circle className="sm-core" cx="12" cy="12" r="8" fill="currentColor" stroke="none" mask="url(#atlas-sm-mask)" />
    <g className="sm-rays">
      <path d="M12 1.5v2M12 20.5v2M1.5 12h2M20.5 12h2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M4.6 19.4L6 18M18 6l1.4-1.4" />
    </g>
  </svg>
);

/** Quick light/dark switch with the circular wipe (the user menu also offers "follow the system"). Shift L toggles too. */
export const ThemeToggle = ({ className = iconButton }: { className?: string }) => {
  const { resolved, setPref } = useTheme();
  const ref = useRef<HTMLButtonElement>(null);
  const next = resolved === "dark" ? "light" : "dark";
  return (
    <button
      ref={ref}
      type="button"
      data-theme-toggle
      onClick={() => setPref(next, ref.current)}
      aria-pressed={resolved === "light"}
      aria-label={next === "light" ? "Switch to light mode" : "Switch to night mode"}
      title={next === "light" ? "Light mode" : "Night mode"}
      className={className}
    >
      <SunMoon />
    </button>
  );
};

const TopBar = ({ context, action, unread, onOpenPalette, onOpenNotifications, onOpenMenu }: TopBarProps) => (
  <header className="flex flex-wrap items-center gap-2.5 py-1">
    {onOpenMenu ? (
      <button type="button" onClick={onOpenMenu} aria-label="Open navigation" className={`${iconButton} lg:hidden`}>
        <Icon d="M4 7h16M4 12h16M4 17h16" size={18} />
      </button>
    ) : null}
    {/* Looks like the mockups' search pill; focusing or typing opens the palette with what was typed. */}
    <label className="flex h-[46px] min-w-0 flex-[1_1_120px] cursor-pointer items-center gap-2.5 rounded-full border border-line bg-chrome/85 pl-4 pr-2 text-text-3 transition-colors hover:border-line-button hover:bg-surface-2 lg:flex-[0_1_380px]">
      <Icon d={ICONS.search} size={17} />
      <input
        type="search"
        aria-label="Search leads, companies, deals"
        placeholder="Search leads, companies, deals"
        className="min-w-0 flex-1 cursor-pointer border-0 bg-transparent font-sans text-[14px] text-text outline-none placeholder:text-text-3"
        value=""
        onFocus={() => onOpenPalette()}
        onChange={(e) => onOpenPalette(e.target.value)}
      />
      <span className="kbd hidden h-6 sm:inline-flex">{isMac() ? "⌘K" : "Ctrl K"}</span>
    </label>
    <span className="hidden flex-1 lg:block" />
    {context ? (
      <span key={context} className="fade-up hidden px-1.5 text-[13px] text-text-2 xl:inline">
        {context}
      </span>
    ) : null}
    <ThemeToggle />
    <button type="button" onClick={onOpenNotifications} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} className={iconButton}>
      <Icon d="M6 16V11a6 6 0 0112 0v5l1.5 2h-15zM10 20.5a2 2 0 004 0" size={17} />
      {unread ? <span className="absolute right-[11px] top-[10px] h-2 w-2 rounded-full bg-peach" aria-hidden="true" /> : null}
    </button>
    {action ? (
      <Link to={action.to} className="btn-primary h-[46px] w-full px-5 sm:w-auto">
        <span>{action.label}</span>
        <span aria-hidden="true">→</span>
      </Link>
    ) : null}
  </header>
);

export default TopBar;
