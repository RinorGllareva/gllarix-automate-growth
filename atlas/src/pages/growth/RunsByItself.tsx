import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Pill } from "@/components/ui/primitives";
import { automationValue, type SystemAutomationKey } from "@/config/systemAutomations";
import { data } from "@/data";
import { CountUp } from "@/lib/motion";

const eur = (n: number) => `€${Math.round(n).toLocaleString("en-US")}`;
const hrs = (n: number) => (n < 10 ? n.toFixed(1) : Math.round(n).toString());
const SAVES_HUE = { BDR: "cyan", Founders: "lavender", Implementer: "amber" } as const;

/**
 * Growth › Automations, founders' view: what Atlas did by itself in the last 30 days and the hours that gave back.
 * The answer to "why build it ourselves" in hours, next to the Build or buy maths on the ROI page.
 */
const RunsByItself = () => {
  const [runs, setRuns] = useState<Partial<Record<SystemAutomationKey, number>> | null>(null);
  useEffect(() => {
    data.automationLedger(30).then(setRuns, () => setRuns(null));
  }, []);
  if (!runs) return null;
  const v = automationValue(runs);
  const maxHours = Math.max(1, ...v.rows.map((r) => r.hours));
  return (
    <>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5">
        <div
          className="card hov flex flex-col border-lime/25 p-[22px]"
          style={{ background: "linear-gradient(160deg,color-mix(in srgb,var(--lime) 14%,transparent),color-mix(in srgb,var(--lime) 3%,transparent))" }}
        >
          <span className="text-[12.5px] text-text-3">Founder hours back</span>
          <span className="my-1.5 font-display text-[38px] font-medium leading-[1.05] tracking-[-0.03em] text-lime tabular-nums">
            <CountUp value={`${hrs(v.founderHours)} h`} />
          </span>
          <span className="text-[12.5px] text-text-3">≈ {eur(v.founderEur)} · last 30 days</span>
        </div>
        <div className="card hov flex flex-col p-[22px]">
          <span className="text-[12.5px] text-text-3">BDR hours back</span>
          <span className="my-1.5 font-display text-[38px] font-medium leading-[1.05] tracking-[-0.03em] text-blue tabular-nums">
            <CountUp value={`${hrs(v.bdrHours)} h`} />
          </span>
          <span className="text-[12.5px] text-text-3">≈ {v.extraDials.toLocaleString("en-US")} more dials</span>
        </div>
      </div>
      <section aria-label="Runs by itself" className="card flex flex-col px-3.5 pb-2.5 pt-[18px]">
        <div className="flex flex-col gap-0.5 px-1.5 pb-2">
          <h2 className="m-0 text-[16px]">Runs by itself · last 30 days</h2>
          <span className="text-[12.5px] text-text-3">Work Atlas did that someone would otherwise do by hand, or pay a tool for.</span>
        </div>
        <div className="overflow-x-auto">
          <table className="glass-table w-full min-w-[720px] border-collapse text-[13.5px]">
            <thead>
              <tr>
                <th>Automation</th>
                <th>Saves</th>
                <th>Instead of</th>
                <th className="!text-right">Runs</th>
                <th className="!text-right">Hours</th>
              </tr>
            </thead>
            <tbody>
              {v.rows.map((r, i) => (
                <tr key={r.key} className="fade-up align-top" style={{ animationDelay: `${250 + i * 35}ms` }}>
                  <td>
                    <span className="block font-medium">{r.name}</span>
                    <span className="block max-w-[420px] text-[11.5px] text-text-3">
                      {r.what} · {r.minutesPerRun} min each by hand
                    </span>
                  </td>
                  <td>
                    <Pill hue={SAVES_HUE[r.saves]}>{r.saves}</Pill>
                  </td>
                  <td className="text-text-2">{r.instead ?? "Manual work"}</td>
                  <td className="num whitespace-nowrap text-right font-semibold">{r.runs.toLocaleString("en-US")}</td>
                  <td className="num whitespace-nowrap text-right">
                    <span className="inline-flex items-center gap-2">
                      <span className="track h-1.5 w-[60px]">
                        <span className="fill block bg-lime" style={{ width: `${Math.min(100, (r.hours / maxHours) * 100)}%` }} />
                      </span>
                      {hrs(r.hours)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <span className="m-2 text-[11.5px] text-text-3">
          Founder hours priced at €87.50 (the delivery rate); BDR hours as dials at 60 a shift. Minutes per run are estimates in config/systemAutomations.ts. Compare with the
          subscriptions on{" "}
          <Link to="/roi" className="text-lime hover:underline">
            ROI › Build or buy
          </Link>
          .
        </span>
      </section>
    </>
  );
};

export default RunsByItself;
