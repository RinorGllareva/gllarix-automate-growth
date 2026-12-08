import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Route, Routes, useNavigate } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Avatar, EmptyState, KpiCard, SkeletonRows, StageChip } from "@/components/ui/primitives";
import { DEAL_STAGE_HUE, hueVar } from "@/config/colors";
import { data, DEAL_STAGE_LABEL, type DealRow, type DealStage, type DiscountApproval } from "@/data";
import { useRun } from "@/components/ui/actions";
import { since } from "@/lib/format";
import { toEurMinor } from "@/services/money";
import { formatMoney } from "@/services/pricing";
import { dealsSummary, formatByCurrency, groupByStage, quoteProgress, type QuoteProgress } from "@/services/deals";
import { DataTable } from "@/components/DataTable";
import { maybeCount, rv } from "@/lib/motion";
import { useCustomColumns } from "@/components/CustomFields";
import { ViewBar } from "@/components/ViewBar";
import type { ViewState } from "@/data";
import { applyView, EMPTY_VIEW, type ViewField } from "@/services/views";
import DealBuilder, { NewDeal } from "./DealBuilder";

const STEPS: { key: Exclude<QuoteProgress, "none">; label: string }[] = [
  { key: "draft", label: "Drafted" },
  { key: "sent", label: "Sent" },
  { key: "opened", label: "Opened" },
  { key: "paid", label: "Deposit paid" },
];
const ORDER: QuoteProgress[] = ["none", "draft", "sent", "opened", "paid"];

/** Four bars: drafted → sent → opened → paid. */
const QuoteDots = ({ p }: { p: QuoteProgress }) => {
  const reached = ORDER.indexOf(p);
  const label = p === "none" ? "No quote yet" : STEPS.find((s) => s.key === p)!.label;
  return (
    <span className="flex items-center gap-2" title={`Quote: ${label}`}>
      <span className="flex items-center gap-[3px]" aria-hidden="true">
        {STEPS.map((s, i) => (
          <span
            key={s.key}
            className="h-1 w-3.5 rounded-[2px] transition-colors duration-500"
            style={{ background: i < reached ? (p === "paid" ? hueVar("mint") : hueVar("lime")) : "var(--glass-3)" }}
          />
        ))}
      </span>
      <span className="truncate text-[12.5px] text-text-3">{label}</span>
    </span>
  );
};

/** What should happen next on this deal, in plain words. */
const nextStep = (r: DealRow, p: QuoteProgress, tz: string) => {
  if (r.deal.stage === "won") return { text: "Onboard the client", tone: "text-mint" };
  if (r.deal.stage === "lost") return { text: r.deal.lostReason ?? "Lost", tone: "text-text-3" };
  if (r.nextMeetingAt)
    return { text: `Meeting ${new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: tz }).format(new Date(r.nextMeetingAt))}`, tone: "text-blue" };
  return {
    none: { text: "Build the quote", tone: "text-gold" },
    draft: { text: "Send the quote", tone: "text-gold" },
    sent: { text: "Follow up: not opened yet", tone: "text-text-2" },
    opened: { text: "Ask for the deposit", tone: "text-lime" },
    paid: { text: "Mark won", tone: "text-mint" },
  }[p];
};

const thisMonth = () => new Date().toISOString().slice(0, 7);

/** Founders: discounts above the cap wait here for the other founder. */
const DiscountApprovals = ({ rows, onChanged }: { rows: DealRow[]; onChanged: () => void }) => {
  const run = useRun();
  const [pending, setPending] = useState<DiscountApproval[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const load = useCallback(() => data.pendingDiscounts().then(setPending, () => setPending([])), []);
  useEffect(() => {
    load();
    data.listUsers().then((u) => setNames(Object.fromEntries(u.map((x) => [x.id, x.name]))), () => undefined);
  }, [load]);
  if (!pending.length) return null;
  const company = (dealId: string) => rows.find((r) => r.deal.id === dealId)?.company.name ?? "A deal";
  return (
    <section
      aria-label="Discounts waiting for approval"
      className="card flex flex-col gap-2.5 border-gold/35 p-[22px]"
      style={{ background: "linear-gradient(160deg,color-mix(in srgb,var(--gold) 14%,transparent),color-mix(in srgb,var(--gold) 3%,transparent))" }}
    >
      <h2 className="m-0 mb-1 flex items-center gap-2.5 text-[16px]">
        <span className="grid h-7 w-7 place-items-center rounded-full bg-gold text-[12.5px] font-bold text-[#141311]">{pending.length}</span>{" "}
        discount{pending.length > 1 ? "s" : ""} waiting for your OK
      </h2>
      {pending.map((a, i) => (
        <div key={a.id} className="rv flex flex-wrap items-center gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition hover:bg-glass-2" style={rv(i)}>
          <Link to={`/deals/${a.dealId}`} className="min-w-0 flex-1 truncate transition-colors hover:text-lime">
            <span className="font-medium">{company(a.dealId)}</span>
            <span className="text-text-2">
              {" "}
              · {a.pct}% asked by {names[a.requestedBy] ?? "someone"}
              {a.note ? ` · "${a.note}"` : ""}
            </span>
          </Link>
          <button type="button" className="btn-primary btn-sm" onClick={async () => (await run(() => data.decideDiscount(a.id, true), `${a.pct}% approved`)) && (load(), onChanged())}>
            Approve
          </button>
          <button type="button" className="btn-outline btn-sm" onClick={async () => (await run(() => data.decideDiscount(a.id, false), "Discount rejected")) && (load(), onChanged())}>
            Reject
          </button>
        </div>
      ))}
    </section>
  );
};

const dealId = (r: DealRow) => r.deal.id;

/** /deals: every deal grouped by stage, with what the client pays, where the quote is and the next step. */
const DealsList = () => {
  const user = useUser();
  const navigate = useNavigate();
  const [rows, setRows] = useState<DealRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<ViewState>(EMPTY_VIEW);
  const [showClosed, setShowClosed] = useState(false);
  const custom = useCustomColumns<DealRow>("deal", rows, dealId);
  const [folded, setFolded] = useState<Set<DealStage>>(new Set());
  useEffect(() => {
    data.listDeals().then(setRows).catch((e: Error) => setError(e.message));
  }, []);
  usePageChrome({ context: rows ? `${rows.length} deals` : "Deals" });

  const summary = useMemo(() => (rows ? dealsSummary(rows, thisMonth()) : null), [rows]);

  if (error) return <EmptyState title={error} />;
  if (!rows || !summary) return <SkeletonRows rows={8} />;

  const fields: ViewField<DealRow>[] = [
    {
      key: "brand",
      label: "Brand",
      type: "select",
      options: [
        { value: "gllarix", label: "Gllarix" },
        { value: "arcadian", label: "Arcadian" },
      ],
      get: (r) => r.deal.brand,
    },
    { key: "stage", label: "Stage", type: "select", options: Object.entries(DEAL_STAGE_LABEL).map(([value, label]) => ({ value, label })), get: (r) => r.deal.stage },
    ...(user.role === "admin" || user.role === "viewer" ? [{ key: "owner", label: "Owner", type: "select" as const, get: (r: DealRow) => r.ownerName ?? "—" }] : []),
    { key: "market", label: "Market", type: "select", get: (r) => r.deal.market.toUpperCase() },
    { key: "pilot", label: "Pilot", type: "select", options: [{ value: "yes", label: "Pilot" }, { value: "no", label: "Not a pilot" }], get: (r) => (r.deal.pilot ? "yes" : "no") },
    { key: "setup", label: "Setup (EUR)", type: "number", get: (r) => toEurMinor(r.deal.setupMinor, r.deal.currency) / 100 },
    { key: "updated", label: "Updated", type: "date", get: (r) => r.deal.updatedAt.slice(0, 10) },
    ...custom.viewFields,
  ];
  // A stage filter shows those stages whatever their age; otherwise lost and older won deals hide unless asked for.
  const stageFiltered = view.filters.some((f) => f.key === "stage" && f.values?.length);
  const shown = applyView(rows, view, fields, (r) => `${r.company.name} ${r.contactName ?? ""}`).filter(
    (r) => stageFiltered || ((showClosed || r.deal.stage !== "lost") && (showClosed || r.deal.stage !== "won" || (r.deal.wonAt ?? "").slice(0, 7) === thisMonth())),
  );
  const groups = groupByStage(shown);
  const clear = () => {
    setView(EMPTY_VIEW);
    setShowClosed(true);
  };

  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-end gap-x-8 gap-y-4 px-1 pt-1.5">
        <div className="flex min-w-0 flex-[1_1_480px] flex-col gap-2.5">
          <h1 className="page-title m-0">Deals and quotes</h1>
          <p className="m-0 max-w-[660px] text-[14px] leading-[1.55] text-text-3">Every deal, what the client pays, where its quote is and what to do next. Open a deal to build or send its quote.</p>
        </div>
        {user.role !== "viewer" ? (
          <Link to="/deals/new" className="btn-light">
            + New deal
          </Link>
        ) : null}
      </div>

      {user.role === "admin" ? <DiscountApprovals rows={rows} onChanged={() => data.listDeals().then(setRows)} /> : null}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5">
        {/* Highlight tile: the blue-tinted open pipeline (mockup). */}
        <div
          className="card hov rv flex flex-col gap-2 border-blue/30 p-5"
          style={{ ...rv(0), background: "linear-gradient(160deg,color-mix(in srgb,var(--blue) 16%,transparent),color-mix(in srgb,var(--blue) 3%,transparent))" }}
        >
          <span className="text-[12.5px] text-blue">Open pipeline · setup</span>
          <span className={`font-display ${formatByCurrency(summary.openSetup, true).length > 8 ? "text-[30px]" : "text-[34px]"} font-medium leading-[1.05] tracking-[-0.03em] tabular-nums`}>{maybeCount(formatByCurrency(summary.openSetup, true))}</span>
          <span className="text-[12px] leading-[1.4] text-blue">
            {summary.openCount} open deals · {formatByCurrency(summary.openMonthly, true)}/mo recurring
          </span>
        </div>
        <KpiCard title="Won this month" value={String(summary.wonThisMonth)} caption={summary.wonThisMonth ? `${formatByCurrency(summary.wonMonthly, true)}/mo added` : "Nothing yet"} tone="cyan" />
        <KpiCard title="Waiting on the client" value={String(summary.waitingOnClient)} caption="Quote sent, deposit not paid" tone="amber" />
        <KpiCard title="Average setup" value={formatByCurrency(summary.avgSetup, true)} caption="Across open deals" />
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <ViewBar page="deals" fields={fields} rows={rows} value={view} onChange={setView} placeholder="Search company or contact" />
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-[13px] text-text-2">
          <input type="checkbox" className="h-[18px] w-[18px] accent-lime" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} />
          Show lost and older won deals
        </label>
      </div>

      {groups.length ? (
        <DataTable<DealRow>
          id="deals"
          label="Deals"
          minWidth={1060}
          rowKey={(r) => r.deal.id}
          rowHref={(r) => `/deals/${r.deal.id}`}
          groups={groups.map((g) => ({
            key: g.stage,
            header: (
              <>
                <StageChip hue={DEAL_STAGE_HUE[g.stage]}>{DEAL_STAGE_LABEL[g.stage]}</StageChip>
                <span className="text-text-3">{g.rows.length}</span>
              </>
            ),
            rows: g.rows,
          }))}
          collapsed={folded as Set<string>}
          onToggleGroup={(k) => setFolded((f) => (f.has(k as DealStage) ? new Set([...f].filter((x) => x !== k)) : new Set([...f, k as DealStage])))}
          columns={[
            {
              key: "company",
              header: "Company",
              width: "minmax(0,1.6fr)",
              sortValue: (r) => r.company.name.toLowerCase(),
              render: (r) => (
                <span className="flex min-w-0 flex-col gap-0.5">
                  <Link to={`/deals/${r.deal.id}`} className="truncate font-medium transition-colors hover:text-lime">
                    {r.company.name}
                  </Link>
                  <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-text-3">
                    <span className={`font-semibold ${r.deal.brand === "gllarix" ? "text-lime" : "text-blue"}`}>{r.deal.brand === "gllarix" ? "Gllarix" : "Arcadian"}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{r.contactName ?? "No contact yet"}</span>
                  </span>
                </span>
              ),
            },
            {
              key: "pays",
              header: "Client pays",
              width: "minmax(0,1fr)",
              hideable: true,
              // Dollars and euros compared at the planning rate.
              sortValue: (r) => toEurMinor(r.deal.setupMinor, r.deal.currency),
              render: (r) => (
                <span className="flex min-w-0 flex-col">
                  <span className="num truncate">
                    <span className="font-semibold">{formatMoney(r.deal.setupMinor / 100, r.deal.market)}</span> <span className="font-sans text-[12px] text-text-3">setup</span>
                  </span>
                  <span className="num mt-0.5 truncate text-[12px] text-text-3">
                    {formatMoney(r.deal.monthlyMinor / 100, r.deal.market)}/mo{r.deal.pilot ? " · pilot" : ""}
                  </span>
                </span>
              ),
            },
            { key: "quote", header: "Quote", width: "170px", hideable: true, render: (r) => <QuoteDots p={quoteProgress(r)} /> },
            {
              key: "next",
              header: "Next step",
              width: "minmax(0,1.1fr)",
              hideable: true,
              render: (r) => {
                const ns = nextStep(r, quoteProgress(r), user.timezone);
                return <span className={`block truncate font-medium ${ns.tone}`}>{ns.text}</span>;
              },
            },
            {
              key: "owner",
              header: "Owner",
              width: "120px",
              hideable: true,
              sortValue: (r) => r.ownerName ?? "~",
              render: (r) => (
                <span className="flex min-w-0 items-center gap-2 text-text-2">
                  {r.ownerName ? <Avatar id={r.deal.ownerId} name={r.ownerName} size={24} /> : null}
                  <span className="truncate">{r.ownerName?.split(" ")[0] ?? "—"}</span>
                </span>
              ),
            },
            {
              key: "updated",
              header: "Updated",
              width: "72px",
              align: "right",
              hideable: true,
              sortValue: (r) => r.deal.updatedAt,
              render: (r) => <span className="num text-[12px] text-text-3">{since(r.deal.updatedAt)}</span>,
            },
            ...custom.columns,
          ]}
        />
      ) : (
        <EmptyState
          title={rows.length ? "No deals match these filters." : "No deals yet. They open when a meeting is booked, or from a lead's Create deal."}
          action={
            rows.length ? (
              <button type="button" className="btn-outline" onClick={clear}>
                Clear filters
              </button>
            ) : (
              <button type="button" className="btn-outline" onClick={() => navigate("/leads")}>
                Go to leads
              </button>
            )
          }
        />
      )}
    </div>
  );
};

/** /deals, /deals/new?lead=…, /deals/:id */
const DealsModule = () => (
  <Routes>
    <Route index element={<DealsList />} />
    <Route path="new" element={<NewDeal />} />
    <Route path=":id" element={<DealBuilder />} />
  </Routes>
);

export default DealsModule;
