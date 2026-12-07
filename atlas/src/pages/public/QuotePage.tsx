import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { AtlasMark } from "@/components/ui/primitives";
import { BY_ID, MARKETS } from "@/config/priceBook";
import { data, type PublicQuote } from "@/data";
import { rv } from "@/lib/motion";
import { formatMoney } from "@/services/pricing";

/** Public quote page (/q/:token): summary, inclusions, caps, terms; accept, then pay the deposit. ?print=1 opens the print dialog (save as PDF). */
const QuotePage = () => {
  const { token = "" } = useParams();
  const [params] = useSearchParams();
  const [pq, setPq] = useState<PublicQuote | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [agree, setAgree] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => data.publicQuote(token).then(setPq), [token]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (pq && params.get("print") === "1") window.setTimeout(() => window.print(), 300);
  }, [pq, params]);

  if (pq === undefined) return <div className="min-h-screen" />;
  if (pq === null)
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-10 text-text">
        <p className="card fade-up m-0 max-w-[520px] p-7 text-[16px] text-text-2">This quote isn't available. Ask us for a fresh link.</p>
      </div>
    );

  const q = pq.quote;
  const m = MARKETS[q.selection.market];
  const fmt = (minor: number) => formatMoney(minor / 100, q.selection.market);
  const rec = q.selection.tiers.rec ? BY_ID[q.selection.tiers.rec] : null;

  const accept = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await data.acceptQuote(token, name);
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const pay = async () => {
    setBusy(true);
    try {
      const session = await data.startCheckout(token);
      window.location.assign(session.url);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen px-4 py-10 text-text print:bg-white print:text-black sm:px-8 sm:py-14">
      <div className="mx-auto flex max-w-[760px] flex-col gap-6">
        <div className="fade-up flex items-center gap-3 px-1">
          <span className="grid h-[38px] w-[38px] place-items-center rounded-[12px] bg-lime text-[#141311] transition-transform duration-500 ease-spring hover:-rotate-12 hover:scale-105 print:bg-transparent print:text-black">
            <AtlasMark size={22} />
          </span>
          <span className="font-display text-[16px] font-semibold tracking-[0.12em]">{pq.brands.map((b) => (b === "gllarix" ? "GLLARIX" : "ARCADIAN")).join(" × ")}</span>
        </div>

        <main className="card fade-up flex flex-col gap-7 p-6 print:border-0 print:bg-transparent print:p-0 print:shadow-none sm:p-9" style={{ animationDelay: "70ms" }}>
          <div className="flex flex-col gap-3">
            <span className="chip self-start bg-glass-2 text-text-2">
              Quote v{q.version} · {m.label} · prices in {m.currency}, excluding VAT
            </span>
            <h1 className="m-0 font-display text-[clamp(32px,5vw,48px)] font-medium leading-[1.02] tracking-[-0.03em]">{pq.companyName}</h1>
            {pq.contactName ? <span className="text-[14px] text-text-3">For {pq.contactName}{pq.ownerName ? ` · from ${pq.ownerName}` : ""}</span> : null}
          </div>

          <section aria-label="What's included" className="flex flex-col gap-1.5">
            <h2 className="m-0 mb-1 text-[16px]">What's included</h2>
            {q.lines.map((l, i) => (
              <div key={l.id} className="rv flex items-start gap-3 rounded-[14px] bg-glass px-3.5 py-3 transition duration-300 hover:translate-x-1 hover:bg-glass-2" style={rv(i)}>
                <span className="mt-px grid h-6 w-6 shrink-0 place-items-center rounded-full bg-lime/15 text-[12px] font-bold text-lime" aria-hidden="true">
                  ✓
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="text-[14px] font-medium">
                    {l.name}
                    {l.q > 1 ? ` × ${l.q}` : ""}
                  </span>
                  {BY_ID[l.id]?.note ? <span className="text-[13px] leading-[1.5] text-text-2">{BY_ID[l.id].note}</span> : null}
                </span>
              </div>
            ))}
          </section>

          <section aria-label="Price" className="grid gap-3 sm:grid-cols-3">
            <div
              className="rv flex flex-col gap-1.5 rounded-[20px] border border-lime/30 p-[18px]"
              style={{ ...rv(0), background: "linear-gradient(160deg,color-mix(in srgb,var(--lime) 14%,transparent),color-mix(in srgb,var(--lime) 3%,transparent))" }}
            >
              <span className="text-[12.5px] text-text-3">Setup</span>
              <div className="num font-display text-[30px] font-medium leading-[1.05] tracking-[-0.03em]">{fmt(q.setupMinor)}</div>
              <span className="text-[12px] text-text-3">50% at signing · 50% at launch</span>
            </div>
            <div className="mini rv flex flex-col gap-1.5 rounded-[20px] p-[18px]" style={rv(1)}>
              <span className="text-[12.5px] text-text-3">Monthly</span>
              <div className="num font-display text-[30px] font-medium leading-[1.05] tracking-[-0.03em]">{fmt(q.monthlyMinor)}</div>
              <span className="text-[12px] text-text-3">{q.selection.billing === "annual" ? "Prepaid yearly, 12 for 10" : q.selection.pilot ? "First month free" : "From launch"}</span>
            </div>
            <div className="mini rv flex flex-col gap-1.5 rounded-[20px] p-[18px]" style={rv(2)}>
              <span className="text-[12.5px] text-text-3">First year</span>
              <div className="num font-display text-[30px] font-medium leading-[1.05] tracking-[-0.03em]">{fmt(q.firstYearMinor)}</div>
              <span className="text-[12px] text-text-3">{rec ? "Before any extra minutes" : " "}</span>
            </div>
          </section>

          {rec ? (
            <p className="m-0 text-[14px] leading-[1.55] text-text-2">
              Includes {rec.mins?.toLocaleString("en-US")} minutes of AI calls per month; extra minutes at {m.symbol}
              {q.selection.overRate.toFixed(2)} per minute, billed in arrears.
            </p>
          ) : null}
          {pq.notIncluded ? <p className="m-0 text-[14px] leading-[1.55] text-text-2">{pq.notIncluded}</p> : null}

          <section aria-label="Terms" className="flex flex-col gap-2.5">
            <h2 className="m-0 text-[16px]">Terms</h2>
            <ul className="m-0 flex list-disc flex-col gap-1.5 pl-5 text-[14px] leading-[1.5] text-text-2 marker:text-text-3">
              {pq.terms.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </section>

          <div className="border-t border-line-soft pt-6 print:hidden">
            {pq.expired ? (
              <p className="m-0 rounded-[14px] border border-coral/35 bg-coral/10 px-4 py-3 text-[14px] text-coral">This quote has expired. Reply to our email and we'll send a fresh one.</p>
            ) : q.status === "paid" ? (
              <p className="pop-in m-0 flex items-center gap-3 text-[16px] font-medium text-mint">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-mint text-[14px] font-bold text-[#141311]" aria-hidden="true">
                  ✓
                </span>
                Deposit received. Thank you! We'll be in touch about onboarding.
              </p>
            ) : q.acceptedAt ? (
              <div className="fade-up flex flex-col gap-4">
                <p className="m-0 text-[14px] leading-[1.55] text-text-2">
                  Accepted by {q.acceptedByName}. The next step is the {fmt(q.depositMinor)} deposit (50% of setup).
                </p>
                <button type="button" className="btn-primary h-12 self-start px-6" disabled={busy} onClick={pay}>
                  Pay the {fmt(q.depositMinor)} deposit →
                </button>
              </div>
            ) : (
              <form onSubmit={accept} className="flex max-w-[480px] flex-col gap-4">
                <label className="flex flex-col gap-2">
                  <span className="field-label">Your full name</span>
                  <input className="input h-12 rounded-full px-5" required value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <label className="flex cursor-pointer items-start gap-3 text-[14px] leading-[1.5] text-text-2">
                  <input type="checkbox" required checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--accent)]" />
                  I accept this quote and its terms on behalf of {pq.companyName}.
                </label>
                <button type="submit" className="btn-primary h-12 self-start px-7" disabled={busy || !agree || !name.trim()}>
                  Accept quote
                </button>
              </form>
            )}
            {error ? (
              <p role="alert" className="m-0 mt-3 text-[14px] text-coral">
                {error}
              </p>
            ) : null}
          </div>
        </main>
      </div>
    </div>
  );
};

export default QuotePage;
