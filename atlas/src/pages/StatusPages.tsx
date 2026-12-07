import type { ReactNode } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "@/auth/AuthContext";
import { EmptyState } from "@/components/ui/primitives";
import { homePathFor, navItemForPath } from "@/lib/nav";

/** The tinted glass panel the status pages sit in (the mockups' .hero). */
const StatusPanel = ({ code, tone, children }: { code: string; tone: string; children: ReactNode }) => (
  <section
    className="hero-card flex flex-wrap items-end gap-x-12 gap-y-5 px-7 py-[26px]"
    style={{ background: `linear-gradient(150deg,color-mix(in srgb,${tone} 12%,transparent),var(--glass))` }}
  >
    <span aria-hidden="true" className="font-display text-[clamp(64px,8vw,96px)] font-medium leading-[0.9] tracking-[-0.045em]" style={{ color: tone }}>
      {code}
    </span>
    <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-3">{children}</div>
  </section>
);

/** A page whose module ships in a later milestone. */
export const ComingSoon = () => {
  const { pathname } = useLocation();
  const item = navItemForPath(pathname);
  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0 flex-[1_1_480px]">
          <h1 className="page-title m-0">{item?.label ?? "Atlas"}</h1>
        </div>
      </header>
      <EmptyState
        title={`This part of Atlas is built in milestone ${item?.milestone ?? "—"}. The navigation, permissions and shortcuts already work.`}
      />
    </div>
  );
};

/** 403 with a plain message, never a blank page. */
export const Forbidden = () => {
  const { user } = useAuth();
  return (
    <div className="flex flex-col gap-[18px]">
      <StatusPanel code="403" tone="var(--peach)">
        <span className="chip self-start bg-peach/20 text-peach-2">403 · No access</span>
        <h1 className="page-title m-0">You don't have access to this page.</h1>
        <p className="m-0 max-w-[660px] text-[14px] leading-relaxed text-text-3">
          Your role doesn't include it. If you need it for your work, ask an admin to change your role.
        </p>
        {user ? (
          <Link to={homePathFor(user.role)} className="btn-outline self-start">
            Back to my pages →
          </Link>
        ) : null}
      </StatusPanel>
    </div>
  );
};

export const NotFound = () => (
  <div className="flex min-h-[60vh] flex-col justify-center gap-[18px]">
    <StatusPanel code="404" tone="var(--lime)">
      <span className="chip self-start bg-lime/15 text-lime">404</span>
      <h1 className="page-title m-0">This page doesn't exist.</h1>
      <Link to="/" className="btn-outline self-start">
        Go to Atlas →
      </Link>
    </StatusPanel>
  </div>
);
