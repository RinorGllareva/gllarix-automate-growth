import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Avatar, EmptyState, Icon, SkeletonRows, StatusChip } from "@/components/ui/primitives";
import { Ring } from "@/lib/motion";
import { OWNER_KEYS } from "@/config/ai";
import { data, type WeeklyReport } from "@/data";
import { isoWeekKey, shiftDateKey } from "@/services/time";
import { roleKpis, type RoleBlock } from "@/services/roleKpis";

const DIAG = {
  good: { hue: "mint", icon: "M5 12l5 5L20 7" },
  script: { hue: "amber", icon: "M12 8v5M12 16h.01" },
  rep: { hue: "coral", icon: "M12 8v5M12 16h.01" },
} as const;

/** Where a KPI's numbers come from: the records behind it (founders can open every page linked here). */
const drillFor = (label: string, personId: string | undefined): string | null => {
  const l = label.toLowerCase();
  if (l.includes("queue")) return "/call";
  if (l.includes("meeting") || l.includes("show rate") || l.includes("approved")) return "/meetings";
  if (l.includes("close rate") || l.includes("won")) return "/pipeline";
  if (l.includes("cash")) return "/payments";
  if (l.includes("setup") || l.includes("go-live") || l.includes("churn")) return "/clients";
  if (l.includes("month-end")) return "/finance";
  if (personId && (l.includes("dial") || l.includes("conversation") || l.includes("contact") || l.includes("crm") || l.includes("follow-up"))) return `/team/${personId}`;
  return null;
};

/** People › KPIs per role: every role's targets from the people plan, with what Atlas measures this week. Founders only. */
const RoleKpis = () => {
  const me = useUser();
  // 0 = this week, -1 = last week, and so on.
  const [week, setWeek] = useState(0);
  const [blocks, setBlocks] = useState<RoleBlock[] | null>(null);
  const [label, setLabel] = useState("");
  const [error, setError] = useState<string | null>(null);
  usePageChrome({ context: "People · KPIs per role" });

  useEffect(() => {
    let alive = true;
    const today = new Date().toISOString().slice(0, 10);
    const key = isoWeekKey(shiftDateKey(today, week * 7));
    (async () => {
      try {
        const [users, team, payments, clients, deals] = await Promise.all([data.listUsers(), data.teamToday(), data.listPayments(), data.listClients(), data.listDeals()]);
        const who = users.filter((u) => u.active && (u.role === "bdr" || u.role === "closer" || u.id === OWNER_KEYS.cofounder));
        const reps = await Promise.all(who.map((u) => data.report({ kind: "week", key, personId: u.id })));
        const reports: Record<string, WeeklyReport> = Object.fromEntries(who.map((u, i) => [u.id, reps[i]]));
        if (!alive) return;
        setLabel(reps[0]?.period.label ?? key);
        const wonAt = Object.fromEntries(deals.map((d) => [d.deal.id, d.deal.wonAt]));
        setBlocks(roleKpis({ users, reports, today: week === 0 ? team : [], payments, clients, wonAt, now: Date.now() }));
      } catch (e) {
        if (alive) setError((e as Error).message);
      }
    })();
    return () => {
      alive = false;
    };
  }, [week, me.id]);

  if (error) return <EmptyState title={error} />;
  if (!blocks) return <SkeletonRows rows={8} />;

  return (
    <div className="flex flex-col gap-[18px]">
      <section className="flex flex-wrap items-end gap-x-6 gap-y-3.5">
        <div className="flex-[1_1_480px]">
          <h1 className="page-title m-0">KPIs per role</h1>
          <p className="m-0 mt-2 max-w-[660px] text-[14px] text-text-3">
            What each role is measured on, from the people plan, and where it stands. Reviewed in the monthly 1:1. Bonuses never come from AI scores.
          </p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          <div role="group" aria-label="Week" className="seg items-center">
            <button type="button" aria-label="Previous week" onClick={() => (setBlocks(null), setWeek(week - 1))}>
              ←
            </button>
            <span className="min-w-[96px] px-2 text-center text-[13px]">{week === 0 ? "This week" : week === -1 ? "Last week" : `${-week} weeks ago`}</span>
            <button type="button" aria-label="Next week" disabled={week >= 0} className="disabled:opacity-40" onClick={() => (setBlocks(null), setWeek(week + 1))}>
              →
            </button>
            {week !== 0 ? (
              <button type="button" onClick={() => (setBlocks(null), setWeek(0))}>
                This week
              </button>
            ) : null}
          </div>
          <span className="text-[12px] text-text-3">{label}</span>
        </div>
      </section>

      <div className="grid gap-[18px] 2xl:grid-cols-2">
        {blocks.map((b, bi) => {
          const measured = b.lines.filter((l) => l.status !== null);
          const onTrack = measured.filter((l) => l.status === "on_track").length;
          const hue = onTrack === measured.length ? "lime" : onTrack >= measured.length / 2 ? "gold" : "peach";
          return (
            <section key={`${b.role}-${b.people[0]?.id ?? "open"}`} aria-label={`${b.role} KPIs`} className={`card flex min-w-0 flex-col gap-2.5 px-3.5 pb-2.5 pt-[18px] ${bi === 0 && blocks.length % 2 === 1 ? "xl:col-span-2" : ""}`}>
              <div className="flex flex-wrap items-center gap-3 px-1.5">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-3">
                  <h2 className="m-0 text-[18px]">{b.role}</h2>
                  {b.people.length ? (
                    <span className="flex flex-wrap items-center gap-2 text-[13px]">
                      {b.people.map((p) => (
                        <Link key={p.id} to={`/team/${p.id}`} className="flex items-center gap-2 transition-colors hover:text-lime" title={`Open ${p.name}'s scorecard`}>
                          <Avatar id={p.id} name={p.name} size={26} />
                          {p.name}
                        </Link>
                      ))}
                    </span>
                  ) : null}
                </div>
                {measured.length ? (
                  <span className="flex items-center gap-2.5">
                    <Ring pct={onTrack / measured.length} size={40} color={`var(--${hue})`} label={`${onTrack} of ${measured.length} on track`} />
                    <span className={`chip ${hue === "lime" ? "bg-lime/15 text-lime" : hue === "gold" ? "bg-gold/15 text-gold" : "bg-peach/20 text-peach-2"}`}>
                      {onTrack} of {measured.length} on track
                    </span>
                  </span>
                ) : null}
              </div>

              {!b.people.length ? (
                <div className="mx-1.5 rounded-[14px] bg-glass-2 px-3.5 py-2.5 text-[12.5px] text-text-2">
                  Nobody in this role yet · hire at {b.hireWhen}.{" "}
                  <Link to="/hiring" className="text-lime hover:underline">
                    Open Hiring
                  </Link>
                </div>
              ) : null}

              {b.diagnostic ? (
                <div className={`mx-1.5 flex items-start gap-2 rounded-[14px] border px-3.5 py-2.5 text-[12.5px] ${b.diagnostic.tone === "good" ? "border-mint/25 bg-mint/10" : b.diagnostic.tone === "script" ? "border-gold/25 bg-gold/10" : "border-peach/25 bg-peach/10"}`}>
                  <span className="mt-px shrink-0" style={{ color: `var(--${DIAG[b.diagnostic.tone].hue})` }}>
                    <Icon d={DIAG[b.diagnostic.tone].icon} size={15} />
                  </span>
                  <span className="text-text-2">{b.diagnostic.text}</span>
                </div>
              ) : null}

              <div className={`overflow-x-auto ${b.people.length ? "" : "opacity-70"}`}>
                <table className="glass-table w-full min-w-[560px] border-collapse text-[13px]">
                  <thead>
                    <tr>
                      <th>KPI</th>
                      <th className="!text-right">Target</th>
                      <th className="!text-right">Now</th>
                      <th className="!text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {b.lines.map((l, i) => {
                      const href = b.people.length ? drillFor(l.label, b.people[0]?.id) : null;
                      return (
                        <tr key={l.label} className="fade-up" style={{ animationDelay: `${0.25 + i * 0.035}s` }}>
                          <td>
                            <span className="flex min-w-0 flex-col">
                              {href ? (
                                <Link to={href} className="font-medium transition-colors hover:text-lime" title="Open the records behind this number">
                                  {l.label} <span aria-hidden="true" className="text-text-3">↗</span>
                                </Link>
                              ) : (
                                <span className="font-medium">{l.label}</span>
                              )}
                              <span className="truncate text-[11.5px] text-text-3" title={l.how}>
                                {l.how}
                              </span>
                            </span>
                          </td>
                          <td className="whitespace-nowrap text-right text-text-2">{l.target}</td>
                          <td className={`num whitespace-nowrap text-right font-semibold ${l.value === null ? "font-normal text-text-3" : ""}`}>{l.value ?? "—"}</td>
                          <td className="whitespace-nowrap text-right">{l.status ? <StatusChip status={l.status} /> : <span className="chip bg-glass-2 text-text-3">{l.value === null ? "Not measured" : "Tracked"}</span>}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          );
        })}
      </div>
    </div>
  );
};

export default RoleKpis;
