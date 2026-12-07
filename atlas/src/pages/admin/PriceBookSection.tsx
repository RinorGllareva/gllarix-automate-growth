import { useState } from "react";
import {
  ANNUAL_PAID,
  BRANDS,
  BUNDLE,
  BY_ID,
  COMM_MIN,
  COMM_MONTHS,
  COMM_PCT,
  CROSS,
  DISCOUNT_SELF_MAX,
  MARKETS,
  PILOT_MONTHLY,
  PILOT_SETUP,
  PILOTS_PER_BRAND,
  PRICE_BOOK_VERSION,
  RUSH,
} from "@/config/priceBook";
import { data, type ParityResult } from "@/data";
import { rv } from "@/lib/motion";

/** Admin › Price book (admin/06_PRICE_BOOK.md): the active version, market levels, discount rules and the parity check. */
const PriceBookSection = () => {
  const [parity, setParity] = useState<ParityResult[] | null>(null);
  const rules: [string, string][] = [
    ["Never Miss a Job bundle", `−${BUNDLE.pct}% Gllarix monthly with a receptionist + ${BUNDLE.need.map((id) => BY_ID[id]?.name ?? id).join(" + ")}`],
    ["Landing page with Gllarix", `−${CROSS.pct}% page setup with any receptionist`],
    ["Rush", `+${RUSH * 100}% setup`],
    ["Pilot", `setup ×${PILOT_SETUP}, monthly ×${PILOT_MONTHLY} for 12 months, first month free · max ${PILOTS_PER_BRAND} per brand`],
    ["Extra discount", `BDR none · admin/closer up to ${DISCOUNT_SELF_MAX}% · more needs both founders`],
    ["Annual prepay", `12 months for the price of ${ANNUAL_PAID}`],
    ["Commission", `${COMM_PCT * 100}% of setup (min ${COMM_MIN}) + ${COMM_PCT * 100}% of monthly for ${COMM_MONTHS} months, on cash collected · 30-day clawback`],
  ];

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0 flex-[1_1_480px]">
          <h1 className="page-title m-0">Price book {PRICE_BOOK_VERSION}</h1>
          <p className="mb-0 mt-2 max-w-[660px] text-[14px] text-text-3">New versions (copy, edit, activate with a second admin's OK) arrive when the price book moves to the database.</p>
        </div>
        <button type="button" className="btn-outline" onClick={() => data.parityCheck().then(setParity)}>
          Parity check
        </button>
      </header>

      {parity ? (
        <section aria-label="Parity check" className="card pop-in flex flex-col gap-1.5 p-[22px]">
          <h2 className="m-0 flex items-center gap-2 pb-2 text-[16px]">
            Parity ·{" "}
            <span className={`chip ${parity.every((p) => p.pass) ? "bg-lime/15 text-lime" : "bg-peach/20 text-peach-2"}`}>{parity.every((p) => p.pass) ? "all pass" : "FAILING"}</span>
          </h2>
          {parity.map((p, i) => (
            <div key={p.name} className="rv grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 rounded-[14px] bg-glass px-3 py-2.5 text-[13px]" style={rv(i)}>
              <span>{p.name}</span>
              <span className="num text-text-2">
                {p.actual.setup.toLocaleString("en-US")} + {p.actual.monthly}/mo
              </span>
              <span className={`chip ${p.pass ? "bg-lime/15 text-lime" : "bg-peach/20 text-peach-2"}`}>{p.pass ? "Pass" : `Expected ${p.expected.setup} + ${p.expected.monthly}`}</span>
            </div>
          ))}
          <span className="pt-2 text-[11.5px] text-text-3">The test suite also runs pricing/price-calculator.html's own compute() against 300 random quotes.</span>
        </section>
      ) : null}

      <div className="flex flex-wrap items-start gap-[18px]">
        <section aria-label="Market levels" className="card flex min-w-0 flex-[1_1_320px] flex-col gap-1.5 p-[22px]">
          <h2 className="m-0 pb-2 text-[16px]">Market levels</h2>
          {Object.values(MARKETS).map((m, i) => (
            <div key={m.id} className="rv flex items-center justify-between gap-4 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition hover:translate-x-1 hover:bg-glass-2" style={rv(i)}>
              <span>{m.label}</span>
              <span className="num font-medium text-text-2">
                {Math.round(m.mult * 100)}% · {m.currency}
              </span>
            </div>
          ))}
          <span className="pt-2 text-[11.5px] text-text-3">Gulf market: open (Dubai deals use Western Europe until it's set).</span>
        </section>

        <section aria-label="Discount rules" className="card flex min-w-0 flex-[1.5_1_460px] flex-col gap-1.5 p-[22px]">
          <h2 className="m-0 pb-2 text-[16px]">Rules, in this order</h2>
          {rules.map(([k, v], i) => (
            <div key={k} className="rv flex items-start gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition hover:translate-x-1 hover:bg-glass-2" style={rv(i)}>
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-glass-2 text-[12.5px] font-bold text-text-2">{i + 1}</span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="font-medium">{k}</span>
                <span className="text-[12.5px] text-text-3">{v}</span>
              </span>
            </div>
          ))}
        </section>
      </div>

      {BRANDS.map((b) => (
        <section key={b.id} aria-label={b.name} className="card min-w-0 overflow-x-auto px-3.5 pb-2.5 pt-[18px]">
          <div className="px-1.5 pb-2">
            <h2 className="m-0 text-[16px]">{b.name}</h2>
          </div>
          <div className="grid min-w-[760px] grid-cols-[80px_minmax(0,1.4fr)_minmax(0,1fr)_80px_80px_80px_60px_minmax(0,1fr)] gap-3 px-2 py-3 text-[12px] font-medium text-text-3">
            <span>Code</span>
            <span>Name</span>
            <span>Group</span>
            <span>Setup</span>
            <span>Monthly</span>
            <span>Minutes</span>
            <span>Max</span>
            <span>Rules</span>
          </div>
          {b.groups.flatMap((g) =>
            (g.items ?? []).map((it) => (
              <div key={it.id} className="grid min-w-[760px] grid-cols-[80px_minmax(0,1.4fr)_minmax(0,1fr)_80px_80px_80px_60px_minmax(0,1fr)] items-center gap-3 border-t border-line-soft px-2 py-[11px] text-[13.5px] transition-colors hover:bg-glass">
                <span className="font-mono text-[12px] text-text-3">{it.id}</span>
                <span className="truncate">{it.name}</span>
                <span className="truncate text-text-2">{g.title}</span>
                <span className="num">{it.setup.toLocaleString("en-US")}</span>
                <span className="num">{it.monthly}</span>
                <span className="num text-text-2">{it.mins?.toLocaleString("en-US") ?? "—"}</span>
                <span className="num text-text-2">{it.max ?? "—"}</span>
                <span className="truncate text-[12px] text-text-3">
                  {[it.requires || g.requires ? `needs ${it.requires || g.requires}` : null, it.includedWith ? `included with ${it.includedWith.join(", ")}` : null, it.warn ? "check before selling" : null].filter(Boolean).join(" · ") || "—"}
                </span>
              </div>
            )),
          )}
        </section>
      ))}
    </div>
  );
};

export default PriceBookSection;
