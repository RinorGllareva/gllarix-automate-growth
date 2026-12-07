import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { AtlasMark } from "@/components/ui/primitives";
import { data, type PublicClientReport } from "@/data";
import { maybeCount, rv } from "@/lib/motion";
import { monthLabel } from "@/services/billing";

/** Public monthly results report (/r/:token): the 4 KPIs and minutes per day. ?print=1 opens the print dialog (save as PDF). */
const ClientReportPage = () => {
  const { token = "" } = useParams();
  const [params] = useSearchParams();
  const [r, setR] = useState<PublicClientReport | null | undefined>(undefined);
  // Bars grow up from the baseline once the report is on screen.
  const [grown, setGrown] = useState(false);
  useEffect(() => {
    data.publicClientReport(token).then(setR);
  }, [token]);
  useEffect(() => {
    if (r && params.get("print") === "1") window.setTimeout(() => window.print(), 300);
  }, [r, params]);
  useEffect(() => {
    if (!r) return;
    const t = window.requestAnimationFrame(() => setGrown(true));
    return () => window.cancelAnimationFrame(t);
  }, [r]);

  if (r === undefined) return <div className="min-h-screen" />;
  if (r === null)
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-10 text-text">
        <p className="card fade-up m-0 max-w-[520px] p-7 text-[16px] text-text-2">This report isn't available.</p>
      </div>
    );

  const max = Math.max(10, ...r.days.map((d) => d.minutes));
  let run = 0;
  const bars = r.days.map((d) => {
    run += d.minutes;
    return { ...d, over: r.includedMinutes > 0 && run > r.includedMinutes };
  });
  const kpis = [
    { label: "Calls answered", v: r.kpis.callsAnswered, cls: "text-text" },
    { label: "After-hours calls captured", v: r.kpis.afterHours, cls: "text-blue" },
    { label: "Jobs booked", v: r.kpis.jobsBooked, cls: "text-lime" },
    { label: "Missed", v: r.kpis.missed, cls: "text-lilac" },
  ];
  // Printing skips the grow-in so the PDF always shows the full bars.
  const show = grown || params.get("print") === "1";

  return (
    <div className="min-h-screen px-4 py-10 text-text print:bg-white print:text-black sm:px-8 sm:py-14">
      <div className="mx-auto flex max-w-[760px] flex-col gap-6">
        <div className="fade-up flex items-center justify-between gap-3 px-1">
          <span className="flex items-center gap-3">
            <span className="grid h-[38px] w-[38px] place-items-center rounded-[12px] bg-lime text-[#141311] transition-transform duration-500 ease-spring hover:-rotate-12 hover:scale-105 print:bg-transparent print:text-black">
              <AtlasMark size={22} />
            </span>
            <span className="font-display text-[16px] font-semibold tracking-[0.12em]">{r.brandName.toUpperCase()}</span>
          </span>
          <button type="button" className="btn-outline btn-sm print:hidden" onClick={() => window.print()}>
            Save as PDF
          </button>
        </div>

        <main className="card fade-up flex flex-col gap-6 p-6 print:border-0 print:bg-transparent print:p-0 print:shadow-none sm:p-9" style={{ animationDelay: "70ms" }}>
          <div className="flex flex-col gap-3">
            <span className="chip self-start bg-blue/20 text-blue">Monthly results · {monthLabel(r.period)}</span>
            <h1 className="m-0 font-display text-[clamp(32px,5vw,48px)] font-medium leading-[1.02] tracking-[-0.03em]">{r.companyName}</h1>
            <span className="text-[14px] text-text-3">What your AI receptionist handled this month.</span>
          </div>
          <section aria-label="Results" className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {kpis.map((k, i) => (
              <div key={k.label} className="mini rv flex flex-col gap-1.5 rounded-[20px] p-[18px]" style={rv(i)}>
                <span className="text-[12.5px] leading-[1.35] text-text-3">{k.label}</span>
                <span className={`num mt-auto font-display text-[34px] font-medium leading-[1.05] tracking-[-0.03em] ${k.cls}`}>{maybeCount(k.v.toLocaleString("en-US"))}</span>
              </div>
            ))}
          </section>
          <section aria-label="Minutes per day" className="flex flex-col gap-3.5 rounded-[22px] border border-line-soft bg-glass p-5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <h2 className="m-0 text-[14px] font-medium">Minutes per day</h2>
              <span className="num text-[12px] text-text-3">
                {r.kpis.minutes.toLocaleString("en-US")} used · {r.includedMinutes.toLocaleString("en-US")} included
              </span>
            </div>
            <div className="flex h-[150px] items-end gap-1.5 border-b border-line pb-1">
              {bars.map((b, i) => (
                <div
                  key={b.date}
                  title={`${b.date} · ${b.minutes} min`}
                  className={`min-w-0 flex-1 rounded-t-[4px] transition-[height] duration-700 ease-ease ${b.over ? "bg-peach" : "bg-blue"}`}
                  style={{ height: show ? `${Math.max(2, Math.round((b.minutes / max) * 140))}px` : 2, transitionDelay: `${150 + i * 20}ms` }}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-4 text-[12px] text-text-2">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-blue" />
                Included
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-[3px] bg-peach" />
                Over the limit
              </span>
            </div>
          </section>
          <p className="m-0 text-[13px] text-text-3">Questions about this report? Reply to the email it came with.</p>
        </main>
      </div>
    </div>
  );
};

export default ClientReportPage;
