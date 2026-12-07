import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Avatar, EmptyState, Icon, SkeletonRows } from "@/components/ui/primitives";
import { data, type User } from "@/data";
import { Ring } from "@/lib/motion";
import { performanceReview, type Review } from "@/services/performanceReview";
import { isoWeekKey, localDateKey, shiftWeek } from "@/services/time";

const TONE = {
  good: { label: "On target", color: "var(--lime)", chip: "bg-lime/15 text-lime" },
  watch: { label: "One thing to fix", color: "var(--gold)", chip: "bg-gold/[0.18] text-gold" },
  act: { label: "Talk this week", color: "var(--peach)", chip: "bg-peach/20 text-peach-2" },
} as const;
const fmt = (v: number | null, unit: string) => (v === null ? "—" : unit === "pct" ? `${Math.round(v * 100)}%` : unit === "rate" ? v.toFixed(1) : String(Math.round(v)));
const tint = (color: string) => ({
  background: `linear-gradient(160deg,color-mix(in srgb,${color} 14%,transparent),color-mix(in srgb,${color} 3%,transparent))`,
  borderColor: `color-mix(in srgb,${color} 30%,transparent)`,
});

/**
 * AI › Performance tracker: each seller's week read the way a founder would before the Saturday 1:1. Founders see
 * everyone; a BDR sees their own. It never decides pay: bonuses come only from approved meetings.
 */
const Tracker = () => {
  const me = useUser();
  const [rows, setRows] = useState<{ user: Pick<User, "id" | "name">; review: Review }[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  usePageChrome({ context: me.role === "admin" ? "AI · the team's week" : "AI · your week" });

  useEffect(() => {
    (async () => {
      try {
        const week = isoWeekKey(localDateKey(Date.now(), me.timezone));
        const last = shiftWeek(week, -1);
        const people = me.role === "admin" ? (await data.listUsers()).filter((u) => u.active && (u.role === "bdr" || u.role === "closer")) : [me];
        const out = await Promise.all(
          people.map(async (u) => {
            const [now, before] = await Promise.all([data.report({ kind: "week", key: week, personId: u.id }), data.report({ kind: "week", key: last, personId: u.id }).catch(() => null)]);
            return { user: { id: u.id, name: u.name }, review: performanceReview(u.name, now, before) };
          }),
        );
        setRows(out);
      } catch (e) {
        setError((e as Error).message);
      }
    })();
  }, [me]);

  if (error) return <EmptyState title={error} />;
  if (!rows) return <SkeletonRows rows={6} />;

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0 flex-[1_1_480px]">
          <h1 className="page-title m-0">Performance tracker</h1>
          <p className="mb-0 mt-2 max-w-[660px] text-[14px] text-text-3">
            This week against the targets and last week, with one focus for next week. Written from the numbers by rules in demo mode; with AI connected, the co-founder writes it from the same numbers. It never sets
            pay.
          </p>
        </div>
      </header>
      {!rows.length ? <EmptyState title="No sellers yet. Add a BDR in Settings › Users." /> : null}
      {rows.map(({ user, review: r }) => {
        const tone = TONE[r.tone];
        const total = r.wins.length + r.gaps.length;
        return (
          <article key={user.id} aria-label={`${user.name}'s week`} className="flex flex-col gap-[18px]">
            <div className="card hov flex flex-wrap items-center gap-4 p-[22px]" style={tint(tone.color)}>
              <Avatar id={user.id} name={user.name} size={52} />
              <div className="min-w-0 flex-[1_1_300px]">
                <h2 className="m-0 text-[24px] leading-tight">{r.headline}</h2>
                <span className={`chip mt-2 ${tone.chip}`}>{tone.label}</span>
              </div>
              {total ? (
                <Ring pct={r.wins.length / total} size={64} color={tone.color} label={`${r.wins.length} of ${total} numbers went well`}>
                  <text x="50" y="57" textAnchor="middle" fontSize="22" fontWeight="600" fill="var(--text)">
                    {r.wins.length}/{total}
                  </text>
                </Ring>
              ) : null}
              {me.role === "admin" ? (
                <Link to={`/team/${user.id}`} className="btn-outline">
                  Scorecard
                </Link>
              ) : null}
            </div>

            <div className="flex flex-wrap items-start gap-[18px]">
              <section aria-label="Focus for next week" className="card flex min-w-0 flex-[1_1_360px] flex-col gap-3.5 p-[22px]">
                <h3 className="m-0 text-[16px]">Focus for next week</h3>
                <p className="m-0 font-display text-[20px] font-medium leading-[1.45] tracking-[-0.02em]">{r.focus}</p>
                <div>
                  <span className="mb-2 block text-[12.5px] text-lime">Went well</span>
                  {r.wins.length ? (
                    r.wins.map((w, i) => (
                      <span key={w} className="fade-up flex items-start gap-2.5 py-1 text-[13px]" style={{ animationDelay: `${400 + i * 60}ms` }}>
                        <Icon d="M5 12l5 5L20 7" size={15} className="mt-0.5 shrink-0 text-lime" />
                        {w}
                      </span>
                    ))
                  ) : (
                    <span className="text-[13px] text-text-3">Nothing on target yet this week.</span>
                  )}
                </div>
                <div>
                  <span className="mb-2 block text-[12.5px] text-peach-2">Below target</span>
                  {r.gaps.length ? (
                    r.gaps.map((g, i) => (
                      <span key={g} className="fade-up flex items-start gap-2.5 py-1 text-[13px]" style={{ animationDelay: `${500 + i * 60}ms` }}>
                        <Icon d="M12 8v5M12 16h.01M12 21a9 9 0 100-18 9 9 0 000 18z" size={15} className="mt-0.5 shrink-0 text-peach-2" />
                        {g}
                      </span>
                    ))
                  ) : (
                    <span className="text-[13px] text-text-3">Nothing below target.</span>
                  )}
                </div>
              </section>

              <section aria-label="This week against last week" className="card min-w-0 flex-[1_1_360px] px-3.5 pb-2.5 pt-[18px]">
                <h3 className="m-0 px-1.5 pb-2 text-[16px]">This week against last week</h3>
                <div className="overflow-x-auto">
                  <table className="glass-table w-full min-w-[420px] border-collapse text-[13.5px]">
                    <caption className="sr-only">This week against last week</caption>
                    <thead>
                      <tr>
                        <th>Number</th>
                        <th className="!text-right">Last week</th>
                        <th className="!text-right">This week</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.trend.map((t, i) => (
                        <tr key={t.key} className="fade-up" style={{ animationDelay: `${250 + i * 35}ms` }}>
                          <td>{t.label}</td>
                          <td className="num whitespace-nowrap text-right text-text-3">{fmt(t.before, t.unit)}</td>
                          <td className="num whitespace-nowrap text-right">
                            <b className="font-semibold">{fmt(t.now, t.unit)}</b>
                            {t.better === true ? <span className="text-lime"> ↑</span> : t.better === false ? <span className="text-peach-2"> ↓</span> : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </article>
        );
      })}
    </div>
  );
};

export default Tracker;
