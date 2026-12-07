import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/components/ui/overlay";
import { EmptyState, SkeletonRows } from "@/components/ui/primitives";
import { CALL_BLOCK_LABEL, COUNTRY_RULES } from "@/config/countryRules";
import { countryLabel } from "@/config/leads";
import { data, type ComplianceOverview } from "@/data";
import { rv } from "@/lib/motion";

const yes = (v: boolean | "conditional" | undefined) => (v === true ? "Yes" : v === "conditional" ? "Conditional" : "No");
const tone = (v: boolean | "conditional" | undefined) => (v === true ? "bg-lime/15 text-lime" : v === "conditional" ? "bg-gold/[0.18] text-gold" : "bg-peach/20 text-peach-2");

/** Admin › Country rules (A10, Appendix 3): channel permissions per market, retention, and the nightly job. */
const CountryRulesSection = () => {
  const toast = useToast();
  const [o, setO] = useState<ComplianceOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => data.complianceOverview().then(setO, (e: Error) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  if (error) return <EmptyState title={error} />;
  if (!o) return <SkeletonRows rows={6} />;

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0 flex-[1_1_480px]">
          <h1 className="page-title m-0">Country rules</h1>
        </div>
      </header>
      {o.unverified.length ? (
        <p role="alert" className="m-0 rounded-[16px] border border-gold/30 bg-gold/[0.08] px-4 py-3 text-[13px] text-gold">
          {o.unverified.length} of {Object.keys(COUNTRY_RULES).length} markets aren't confirmed by counsel yet ({o.unverified.join(", ")}). These are planning notes, not legal advice: confirm them with a lawyer and mark them verified in config.
        </p>
      ) : null}

      <section aria-label="Rules per market" className="card overflow-x-auto px-3.5 pb-2.5 pt-[18px]">
        <div className="flex flex-col gap-0.5 px-1.5 pb-2">
          <h2 className="m-0 text-[16px]">Rules per market</h2>
        </div>
        <div className="grid min-w-[760px] grid-cols-[150px_90px_110px_150px_minmax(0,1fr)_80px] gap-3 px-2 py-3 text-[12px] font-medium text-text-3">
          <span>Market</span>
          <span>Cold calls</span>
          <span>Cold email</span>
          <span>Call limits</span>
          <span>Notes</span>
          <span>Verified</span>
        </div>
        {Object.entries(COUNTRY_RULES).map(([code, r], i) => (
          <div
            key={code}
            className="fade-up grid min-w-[760px] grid-cols-[150px_90px_110px_150px_minmax(0,1fr)_80px] items-start gap-3 border-t border-line-soft px-2 py-[11px] text-[13.5px] transition-colors hover:bg-glass"
            style={{ animationDelay: `${200 + i * 35}ms` }}
          >
            <span className="font-medium">
              {countryLabel(code)} {countryLabel(code) !== code ? <span className="font-mono text-[11px] text-text-3">{code}</span> : null}
            </span>
            <span>
              <span className={`chip ${tone(r.call)}`}>{yes(r.call)}</span>
            </span>
            <span>
              <span className={`chip ${tone(r.email)}`}>{yes(r.email)}</span>
            </span>
            <span className="text-[12px] text-text-2">
              {!r.call ? "—" : [
                `Hours ${(r.callHoursLocal ?? "07:00-21:00").replace("-", "–")}`,
                ...(r.callRequires ?? []).map((x) => (x === "tps_ctps_screen" ? "TPS/CTPS screen" : x)),
                ...(r.callBlock ?? []).map((x) => `Block: ${CALL_BLOCK_LABEL[x] ? "asterisk numbers" : x}`),
                r.autodialerToMobile === false ? "No autodialer to mobiles" : null,
                r.smsCold === false ? "No cold texts" : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            <span className="text-[12px] text-text-2">{r.notes}</span>
            <span>
              <span className={`chip ${r.verified ? "bg-lime/15 text-lime" : "bg-gold/[0.18] text-gold"}`}>{r.verified ? "Yes" : "No"}</span>
            </span>
          </div>
        ))}
        <p className="m-0 border-t border-line-soft px-2 py-3 text-[11.5px] text-text-3">
          Every market not listed is blocked. Cold texts need consent everywhere. Atlas dials by hand; no automated LinkedIn actions and no Maps scraping.
        </p>
      </section>

      <section aria-label="Retention" className="card flex flex-wrap items-center justify-between gap-4 p-[22px] text-[13px]">
        <div className="flex min-w-0 max-w-[660px] flex-col gap-1">
          <h2 className="m-0 text-[16px]">Retention</h2>
          <span className="text-[13px] text-text-2">
            Personal data of lost and never-worked leads is erased after {o.retentionMonths} months; stats stay. {o.dueForRetention ? `${o.dueForRetention} leads are due at the next nightly run.` : "None due now."}
          </span>
        </div>
        <form
          className="flex items-center gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await data.setRetentionMonths(Number(new FormData(e.currentTarget).get("months")));
              toast("Retention saved", "good");
              load();
            } catch (err) {
              toast((err as Error).message, "error");
            }
          }}
        >
          <input name="months" className="input h-10 w-20 font-mono" type="number" min={1} max={120} defaultValue={o.retentionMonths} aria-label="Retention in months" />
          <span className="text-text-2">months</span>
          <button type="submit" className="btn-light btn-sm">
            Save
          </button>
        </form>
      </section>

      <section aria-label="Nightly job" className="card flex flex-col gap-1.5 p-[22px]">
        <h2 className="m-0 pb-2 text-[16px]">Nightly job · rescore active leads, then retention (02:00 UTC)</h2>
        {o.runs.length ? (
          o.runs.slice(0, 10).map((r, i) => (
            <div key={r.date} className="rv grid grid-cols-[110px_1fr_1fr_1fr] items-center gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition hover:translate-x-1 hover:bg-glass-2" style={rv(i)}>
              <span className="font-mono text-text-2">{r.date}</span>
              <span>{r.rescored} rescored</span>
              <span className={r.changed ? "text-lime" : "text-text-3"}>{r.changed} changed</span>
              <span className={r.erased ? "text-gold" : "text-text-3"}>{r.erased} erased</span>
            </div>
          ))
        ) : (
          <span className="text-[13px] text-text-3">No runs yet. It runs after 02:00 UTC while Atlas is open in demo mode (pg_cron in Supabase mode).</span>
        )}
      </section>
    </div>
  );
};

export default CountryRulesSection;
