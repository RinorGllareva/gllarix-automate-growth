import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useAuth, useUser } from "@/auth/AuthContext";
import { data, ROLE_LABEL, type QueueView } from "@/data";
import { QUEUE_UPDATED } from "@/lib/events";
import { localHHMM, zoneAbbr } from "@/services/time";
import { APPS, appEntriesFor, appForPath, appsForRole, canAccess, homePathFor, NAV_ITEMS, type AppDef } from "@/lib/nav";
import { Icon, ICONS, ThemeSwitch } from "@/components/ui/primitives";
import { useTheme } from "@/lib/theme";
import { CalendarSettingsModal } from "@/components/CalendarSettings";
import { setPageJobsVisible, usePageJobsVisible } from "./PageJob";

const initials = (name: string) =>
  name
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

/** "ET 07:00–09:00 window open until 09:00" or "Next: CT 07:00–09:00 opens 08:00 VET". */
const windowText = (view: QueueView | null, tz: string) => {
  const next = view?.rows.find((r) => r.status === "open" && r.channel === "call" && r.windowStartAt && r.windowEndAt);
  if (!view) return "Loading queue…";
  if (!next) return view.done ? "All calls done for today" : "No calls due today";
  const start = new Date(next.windowStartAt!).getTime();
  const end = new Date(next.windowEndAt!).getTime();
  if (Date.now() >= start) return `${next.windowName} open until ${localHHMM(end, tz)} ${zoneAbbr(tz)}`;
  return `Next: ${next.windowName} opens ${localHHMM(start, tz)} ${zoneAbbr(tz)}`;
};

/** Lime queue widget (the mockups' .qw): done / capacity, a filling bar and the next calling window. */
const QueueCard = ({ capacity, tz }: { capacity: number; tz: string }) => {
  const [view, setView] = useState<QueueView | null>(null);
  useEffect(() => {
    const refresh = () => data.getQueue().then(setView).catch(() => undefined);
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener(QUEUE_UPDATED, refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(QUEUE_UPDATED, refresh);
    };
  }, []);
  const done = view?.done ?? 0;
  return (
    <div className="flex flex-col gap-2.5 rounded-xl border p-4 text-[12.5px]" style={{ background: "color-mix(in srgb, var(--accent) 8%, transparent)", borderColor: "color-mix(in srgb, var(--accent) 22%, transparent)" }}>
      <div className="flex items-baseline text-text-2">
        <span>Queue</span>
        <span className="num ml-auto text-[15px] font-semibold text-text">
          {done} <span className="font-medium text-label">/ {capacity}</span>
        </span>
      </div>
      <div className="track h-1.5" role="progressbar" aria-label="Queue progress" aria-valuemin={0} aria-valuemax={capacity} aria-valuenow={done}>
        <div className="h-full rounded-full transition-[width] duration-[1200ms] ease-ease" style={{ width: `${Math.max(2, Math.min(100, (done / capacity) * 100))}%`, background: "var(--accent)" }} />
      </div>
      <span className="leading-[1.45] text-text-2">{windowText(view, tz)}</span>
    </div>
  );
};

const COLLAPSE_KEY = "atlas-sidebar-collapsed";
const readCollapsed = () => {
  try {
    return window.localStorage.getItem(COLLAPSE_KEY) === "1";
  } catch {
    return false;
  }
};

/** Fixed tile fills (the mockups keep these in both themes). */
export const APP_FILL: Record<AppDef["hue"], string> = { lime: "#C9F26B", cream: "#E9E4DA", gold: "#F5D47A", peach: "#E8957A", lilac: "#C6B4F0", blue: "#9BBEF5" };

/** Small popover that springs in from its corner (the mockups' .apps / .pop). */
export const popClass = (open: boolean, origin = "origin-top") =>
  `${origin} transition-[transform,opacity] duration-300 ease-spring ${open ? "pointer-events-auto scale-100 opacity-100" : "pointer-events-none -translate-y-1.5 scale-[.94] opacity-0"}`;

const useDismiss = (open: boolean, setOpen: (v: boolean) => void) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open, setOpen]);
  return ref;
};

const menuItem =
  "flex h-10 items-center rounded-[12px] px-3 text-left text-[13px] text-text-2 transition-[background-color,color,transform] duration-150 hover:translate-x-[3px] hover:bg-glass-2 hover:text-text";

const UserMenu = ({ compact = false }: { compact?: boolean }) => {
  const user = useUser();
  const { signOut } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, setOpen);
  const theme = useTheme();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const jobsOn = usePageJobsVisible();

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        aria-label={compact ? `${user.name} · account menu` : undefined}
        title={compact ? user.name : undefined}
        className={`flex w-full items-center gap-3 rounded-[18px] bg-glass p-2.5 text-left transition-colors hover:bg-glass-2 ${compact ? "justify-center" : ""}`}
      >
        <span className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full text-[13px] font-semibold text-[#141311]" style={{ background: "#E9E4DA" }}>
          {initials(user.name)}
        </span>
        <span className={`min-w-0 flex-col leading-[1.3] ${compact ? "hidden" : "flex"}`}>
          <span className="truncate font-medium">{user.name}</span>
          <span className="text-[12px] text-text-3">{ROLE_LABEL[user.role]}</span>
        </span>
        {compact ? null : <Icon d="M8 9l4-4 4 4M8 15l4 4 4-4" size={14} className="ml-auto text-text-3" />}
      </button>
      {open ? (
        <div role="menu" className="pop-surface pop-in absolute bottom-[calc(100%+8px)] left-0 z-40 flex w-64 origin-bottom-left flex-col gap-0.5 rounded-xl border border-line-strong p-2">
          <div className="px-3 pb-2 pt-1.5">
            <div className="truncate text-[13px] font-medium">{user.email}</div>
            <div className="mt-0.5 text-[11.5px] text-text-3">Timezone · {user.timezone}</div>
          </div>
          <div className="flex flex-col gap-1.5 px-3 pb-2">
            <span className="text-[12px] text-text-3">Theme</span>
            <ThemeSwitch value={theme.pref} onChange={theme.setPref} />
          </div>
          {user.role !== "viewer" ? (
            <button
              type="button"
              role="menuitem"
              className={menuItem}
              onClick={() => {
                setOpen(false);
                setSettingsOpen(true);
              }}
            >
              Calendar and alerts
            </button>
          ) : null}
          <button type="button" role="menuitem" className={menuItem} onClick={() => setPageJobsVisible(!jobsOn)}>
            {jobsOn ? "Hide page tips" : "Show what each page is for"}
          </button>
          <button
            type="button"
            role="menuitem"
            className={menuItem}
            onClick={async () => {
              await signOut();
              navigate("/login", { replace: true });
            }}
          >
            Sign out
          </button>
        </div>
      ) : null}
      <CalendarSettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
};

/** Solid rounded tile with the app's icon in near-black. */
const AppTile = ({ app, size = 38, radius = 12 }: { app: AppDef; size?: number; radius?: number }) => (
  <span className="grid shrink-0 place-items-center text-[#141311]" style={{ width: size, height: size, borderRadius: radius, background: APP_FILL[app.hue] }} aria-hidden="true">
    <svg width={Math.round(size * 0.47)} height={Math.round(size * 0.47)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d={app.icon} />
    </svg>
  </span>
);

/** Switch between Sell, Work, Money, People, Growth and AI. Opens on the first page you can use in that app. */
const AppSwitcher = ({ current, apps, compact }: { current: AppDef; apps: AppDef[]; compact: boolean }) => {
  const user = useUser();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useDismiss(open, setOpen);
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`App: ${current.label}. Switch app`}
        title={compact ? `${current.label} · switch app` : undefined}
        onClick={() => setOpen((o) => !o)}
        data-ripple
        className={`flex w-full items-center gap-3 rounded-[18px] border border-line bg-glass-2 p-2.5 text-left transition-[background-color,transform] duration-150 hover:bg-glass-3 active:scale-[.98] ${compact ? "justify-center" : ""}`}
      >
        <AppTile app={current} />
        {compact ? null : (
          <>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="text-[14px] font-semibold leading-tight">{current.label}</span>
              <span className="truncate text-[11.5px] text-text-3">{current.blurb}</span>
            </span>
            <Icon d="M8 9l4-4 4 4M8 15l4 4 4-4" size={14} className="text-text-3" />
          </>
        )}
      </button>
      <div
        role="menu"
        aria-label="Apps"
        aria-hidden={!open}
        className={`pop-surface absolute left-0 top-[calc(100%+8px)] z-50 flex w-[244px] flex-col gap-0.5 rounded-xl border border-line-strong p-2 ${popClass(open)}`}
      >
        {apps.map((a) => {
          const first = appEntriesFor(a, user.role).find((e) => !e.soon && e.to);
          const on = a.id === current.id;
          return (
            <button
              key={a.id}
              type="button"
              role="menuitem"
              tabIndex={open ? 0 : -1}
              aria-current={on || undefined}
              onClick={() => {
                setOpen(false);
                if (first?.to) navigate(first.to);
              }}
              className={`flex items-center gap-3 rounded-[14px] p-2.5 text-left transition-[background-color,transform] duration-150 hover:translate-x-[3px] hover:bg-glass-2 ${on ? "bg-glass-2" : ""}`}
            >
              <AppTile app={a} size={32} radius={10} />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="text-[13.5px] font-semibold">{a.label}</span>
                <span className="text-[11.5px] leading-[1.35] text-text-3">{a.blurb}</span>
              </span>
              {on ? <Icon d="M5 12.5l4.5 4.5L19 7.5" size={14} className="text-lime" /> : null}
            </button>
          );
        })}
      </div>
    </div>
  );
};

/** Open inbound requests (the peach badge on Inbound). Quietly absent where the data source doesn't have it. */
const useInboundOpen = (enabled: boolean) => {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    const refresh = () => {
      try {
        data
          .inboundHome()
          .then((h) => {
            if (live) setN(h.kpis.open);
          })
          .catch(() => undefined);
      } catch {
        /* not wired in this data source */
      }
    };
    refresh();
    const t = window.setInterval(refresh, 60_000);
    return () => {
      live = false;
      window.clearInterval(t);
    };
  }, [enabled]);
  return n;
};

const Sidebar = ({ mobileOpen = false, onNavigate }: { mobileOpen?: boolean; onNavigate?: () => void }) => {
  const user = useUser();
  const { pathname } = useLocation();
  const apps = appsForRole(user.role);
  // Pages outside every app (Admin, a lead's sub-page…) keep the last app you were in.
  const lastApp = useRef<AppDef>(apps[0] ?? APPS[0]);
  const fromPath = appForPath(pathname);
  if (fromPath && apps.some((a) => a.id === fromPath.id)) lastApp.current = fromPath;
  const app = lastApp.current;
  const entries = appEntriesFor(app, user.role);
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const compact = collapsed && !mobileOpen;
  const inboundOpen = useInboundOpen(app.id === "sell" && canAccess(user.role, "inbound"));
  const toggle = () =>
    setCollapsed((c) => {
      try {
        window.localStorage.setItem(COLLAPSE_KEY, c ? "0" : "1");
      } catch {
        /* private window: the choice just isn't remembered */
      }
      return !c;
    });

  // The app's accent drives the active item, focus rings and highlights everywhere.
  useEffect(() => {
    document.documentElement.style.setProperty("--app", `var(--${app.hue})`);
  }, [app.hue]);

  // Longest matching entry is the active one (/tasks/planner beats /tasks).
  const activeTo = entries
    .filter((e) => e.to && (pathname === e.to || pathname.startsWith(`${e.to}/`)))
    .sort((a, b) => b.to!.length - a.to!.length)[0]?.to;

  // Sliding highlight behind the active page (springs from item to item; jumps when the app changes).
  const navRef = useRef<HTMLElement>(null);
  const [ind, setInd] = useState<{ top: number; height: number; instant: boolean } | null>(null);
  const lastKey = useRef("");
  useLayoutEffect(() => {
    const el = navRef.current?.querySelector<HTMLElement>('[aria-current="page"]');
    const key = `${app.id}:${compact}`;
    const instant = lastKey.current !== key;
    lastKey.current = key;
    setInd(el ? { top: el.offsetTop, height: el.offsetHeight, instant } : null);
  }, [activeTo, app.id, compact]);

  return (
    <aside
      data-collapsed={compact || undefined}
      aria-label="Atlas navigation"
      className={`fixed bottom-3 left-3 top-3 z-[60] flex shrink-0 flex-col gap-3.5 rounded-3xl border border-line px-3.5 pb-3.5 pt-[18px] transition-[transform,width] duration-[350ms] ease-ease lg:sticky lg:bottom-auto lg:left-auto lg:top-4 lg:z-30 lg:h-[calc(100vh-32px)] lg:translate-x-0 ${
        compact ? "w-[84px]" : "w-[272px]"
      } ${mobileOpen ? "translate-x-0" : "-translate-x-[120%]"}`}
      style={{ background: "var(--sidebar-gradient)" }}
    >
      <div className={`flex items-center ${compact ? "flex-col gap-3" : "justify-between gap-2 px-1.5"}`}>
        <Link to={homePathFor(user.role)} onClick={onNavigate} className="group flex items-center gap-3 text-text" aria-label="Atlas home">
          <span
            className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-[12px] text-[#141311] transition-transform duration-500 ease-spring group-hover:-rotate-12 group-hover:scale-105"
            style={{ background: "#C9F26B" }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 2.5l8.2 4.75v9.5L12 21.5l-8.2-4.75v-9.5zM8.5 15.5L12 8l3.5 7.5" />
            </svg>
          </span>
          {compact ? null : (
            <span className="flex flex-col">
              <span className="font-display text-[17px] font-semibold leading-[1.1] tracking-[0.12em]">ATLAS</span>
              <span className="text-[11px] text-text-3">by Gllarix</span>
            </span>
          )}
        </Link>
        <button
          type="button"
          onClick={toggle}
          aria-label={compact ? "Expand sidebar" : "Collapse sidebar"}
          aria-expanded={!compact}
          title={compact ? "Expand sidebar" : "Collapse sidebar"}
          className="hidden h-8 w-8 place-items-center rounded-full text-text-3 transition-colors hover:bg-glass-2 hover:text-text lg:grid"
        >
          <Icon d={compact ? ICONS.chevronRight : ICONS.chevronLeft} size={16} />
        </button>
      </div>

      {apps.length > 1 ? <AppSwitcher current={app} apps={apps} compact={compact} /> : null}

      <nav ref={navRef} aria-label={`${app.label} pages`} className="relative flex min-h-0 flex-col gap-0.5 overflow-y-auto overflow-x-hidden">
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 rounded-[14px]"
          style={{
            top: ind?.top ?? 0,
            height: ind?.height ?? 0,
            opacity: ind ? 1 : 0,
            background: "var(--glass-3)",
            boxShadow: "inset 0 0 0 1px var(--line)",
            transition: ind?.instant ? "none" : "top .42s var(--spring), height .3s var(--ease), opacity .2s",
          }}
        />
        {entries.map((e) => {
          if (e.soon)
            return (
              <span
                key={e.label}
                title={`${e.label} · coming soon`}
                aria-disabled="true"
                className={`relative flex shrink-0 cursor-default items-center gap-3 rounded-[14px] py-2.5 text-[14px] text-text-3/70 ${compact ? "justify-center px-0" : "px-3"}`}
              >
                <Icon d={e.icon} size={18} className="opacity-60" />
                {compact ? null : (
                  <>
                    <span className="truncate">{e.label}</span>
                    <span className="ml-auto rounded-full bg-glass-2 px-2 py-0.5 text-[10.5px] font-medium text-text-3">Soon</span>
                  </>
                )}
              </span>
            );
          const active = e.to === activeTo;
          const badge = e.to === "/inbound" && inboundOpen ? inboundOpen : 0;
          return (
            <Link
              key={e.label}
              to={e.to!}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              aria-label={compact ? e.label : undefined}
              title={compact ? `${e.label}${e.key ? ` · G ${e.key}` : ""}` : undefined}
              className={`group relative flex shrink-0 items-center gap-3 rounded-[14px] py-2.5 text-[14px] transition-[color,transform] duration-200 hover:translate-x-[3px] ${compact ? "justify-center px-0" : "px-3"} ${
                active ? "font-medium text-text" : "text-text-2 hover:text-text"
              }`}
            >
              <span className="transition-transform duration-300 ease-spring group-hover:scale-110">
                <Icon d={e.icon} size={18} />
              </span>
              {compact ? (
                badge ? (
                  <span className="absolute right-3 top-2 h-2 w-2 rounded-full bg-peach" aria-hidden="true" />
                ) : null
              ) : (
                <>
                  <span className="flex-1 truncate">{e.label}</span>
                  {badge ? (
                    <span className="badge" aria-label={`${badge} waiting`}>
                      {badge}
                    </span>
                  ) : e.key ? (
                    <span className="ml-auto hidden items-center gap-0.5 group-hover:flex">
                      <kbd className="kbd">G</kbd>
                      <kbd className="kbd">{e.key}</kbd>
                    </span>
                  ) : null}
                </>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="mt-auto flex flex-col gap-2.5 pt-2">
        {user.dailyCapacity && !compact && app.id === "sell" ? <QueueCard capacity={user.dailyCapacity} tz={user.timezone} /> : null}
        {canAccess(user.role, "admin") ? (
          <Link
            to="/admin"
            onClick={onNavigate}
            aria-label={compact ? "Settings" : undefined}
            title={compact ? "Settings · G A" : undefined}
            className={`flex items-center gap-3 rounded-[14px] py-2.5 text-[14px] transition-[background-color,color,transform] duration-200 hover:translate-x-1 hover:bg-glass ${compact ? "justify-center" : "px-3"} ${
              pathname.startsWith("/admin") ? "bg-glass-2 text-text" : "text-text-2 hover:text-text"
            }`}
          >
            <Icon d={NAV_ITEMS.find((n) => n.id === "admin")!.icon} size={18} />
            {compact ? null : "Settings"}
          </Link>
        ) : null}
        <UserMenu compact={compact} />
      </div>
    </aside>
  );
};

export default Sidebar;
