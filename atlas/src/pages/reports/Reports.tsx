import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Avatar, EmptyState, SkeletonRows, StatusChip } from "@/components/ui/primitives";
import { USD_PER_EUR } from "@/config/targets";
import { data, type DailyBdrReport, type KpiRow, type User, type WeeklyReport } from "@/data";
import { downloadText } from "@/lib/format";
import { canAccess } from "@/lib/nav";
import { rangeKey } from "@/services/reports";
import { isoWeekKey, localDateKey, shiftDateKey, shiftWeek } from "@/services/time";
import { maybeCount, rv } from "@/lib/motion";

/** Funnel bar colours, top to bottom (mockup: cream, blue, lilac, peach, lime, gold). */
const FUNNEL_TONES = ["bg-cream", "bg-blue", "bg-lilac", "bg-peach", "bg-lime", "bg-gold"];
const pct = (v: number | null) => (v === null ? "—" : `${Math.round(v * 100)}%`);
const fmtKpi = (k: KpiRow) => (k.value === null ? "—" : k.unit === "pct" ? pct(k.value) : k.unit === "rate" ? k.value.toFixed(1) : String(Math.round(k.value * 10) / 10));
const MONTH_LABEL = (key: string) => new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: "UTC" }).format(new Date(`${key}-01T00:00:00Z`));

const shiftMonth = (key: string, n: number) => {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

const MRR_CHIP = {
  ahead: { label: "Ahead", cls: "bg-lime/15 text-lime" },
  on_plan: { label: "On plan", cls: "bg-blue/20 text-blue" },
  behind: { label: "Behind", cls: "bg-peach/20 text-peach-2" },
} as const;

const MrrChart = ({ report }: { report: WeeklyReport }) => {
  const W = 800;
  const H = 250;
  const max = Math.max(12000, ...report.mrr.map((p) => Math.max(p.planEur, p.actualEur ?? 0)));
  const x = (i: number) => 40 + (i * (W - 60)) / (report.mrr.length - 1);
  const y = (v: number) => H - 30 - (v / max) * (H - 50);
  const plan = report.mrr.map((p, i) => `${x(i)},${y(p.planEur)}`).join(" ");
  const actual = report.mrr.filter((p) => p.actualEur !== null);
  const last = actual[actual.length - 1];
  const lastIdx = report.mrr.indexOf(last);
  const june = report.mrr[report.mrr.length - 1];
  const line = actual.map((p, i) => `${x(i)},${y(p.actualEur!)}`).join(" ");
  return (
    <section aria-label="MRR against the €10k plan" className="card flex min-w-0 flex-[1.5_1_520px] flex-col gap-3 p-[22px]">
      <div className="flex items-center gap-2.5">
        <h2 className="m-0 text-[15px] font-medium">MRR · €10k plan</h2>
        <span className={`chip ml-auto ${MRR_CHIP[report.mrrStatus].cls}`}>{MRR_CHIP[report.mrrStatus].label}</span>
      </div>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="num font-display text-[46px] font-medium leading-none tracking-[-0.03em]">{maybeCount(`€${(last?.actualEur ?? 0).toLocaleString("en-US")}`)}</span>
        <span className="text-[13px] text-text-3">
          actual · plan this month <span className="num text-text">€{(last?.planEur ?? 0).toLocaleString("en-US")}</span> · plan in June{" "}
          <span className="num text-text">€{june.planEur.toLocaleString("en-US")}</span>
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Actual MRR €${last?.actualEur ?? 0} against plan`}>
        <defs>
          <linearGradient id="mrr-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--peach)" stopOpacity="0.35" />
            <stop offset="1" stopColor="var(--peach)" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0, 5000, 10000].map((v) => (
          <g key={v}>
            <line x1={40} x2={W - 20} y1={y(v)} y2={y(v)} stroke="var(--line-soft)" />
            <text x={0} y={y(v) + 4} fontSize="11" fill="var(--text-3)">
              {v ? `€${v / 1000}k` : "0"}
            </text>
          </g>
        ))}
        <line x1={40} x2={W - 20} y1={y(10000)} y2={y(10000)} stroke="var(--lime)" strokeWidth="1.5" strokeDasharray="2 5" />
        <polyline points={plan} fill="none" stroke="var(--cream)" strokeWidth="2" strokeDasharray="6 6" opacity="0.7" />
        {actual.length > 1 ? (
          <g className="fade-up">
            <polygon points={`${x(0)},${y(0)} ${line} ${x(actual.length - 1)},${y(0)}`} fill="url(#mrr-fill)" />
            <polyline points={line} fill="none" stroke="var(--peach)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        ) : null}
        {last ? <circle className="pop-in" style={{ transformOrigin: `${x(lastIdx)}px ${y(last.actualEur!)}px` }} cx={x(lastIdx)} cy={y(last.actualEur!)} r="6" fill="var(--peach)" stroke="var(--bg)" strokeWidth="3" /> : null}
        {report.mrr.map((p, i) => (
          <text key={p.month} x={x(i)} y={H - 6} fontSize="11" textAnchor="middle" fill="var(--text-3)">
            {MONTH_LABEL(p.month)}
          </text>
        ))}
      </svg>
      <span className="text-[11.5px] leading-[1.5] text-text-3">
        MRR = monthly fees of won deals. USD converted at the planning rate {USD_PER_EUR} USD per EUR. Churned clients drop out from the day they churn.
      </span>
    </section>
  );
};

const DailyReportCard = ({ report }: { report: DailyBdrReport | null }) => (
  <section
    aria-label="Daily BDR report"
    className="card flex flex-wrap items-center gap-x-7 gap-y-[18px] border-blue/30 p-[22px]"
    style={{ background: "linear-gradient(160deg,color-mix(in srgb,var(--blue) 13%,transparent),color-mix(in srgb,var(--blue) 3%,transparent))" }}
  >
    <div className="flex min-w-0 flex-[1_1_280px] items-center gap-3">
      {report ? <Avatar id={report.userId} name={report.userName} size={40} /> : null}
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2 className="m-0 text-[15px] font-medium">Daily BDR report{report ? ` · ${report.userName} · ${report.date}` : ""}</h2>
        <span className="text-[12px] text-text-2">{report ? "Built at the end of each shift; admins get a notification." : "No BDR with a daily queue yet."}</span>
      </div>
    </div>
    {report ? (
      <>
        <div className="flex flex-wrap gap-2">
          {[
            { v: String(report.dials), l: "Dials" },
            { v: String(report.conversations), l: "Conversations" },
            { v: String(report.booked), l: "Booked" },
            { v: `${report.queueDone}/${report.queueTotal}`, l: "Queue" },
          ].map((t, i) => (
            <div key={t.l} className="rv min-w-[84px] rounded-[14px] bg-inset/50 px-3.5 py-3" style={rv(i)}>
              <div className="num text-[22px] font-semibold leading-tight">{maybeCount(t.v)}</div>
              <div className="text-[11.5px] text-text-2">{t.l}</div>
            </div>
          ))}
        </div>
        <div className="flex flex-[1_1_100%] flex-wrap gap-1.5 text-[12px]">
          {report.outcomes.length ? (
            report.outcomes.map((o, i) => (
              <span key={o.label} className={`pop-in rounded-full px-2.5 py-[5px] ${/meeting/i.test(o.label) ? "bg-lime/20 text-lime" : "bg-glass-2"}`} style={{ animationDelay: `${i * 50}ms` }}>
                {o.label} {o.count}
              </span>
            ))
          ) : (
            <span className="text-text-2">No calls logged yet today.</span>
          )}
        </div>
        {report.rejections.length ? (
          <div className="flex flex-[1_1_100%] flex-col gap-1 border-t border-line-soft pt-2.5">
            <span className="text-[12.5px] font-medium text-peach-2">Meetings rejected today</span>
            {report.rejections.map((r) => (
              <span key={r.company} className="text-[13px]">
                {r.company} · <span className="text-text-2">{r.reason}</span>
              </span>
            ))}
          </div>
        ) : null}
      </>
    ) : null}
  </section>
);

const Reports = () => {
  const user = useUser();
  const isAdmin = user.role === "admin";
  const [params, setParams] = useSearchParams();
  const kind: "week" | "month" | "range" = params.get("range") ? "range" : params.get("month") ? "month" : "week";
  const todayKey = localDateKey(Date.now(), user.timezone);
  const key = params.get(kind) ?? (kind === "week" ? isoWeekKey(todayKey) : todayKey.slice(0, 7));
  const [rangeFrom, rangeTo] = kind === "range" ? key.split("..") : [shiftDateKey(todayKey, -29), todayKey];
  const person = isAdmin ? (params.get("person") ?? "team") : undefined;
  const [report, setReport] = useState<WeeklyReport | null>(null);
  const [daily, setDaily] = useState<DailyBdrReport | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    setError(null);
    Promise.all([data.report({ kind, key, personId: person }), user.role === "viewer" ? Promise.resolve(null) : data.dailyReport(person && person !== "team" ? person : undefined)])
      .then(([r, d]) => {
        setReport(r);
        setDaily(d);
      })
      .catch((e: Error) => setError(e.message));
  }, [kind, key, person, user.role]);
  useEffect(load, [load]);
  useEffect(() => {
    data.listUsers().then(setUsers);
  }, []);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    Object.entries(patch).forEach(([k, v]) => (v === null ? next.delete(k) : next.set(k, v)));
    setParams(next);
  };

  usePageChrome({ context: report?.period.label ?? "Reports" });

  if (error) return <EmptyState title={error} action={<button className="btn-outline" type="button" onClick={load}>Retry</button>} />;
  if (!report) return <SkeletonRows rows={8} />;

  const top = report.funnel[0]?.count || 1;
  const exportCsv = () => {
    const rows = [
      ["section", "item", "value", "target_or_rate", "status"],
      ...report.funnel.map((f) => ["funnel", f.label, String(f.count), f.rate === null ? "" : pct(f.rate), ""]),
      ...report.kpis.map((k) => ["kpi", k.label, fmtKpi(k), k.target, k.status ?? ""]),
      ...report.mrr.map((m) => ["mrr_eur", m.month, m.actualEur === null ? "" : String(m.actualEur), String(m.planEur), ""]),
      ...report.gates.map((g) => ["gate", g.label, g.value, `${Math.round(g.progress * 100)}%`, g.met ? "met" : ""]),
    ];
    downloadText(`atlas-report-${report.period.key}.csv`, rows.map((r) => r.map((c) => (/[",]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(",")).join("\n"));
  };
  const people = users.filter((u) => u.dailyCapacity && u.active);
  // Every number opens the records behind it, on pages this role can open.
  const drill = (k: string): string | null => {
    const target =
      k === "booked" || k === "held" || k === "meetings_booked" || k === "show_rate" || k === "approved_per_booked"
        ? "meetings"
        : k === "won" || k === "close_rate_held"
          ? "pipeline"
          : k === "dials" || k === "connects" || k === "conversations" || k === "dials_per_day" || k === "conversations_per_day" || k === "crm_same_day" || k === "followup_24h"
            ? "team"
            : null;
    if (!target || !canAccess(user.role, target)) return null;
    if (target === "team") return report.personId !== "team" ? `/team/${report.personId}` : "/team";
    return `/${target}`;
  };
  const minutesAgo = Math.max(0, Math.round((Date.now() - new Date(report.computedAt).getTime()) / 60_000));

  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-end gap-x-4 gap-y-3 px-1 pt-1.5">
        <div className="flex flex-col gap-2">
          <h1 className="page-title m-0">Reports</h1>
          <span className="text-[12.5px] text-text-3">Updated {minutesAgo ? `${minutesAgo} min ago` : "just now"}</span>
        </div>
        <span className="flex-1" />
        <div className="flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="Period" className="seg">
            {(["week", "month", "range"] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="radio"
                aria-checked={kind === k}
                onClick={() => set({ week: null, month: k === "month" ? todayKey.slice(0, 7) : null, range: k === "range" ? rangeKey(shiftDateKey(todayKey, -29), todayKey) : null })}
                className={`!px-4 !text-[12.5px] uppercase tracking-[0.04em] ${kind === k ? "on" : ""}`}
              >
                {k}
              </button>
            ))}
          </div>
          {kind === "range" ? (
            <>
              <input type="date" className="input h-[42px] w-auto rounded-full px-4" aria-label="From" value={rangeFrom} max={rangeTo} onChange={(e) => e.target.value && set({ range: rangeKey(e.target.value, rangeTo) })} />
              <input type="date" className="input h-[42px] w-auto rounded-full px-4" aria-label="To" value={rangeTo} min={rangeFrom} onChange={(e) => e.target.value && set({ range: rangeKey(rangeFrom, e.target.value) })} />
            </>
          ) : (
            <div className="flex h-[42px] items-center gap-1 rounded-full border border-line bg-glass-2 px-1">
              <button type="button" className="grid h-[34px] w-[34px] place-items-center rounded-full text-text transition hover:bg-glass-3 active:scale-90" aria-label="Previous period" onClick={() => set({ [kind]: kind === "week" ? shiftWeek(key, -1) : shiftMonth(key, -1) })}>
                ←
              </button>
              <span key={report.period.label} className="fade-up min-w-40 px-1.5 text-center text-[13px]">{report.period.label}</span>
              <button type="button" className="grid h-[34px] w-[34px] place-items-center rounded-full text-text transition hover:bg-glass-3 active:scale-90" aria-label="Next period" onClick={() => set({ [kind]: kind === "week" ? shiftWeek(key, 1) : shiftMonth(key, 1) })}>
                →
              </button>
            </div>
          )}
          {isAdmin ? (
            <select aria-label="Person" className="input h-[42px] w-44 cursor-pointer rounded-full bg-glass-2 px-4 text-[13px] font-medium" value={person} onChange={(e) => set({ person: e.target.value === "team" ? null : e.target.value })}>
              <option value="team">Whole team</option>
              {people.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          ) : null}
          <button type="button" className="btn-light h-[42px]" onClick={exportCsv}>
            Export ↓
          </button>
        </div>
      </div>

<div className="flex flex-wrap items-stretch gap-[18px]">
        <section aria-label="Funnel" className="card flex min-w-0 flex-[1_1_380px] flex-col gap-[13px] p-[22px]">
          <h2 className="m-0 text-[15px] font-medium">
            Funnel · {report.personId === "team" ? "team" : (users.find((u) => u.id === report.personId)?.name ?? "you")}
          </h2>
          {report.funnel.map((f, i) => (
            <div key={f.key} className="rv flex flex-col gap-1.5" style={rv(i)}>
              <div className="flex items-baseline gap-2 text-[13.5px]">
                {drill(f.key) ? (
                  <Link to={drill(f.key)!} className="transition-colors hover:text-lime" title="Open the records behind this number">
                    {f.label}
                  </Link>
                ) : (
                  <span>{f.label}</span>
                )}
                <span className="num ml-auto text-[16px] font-semibold">{maybeCount(f.count)}</span>
                <span className="num w-[46px] text-right text-[12.5px] text-text-3">{f.rate !== null ? pct(f.rate) : ""}</span>
              </div>
              <div className="h-3 rounded-full bg-glass-2">
                <div className={`fill ${FUNNEL_TONES[i]}`} style={{ width: `${Math.max(f.count ? 2 : 0, (f.count / top) * 100)}%`, minWidth: f.count ? 8 : 0, animationDelay: `${i * 80}ms` }} />
              </div>
            </div>
          ))}
          <p className="m-0 mt-auto text-[11.5px] leading-[1.5] text-text-3">Connects = calls answered by a person. Rates are from the previous step.</p>
        </section>
        <MrrChart report={report} />
      </div>

<div className="flex flex-wrap items-start gap-[18px]">
        <section aria-label="KPIs" className="card min-w-0 flex-[1.5_1_520px] px-5 pb-2.5 pt-3">
          <div className="overflow-x-auto">
            <table className="glass-table w-full min-w-[520px] border-collapse text-[13.5px]">
              <thead>
                <tr>
                  <th>KPI</th>
                  <th className="!text-right">{kind === "week" ? "This week" : kind === "month" ? "This month" : "In range"}</th>
                  <th className="!text-right">Target</th>
                  <th className="!text-right">Status</th>
                </tr>
              </thead>
              <tbody>
                {report.kpis.map((k, i) => (
                  <tr key={k.key} className="rv" style={rv(i)}>
                    <td className="!py-3">
                      {drill(k.key) ? (
                        <Link to={drill(k.key)!} className="transition-colors hover:text-lime" title="Open the records behind this number">
                          {k.label}
                        </Link>
                      ) : (
                        <span>{k.label}</span>
                      )}
                    </td>
                    <td className="num !py-3 text-right font-semibold">{fmtKpi(k)}</td>
                    <td className="!py-3 text-right text-text-2">{k.target}</td>
                    <td className="!py-3 text-right">{k.status ? <StatusChip status={k.status} /> : <span className="text-text-3">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mx-2 mb-1.5 mt-2 text-[11.5px] text-text-3">Targets from the sales plan (context/03); "per day" uses business days so far in the period.</p>
        </section>

        <section aria-label="Stage gates" className="card flex min-w-0 flex-[1_1_380px] flex-col gap-[18px] p-[22px]">
          <h2 className="m-0 text-[15px] font-medium">Stage gates</h2>
          {report.gates.map((g, i) => {
            const firstOpen = report.gates.findIndex((x) => !x.met);
            const tone = g.met ? "var(--lime)" : i === firstOpen ? "var(--blue)" : "var(--cream)";
            return (
              <div key={g.key} className="rv flex flex-col gap-2" style={rv(i)}>
                <div className="flex items-center gap-2 text-[13.5px]">
                  <span
                    aria-hidden="true"
                    className={`grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full text-[11px] font-bold ${g.met ? "bg-lime text-[#141311]" : i === firstOpen ? "border-[1.5px] border-blue text-blue" : "border-[1.5px] border-line-button text-text-3"}`}
                  >
                    {g.met ? "✓" : i + 1}
                  </span>
                  {canAccess(user.role, "clients") ? (
                    <Link to="/clients" className="min-w-0 transition-colors hover:text-lime">
                      {g.label}
                    </Link>
                  ) : (
                    <span className="min-w-0">{g.label}</span>
                  )}
                  <span className={`num ml-auto shrink-0 font-semibold ${g.met ? "text-lime" : ""}`}>{g.value}</span>
                </div>
                <div className="track" role="progressbar" aria-label={g.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(g.progress * 100)}>
                  <div className="h-full rounded-full" style={{ width: `${g.progress * 100}%`, background: tone, animationDelay: `${i * 90}ms` }} />
                </div>
                <span className="text-[12px] text-text-3">{g.note}</span>
              </div>
            );
          })}
          <p className="m-0 text-[11.5px] leading-[1.5] text-text-3">Paying client = won deal with a paid deposit. Churn = clients lost in the last 90 days, per month, over the clients live 90 days ago.</p>
        </section>
      </div>

            {user.role !== "viewer" ? <DailyReportCard report={daily} /> : null}
    </div>
  );
};

export default Reports;
