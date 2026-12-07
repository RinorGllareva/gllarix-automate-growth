/**
 * Today, by role. The BDR sees what moves his day and his pay; the founders see one list of everything that is
 * waiting for a decision, gathered from every module, so nobody has to tour 25 pages to find it.
 */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { useToast } from "@/components/ui/overlay";
import { Icon } from "@/components/ui/primitives";
import { CountUp, rv } from "@/lib/motion";
import { MEETING_BONUS_MINOR, CASH_RESERVE_EUR } from "@/config/targets";
import { COMPETITOR_CHECK_DAYS } from "@/config/marketing";
import { data, type Commission, type TodayStats } from "@/data";
import { dunningStep } from "@/services/money";
import { dealsToMove, type DealMove } from "@/services/deals";

const DAY = 86_400_000;
const usd = (minor: number) => `$${Math.round(minor / 100).toLocaleString("en-US")}`;
const waited = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  return m < 60 ? `${m} min` : m < 2880 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
};
/** BDR / closer: money earned this month, and what is still waiting to become money. */
export const MyMoney = ({ stats }: { stats: TodayStats }) => {
  const me = useUser();
  const [rows, setRows] = useState<Commission[] | null>(null);
  useEffect(() => {
    data.listCommissions().then(setRows, () => setRows([]));
  }, []);
  if (!rows) return null;
  const month = new Date().toISOString().slice(0, 7);
  const mine = rows.filter((r) => r.userId === me.id && r.period === month && r.status !== "void" && r.status !== "clawed_back");
  const total = mine.reduce((n, r) => n + r.amountMinor, 0);
  const bonusLines = mine.filter((r) => r.type === "meeting_bonus");
  const bonuses = bonusLines.length;
  const bonusMinor = bonusLines.reduce((n, r) => n + r.amountMinor, 0);
  // Setup, recurring and quarter commission: paid on cash collected, after the 30-day clawback window.
  const commission = total - bonusMinor;
  const waiting = stats.meetingsAwaitingApproval;
  return (
    <section
      aria-label="Your money this month"
      className="card hov flex flex-col gap-3 border-lime/25 p-[22px]"
      style={{ background: "linear-gradient(160deg,color-mix(in srgb,var(--lime) 14%,transparent),color-mix(in srgb,var(--lime) 3%,transparent))" }}
    >
      <span className="flex items-center justify-between gap-3">
        <h2 className="m-0 text-[16px]">Your money this month</h2>
        <Link to="/commissions" className="btn-ghost text-[12.5px]">
          Details
        </Link>
      </span>
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="font-display text-[38px] font-medium leading-[1.05] tracking-[-0.03em] tabular-nums">
          <CountUp value={usd(total)} />
        </span>
        <span className="text-[12.5px] text-text-3">on top of your base</span>
      </div>
      <div className="flex flex-col gap-1.5 text-[13px]">
        {[
          { label: `Meeting bonuses (${bonuses} × $15)`, value: usd(bonusMinor), tone: "" },
          { label: "Commission (paid on cash collected)", value: usd(commission), tone: "" },
          { label: `${waiting} meeting${waiting === 1 ? "" : "s"} waiting for approval`, value: `+${usd(waiting * MEETING_BONUS_MINOR)}`, tone: "text-gold" },
        ].map((r, i) => (
          <span key={r.label} className="rv flex justify-between gap-3 rounded-[12px] bg-glass px-3 py-2" style={rv(i)}>
            <span className="text-text-2">{r.label}</span>
            <span className={`font-semibold tabular-nums ${r.tone}`}>{r.value}</span>
          </span>
        ))}
      </div>
      <span className="text-[12px] text-text-3">Paid by the 5th from the Atlas statement. Bonuses never come from AI scores.</span>
    </section>
  );
};

/** BDR / closer: inbound requests waiting for a reply (speed-to-lead). */
export const InboundWaiting = () => {
  const [state, setState] = useState<{ open: number; oldest: string | null; target: number } | null>(null);
  useEffect(() => {
    data
      .inboundHome()
      .then((h) => {
        const open = h.requests.filter((r) => r.status === "new").sort((a, b) => a.receivedAt.localeCompare(b.receivedAt));
        setState({ open: open.length, oldest: open[0]?.receivedAt ?? null, target: h.targetMinutes });
      })
      .catch(() => setState(null));
  }, []);
  if (!state || !state.open) return null;
  const late = state.oldest && Date.now() - new Date(state.oldest).getTime() > state.target * 60_000;
  return (
    <Link
      to="/inbound"
      className={`card group flex items-center gap-3.5 rounded-xl px-[18px] py-3.5 text-text ${late ? "border-peach/40" : "border-gold/30"}`}
      style={{ background: `color-mix(in srgb,var(${late ? "--peach" : "--gold"}) ${late ? 14 : 10}%,transparent)` }}
    >
      <span className={`font-display text-[28px] font-medium leading-none tabular-nums ${late ? "text-peach-2" : "text-gold"}`}>
        <CountUp value={state.open} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-[14px] font-medium">Inbound waiting for a reply</span>
        <span className="text-[12px] text-text-2">Oldest {waited(state.oldest!)} ago · answer within {state.target} min</span>
      </span>
      <Icon d="M5 12h14M13 6l6 6-6 6" size={16} className={`ml-auto shrink-0 transition-transform duration-300 group-hover:translate-x-1 ${late ? "text-peach-2" : "text-gold"}`} />
    </Link>
  );
};

interface Item {
  n: number | string;
  text: string;
  to: string;
  tone: "coral" | "amber" | "cyan" | "lavender";
  /** Decide here without leaving Today (each one also links to its page). */
  inline?: { key: string; label: string; actions: { label: string; run: () => Promise<unknown>; done: string; danger?: boolean }[] }[];
}

/** Round number badges, tinted like the mockup (accent, gold, blue, peach). */
const NB_TONE: Record<Item["tone"], string> = {
  coral: "bg-peach/20 text-peach-2",
  amber: "bg-gold/20 text-gold",
  cyan: "bg-lime/15 text-lime",
  lavender: "bg-blue/20 text-blue",
};

/** Founders: one list of decisions waiting, from every module. Each line links to where it's decided. */
export const FounderDecisions = ({ stats }: { stats: TodayStats }) => {
  const [items, setItems] = useState<Item[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const toast = useToast();
  useEffect(() => {
    let alive = true;
    (async () => {
      const t = Date.now();
      const out: Item[] = [];
      if (stats.meetingsAwaitingApproval) out.push({ n: stats.meetingsAwaitingApproval, text: `meeting${stats.meetingsAwaitingApproval > 1 ? "s" : ""} to approve ($15 bonus each)`, to: "/meetings", tone: "lavender" });
      const [inbound, invoices, decisions, ops, hiring, markets, fin, training, support] = await Promise.allSettled([
        data.inboundHome(),
        data.listInvoices(),
        data.listDecisions(),
        data.opsHome(),
        data.hiringBoard(),
        data.marketsHome(),
        data.listFinanceData(),
        data.trainingView(),
        data.listTickets(),
      ]);
      if (inbound.status === "fulfilled") {
        const open = inbound.value.requests.filter((r) => r.status === "new");
        const unassigned = open.filter((r) => !r.assignedTo).length;
        if (open.length) out.push({ n: open.length, text: `inbound request${open.length > 1 ? "s" : ""} waiting${unassigned ? ` (${unassigned} not assigned)` : ""}`, to: "/inbound", tone: "amber" });
      }
      if (invoices.status === "fulfilled") {
        const late = invoices.value.filter((i) => (dunningStep(i, t)?.days ?? -1) >= 3);
        if (late.length)
          out.push({
            n: late.length,
            text: `late invoice${late.length > 1 ? "s" : ""} need a reminder or a call`,
            to: "/payments",
            tone: "coral",
            inline: late.map((i) => ({
              key: i.id,
              label: `${i.companyName} · ${(i.totalMinor / 100).toLocaleString("en-US")} ${i.currency}`,
              actions: [{ label: "Send reminder", run: () => data.sendInvoiceReminder(i.id), done: `Reminder queued to ${i.companyName}` }],
            })),
          });
      }
      if (decisions.status === "fulfilled") {
        const spends = decisions.value.filter((d) => d.source === "spend" && d.status.startsWith("proposed"));
        if (spends.length)
          out.push({
            n: spends.length,
            text: `proposed spend${spends.length > 1 ? "s" : ""} to agree on`,
            to: "/roi",
            tone: "cyan",
            inline: spends.map((d) => ({
              key: d.id,
              label: d.title,
              actions: [
                { label: "Agree", run: () => data.decideSpend(d.id, "agreed", "Agreed from Today"), done: "Spend agreed" },
                { label: "Reject", run: () => data.decideSpend(d.id, "rejected", "Rejected from Today"), done: "Spend rejected", danger: true },
              ],
            })),
          });
        const review = decisions.value.filter((d) => d.reviewDate && d.reviewDate <= new Date(t).toISOString().slice(0, 10) && !/^(done|closed|rejected)/i.test(d.status));
        if (review.length) out.push({ n: review.length, text: `decision${review.length > 1 ? "s are" : " is"} due for review`, to: "/advisor", tone: "cyan" });
      }
      if (ops.status === "fulfilled") {
        const today = new Date(t).toISOString().slice(0, 10);
        const lateSops = ops.value.sops.filter((s) => s.status !== "done" && s.due < today);
        if (lateSops.length) out.push({ n: lateSops.length, text: `SOP${lateSops.length > 1 ? "s" : ""} past due`, to: "/ops", tone: "amber" });
        if (ops.value.capacity.hireImplementer) out.push({ n: "!", text: `Setups are piling up: ${ops.value.capacity.reasons.join("; ")}`, to: "/ops", tone: "coral" });
      }
      if (hiring.status === "fulfilled") {
        const decide = hiring.value.candidates.filter((c) => c.status === "trial" || c.status === "offer");
        if (decide.length)
          out.push({
            n: decide.length,
            text: `candidate${decide.length > 1 ? "s" : ""} at trial week or offer`,
            to: "/hiring",
            tone: "lavender",
            inline: decide.map((c) => ({
              key: c.id,
              label: `${c.name} · ${c.status === "trial" ? "trial week" : "offer"}`,
              actions: [
                ...(c.status === "trial" ? [{ label: "Make an offer", run: () => data.updateCandidate(c.id, { status: "offer" }), done: `${c.name} → offer` }] : []),
                { label: "To the bench", run: () => data.updateCandidate(c.id, { status: "bench" }), done: `${c.name} → bench` },
              ],
            })),
          });
      }
      if (markets.status === "fulfilled") {
        const stale = markets.value.competitors.filter((c) => t - new Date(c.lastCheckedAt).getTime() > COMPETITOR_CHECK_DAYS * DAY);
        if (stale.length) out.push({ n: stale.length, text: "competitor prices older than a quarter", to: "/markets", tone: "cyan" });
      }
      if (support.status === "fulfilled") {
        const late = support.value.tickets.filter((t) => t.sla.overdue);
        if (late.length) out.push({ n: late.length, text: `support ticket${late.length > 1 ? "s" : ""} past the promised reply or fix time`, to: "/support", tone: "coral" });
      }
      if (training.status === "fulfilled") {
        const open = training.value.objections.filter((o) => !o.answered);
        const heard = open.reduce((n, o) => n + o.count, 0);
        if (heard >= 3) out.push({ n: open.length, text: `objection${open.length > 1 ? "s" : ""} BDRs hear without an approved answer (${heard}× in 30 days, top: ${open[0].label})`, to: "/training", tone: "amber" });
      }
      if (fin.status === "fulfilled") {
        const cash = [...fin.value.cash].sort((a, b) => b.date.localeCompare(a.date))[0];
        if (cash && cash.balanceMinor / 100 < CASH_RESERVE_EUR) out.push({ n: "€", text: `Cash is below the €${CASH_RESERVE_EUR.toLocaleString("en-US")} reserve`, to: "/finance", tone: "coral" });
        if (!cash || t - new Date(`${cash.date}T12:00:00Z`).getTime() > 35 * DAY) out.push({ n: "€", text: "No cash snapshot this month: add one for the runway", to: "/finance", tone: "amber" });
      }
      if (alive) setItems(out);
    })();
    return () => {
      alive = false;
    };
  }, [stats.meetingsAwaitingApproval, reload]);

  return (
    <section aria-label="Needs a founder" className="card flex flex-col gap-2 p-[22px]">
      <h2 className="m-0 mb-1.5 text-[16px]">Needs a founder</h2>
      {!items ? (
        <span className="typing text-[13px] text-text-3">Checking every module</span>
      ) : items.length ? (
        items.map((i, idx) => (
          <div key={i.text} className="rv flex flex-col gap-1.5" style={rv(idx)}>
            <div className="flex items-center gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] leading-snug transition duration-300 hover:translate-x-1 hover:bg-glass-2">
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12.5px] font-bold tabular-nums ${NB_TONE[i.tone]}`}>{i.n}</span>
              <Link to={i.to} className="group flex min-w-0 flex-1 items-center gap-2 text-text">
                <span className="min-w-0 flex-1">{i.text}</span>
                {i.inline?.length ? null : (
                  <span className="shrink-0 text-[16px] text-dim transition-colors group-hover:text-text" aria-hidden="true">
                    ›
                  </span>
                )}
              </Link>
              {i.inline?.length ? (
                <button type="button" className="shrink-0 whitespace-nowrap text-[12px] font-semibold text-lime hover:text-text" aria-expanded={open === i.text} onClick={() => setOpen(open === i.text ? null : i.text)}>
                  {open === i.text ? "Close" : "Decide here"}
                </button>
              ) : null}
            </div>
            {open === i.text && i.inline ? (
              <div className="fade-up ml-10 flex flex-col gap-2 rounded-[14px] border border-line-soft bg-glass px-3 py-2.5">
                {i.inline.map((x) => (
                  <div key={x.key} className="flex flex-wrap items-center gap-2 text-[12.5px]">
                    <span className="min-w-0 flex-1 truncate text-text-2">{x.label}</span>
                    {x.actions.map((a) => (
                      <button
                        key={a.label}
                        type="button"
                        className={`btn-outline btn-sm h-8 ${a.danger ? "text-peach-2" : ""}`}
                        onClick={async () => {
                          try {
                            await a.run();
                            toast(a.done, "good");
                            setReload((n) => n + 1);
                          } catch (e) {
                            toast((e as Error).message, "error");
                          }
                        }}
                      >
                        {a.label}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ))
      ) : (
        <div className="rounded-2xl border border-dashed border-line-strong p-4 text-[13px] text-text-2">Nothing is waiting for a decision.</div>
      )}
    </section>
  );
};

/** BDR / closer: your open deals that need you today, in the order to do them (services/deals.dealsToMove). */
export const DealsToMove = () => {
  const me = useUser();
  const [moves, setMoves] = useState<DealMove[] | null>(null);
  useEffect(() => {
    data.listDeals().then(
      (rows) => setMoves(dealsToMove(rows, me.id, Date.now())),
      () => setMoves([]),
    );
  }, [me.id]);
  if (!moves || !moves.length) return null;
  return (
    <section aria-label="Deals to move" className="card flex flex-col gap-2 p-[22px]">
      <span className="mb-1.5 flex items-center justify-between gap-3">
        <h2 className="m-0 text-[16px]">Deals to move</h2>
        <Link to="/deals" className="btn-ghost text-[12.5px]">
          All deals
        </Link>
      </span>
      {moves.map((m, i) => (
        <Link
          key={m.dealId}
          to={`/deals/${m.dealId}`}
          className="rv group flex items-center gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] leading-snug text-text transition duration-300 hover:translate-x-1 hover:bg-glass-2"
          style={rv(i)}
        >
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: `var(--${m.tone})` }} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium">{m.company}</span>
            <span className="text-[12px] text-text-2">{m.text}</span>
          </span>
          <span className="shrink-0 text-[16px] text-dim transition-colors group-hover:text-text" aria-hidden="true">
            ›
          </span>
        </Link>
      ))}
    </section>
  );
};
