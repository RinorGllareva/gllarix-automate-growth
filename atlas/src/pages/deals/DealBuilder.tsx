import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Modal, useToast } from "@/components/ui/overlay";
import { Avatar, BrandChip, EmptyState, Icon, ICONS, SkeletonRows, StageChip, Toggle } from "@/components/ui/primitives";
import { DEAL_STAGE_HUE } from "@/config/colors";
import { BRANDS, BY_ID, DISCOUNT_HARD_MAX, MARKETS, PRICE_BOOK_VERSION, type MarketId } from "@/config/priceBook";
import { LOST_REASONS } from "@/config/targets";
import { AccessError, BDR_MAX_STAGE, data, DEAL_STAGE_LABEL, DEAL_STAGES, type Brand, type DealDetail, type DealStage, type Quote } from "@/data";
import { tableDate } from "@/lib/format";
import { compute, formatMoney, itemAvailable, itemIncluded, quoteSummary, type QuoteSelection } from "@/services/pricing";
import { Forbidden } from "@/pages/StatusPages";
import LinkedTasks from "@/components/LinkedTasks";
import { CustomFieldsPanel } from "@/components/CustomFields";
import { ActivityTimeline, InlineSelect, PropertyRow, RecordPage } from "@/components/record/Record";
import RecordFiles from "@/components/RecordFiles";
import ContractPanel from "./ContractPanel";
import LeadPicker from "@/components/LeadPicker";
import { Field, RowMenu, useDeleteWithUndo, useRun } from "@/components/ui/actions";
import { askAboutHref } from "@/lib/askAbout";
import { canAccess } from "@/lib/nav";
import { rv } from "@/lib/motion";

/** The prototype's .step: round − / + buttons on a glass pill. */
const STEP_BTN = "grid h-[30px] w-[30px] place-items-center rounded-full bg-glass-2 text-[15px] text-text transition hover:bg-glass-3 active:scale-[.88] disabled:cursor-not-allowed disabled:opacity-40";

const MARKET_ORDER: MarketId[] = ["us", "we", "ch", "xk"];

/** The price book, inline: tiers are radio cards, add-ons have − / + steppers, custom work takes build days. */
export const PackageEditor = ({ sel, onChange }: { sel: QuoteSelection; onChange: (s: QuoteSelection) => void }) => {
  const [brand, setBrand] = useState(BRANDS[0].id);
  const b = BRANDS.find((x) => x.id === brand)!;
  return (
    <div className="flex flex-col gap-4">
      <div role="tablist" aria-label="Brand" className="seg self-start">
        {BRANDS.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={brand === x.id} onClick={() => setBrand(x.id)}>
            {x.name}
          </button>
        ))}
      </div>
      {b.groups.map((g) => (
        <div key={g.id} className="fade-up flex flex-col gap-2.5">
          <span className="text-[13.5px] font-medium">
            {g.title} <span className="font-normal text-text-3">· {g.sub}</span>
          </span>
          {g.type === "tier" ? (
            <div className="grid gap-2.5 sm:grid-cols-2">
              {g.items!.map((it) => {
                const on = sel.tiers[g.id] === it.id;
                return (
                  <button
                    key={it.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => {
                      const tiers = { ...sel.tiers };
                      if (on) delete tiers[g.id];
                      else tiers[g.id] = it.id;
                      onChange({ ...sel, tiers });
                    }}
                    className={`flex flex-col gap-1.5 rounded-[18px] border p-4 text-left text-[13px] transition-all duration-300 ease-ease hover:-translate-y-0.5 ${on ? "border-lime/50 bg-lime/10 ring-[3px] ring-lime/15" : "border-line bg-glass hover:border-line-strong"}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="font-medium">
                        {it.name} {it.badge ? <span className="chip ml-1 bg-lime/15 text-lime">{it.badge}</span> : null}
                      </span>
                      {on ? (
                        <span className="pop-in grid h-5 w-5 place-items-center rounded-full bg-lime text-[#141311]">
                          <Icon d="M5 12l5 5L20 7" size={12} />
                        </span>
                      ) : null}
                    </span>
                    {it.note ? <span className="text-[12px] text-text-3">{it.note}</span> : null}
                    <span className="num text-[12.5px] text-text-2">
                      {it.setup.toLocaleString("en-US")} setup · {it.monthly}/mo
                    </span>
                  </button>
                );
              })}
            </div>
          ) : g.type === "addon" ? (
            <div className="flex flex-col gap-1.5">
              {g.items!.map((it) => {
                const avail = itemAvailable(sel, g.id, it.id);
                const incl = itemIncluded(sel, it.id);
                const q = sel.qty[it.id] ?? 0;
                const max = it.max ?? 1;
                return (
                  <div key={it.id} className={`flex items-center gap-3 rounded-[14px] border px-3 py-2.5 text-[13px] transition-colors ${q > 0 ? "border-lime/45 bg-lime/10" : "border-line bg-glass"} ${!avail ? "opacity-50" : ""}`}>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span>
                        {it.name}
                        {it.warn ? <span className="chip ml-2 bg-gold/15 text-gold">Check first</span> : null}
                      </span>
                      <span className="text-[12px] text-text-3">
                        {incl ? "Included with the chosen receptionist" : !avail ? `Needs ${(it.requires ?? g.requires) === "lp" ? "a landing page" : "a 3D product"} first` : it.note ?? ""}
                      </span>
                    </span>
                    <span className="num shrink-0 text-[12px] text-text-2">
                      {it.setup.toLocaleString("en-US")} · {it.monthly}/mo
                    </span>
                    {incl ? (
                      <span className="w-[104px] text-right text-[12px] font-medium text-mint">Included</span>
                    ) : (
                      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-glass-2 p-[3px]">
                        <button type="button" aria-label={`Fewer ${it.name}`} className={STEP_BTN} disabled={!avail || q === 0} onClick={() => onChange({ ...sel, qty: { ...sel.qty, [it.id]: q - 1 } })}>
                          −
                        </button>
                        <span className="num min-w-[18px] text-center text-[13px] font-semibold">{q}</span>
                        <button type="button" aria-label={`More ${it.name}`} className={STEP_BTN} disabled={!avail || q >= max} onClick={() => onChange({ ...sel, qty: { ...sel.qty, [it.id]: q + 1 } })}>
                          +
                        </button>
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <label className="flex items-center gap-3 rounded-[14px] border border-line bg-glass px-3 py-2.5 text-[13px]">
              <span className="flex-1 text-text-2">{g.note}</span>
              Build days
              <input type="number" min={0} max={200} className="input h-9 w-20 rounded-full text-center" value={sel.days} onChange={(e) => onChange({ ...sel, days: Math.max(0, Number(e.target.value) || 0) })} />
            </label>
          )}
        </div>
      ))}
    </div>
  );
};

/** Build → Sent → Opened → Accepted → Paid, with dates. */
const Stepper = ({ q, dirty }: { q: Quote | null; dirty: boolean }) => {
  const steps = [
    { label: q ? `Quote v${q.version} saved` : "Build the quote", at: q?.createdAt ?? null, done: Boolean(q) && !dirty },
    { label: "Sent", at: q?.sentAt ?? null, done: Boolean(q?.sentAt) },
    { label: "Opened", at: q?.openedAt ?? null, done: Boolean(q?.openedAt) },
    { label: q?.acceptedByName ? `Accepted by ${q.acceptedByName}` : "Accepted", at: q?.acceptedAt ?? null, done: Boolean(q?.acceptedAt) },
    { label: "Deposit paid", at: q?.paidAt ?? null, done: Boolean(q?.paidAt) },
  ];
  const current = steps.findIndex((s) => !s.done);
  return (
    <ol aria-label="Quote progress" className="m-0 grid list-none grid-cols-5 gap-2.5 p-0">
      {steps.map((s, i) => (
        <li key={s.label} aria-current={i === current ? "step" : undefined} className="rv flex min-w-0 flex-col gap-2" style={rv(i)}>
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full text-[11px] font-bold transition-colors duration-300 ${s.done ? "bg-lime text-[#141311]" : i === current ? "border-[1.5px] border-blue text-blue" : "border-[1.5px] border-line-strong text-text-3"}`}
            >
              {s.done ? "✓" : i + 1}
            </span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-glass-2">
              <span
                className="block h-full rounded-full transition-[width] duration-700 ease-ease"
                style={{ width: s.done ? "100%" : i === current ? "40%" : "0%", background: s.done ? "var(--lime)" : "var(--blue)" }}
              />
            </span>
          </span>
          <span className={`truncate text-[12.5px] font-medium ${s.done ? "text-text" : i === current ? "text-blue" : "text-text-3"}`}>{s.label}</span>
          <span className="num text-[11.5px] text-text-3">{s.at ? tableDate(s.at) : i === current ? "Next" : "—"}</span>
        </li>
      ))}
    </ol>
  );
};

const Section = ({ step, title, help, children, action }: { step?: string; title: string; help?: string; children: ReactNode; action?: ReactNode }) => (
  <section aria-label={title} className="card flex flex-col gap-4 p-[22px]">
    <div className="flex items-start justify-between gap-3">
      <div className="flex items-start gap-3">
        {step ? <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-glass-2 text-[12.5px] font-bold text-text-2">{step}</span> : null}
        <div className="flex flex-col gap-0.5">
          <h2 className="m-0 text-[16px] leading-7">{title}</h2>
          {help ? <span className="text-[13px] text-text-3">{help}</span> : null}
        </div>
      </div>
      {action}
    </div>
    {children}
  </section>
);

const Option = ({ title, help, children }: { title: string; help: string; children: ReactNode }) => (
  <div className="flex items-center justify-between gap-4 border-b border-line-soft py-3.5 first:pt-0 last:border-b-0 last:pb-0">
    <div className="flex min-w-0 flex-col gap-0.5">
      <span className="text-[14px] font-medium">{title}</span>
      <span className="text-[12px] text-text-3">{help}</span>
    </div>
    {children}
  </div>
);

const DealBuilder = () => {
  const { id = "" } = useParams();
  const user = useUser();
  const toast = useToast();
  const [detail, setDetail] = useState<DealDetail | null>(null);
  const [sel, setSel] = useState<QuoteSelection | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [editingPackage, setEditingPackage] = useState(false);
  const [requesting, setRequesting] = useState(false);
  const [requestPct, setRequestPct] = useState(15);
  const [requestNote, setRequestNote] = useState("");
  const [showMath, setShowMath] = useState(false);
  const [pending, setPending] = useState<"lost" | "won" | null>(null);
  const [lostReason, setLostReason] = useState<string>(LOST_REASONS[0]);
  const [note, setNote] = useState("");
  const [editingDeal, setEditingDeal] = useState(false);
  const remove = useDeleteWithUndo();
  const navigate = useNavigate();

  const load = useCallback(() => {
    data
      .getDeal(id)
      .then((d) => {
        setDetail(d);
        setSel(d.draft);
        setError(null);
      })
      .catch(setError);
  }, [id]);
  useEffect(load, [load]);

  usePageChrome(detail ? { context: `Deals / ${detail.row.company.name}` } : null);

  if (error instanceof AccessError && error.status === 403) return <Forbidden />;
  if (error) return <EmptyState title={error.message} action={<Link to="/deals" className="btn-outline">Back to deals</Link>} />;
  if (!detail || !sel) return <SkeletonRows rows={8} />;

  const deal = detail.row.deal;
  const isAdmin = user.role === "admin";
  const isSeller = user.role === "bdr" || user.role === "closer";
  const canEdit = detail.editable && (isAdmin || (isSeller && deal.ownerId === user.id));
  const canMove = isAdmin || (isSeller && deal.ownerId === user.id && deal.stage !== "won");
  const showInternal = user.role !== "viewer";
  const r = compute(sel);
  const market = MARKETS[sel.market];
  const latest = detail.quotes.find((q) => q.status !== "superseded") ?? null;
  const dirty = !latest || JSON.stringify(latest.selection) !== JSON.stringify(sel);
  const pendingApproval = detail.approval?.status === "pending" ? detail.approval : null;
  const fmt = (n: number) => formatMoney(n, sel.market);

  const update = async (next: QuoteSelection) => {
    setSel(next); // instant preview from the same compute()
    try {
      setDetail(await data.updateDraft(id, next));
    } catch (e) {
      toast((e as Error).message, "error");
      setSel(detail.draft);
    }
  };
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast(msg, "good");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const stageAllowed = (stage: DealStage) => isAdmin || stage === "lost" || DEAL_STAGES.indexOf(stage) <= DEAL_STAGES.indexOf(BDR_MAX_STAGE);
  const move = async (stage: DealStage, extra: { lostReason?: string; lostNote?: string; overrideReason?: string } = {}) => {
    if (stage === deal.stage) return;
    if (!stageAllowed(stage)) return toast("BDRs can move deals up to Proposal sent.", "error");
    if (stage === "lost" && !extra.lostReason) return setPending("lost");
    if (stage === "won" && !deal.depositPaid && !extra.overrideReason) {
      if (!isAdmin) return toast("Won needs a paid deposit. An admin can override with a reason.", "error");
      return setPending("won");
    }
    await run(() => data.moveDeal(deal.id, { stage, ...extra }), `Moved to ${DEAL_STAGE_LABEL[stage]}`);
    setPending(null);
    setNote("");
  };

  // One main action that follows the state of the quote.
  const primary = !canEdit
    ? null
    : dirty
      ? { label: latest ? `Save as quote v${latest.version + 1}` : "Save quote", help: "Saves a version you can send. Earlier versions stay in the history.", go: () => run(() => data.saveQuote(id), "Quote saved") }
      : latest && (latest.status === "draft" || latest.status === "sent")
        ? {
            label: latest.status === "sent" ? "Resend quote" : `Send quote v${latest.version}`,
            help: latest.status === "sent" ? "Emails the same link again." : "Emails the client a link to view, accept and pay the deposit.",
            go: () => run(() => data.sendQuote(latest.id).then(() => data.runSender()), `Quote v${latest.version} sent to the client`),
          }
        : null;

  return (
    <>
      <RecordPage
        sideWidth={380}
        breadcrumb={[{ label: "Deals", to: "/deals" }, { label: detail.row.company.name }]}
        status={
          <>
            <BrandChip brand={deal.brand} />
            <StageChip hue={DEAL_STAGE_HUE[deal.stage]}>{DEAL_STAGE_LABEL[deal.stage]}</StageChip>
            {deal.pilot ? <span className="chip bg-glass-2 text-text-2">Pilot</span> : null}
            {!detail.editable ? <span className="chip bg-gold/15 text-gold">Locked: the client accepted or paid this quote</span> : null}
          </>
        }
        title={
          <Link to={`/leads/${detail.row.lead.id}`} className="transition-colors hover:text-lime" title="Open the lead">
            {detail.row.company.name}
          </Link>
        }
        actions={
          <>
            {primary ? (
              <button type="button" className="btn-primary" title={primary.help} onClick={primary.go}>
                {primary.label}
                <Icon d={ICONS.arrow} size={15} />
              </button>
            ) : null}
            <RowMenu
              label="Deal actions"
              items={[
                { label: "Change owner or brand", hidden: !isAdmin, onSelect: () => setEditingDeal(true) },
                { label: "Ask the AI co-founder about this deal", hidden: !canAccess(user.role, "advisor"), onSelect: () => navigate(askAboutHref(`How do I close the deal with ${detail.row.company.name}? Check the quote, the discount and what the client has seen.`)) },
                { label: "Delete deal", danger: true, hidden: !isAdmin, onSelect: () => remove(`Deal with ${detail.row.company.name}`, () => data.deleteDeal(deal.id), () => navigate("/deals")) },
              ]}
            />
          </>
        }
        properties={
          <div className="flex flex-col gap-[18px]">
            <PropertyRow
              items={[
                {
                  label: "Stage",
                  value: canMove ? (
                    <InlineSelect<DealStage>
                      label="Move to stage"
                      value={deal.stage}
                      options={DEAL_STAGES.map((st) => ({ value: st, label: `${DEAL_STAGE_LABEL[st]}${stageAllowed(st) ? "" : " (admin)"}`, disabled: !stageAllowed(st) }))}
                      onChange={(v) => move(v)}
                    />
                  ) : (
                    DEAL_STAGE_LABEL[deal.stage]
                  ),
                },
                {
                  label: "Owner",
                  value: (
                    <span className="flex items-center gap-1.5">
                      <Avatar id={deal.ownerId} name={detail.row.ownerName ?? "?"} size={22} />
                      {detail.row.ownerName ?? "Unassigned"}
                    </span>
                  ),
                },
                { label: "Contact", value: detail.row.contactName ?? <span className="text-text-3">No contact yet</span> },
                { label: "Setup", value: <span className="num font-semibold">{fmt(r.setup)}</span> },
                { label: "Monthly", value: <span className="num font-semibold text-lime">{fmt(r.monthly)}</span> },
                { label: "Market", value: market.label },
                { label: "Updated", value: <span className="text-text-2">{tableDate(deal.updatedAt)}</span> },
              ]}
            />
            <div className="mini flex flex-col gap-3">
              <Stepper q={latest} dirty={dirty && canEdit} />
              {primary ? <span className="text-[12.5px] text-text-3">Next: {primary.help}</span> : null}
            </div>
          </div>
        }
        tabs={[
          {
            id: "quote",
            label: "Build the quote",
            content: (
              <div className="flex min-w-0 flex-col gap-[18px]">
          <fieldset disabled={!canEdit} className="m-0 flex min-w-0 flex-col gap-[18px] border-0 p-0 disabled:opacity-70">
            <legend className="sr-only">Build the offer</legend>
            <Section step="1" title="Market" help="Prices follow the client's market.">
              <div role="radiogroup" aria-label="Market" className="seg flex self-start">
                {MARKET_ORDER.map((m) => (
                  <button
                    key={m}
                    type="button"
                    role="radio"
                    aria-checked={sel.market === m}
                    onClick={() => update({ ...sel, market: m })}
                    className={`flex-1 whitespace-nowrap ${sel.market === m ? "on" : ""}`}
                  >
                    {MARKETS[m].label}
                  </button>
                ))}
              </div>
            </Section>

            <Section
              step="2"
              title="Package"
              help={`From price book ${PRICE_BOOK_VERSION}. List prices before the options below.`}
              action={
                canEdit ? (
                  <button type="button" className="btn-outline btn-sm" onClick={() => setEditingPackage((x) => !x)} aria-expanded={editingPackage}>
                    {editingPackage ? "Done" : r.lines.length ? "Change package" : "Choose package"}
                  </button>
                ) : null
              }
            >
              <div className="overflow-hidden rounded-[18px] border border-line">
                <div className="grid grid-cols-[minmax(0,1fr)_44px_100px_100px] gap-3 border-b border-line bg-glass px-4 py-2.5 text-[12px] font-medium text-text-3">
                  <span>Item</span>
                  <span>Qty</span>
                  <span className="text-right">Setup</span>
                  <span className="text-right">Monthly</span>
                </div>
                {r.lines.map((l, i) => (
                  <div key={l.id} className="rv grid grid-cols-[minmax(0,1fr)_44px_100px_100px] items-center gap-3 border-b border-line-soft px-4 py-[11px] text-[13px] transition-colors last:border-b-0 hover:bg-glass" style={rv(i)}>
                    <span className="flex min-w-0 items-center gap-2">
                      <BrandChip brand={l.brand === "gl" ? "gllarix" : "arcadian"} />
                      <span className="flex min-w-0 flex-col">
                        <span className="truncate">{l.name}</span>
                        {BY_ID[l.id]?.note ? <span className="truncate text-[12px] text-text-3">{BY_ID[l.id].note}</span> : null}
                      </span>
                    </span>
                    <span className="num">{l.q}</span>
                    <span className="num text-right font-medium">{fmt(l.setup)}</span>
                    <span className="num text-right">{l.monthly ? fmt(l.monthly) : "—"}</span>
                  </div>
                ))}
                {!r.lines.length ? <p className="m-0 px-4 py-5 text-[13px] text-text-2">Nothing in the quote yet. Choose a package to start.</p> : null}
              </div>
              {editingPackage && canEdit ? <PackageEditor sel={sel} onChange={update} /> : null}
            </Section>

            <Section step="3" title="Options" help="Each option changes the price on the right straight away.">
              <div className="flex flex-col">
                <Option title="Pilot" help={`Setup at 40%, monthly −25% for 12 months, first month free. ${detail.pilotsLeft} of 2 pilots left for this brand.`}>
                  <Toggle ariaLabel="Pilot" checked={sel.pilot} onChange={(v) => (!v || detail.pilotsLeft > 0 || sel.pilot ? update({ ...sel, pilot: v }) : toast("No pilots left for this brand.", "error"))} label={sel.pilot ? "On" : "Off"} />
                </Option>
                <Option title="Rush delivery" help="+25% on setup for a faster build.">
                  <Toggle ariaLabel="Rush delivery" checked={sel.rush} onChange={(v) => update({ ...sel, rush: v })} label={sel.rush ? "On" : "Off"} />
                </Option>
                <Option title="Annual prepay" help="The client pays the year up front and gets two months free.">
                  <Toggle ariaLabel="Annual prepay" checked={sel.billing === "annual"} onChange={(v) => update({ ...sel, billing: v ? "annual" : "monthly" })} label={sel.billing === "annual" ? "On" : "Off"} />
                </Option>
                {user.role !== "bdr" ? (
                  <Option title="Extra discount" help={`Up to ${detail.maxDiscount}% on your own. More needs the other founder's approval.`}>
                    <span className="flex items-center gap-2">
                      <input
                        type="number"
                        min={0}
                        max={detail.maxDiscount}
                        aria-label="Extra discount %"
                        className="input h-9 w-20 rounded-full text-right"
                        value={sel.disc}
                        onChange={(e) => update({ ...sel, disc: Math.max(0, Math.min(detail.maxDiscount, Number(e.target.value) || 0)) })}
                      />
                      <span className="text-text-3">%</span>
                      <button type="button" className="btn-ghost" onClick={() => setRequesting(true)}>
                        Ask for more
                      </button>
                    </span>
                  </Option>
                ) : null}
              </div>
            </Section>
          </fieldset>
              </div>
            ),
          },
          {
            id: "history",
            label: "Quote history",
            count: detail.quotes.length,
            content: (
              <div className="card p-[22px]">
                {detail.quotes.length ? (
                  <div className="flex flex-col gap-1.5">
                    {detail.quotes.map((q, i) => (
                      <div key={q.id} className="rv grid grid-cols-[70px_110px_minmax(0,1fr)_auto] items-center gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition duration-300 hover:translate-x-1 hover:bg-glass-2" style={rv(i)}>
                        <span className="grid h-7 w-fit min-w-7 place-items-center rounded-full bg-glass-2 px-2 text-[12px] font-bold">v{q.version}</span>
                        <span>
                          <span className={`chip capitalize ${q.status === "paid" || q.status === "accepted" ? "bg-lime/15 text-lime" : q.status === "superseded" ? "bg-glass-2 text-text-3" : q.status === "draft" ? "bg-glass-2 text-text-2" : "bg-blue/20 text-blue"}`}>{q.status === "superseded" ? "Replaced" : q.status}</span>
                        </span>
                        <span className="num truncate text-text-2">
                          {formatMoney(q.setupMinor / 100, q.selection.market)} + {formatMoney(q.monthlyMinor / 100, q.selection.market)}/mo
                        </span>
                        <span className="num text-[12px] text-text-3">{tableDate(q.sentAt ?? q.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <span className="text-[13px] text-text-3">No saved quotes yet. Build the package, then save it.</span>
                )}
              </div>
            ),
          },
          { id: "contract", label: "Contract", content: <ContractPanel dealId={deal.id} canEdit={isAdmin || (isSeller && deal.ownerId === user.id)} contactEmail={detail.contactEmail ?? null} hasQuote={!!latest} /> },
          { id: "files", label: "Files", content: <RecordFiles entity="deal" id={deal.id} hint="Proposals, floor plans, the client's brief" /> },
          { id: "tasks", label: "Tasks", content: <LinkedTasks type="deal" id={deal.id} compact /> },
          {
            id: "payments",
            label: "Payments",
            count: detail.payments.length,
            content: (
              <div className="card p-[22px]">
                {detail.payments.length ? (
                  <div className="flex flex-col gap-1.5">
                    {detail.payments.map((p, i) => (
                      <div key={p.id} className="rv flex justify-between rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition duration-300 hover:translate-x-1 hover:bg-glass-2" style={rv(i)}>
                        <span className="capitalize text-text-2">
                          {p.type.replace("_", " ")} · {tableDate(p.paidAt)}
                        </span>
                        <span className="num font-semibold text-mint">{formatMoney(p.amountMinor / 100, sel.market)}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <span className="text-[13px] text-text-3">No payments yet. The deposit arrives when the client pays from the quote page.</span>
                )}
              </div>
            ),
          },
          { id: "changes", label: "Activity", content: <ActivityTimeline entity="deal" id={deal.id} reloadKey={detail} /> },
        ]}
        side={
          <>
          <CustomFieldsPanel entity="deal" id={deal.id} canEdit={isAdmin || (isSeller && deal.ownerId === user.id)} />
          <section
            aria-label="What the client pays"
            className="card flex flex-col gap-4 border-lime/25 p-[22px]"
            style={{ background: "linear-gradient(160deg,color-mix(in srgb,var(--lime) 10%,transparent),color-mix(in srgb,var(--lime) 2%,transparent))" }}
          >
            <h2 className="m-0 text-[16px]">What the client pays</h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="mini flex flex-col gap-1.5 p-3.5">
                <span className="text-[12px] text-text-3">Setup, once</span>
                <span key={r.setup} className="num fade-up font-display text-[28px] font-medium leading-none tracking-[-0.03em] text-text">{fmt(r.setup)}</span>
                <span className="text-[12px] text-text-3">{fmt(Math.round(r.setup / 2))} now · rest at launch</span>
              </div>
              <div className="mini flex flex-col gap-1.5 p-3.5">
                <span className="text-[12px] text-text-3">Every month</span>
                <span key={r.monthly} className="num fade-up font-display text-[28px] font-medium leading-none tracking-[-0.03em] text-lime">{fmt(r.monthly)}</span>
                <span className="text-[12px] text-text-3">{sel.billing === "annual" ? `${fmt(r.monthly * 10)} billed yearly` : sel.pilot && r.monthly ? "First month free" : "From launch"}</span>
              </div>
            </div>
            <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 border-t border-line-soft pt-3 text-[13px]">
              <dt className="text-text-2">First-year value</dt>
              <dd className="num m-0 font-medium">{fmt(r.firstYear)}</dd>
              {r.mins ? (
                <>
                  <dt className="text-text-2">Minutes included</dt>
                  <dd className="num m-0">{r.mins.toLocaleString("en-US")}/mo</dd>
                  <dt className="text-text-2">Extra minutes</dt>
                  <dd className="num m-0">
                    {market.symbol}
                    {sel.overRate.toFixed(2)}/min
                  </dd>
                </>
              ) : null}
            </dl>
            <button type="button" className="flex items-center gap-1.5 self-start text-[13px] text-text-3 transition-colors hover:text-text" aria-expanded={showMath} onClick={() => setShowMath((x) => !x)}>
              <Icon d={ICONS.chevronRight} size={14} className={`transition-transform duration-300 ease-spring ${showMath ? "rotate-90" : ""}`} />
              How the price is built
            </button>
            {showMath ? (
              <div className="fade-up overflow-hidden rounded-[14px] border border-line text-[12px]">
                <div className="grid grid-cols-[minmax(0,1fr)_84px_84px] gap-2 border-b border-line bg-glass px-3 py-2 font-medium text-text-3">
                  <span>Step</span>
                  <span className="text-right">Setup</span>
                  <span className="text-right">Monthly</span>
                </div>
                {[
                  { name: "List prices", ds: r.S0, dm: r.M0, sum: true },
                  ...r.adj.map((a) => ({ ...a, sum: false })),
                  { name: "Client pays (setup rounded to the nearest 10)", ds: r.setup, dm: r.monthly, sum: true },
                ].map((a) => (
                  <div key={a.name} className={`grid grid-cols-[minmax(0,1fr)_84px_84px] gap-2 border-b border-line-soft px-3 py-2 last:border-b-0 ${a.sum ? "font-medium text-text" : "text-text-2"}`}>
                    <span>{a.name}</span>
                    <span className="num text-right">{a.ds ? fmt(a.ds) : "—"}</span>
                    <span className="num text-right">{a.dm ? fmt(a.dm) : "—"}</span>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="flex flex-wrap gap-2 border-t border-line-soft pt-3">
              <button
                type="button"
                className="btn-outline btn-sm"
                onClick={async () => {
                  await navigator.clipboard?.writeText(quoteSummary(r, sel, detail.row.company.name)).catch(() => undefined);
                  toast("Quote text copied", "good");
                }}
              >
                Copy as text
              </button>
              {latest && latest.status !== "draft" ? (
                <>
                  <a href={`/q/${latest.token}?print=1`} target="_blank" rel="noopener" className="btn-outline btn-sm">
                    PDF ↗
                  </a>
                  <a href={`/q/${latest.token}`} target="_blank" rel="noopener" className="btn-outline btn-sm">
                    Client page ↗
                  </a>
                </>
              ) : null}
            </div>
            {latest ? <span className="text-[12px] text-text-3">Valid until {tableDate(latest.validUntil)}.</span> : null}
          </section>

          {showInternal ? (
            <section aria-label="Internal only" className="flex flex-col gap-3 rounded-2xl border border-dashed border-line-strong p-[22px] text-[13px]">
              <span className="flex items-center gap-2 text-[13.5px] font-medium">
                <Icon d="M7 11V8a5 5 0 0 1 10 0v3M5 11h14v10H5z" size={15} className="text-text-3" />
                Internal only · the client never sees this
              </span>
              <dl className="m-0 grid grid-cols-[1fr_auto] gap-x-4 gap-y-2">
                <dt className="text-text-2">{user.role === "closer" ? "Closer" : "BDR"} commission</dt>
                <dd className="num m-0">{fmt(r.comm)}</dd>
                {r.hours ? (
                  <>
                    <dt className="text-text-2">Build effort</dt>
                    <dd className="num m-0">{Math.round(r.hours)} h</dd>
                  </>
                ) : null}
                {r.mins ? (
                  <>
                    <dt className="text-text-2">Gross margin on the monthly</dt>
                    <dd className={`num m-0 ${r.margin < 0.5 ? "text-amber" : ""}`}>{Math.round(r.margin * 100)}%</dd>
                  </>
                ) : null}
                <dt className="text-text-2">Extra discount</dt>
                <dd className="m-0">{r.dp ? `${r.dp}%` : "None"}</dd>
              </dl>
              {pendingApproval ? (
                <div className="flex flex-col gap-2.5 rounded-[14px] border border-gold/30 bg-gold/10 px-3.5 py-3 text-gold">
                  <span>
                    {pendingApproval.pct}% extra discount is waiting for the other founder{pendingApproval.note ? `: "${pendingApproval.note}"` : "."}
                  </span>
                  {isAdmin && pendingApproval.requestedBy !== user.id ? (
                    <span className="flex gap-2">
                      <button type="button" className="btn-primary btn-sm" onClick={() => run(() => data.decideDiscount(pendingApproval.id, true), "Discount approved")}>
                        Approve
                      </button>
                      <button type="button" className="btn-outline btn-sm" onClick={() => run(() => data.decideDiscount(pendingApproval.id, false), "Discount rejected")}>
                        Reject
                      </button>
                    </span>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}
          </>
        }
      />

      <Modal open={requesting} onClose={() => setRequesting(false)} title="Ask for a bigger discount">
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            await run(() => data.requestDiscount(id, requestPct, requestNote), "Sent to the other founder");
            setRequesting(false);
          }}
        >
          <p className="m-0 text-[14px] text-text-2">Above 10% needs both founders. The other admin approves or rejects; then you can apply it.</p>
          <label className="flex flex-col gap-2">
            <span className="field-label">Discount %</span>
            <input type="number" min={11} max={DISCOUNT_HARD_MAX} className="input" value={requestPct} onChange={(e) => setRequestPct(Number(e.target.value))} />
          </label>
          <label className="flex flex-col gap-2">
            <span className="field-label">Why</span>
            <input className="input" value={requestNote} onChange={(e) => setRequestNote(e.target.value)} required />
          </label>
          <button type="submit" className="btn-primary">
            Send request
          </button>
        </form>
      </Modal>

      <Modal open={pending === "lost"} onClose={() => setPending(null)} title={`Mark lost · ${detail.row.company.name}`}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            move("lost", { lostReason, lostNote: note });
          }}
        >
          <label className="flex flex-col gap-2">
            <span className="field-label">Reason</span>
            <select className="input" value={lostReason} onChange={(e) => setLostReason(e.target.value)}>
              {LOST_REASONS.map((x) => (
                <option key={x}>{x}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2">
            <span className="field-label">Note {lostReason === "Other" ? "" : "(optional)"}</span>
            <input className="input" value={note} required={lostReason === "Other"} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button type="submit" className="btn-danger">
            Mark lost
          </button>
        </form>
      </Modal>

      <Modal open={pending === "won"} onClose={() => setPending(null)} title={`Won without a deposit · ${detail.row.company.name}`}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            move("won", { overrideReason: note });
          }}
        >
          <p className="m-0 text-[14px] text-text-2">No deposit has been paid. As an admin you can still mark it won; the reason goes in the audit log.</p>
          <label className="flex flex-col gap-2">
            <span className="field-label">Override reason</span>
            <input className="input" required value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Paid by bank transfer, Stripe link not used" />
          </label>
          <button type="submit" className="btn-primary" disabled={!note.trim()}>
            Mark won
          </button>
        </form>
      </Modal>
      {editingDeal ? <DealEdit dealId={deal.id} ownerId={deal.ownerId} brand={deal.brand} onClose={() => setEditingDeal(false)} onSaved={load} /> : null}
    </>
  );
};

/** Founders: who owns the deal and which brand sells it. */
const DealEdit = ({ dealId, ownerId, brand, onClose, onSaved }: { dealId: string; ownerId: string | null; brand: Brand; onClose: () => void; onSaved: () => void }) => {
  const run = useRun();
  const [people, setPeople] = useState<{ id: string; name: string }[]>([]);
  const [f, setF] = useState({ ownerId: ownerId ?? "", brand });
  useEffect(() => {
    data.listUsers().then((u) => setPeople(u.filter((x) => x.active && ["admin", "bdr", "closer"].includes(x.role))));
  }, []);
  return (
    <Modal open onClose={onClose} title="Owner and brand">
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => data.updateDeal(dealId, { ownerId: f.ownerId || null, brand: f.brand }), "Deal updated")) {
            onSaved();
            onClose();
          }
        }}
      >
        <Field label="Owner">
          <select className="input" value={f.ownerId} onChange={(e) => setF({ ...f, ownerId: e.target.value })}>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Brand">
          <select className="input" value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value as Brand })}>
            <option value="gllarix">Gllarix</option>
            <option value="arcadian">Arcadian</option>
          </select>
        </Field>
        <span className="text-[12px] text-text-3">The new owner is told. Commission follows the owner at the time the deposit is paid.</span>
        <button type="submit" className="btn-primary">
          Save
        </button>
      </form>
    </Modal>
  );
};

/** /deals/new?lead=… creates the deal; without a lead it asks which one (search, or add the lead right there). */
export const NewDeal = () => {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  const lead = params.get("lead");
  useEffect(() => {
    if (!lead) return;
    setError(null);
    data
      .createDeal(lead)
      .then((dealId) => navigate(`/deals/${dealId}`, { replace: true }))
      .catch((e: Error) => setError(e.message));
  }, [lead, navigate]);
  if (!lead) return <LeadPicker open title="New deal · which lead?" onClose={() => navigate("/deals")} onPick={(id) => navigate(`/deals/new?lead=${id}`, { replace: true })} />;
  return error ? <EmptyState title={error} action={<Link to="/leads" className="btn-outline">Go to leads</Link>} /> : <SkeletonRows rows={4} />;
};

export default DealBuilder;
