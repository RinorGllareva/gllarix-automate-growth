import { useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { Icon } from "@/components/ui/primitives";
import { navForRole, navItemForPath, type PageId } from "@/lib/nav";

/** Phone order: what each person reaches for first away from the desk. */
const PHONE_ORDER: PageId[] = ["today", "meetings", "tasks", "inbound", "support", "docs", "team", "advisor"];
const TABS = 4;

/** Phones: a floating glass tab bar with the phone-ready pages (the sidebar opens as a drawer from the top bar). */
export const MobileTabBar = () => {
  const user = useUser();
  const { pathname } = useLocation();
  const [more, setMore] = useState(false);
  const pages = navForRole(user.role)
    .filter((n) => n.mobile)
    .sort((a, b) => PHONE_ORDER.indexOf(a.id) - PHONE_ORDER.indexOf(b.id));
  if (!pages.length) return null;
  const tabs = pages.length > TABS + 1 ? pages.slice(0, TABS) : pages;
  const rest = pages.length > TABS + 1 ? pages.slice(TABS) : [];
  const current = navItemForPath(pathname)?.id;
  const tab = (active: boolean) => `flex flex-1 flex-col items-center justify-center gap-0.5 rounded-[18px] text-[11px] transition-colors ${active ? "bg-glass-3 text-text" : "text-text-3"}`;
  return (
    <>
      {more ? (
        <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm lg:hidden" onClick={() => setMore(false)}>
          <nav aria-label="More pages" className="pop-surface pop-in absolute inset-x-3 bottom-[88px] flex flex-col rounded-xl border border-line-strong p-2" onClick={(e) => e.stopPropagation()}>
            {rest.map((n) => (
              <Link key={n.id} to={n.path} onClick={() => setMore(false)} className={`flex h-11 items-center gap-3 rounded-[14px] px-3 text-[14px] ${current === n.id ? "bg-glass-2 text-text" : "text-text-2"}`}>
                <Icon d={n.icon} size={18} />
                {n.label}
              </Link>
            ))}
          </nav>
        </div>
      ) : null}
      <nav aria-label="Phone navigation" className="pop-surface fixed inset-x-3 bottom-[max(12px,env(safe-area-inset-bottom))] z-40 flex h-[68px] gap-1 rounded-3xl border border-line-strong p-1.5 lg:hidden">
        {tabs.map((n) => (
          <Link key={n.id} to={n.path} aria-current={current === n.id ? "page" : undefined} className={tab(current === n.id)}>
            <Icon d={n.icon} size={20} />
            <span className="max-w-[72px] truncate">{n.id === "advisor" ? "AI" : n.label.split(" ")[0]}</span>
          </Link>
        ))}
        {rest.length ? (
          <button type="button" aria-expanded={more} onClick={() => setMore((x) => !x)} className={tab(rest.some((n) => n.id === current))}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <circle cx="5" cy="12" r="1.7" />
              <circle cx="12" cy="12" r="1.7" />
              <circle cx="19" cy="12" r="1.7" />
            </svg>
            More
          </button>
        ) : null}
      </nav>
    </>
  );
};
