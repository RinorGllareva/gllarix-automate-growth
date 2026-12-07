import { useCallback, useEffect, useState } from "react";
import { useDeleteWithUndo } from "@/components/ui/actions";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Modal, useToast } from "@/components/ui/overlay";
import { EmptyState, Icon, ICONS, SkeletonRows } from "@/components/ui/primitives";
import { COUNTRY_RULES } from "@/config/countryRules";
import { COMPETITOR_CHECK_DAYS, OUR_PRICE } from "@/config/marketing";
import { data, type Competitor, type MarketRow } from "@/data";
import { tableDate } from "@/lib/format";
import { rv } from "@/lib/motion";

const DAY = 86_400_000;

/** Cold call / cold email per market, from the country rules Atlas enforces. */
const channelRule = (countries: string[]) => {
  const rules = countries.map((c) => COUNTRY_RULES[c]).filter(Boolean);
  if (!rules.length) return { call: "Check", email: "Check", notes: "No rule configured yet" };
  const call = rules.every((r) => r.call) ? "Yes" : rules.some((r) => r.call) ? "Some" : "No";
  const email = rules.every((r) => r.email === true) ? "Yes" : rules.every((r) => r.email === false) ? "No" : "Limited";
  return { call, email, notes: [...new Set(rules.map((r) => r.notes))].join(" · ") };
};
const ruleChip = (v: string) => (v === "Yes" ? "bg-lime/15 text-lime" : v === "No" ? "bg-peach/20 text-peach-2" : "bg-gold/[0.18] text-gold");
const rowDelay = (i: number) => ({ animationDelay: `${250 + i * 35}ms` });

/** Growth › Market and competitors: target markets with live numbers and channel rules, and the competitor price map. */
const Markets = () => {
  const toast = useToast();
  const [home, setHome] = useState<{ markets: MarketRow[]; competitors: Competitor[]; canEdit: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [brand, setBrand] = useState<Competitor["brand"]>("gllarix");
  const [edit, setEdit] = useState<Partial<Competitor> | null>(null);
  usePageChrome({ context: "Growth · market and competitors" });
  const remove = useDeleteWithUndo();

  const load = useCallback(() => data.marketsHome().then(setHome, (e: Error) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  if (error) return <EmptyState title={error} />;
  if (!home) return <SkeletonRows rows={8} />;
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) toast(ok, "good");
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const stale = (c: Competitor) => Date.now() - new Date(c.lastCheckedAt).getTime() > COMPETITOR_CHECK_DAYS * DAY;
  const comps = home.competitors.filter((c) => c.brand === brand);
  const due = home.competitors.filter(stale).length;
  const markets = [...home.markets].sort((a, b) => a.priority - b.priority);

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0 flex-[1_1_480px]">
          <h1 className="page-title m-0">Market and competitors</h1>
          <p className="mb-0 mt-2 max-w-[660px] text-[14px] text-text-3">
            Where we sell, who sells there and which channels are allowed, with what Atlas sees in each market. Competitor prices are checked by hand every quarter until the price monitor exists.
          </p>
        </div>
      </header>

      <section aria-label="Markets" className="card flex min-w-0 flex-col px-3.5 pb-2.5 pt-[18px]">
        <div className="flex flex-col gap-0.5 px-1.5 pb-2">
          <h2 className="m-0 text-[16px]">Markets</h2>
          <span className="text-[12.5px] text-text-3">One national price in the US: states are for targeting, not pricing.</span>
        </div>
        <div className="overflow-x-auto">
          <table className="glass-table w-full min-w-[1120px] border-collapse text-[13.5px]">
            <thead>
              <tr>
                <th>Prio</th>
                <th>Market</th>
                <th>Brand</th>
                <th>Language</th>
                <th>vs CET</th>
                <th>Who sells</th>
                <th>Price level</th>
                <th>Cold call · email</th>
                <th className="!text-right">Leads</th>
                <th className="!text-right">Mtgs 30d</th>
                <th className="!text-right">Open</th>
                <th className="!text-right">Won</th>
              </tr>
            </thead>
            <tbody>
              {markets.map((m, i) => {
                const r = channelRule(m.countries);
                return (
                  <tr key={m.key} className="fade-up" style={rowDelay(i)}>
                    <td>
                      <span className={`grid h-6 w-6 place-items-center rounded-full text-[11px] font-bold ${m.priority === 1 ? "bg-lime/[0.18] text-lime" : "bg-glass-2 text-text-3"}`}>{m.priority}</span>
                    </td>
                    <td className="whitespace-nowrap font-medium">{m.name}</td>
                    <td className="text-[12.5px]">{m.brand}</td>
                    <td className="text-[12.5px] text-text-2">{m.language}</td>
                    <td className="num whitespace-nowrap">{m.tz}</td>
                    <td className="text-[12.5px]">{m.whoSells}</td>
                    <td className="whitespace-nowrap">{m.priceLevel}</td>
                    <td title={r.notes}>
                      <span className="flex flex-wrap gap-1">
                        <span className={`chip ${ruleChip(r.call)}`}>{r.call}</span>
                        <span className={`chip ${ruleChip(r.email)}`}>{r.email}</span>
                      </span>
                    </td>
                    <td className="num whitespace-nowrap text-right">{m.leads}</td>
                    <td className="num whitespace-nowrap text-right">{m.meetings30d}</td>
                    <td className="num whitespace-nowrap text-right">{m.openDeals}</td>
                    <td className={`num whitespace-nowrap text-right font-semibold ${m.won ? "text-lime" : ""}`}>{m.won}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-label="Competitors" className="card flex min-w-0 flex-col gap-2.5 px-3.5 pb-2.5 pt-[18px]">
        <div className="flex flex-wrap items-center gap-2.5 px-1.5">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <h2 className="m-0 text-[16px]">Competitor map</h2>
          </div>
          <span className={`chip ${due ? "bg-gold/[0.18] text-gold" : "bg-lime/15 text-lime"}`}>
            {due ? `${due} price${due > 1 ? "s are" : " is"} older than a quarter: check ${due > 1 ? "them" : "it"}.` : "All prices checked this quarter."}
          </span>
          <div role="radiogroup" aria-label="Brand" className="seg">
            {(["gllarix", "arcadian"] as const).map((b) => (
              <button key={b} type="button" role="radio" aria-checked={brand === b} onClick={() => setBrand(b)} className={brand === b ? "on" : ""}>
                {b === "gllarix" ? "Gllarix (AI receptionist)" : "Arcadian (3D property)"}
              </button>
            ))}
          </div>
          {home.canEdit ? (
            <button type="button" className="btn-light btn-sm" onClick={() => setEdit({ brand, name: "", type: "", priceSeen: "", howWeWin: "" })}>
              <Icon d={ICONS.plus} size={15} /> Competitor
            </button>
          ) : null}
        </div>
        <div className="mx-1.5 flex flex-wrap items-center gap-2 rounded-[14px] border border-lime/[0.22] bg-lime/[0.08] px-3.5 py-3 text-[13px]">
          <span className="text-text-2">Our price</span>
          <span className="text-text-3">·</span>
          <span className="num font-medium">{OUR_PRICE[brand]}</span>
        </div>
        <div className="overflow-x-auto">
          <table key={brand} className="glass-table w-full min-w-[980px] border-collapse text-[13.5px]">
            <thead>
              <tr>
                <th>Competitor</th>
                <th>Type</th>
                <th>Price seen</th>
                <th>How we win</th>
                <th>Last checked</th>
              </tr>
            </thead>
            <tbody>
              {comps.map((c, i) => (
                <tr key={c.id} className="fade-up" style={rowDelay(i)}>
                  <td>
                    <span className="flex flex-col">
                      <span className="font-medium">{c.name}</span>
                      {c.source ? (
                        <a href={c.source} target="_blank" rel="noopener noreferrer" className="truncate text-[12px] text-lime hover:underline">
                          Pricing page ↗
                        </a>
                      ) : null}
                    </span>
                  </td>
                  <td className="text-text-2">{c.type}</td>
                  <td className="num">{c.priceSeen}</td>
                  <td className="text-[12.5px]">{c.howWeWin}</td>
                  <td>
                    <span className="flex flex-col items-start gap-1">
                      <span className={`num text-[12.5px] ${stale(c) ? "text-gold" : "text-text-3"}`}>
                        {stale(c) ? "⚠ " : ""}
                        {tableDate(c.lastCheckedAt)}
                      </span>
                      {home.canEdit ? (
                        <span className="flex gap-2.5 text-[12px]">
                          <button type="button" className="font-medium text-lime hover:underline" onClick={() => run(() => data.markCompetitorChecked(c.id), `${c.name} checked`)}>
                            Checked today
                          </button>
                          <button type="button" className="text-text-3 hover:text-text" onClick={() => setEdit(c)}>
                            Edit
                          </button>
                          <button type="button" className="text-text-3 hover:text-coral" onClick={() => remove(c.name, () => data.deleteCompetitor(c.id), load)}>
                            Delete
                          </button>
                        </span>
                      ) : null}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section aria-label="Account rules" className="card flex flex-col gap-2.5 p-[22px]">
        <h2 className="m-0 text-[16px]">Account rules</h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2.5">
          {["No client above 25% of MRR.", "At most 2 pilots per brand.", "Every pilot gives a case study.", "Health under 60 → a call within 48 h (Clients)."].map((t, i) => (
            <span key={t} className="rv flex items-center gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition hover:translate-x-1 hover:bg-glass-2" style={rv(i)}>
              <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-glass-2 text-[12.5px] font-bold text-text-2">{i + 1}</span>
              {t}
            </span>
          ))}
        </div>
      </section>

      <Modal open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? `Edit ${edit.name}` : "New competitor"} width={620}>
        {edit ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              await run(() => data.saveCompetitor({ ...edit, name: edit.name ?? "", brand: edit.brand ?? brand }), "Competitor saved");
              setEdit(null);
            }}
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2">
                <span className="field-label">Name</span>
                <input className="input" required value={edit.name ?? ""} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
              </label>
              <label className="flex flex-col gap-2">
                <span className="field-label">Type</span>
                <input className="input" value={edit.type ?? ""} onChange={(e) => setEdit({ ...edit, type: e.target.value })} />
              </label>
            </div>
            <label className="flex flex-col gap-2">
              <span className="field-label">Price seen</span>
              <input className="input" value={edit.priceSeen ?? ""} onChange={(e) => setEdit({ ...edit, priceSeen: e.target.value })} />
            </label>
            <label className="flex flex-col gap-2">
              <span className="field-label">How we win</span>
              <input className="input" value={edit.howWeWin ?? ""} onChange={(e) => setEdit({ ...edit, howWeWin: e.target.value })} />
            </label>
            <label className="flex flex-col gap-2">
              <span className="field-label">Pricing page (link)</span>
              <input className="input" type="url" value={edit.source ?? ""} onChange={(e) => setEdit({ ...edit, source: e.target.value || null })} />
            </label>
            <span className="text-[12px] text-text-3">Saving counts as a price check today.</span>
            <button type="submit" className="btn-primary">
              Save
            </button>
          </form>
        ) : null}
      </Modal>
    </div>
  );
};

export default Markets;
