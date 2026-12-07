import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import LeadPicker from "@/components/LeadPicker";
import { usePageChrome } from "@/components/shell/PageChrome";
import { useToast } from "@/components/ui/overlay";
import { MARKETS, type MarketId } from "@/config/priceBook";
import PriceBookSection from "@/pages/admin/PriceBookSection";
import { PackageEditor } from "@/pages/deals/DealBuilder";
import { compute, emptySelection, formatMoney, quoteSummary, type QuoteSelection } from "@/services/pricing";

const MARKET_ORDER: MarketId[] = ["us", "we", "ch", "xk"];

/**
 * "How much would it cost?" in ten seconds, with the same pricing code as every quote, so the number said on a call
 * is the number on the quote. Sellers see what the client pays; founders also see the margin.
 */
const Calculator = () => {
  const me = useUser();
  const toast = useToast();
  const navigate = useNavigate();
  const [sel, setSel] = useState<QuoteSelection>(() => ({ ...emptySelection("us"), tiers: { rec: "rec_m" } }));
  const [picking, setPicking] = useState(false);
  const r = compute(sel);
  const fmt = (n: number) => formatMoney(n, sel.market);
  const pillt = (on: boolean) =>
    `h-9 rounded-full border px-3.5 text-[12.5px] font-medium transition-colors duration-200 ${on ? "border-lime/45 bg-lime/15 text-lime" : "border-line-strong text-text-2 hover:border-text-3 hover:text-text"}`;
  const options: { label: string; aria: string; on: boolean; set: (v: boolean) => void }[] = [
    { label: "Pilot (setup 40%, monthly −25%, first month free)", aria: "Pilot", on: sel.pilot, set: (v) => setSel({ ...sel, pilot: v }) },
    { label: "Rush (+25% setup)", aria: "Rush delivery", on: sel.rush, set: (v) => setSel({ ...sel, rush: v }) },
    { label: "Annual prepay (2 months free)", aria: "Annual prepay", on: sel.billing === "annual", set: (v) => setSel({ ...sel, billing: v ? "annual" : "monthly" }) },
  ];
  // The client-facing totals pop each time they change, like the mockup.
  const big: [string, string, string][] = [
    ["Setup, once", fmt(r.setup), "text-text"],
    ["Every month", fmt(r.monthly), "text-lime"],
    ["First-year value", fmt(r.firstYear), "text-text"],
  ];
  return (
    <section aria-label="Price calculator" className="flex flex-wrap items-start gap-[18px]">
      <div className="card flex min-w-0 flex-[1.6_1_520px] flex-col gap-4 p-[22px]">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="m-0 mr-auto text-[16px]">Calculator</h2>
          <div role="radiogroup" aria-label="Market" className="seg">
            {MARKET_ORDER.map((m) => (
              <button key={m} type="button" role="radio" aria-checked={sel.market === m} onClick={() => setSel({ ...sel, market: m })} className={sel.market === m ? "on" : ""}>
                {MARKETS[m].label}
              </button>
            ))}
          </div>
        </div>
        <PackageEditor sel={sel} onChange={setSel} />
        <div className="flex flex-wrap gap-2">
          {options.map((o) => (
            <button key={o.aria} type="button" role="switch" aria-checked={o.on} aria-label={o.aria} className={pillt(o.on)} onClick={() => o.set(!o.on)}>
              {o.label}
            </button>
          ))}
        </div>
      </div>
      <aside
        className="card flex flex-[1_1_300px] flex-col gap-3 self-start p-[22px] lg:sticky lg:top-4"
        style={{ background: "linear-gradient(160deg, color-mix(in srgb, var(--lime) 14%, transparent), color-mix(in srgb, var(--lime) 3%, transparent))", borderColor: "color-mix(in srgb, var(--lime) 28%, transparent)" }}
        aria-label="What the client pays"
      >
        <h2 className="m-0 text-[16px]">What the client pays</h2>
        <div className="flex flex-col">
          {big.map(([label, value, tone], n) => (
            <div key={label} className={`flex items-baseline gap-2.5 py-2 ${n ? "border-t border-line" : ""}`}>
              <span className="text-[13px] text-text-2">{label}</span>
              <b key={value} className={`pop-in num ml-auto font-display text-[26px] font-medium tracking-[-0.02em] ${tone}`}>
                {value}
              </b>
            </div>
          ))}
          <div className="flex items-baseline gap-2.5 border-t border-line py-2">
            <span className="text-[13px] text-text-2">Deposit to start (50% of setup)</span>
            <b key={r.setup} className="pop-in num ml-auto font-display text-[17px] font-medium">
              {fmt(r.setup / 2)}
            </b>
          </div>
          {r.mins ? (
            <div className="flex items-baseline gap-2.5 border-t border-line py-2">
              <span className="text-[13px] text-text-2">Minutes included</span>
              <b className="num ml-auto font-display text-[17px] font-medium">{r.mins.toLocaleString("en-US")}/mo</b>
            </div>
          ) : null}
          {me.role === "admin" ? (
            <div className="flex items-baseline gap-2.5 border-t border-line py-2">
              <span className="text-[13px] text-text-2">Gross margin on the monthly</span>
              <b className={`num ml-auto font-display text-[17px] font-medium ${r.margin >= 0.6 ? "text-mint" : r.margin >= 0.3 ? "text-amber" : "text-coral"}`}>{Math.round(r.margin * 100)}%</b>
            </div>
          ) : null}
        </div>
        <div className="flex flex-col gap-2">
          <button
            type="button"
            className="btn-outline"
            disabled={!r.lines.length}
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(quoteSummary(r, sel, "the client"));
                toast("Copied: paste it into an email or a chat", "good");
              } catch {
                toast("Couldn't copy here: select the numbers instead.", "error");
              }
            }}
          >
            Copy as text
          </button>
          {me.role !== "viewer" ? (
            <button type="button" className="btn-primary" disabled={!r.lines.length} onClick={() => setPicking(true)}>
              Turn into a quote for a lead…
            </button>
          ) : null}
        </div>
        <span className="text-[11.5px] text-text-3">Same prices and rules as every quote. Discounts are set on the deal (over your cap they need the other founder).</span>
      </aside>
      <LeadPicker open={picking} title="Quote for which lead?" onClose={() => setPicking(false)} onPick={(id) => navigate(`/deals/new?lead=${id}`)} />
    </section>
  );
};

/** Money › Prices and calculator: the calculator first, then the price book every quote is built from. */
const Prices = () => {
  const me = useUser();
  usePageChrome({ context: "Money · prices", action: { label: "Open deals", to: "/deals" } });
  return (
    <div className="flex flex-col gap-[18px]">
      <section className="flex flex-wrap items-end gap-x-6 gap-y-3.5">
        <div className="flex-[1_1_480px]">
          <h1 className="page-title m-0">Prices and calculator</h1>
          <p className="m-0 mt-2 max-w-[660px] text-[14px] text-text-3">Answer "how much?" on a call, then turn it into a quote in one click.</p>
        </div>
      </section>
      <Calculator />
      {me.role === "admin" ? <PriceBookSection /> : null}
    </div>
  );
};

export default Prices;
