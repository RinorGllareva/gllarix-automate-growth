import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { usePageChrome } from "@/components/shell/PageChrome";
import { BarChart, Legend, LineChart } from "@/components/charts";
import { EmptyState, KpiCard, SkeletonRows, Toggle } from "@/components/ui/primitives";
import { maybeCount } from "@/lib/motion";
import { CASH_RESERVE_EUR, GATES, MRR_TARGET } from "@/config/targets";
import { useToast } from "@/components/ui/overlay";
import { data, type CashSnapshot, type MrrPoint, type PlanScenario, type PlanSettings } from "@/data";
import { eurWhole } from "@/services/money";
import { BRAND_SCENARIOS, runScenario, SCENARIO_MONTHS, type Hire } from "@/services/scenarios";

type Scenario = "worst" | "realistic" | "best";
const SCENARIO_LABEL: Record<Scenario, string> = { worst: "Worst", realistic: "Realistic", best: "Best" };
const PACE = [0.5, 1, 1.5, 2] as const;
const kEur = (v: number) => (Math.abs(v) >= 1000 ? `${v < 0 ? "−" : ""}€${(Math.abs(v) / 1000).toFixed(Math.abs(v) % 1000 ? 1 : 0)}K` : eurWhole(v));
const DEFAULT_START = "2026-10";
/** Plan month index → "2026-10", from the chosen start month. */
const monthKeyFrom = (start: string, i: number) => {
  const [y, m] = start.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + i, 1)).toISOString().slice(0, 7);
};
/** "2026-10" → "Oct 26". */
const monthLabel = (key: string) => new Intl.DateTimeFormat("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }).format(new Date(`${key}-01T00:00:00Z`));
const startOptions = () => Array.from({ length: 18 }, (_, i) => monthKeyFrom(DEFAULT_START, i - 6));
type HireRow = { label: string; fromMonth: number; monthlyUsd: number };

/** Charts draw in like the mockups: bars grow up from the baseline, lines draw left to right (once, on mount). */
const DrawIn = ({ children, className = "" }: { children: ReactNode; className?: string }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    // Wait a beat so the chart has measured its width before the marks are animated.
    const t = window.setTimeout(() => {
      const ease = "cubic-bezier(.2,.8,.2,1)";
      let line = 0;
      let bar = 0;
      root.querySelectorAll<SVGGeometryElement>("svg path, svg rect").forEach((el) => {
        if (typeof el.animate !== "function") return;
        const fill = el.getAttribute("fill");
        if (el instanceof SVGPathElement && (!fill || fill === "none") && el.getAttribute("stroke")) {
          const len = el.getTotalLength();
          el.animate([{ strokeDasharray: `${len} ${len}`, strokeDashoffset: len }, { strokeDasharray: `${len} ${len}`, strokeDashoffset: 0 }], { duration: 1400, delay: 150 + line++ * 250, easing: ease, fill: "backwards" });
        } else if (fill && fill !== "none" && fill !== "transparent") {
          el.style.transformBox = "fill-box";
          el.style.transformOrigin = "bottom";
          el.animate([{ transform: "scaleY(0)" }, { transform: "scaleY(1)" }], { duration: 900, delay: 150 + bar++ * 70, easing: ease, fill: "backwards" });
        }
      });
    }, 60);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
};

/** The mockups' highlighted stat: a KpiCard on a tinted gradient (KpiCard itself takes no style). */
const TintStat = ({ title, value, caption, hue, toneClass = "text-text" }: { title: string; value: string; caption?: string; hue: string; toneClass?: string }) => (
  <div
    className="card hov flex flex-col p-[22px]"
    style={hue ? { background: `linear-gradient(160deg, color-mix(in srgb, var(--${hue}) 14%, transparent), color-mix(in srgb, var(--${hue}) 3%, transparent))`, borderColor: `color-mix(in srgb, var(--${hue}) 26%, transparent)` } : undefined}
  >
    <span className="text-[12.5px] text-text-3">{title}</span>
    <span className={`my-1.5 font-display text-[38px] font-medium leading-[1.05] tracking-[-0.03em] tabular-nums ${toneClass}`}>{maybeCount(value)}</span>
    {caption ? <span className="text-[12.5px] text-text-3">{caption}</span> : null}
  </div>
);

/**
 * Money › Financial plan: the 12-month scenario model (spec/models, ported in services/scenarios.ts) with what-if
 * controls, actual MRR and cash on top, the €3,000 reserve and the stage gates. Admins only.
 */
const FinancialPlan = () => {
  const [mrrActual, setMrrActual] = useState<MrrPoint[] | null>(null);
  const [cash, setCash] = useState<CashSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scenario, setScenario] = useState<Scenario>("realistic");
  const [useCash, setUseCash] = useState(true);
  const [churn, setChurn] = useState<number | null>(null);
  const [fee, setFee] = useState<number | null>(null);
  const [pace, setPace] = useState<(typeof PACE)[number]>(1);
  const [hires, setHires] = useState<HireRow[]>([]);
  const [start, setStart] = useState(DEFAULT_START);
  const [saved, setSaved] = useState<PlanScenario[]>([]);
  const [saveName, setSaveName] = useState("");
  const [loadedId, setLoadedId] = useState("");
  const toast = useToast();
  usePageChrome({ context: "Money · financial plan" });
  const loadSaved = useCallback(() => data.listPlanScenarios().then(setSaved, () => setSaved([])), []);
  useEffect(() => {
    loadSaved();
  }, [loadSaved]);
  const settings: PlanSettings = { scenario, start, useCash, churnPct: churn, feeUsd: fee, pace, hires };
  const apply = (p: PlanSettings) => {
    setScenario(p.scenario);
    setStart(p.start);
    setUseCash(p.useCash);
    setChurn(p.churnPct);
    setFee(p.feeUsd);
    setPace((PACE as readonly number[]).includes(p.pace) ? (p.pace as (typeof PACE)[number]) : 1);
    setHires(p.hires.map((h) => ({ ...h })));
  };

  useEffect(() => {
    Promise.all([data.report({ kind: "month", personId: "team" }), data.listFinanceData()])
      .then(([r, f]) => {
        setMrrActual(r.mrr);
        setCash([...f.cash].sort((a, b) => b.date.localeCompare(a.date))[0] ?? null);
      })
      .catch((e: Error) => setError(e.message));
  }, []);

  const base = BRAND_SCENARIOS[scenario];
  const run = useMemo(() => {
    const planHires: Hire[] = hires.filter((h) => h.label.trim()).map((h) => ({ label: h.label, fromMonth: h.fromMonth, monthlyUsd: h.monthlyUsd }));
    const r = runScenario({
      scenario,
      overrides: {
        ...(churn !== null ? { churn: churn / 100 } : {}),
        ...(fee !== null ? { mrr: fee } : {}),
        ...(pace !== 1 ? { new: base.new.map((n) => Math.round(n * pace)) } : {}),
      },
      hires: planHires,
      openingCashEur: useCash && cash ? cash.balanceMinor / 100 : 0,
    });
    // The model runs twelve months; the labels follow the chosen start month.
    const label = (i: number) => monthLabel(monthKeyFrom(start, i));
    const lowI = SCENARIO_MONTHS.indexOf(r.lowPoint.month);
    return { ...r, months: r.months.map((m, i) => ({ ...m, month: label(i) })), lowPoint: { ...r.lowPoint, month: lowI >= 0 ? label(lowI) : r.lowPoint.month } };
  }, [scenario, churn, fee, pace, hires, useCash, cash, base, start]);
  const labels = SCENARIO_MONTHS.map((_, i) => monthLabel(monthKeyFrom(start, i)));

  if (error) return <EmptyState title={error} />;
  if (!mrrActual) return <SkeletonRows rows={8} />;

  const edited = churn !== null || fee !== null || pace !== 1 || hires.length > 0;
  const reset = () => {
    setChurn(null);
    setFee(null);
    setPace(1);
    setHires([]);
    setLoadedId("");
  };
  const targetMonth = run.months[MRR_TARGET.monthIndex];
  const actual = SCENARIO_MONTHS.map((_, i) => mrrActual.find((p) => p.month === monthKeyFrom(start, i))?.actualEur ?? null);
  const lastActualI = actual.reduce<number>((acc, v, i) => (v !== null ? i : acc), -1);
  const gap = lastActualI >= 0 ? actual[lastActualI]! - run.months[lastActualI].mrr : null;
  const gateMonths = run.months.map((m, i) => ({ m, i })).filter(({ m, i }) => i > 0 && m.stage !== run.months[i - 1].stage);
  const belowReserve = run.months.filter((m) => m.cash < CASH_RESERVE_EUR);
  const PILLT = "h-9 rounded-full border border-line-strong px-3.5 text-[12.5px] font-medium text-text-2 transition-colors duration-200 hover:border-text-3 hover:text-text";
  const GATE_HUE = ["lime", "blue", "lilac"];

  return (
    <div className="flex flex-col gap-[18px]">
      <section className="flex flex-wrap items-end gap-x-6 gap-y-3.5">
        <div className="flex-[1_1_480px]">
          <h1 className="page-title m-0">Financial plan</h1>
          <p className="m-0 mt-2 max-w-[660px] text-[14px] text-text-3">
            Twelve months from {labels[0]}, from the scenario model, with actual MRR on top. Change the assumptions below to see what happens to revenue, cash and the hiring gates. Plan numbers are assumptions, not results. Founder pay, tax and VAT are not included.
          </p>
        </div>
      </section>

      <div className="flex flex-wrap items-start gap-[18px]">
        <section aria-label="Assumptions" className="card flex flex-[1_1_320px] flex-col gap-4 p-[22px]">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="m-0 mr-auto text-[16px]">Assumptions</h2>
            {edited ? (
              <button type="button" className="btn-ghost btn-sm" onClick={reset}>
                Back to the {SCENARIO_LABEL[scenario].toLowerCase()} scenario
              </button>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {saved.length ? (
              <select
                aria-label="Load a saved scenario"
                className="input h-9 w-auto flex-1 rounded-full"
                value={loadedId}
                onChange={(e) => {
                  const x = saved.find((p) => p.id === e.target.value);
                  setLoadedId(e.target.value);
                  if (x) {
                    apply(x.settings);
                    setSaveName(x.name);
                  }
                }}
              >
                <option value="">Saved scenarios…</option>
                {saved.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} · {p.savedAt.slice(0, 10)}
                  </option>
                ))}
              </select>
            ) : null}
            <form
              className="flex flex-1 items-center gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  const row = await data.savePlanScenario(saveName, settings);
                  toast(`Saved "${row.name}"`, "good");
                  await loadSaved();
                  setLoadedId(row.id);
                } catch (err) {
                  toast((err as Error).message, "error");
                }
              }}
            >
              <input className="input h-9 min-w-[140px] flex-1 rounded-full" aria-label="Scenario name" placeholder="Name this scenario" value={saveName} onChange={(e) => setSaveName(e.target.value)} />
              <button type="submit" className="btn-outline btn-sm" disabled={!saveName.trim()}>
                Save
              </button>
            </form>
            {loadedId ? (
              <button
                type="button"
                className="btn-ghost btn-sm text-coral"
                onClick={async () => {
                  const x = saved.find((p) => p.id === loadedId);
                  if (!x || !window.confirm(`Delete the saved scenario "${x.name}"?`)) return;
                  try {
                    await data.deletePlanScenario(x.id);
                    setLoadedId("");
                    setSaveName("");
                    await loadSaved();
                  } catch (err) {
                    toast((err as Error).message, "error");
                  }
                }}
              >
                Delete
              </button>
            ) : null}
          </div>
          <div className="flex flex-col gap-2">
            <span className="field-label">Scenario</span>
            <div role="radiogroup" aria-label="Scenario" className="seg self-start">
              {(Object.keys(SCENARIO_LABEL) as Scenario[]).map((s) => (
                <button key={s} type="button" role="radio" aria-checked={scenario === s} className={scenario === s ? "on" : ""} onClick={() => (setScenario(s), reset())}>
                  {SCENARIO_LABEL[s]}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <span className="field-label">New Gllarix clients per month</span>
            <div role="radiogroup" aria-label="Sales pace" className="seg self-start">
              {PACE.map((p) => (
                <button key={p} type="button" role="radio" aria-checked={pace === p} className={pace === p ? "on" : ""} onClick={() => setPace(p)}>
                  ×{p}
                </button>
              ))}
            </div>
            <span className="text-[12px] text-text-3">{base.new.map((n) => Math.round(n * pace)).reduce((a, b) => a + b, 0)} new clients over the year</span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-3">
            <label className="flex flex-col gap-1.5">
              <span className="field-label">Gllarix monthly fee (USD)</span>
              <input type="number" min={100} step={50} className="input" value={fee ?? base.mrr} onChange={(e) => setFee(Math.max(0, Number(e.target.value) || 0))} />
              <span className="text-[12px] text-text-3">Average per client after the pilots</span>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="field-label">Monthly churn (%)</span>
              <input type="number" min={0} max={30} step={0.5} className="input" value={churn ?? base.churn * 100} onChange={(e) => setChurn(Math.min(30, Math.max(0, Number(e.target.value) || 0)))} />
              <span className="text-[12px] text-text-3">Share of Gllarix clients lost each month</span>
            </label>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">Plan starts in</span>
            <select className="input w-40" value={start} onChange={(e) => setStart(e.target.value)}>
              {startOptions().map((k) => (
                <option key={k} value={k}>
                  {monthLabel(k)}
                </option>
              ))}
            </select>
            <span className="text-[12px] text-text-3">Twelve months from here; actual MRR lines up by month</span>
          </label>
          <div className="flex flex-col gap-2">
            <span className="field-label">Start from cash on hand</span>
            <div className="mini !py-3">
              <Toggle ariaLabel="Start from cash on hand" checked={useCash && !!cash} onChange={setUseCash} label={cash ? `${eurWhole(cash.balanceMinor / 100)} on ${cash.date}` : "No cash snapshot yet (Money › Finance)"} />
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <span className="field-label">Hires</span>
            {hires.map((h, i) => (
              <div key={i} className="pop-in flex flex-wrap items-center gap-2 rounded-[14px] bg-glass p-2">
                <input aria-label={`Hire ${i + 1} role`} className="input h-9 w-36 flex-1" value={h.label} onChange={(e) => setHires(hires.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} placeholder="Role" />
                <span className="text-[13px] text-text-2">from</span>
                <select aria-label={`Hire ${i + 1} starts in`} className="input h-9 w-auto" value={h.fromMonth} onChange={(e) => setHires(hires.map((x, j) => (j === i ? { ...x, fromMonth: Number(e.target.value) } : x)))}>
                  {labels.map((m, k) => (
                    <option key={m} value={k}>
                      {m}
                    </option>
                  ))}
                </select>
                <span className="text-[13px] text-text-2">at $</span>
                <input aria-label={`Hire ${i + 1} cost per month (USD)`} type="number" min={0} step={25} className="input h-9 w-24" value={h.monthlyUsd} onChange={(e) => setHires(hires.map((x, j) => (j === i ? { ...x, monthlyUsd: Math.max(0, Number(e.target.value) || 0) } : x)))} />
                <span className="text-[13px] text-text-2">/mo</span>
                <button type="button" aria-label={`Remove hire ${i + 1}`} className="grid h-8 w-8 place-items-center rounded-full text-text-3 transition-colors hover:bg-glass-2 hover:text-coral" onClick={() => setHires(hires.filter((_, j) => j !== i))}>
                  ×
                </button>
              </div>
            ))}
            <span className="flex flex-wrap gap-2">
              <button type="button" className={PILLT} onClick={() => setHires([...hires, { label: `Setter #${hires.filter((h) => /setter/i.test(h.label)).length + 1}`, fromMonth: 3, monthlyUsd: 350 }])}>
                + Setter
              </button>
              <button type="button" className={PILLT} onClick={() => setHires([...hires, { label: "Implementer", fromMonth: 5, monthlyUsd: 800 }])}>
                + Implementer
              </button>
              <button type="button" className={PILLT} onClick={() => setHires([...hires, { label: "", fromMonth: 6, monthlyUsd: 500 }])}>
                + Other
              </button>
            </span>
            <span className="text-[12px] text-text-3">Gate 1 says: hire the first setter after 3 paying clients and 2 months' pay in reserve</span>
          </div>
        </section>

        <div className="flex min-w-0 flex-[2_1_520px] flex-col gap-4">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3.5">
            <KpiCard title="Revenue · 12 months" value={kEur(run.totals.revenue)} caption={`Costs ${kEur(run.totals.costs)} · net ${kEur(run.totals.net)}`} />
            <KpiCard title={`MRR in ${labels[MRR_TARGET.monthIndex]}`} value={kEur(targetMonth.mrr)} caption={targetMonth.mrr >= MRR_TARGET.eur ? "Reaches the €10k target" : `${kEur(MRR_TARGET.eur - targetMonth.mrr)} short of €10k`} tone={targetMonth.mrr >= MRR_TARGET.eur ? "mint" : "amber"} />
            <KpiCard title={`MRR in ${labels[11]}`} value={kEur(run.mrrEnd)} caption="End of the plan year" tone="cyan" />
            <KpiCard title="Lowest cash" value={kEur(run.lowPoint.cash)} caption={`${run.lowPoint.month} · reserve ${kEur(CASH_RESERVE_EUR)}`} tone={run.lowPoint.cash < 0 ? "coral" : run.lowPoint.cash < CASH_RESERVE_EUR ? "amber" : "mint"} />
            <TintStat
              title="Actual vs plan"
              value={gap === null ? "—" : `${gap >= 0 ? "+" : "−"}${kEur(Math.abs(gap))}`}
              caption={lastActualI >= 0 ? `MRR in ${labels[lastActualI]}` : "No months closed yet"}
              hue={gap === null ? "" : gap >= 0 ? "lime" : "gold"}
              toneClass={gap === null ? "text-text" : gap >= 0 ? "text-lime" : "text-gold"}
            />
          </div>

          <section aria-label="MRR" className="card flex flex-col gap-2.5 p-[22px]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="m-0 text-[16px]">Monthly recurring revenue</h2>
              <Legend items={[{ name: `${SCENARIO_LABEL[scenario]} plan`, color: "var(--chart-1)" }, { name: "Actual", color: "var(--chart-2)" }]} />
            </div>
            <DrawIn>
              <LineChart
                ariaLabel="MRR per month: plan and actual"
                labels={labels}
                tickLabel={(l) => l.split(" ")[0]}
                series={[
                  { name: `${SCENARIO_LABEL[scenario]} plan`, color: "var(--chart-1)", values: run.months.map((m) => m.mrr) },
                  { name: "Actual", color: "var(--chart-2)", values: actual },
                ]}
                format={kEur}
                reference={{ value: MRR_TARGET.eur, label: "€10k goal" }}
              />
            </DrawIn>
          </section>

          <section aria-label="Revenue by brand" className="card flex flex-col gap-2.5 p-[22px]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="m-0 text-[16px]">Revenue by brand</h2>
              <Legend items={[{ name: "Gllarix", color: "var(--chart-1)" }, { name: "Arcadian", color: "var(--chart-2)" }]} />
            </div>
            <DrawIn>
              <BarChart
                ariaLabel="Revenue per month by brand"
                data={run.months.map((m) => ({
                  key: m.month,
                  label: m.month.split(" ")[0],
                  segments: [
                    { name: "Gllarix", value: m.gllarixRevenue, color: "var(--chart-1)" },
                    { name: "Arcadian", value: m.arcadianRevenue, color: "var(--chart-2)" },
                  ],
                }))}
                format={kEur}
                tooltip={(d) => (
                  <>
                    <div className="pb-1 font-medium text-text">{d.key}</div>
                    {d.segments.map((s) => (
                      <div key={s.name} className="flex items-center justify-between gap-4 text-text-2">
                        <span className="flex items-center gap-1.5">
                          <span className="h-2 w-2 rounded-full" style={{ background: s.color }} aria-hidden="true" />
                          {s.name}
                        </span>
                        <span className="num text-text">{eurWhole(s.value)}</span>
                      </div>
                    ))}
                  </>
                )}
              />
            </DrawIn>
          </section>
        </div>
      </div>

      <div className="flex flex-wrap items-start gap-[18px]">
        <section aria-label="Cash" className="card flex min-w-0 flex-[1_1_420px] flex-col gap-2.5 p-[22px]">
          <div>
            <h2 className="m-0 text-[16px]">Cash at the end of each month</h2>
            <span className="text-[12.5px] text-text-3">{useCash && cash ? `Starts from ${eurWhole(cash.balanceMinor / 100)}` : "Starts from €0"} · reserve {kEur(CASH_RESERVE_EUR)}</span>
          </div>
          <DrawIn>
            <BarChart
              ariaLabel="Cash at the end of each month, with the reserve line"
              data={run.months.map((m) => ({ key: m.month, label: m.month.split(" ")[0], segments: [{ name: "Cash", value: m.cash, color: "var(--chart-2)" }] }))}
              format={kEur}
              reference={{ value: CASH_RESERVE_EUR, label: "Reserve €3K" }}
              tooltip={(d) => {
                const m = run.months.find((x) => x.month === d.key)!;
                return (
                  <>
                    <div className="pb-1 font-medium text-text">{m.month}</div>
                    <div className="flex justify-between gap-4 text-text-2">
                      <span>Cash</span>
                      <span className="num text-text">{eurWhole(m.cash)}</span>
                    </div>
                    <div className="flex justify-between gap-4 text-text-2">
                      <span>Net this month</span>
                      <span className="num text-text">{eurWhole(m.net)}</span>
                    </div>
                    {m.cash < CASH_RESERVE_EUR ? <div className="pt-1 text-amber">⚠ Below the reserve</div> : null}
                  </>
                );
              }}
            />
          </DrawIn>
          {belowReserve.length ? (
            <div className="rounded-[14px] border border-peach/30 bg-peach/15 px-3.5 py-2.5 text-[13px] text-peach-2">
              ⚠ Below the €3,000 reserve in {belowReserve.length} month{belowReserve.length > 1 ? "s" : ""}: {belowReserve.map((m) => m.month).join(", ")}.
            </div>
          ) : (
            <span className="text-[12px] text-text-3">Cash stays above the €3,000 reserve all year.</span>
          )}
        </section>

        <section aria-label="Stage gates" className="card flex flex-[1_1_340px] flex-col gap-3.5 p-[22px]">
          <div>
            <h2 className="m-0 text-[16px]">When the gates open</h2>
            <span className="text-[12.5px] text-text-3">Each gate unlocks the next spend on people. The model moves stage when the rule is met.</span>
          </div>
          {GATES.map((g, gi) => {
            const hit = gateMonths.find(({ m }) => m.stage === gi + 2);
            const hue = GATE_HUE[gi % GATE_HUE.length];
            return (
              <div key={g.key} className="fade-up flex gap-3.5" style={{ animationDelay: `${0.4 + gi * 0.12}s` }}>
                <span
                  className="mt-[5px] h-3 w-3 shrink-0 rounded-full"
                  style={{ background: hit ? `var(--${hue})` : "var(--glass-3)", boxShadow: `0 0 0 5px color-mix(in srgb, ${hit ? `var(--${hue})` : "var(--glass-3)"} 14%, transparent)` }}
                  aria-hidden="true"
                />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="flex gap-2 text-[13.5px]">
                    <span>{g.label}</span>
                    {hit ? <b className="ml-auto shrink-0 font-semibold">{run.months[hit.i - 1].month}</b> : <span className="ml-auto shrink-0 text-text-3">Not this year</span>}
                  </span>
                  <span className="mt-0.5 text-[12px] text-text-3">{g.note}</span>
                </div>
              </div>
            );
          })}
        </section>
      </div>

      <section aria-label="Month by month" className="card flex min-w-0 flex-col px-3.5 pb-2.5 pt-4">
        <div className="px-1.5 pb-2">
          <h2 className="m-0 text-[16px]">Month by month</h2>
          <span className="text-[12px] text-text-3">EUR · {run.method}</span>
        </div>
        <div className="overflow-x-auto">
          <table className="glass-table w-full min-w-[900px] border-collapse text-[13px]">
            <thead>
              <tr>
                <th>Month</th>
                <th>Stage</th>
                <th className="!text-right">Gllarix</th>
                <th className="!text-right">Arcadian</th>
                <th className="!text-right">Revenue</th>
                <th className="!text-right">MRR</th>
                <th className="!text-right">Actual MRR</th>
                <th className="!text-right">Costs</th>
                <th className="!text-right">Cash</th>
              </tr>
            </thead>
            <tbody>
              {run.months.map((m, i) => (
                <tr key={m.month} className="fade-up" style={{ animationDelay: `${0.25 + i * 0.035}s` }}>
                  <td className="font-medium">{m.month}</td>
                  <td className="text-text-2">{m.stage}</td>
                  <td className="num whitespace-nowrap text-right text-text-2">{eurWhole(m.gllarixRevenue)}</td>
                  <td className="num whitespace-nowrap text-right text-text-2">{eurWhole(m.arcadianRevenue)}</td>
                  <td className="num whitespace-nowrap text-right">{eurWhole(m.revenue)}</td>
                  <td className="num whitespace-nowrap text-right">{eurWhole(m.mrr)}</td>
                  <td className="num whitespace-nowrap text-right">{actual[i] === null ? <span className="text-text-3">—</span> : <b className="font-semibold">{eurWhole(actual[i]!)}</b>}</td>
                  <td className="num whitespace-nowrap text-right text-text-2">{eurWhole(m.costs)}</td>
                  <td className={`num whitespace-nowrap text-right ${m.cash < 0 ? "font-semibold text-coral" : m.cash < CASH_RESERVE_EUR ? "font-semibold text-peach-2" : ""}`}>
                    {m.cash < CASH_RESERVE_EUR ? "⚠ " : ""}
                    {eurWhole(m.cash)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};

export default FinancialPlan;
