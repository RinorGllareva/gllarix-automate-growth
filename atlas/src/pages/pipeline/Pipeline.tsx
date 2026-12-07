import { useCallback, useEffect, useMemo, useState, type DragEvent, type KeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Modal, useToast } from "@/components/ui/overlay";
import { Avatar, EmptyState, Icon, ICONS, SkeletonRows } from "@/components/ui/primitives";
import { DEAL_STAGE_HUE, hueVar } from "@/config/colors";
import { rv } from "@/lib/motion";
import { LOST_REASONS } from "@/config/targets";
import { BDR_MAX_STAGE, data, DEAL_STAGE_LABEL, DEAL_STAGES, type DealRow, type DealStage, type PipelineQuery, type User } from "@/data";
import { localHHMM } from "@/services/time";
import { canAccess } from "@/lib/nav";

const BOARD: DealStage[] = DEAL_STAGES.filter((s) => s !== "lost");
const STALE_DAYS = 14;

const money = (minor: number, currency: "USD" | "EUR") => `${currency === "USD" ? "$" : "€"}${Math.round(minor / 100).toLocaleString("en-US")}`;
const short = (minor: number, currency: "USD" | "EUR") => {
  const v = minor / 100;
  const sym = currency === "USD" ? "$" : "€";
  return v >= 1000 ? `${sym}${(v / 1000).toFixed(1)}K` : `${sym}${Math.round(v)}`;
};

/** Per-currency sum, e.g. "$3.0K + €3.3K". */
const sumText = (rows: DealRow[], field: "setupMinor" | "monthlyMinor", fmt = short) => {
  const by = { USD: 0, EUR: 0 };
  rows.forEach((r) => (by[r.deal.currency] += r.deal[field]));
  const parts = (["USD", "EUR"] as const).filter((c) => by[c] > 0).map((c) => fmt(by[c], c));
  return parts.length ? parts.join(" + ") : "—";
};

const daysIn = (iso: string) => Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);

type PendingMove = { row: DealRow; stage: "won" | "lost" } | null;

const Pipeline = () => {
  const user = useUser();
  const toast = useToast();
  const canMove = ["admin", "bdr", "closer"].includes(user.role);
  const isAdmin = user.role === "admin";
  const [query, setQuery] = useState<PipelineQuery>({ brand: "both", ownerId: "all", allWon: false });
  const [rows, setRows] = useState<DealRow[] | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<PendingMove>(null);
  const [reason, setReason] = useState<string>(LOST_REASONS[0]);
  const [note, setNote] = useState("");
  const [dragOver, setDragOver] = useState<DealStage | null>(null);
  /** The card being dragged (dimmed and tilted) and the last card moved (pops into its new column). */
  const [dragging, setDragging] = useState<string | null>(null);
  const [moved, setMoved] = useState<string | null>(null);
  const [q, setQ] = useState("");
  // The accountant reads the pipeline value; deal pages aren't theirs, so cards don't link there.
  const dealLinks = canAccess(user.role, "deals");

  const load = useCallback(() => {
    setError(null);
    data
      .pipeline(query)
      .then(setRows)
      .catch((e: Error) => setError(e.message));
  }, [query]);
  useEffect(load, [load]);
  useEffect(() => {
    data.listUsers().then(setUsers);
  }, []);

  const open = useMemo(() => (rows ?? []).filter((r) => r.deal.stage !== "won"), [rows]);
  usePageChrome({
    context: `Open pipeline · ${sumText(open, "setupMinor")} setup`,
    action: canMove ? { label: "New deal", to: "/deals/new" } : undefined,
  });

  const allowedTarget = (row: DealRow, stage: DealStage) => {
    if (!canMove) return false;
    if (isAdmin) return true;
    if (row.deal.ownerId !== user.id || row.deal.stage === "won") return false;
    // Reopening a lost deal: back into an early stage only.
    if (row.deal.stage === "lost") return DEAL_STAGES.indexOf(stage) <= DEAL_STAGES.indexOf(BDR_MAX_STAGE);
    return stage === "lost" || DEAL_STAGES.indexOf(stage) <= DEAL_STAGES.indexOf(BDR_MAX_STAGE);
  };

  const move = async (row: DealRow, stage: DealStage, extra: { lostReason?: string; lostNote?: string; overrideReason?: string } = {}) => {
    if (row.deal.stage === stage) return;
    if (!allowedTarget(row, stage)) {
      toast(stage === "won" || DEAL_STAGES.indexOf(stage) > DEAL_STAGES.indexOf(BDR_MAX_STAGE) ? "BDRs can move deals up to Proposal sent." : "You can't move this deal.", "error");
      return;
    }
    if (stage === "lost" && !extra.lostReason) return setPending({ row, stage: "lost" });
    if (stage === "won" && !row.deal.depositPaid && !extra.overrideReason) {
      if (!isAdmin) return toast("Won needs a paid deposit. An admin can override with a reason.", "error");
      return setPending({ row, stage: "won" });
    }
    try {
      await data.moveDeal(row.deal.id, { stage, ...extra });
      setMoved(row.deal.id);
      toast(row.deal.stage === "lost" ? `${row.company.name} reopened in ${DEAL_STAGE_LABEL[stage]}` : `${row.company.name} → ${DEAL_STAGE_LABEL[stage]}`, "good");
      setPending(null);
      setNote("");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const onDrop = (stage: DealStage) => (e: DragEvent) => {
    e.preventDefault();
    setDragOver(null);
    setDragging(null);
    const row = rows?.find((r) => r.deal.id === e.dataTransfer.getData("text/plain"));
    if (row) move(row, stage);
  };

  /** Arrows move focus between cards; Shift + ←/→ moves the card one stage. */
  const onCardKey = (row: DealRow) => (e: KeyboardEvent<HTMLElement>) => {
    const col = BOARD.indexOf(row.deal.stage);
    if (e.shiftKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      e.preventDefault();
      const next = BOARD[col + (e.key === "ArrowRight" ? 1 : -1)];
      if (next) move(row, next);
      return;
    }
    const focus = (selector: string) => document.querySelector<HTMLElement>(selector)?.focus();
    const cards = Array.from(document.querySelectorAll<HTMLElement>(`[data-col="${row.deal.stage}"] [data-card]`));
    const i = cards.findIndex((c) => c.dataset.card === row.deal.id);
    if (e.key === "ArrowDown") cards[i + 1]?.focus();
    else if (e.key === "ArrowUp") cards[i - 1]?.focus();
    else if (e.key === "ArrowRight" && BOARD[col + 1]) focus(`[data-col="${BOARD[col + 1]}"] [data-card]`);
    else if (e.key === "ArrowLeft" && BOARD[col - 1]) focus(`[data-col="${BOARD[col - 1]}"] [data-card]`);
    else return;
    e.preventDefault();
  };

  if (error) return <EmptyState title={error} action={<button className="btn-outline" type="button" onClick={load}>Retry</button>} />;
  if (!rows) return <SkeletonRows rows={8} />;

  const month = new Intl.DateTimeFormat("en-GB", { month: "short", timeZone: user.timezone }).format(new Date());
  const owners = users.filter((u) => ["admin", "bdr", "closer"].includes(u.role) && u.active);

  const stageCounts = BOARD.filter((s) => s !== "won").map((s) => ({ stage: s, n: rows.filter((r) => r.deal.stage === s).length }));
  const openCount = stageCounts.reduce((sum, s) => sum + s.n, 0);

  return (
    <div className="flex h-[calc(100vh-72px-4rem)] min-h-[480px] flex-col gap-[18px]">
      <section className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0">
          <h1 className="page-title m-0">Pipeline</h1>
          <p className="m-0 mt-2 max-w-[660px] text-[14px] text-text-3">
            {openCount} open deals · {sumText(open, "setupMinor")} setup{!canMove ? " · read-only for your role" : ""}
          </p>
        </div>
        <span className="flex-1" />
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-[42px] w-[230px] items-center gap-2.5 rounded-full border border-line bg-glass-2 px-4 transition-[border-color,box-shadow] duration-200 focus-within:border-lime/50 focus-within:shadow-[0_0_0_4px_color-mix(in_srgb,var(--accent)_10%,transparent)]">
            <Icon d={ICONS.search} size={15} className="shrink-0 text-text-3" />
            <input
              type="search"
              className="w-full border-0 bg-transparent text-[13.5px] text-text outline-none placeholder:text-text-3"
              placeholder="Company or contact"
              aria-label="Search deals"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <label className="flex h-[42px] cursor-pointer items-center gap-2 px-1 text-[13px] text-text-2">
            <input type="checkbox" className="h-[18px] w-[18px] accent-[var(--accent)]" checked={!!query.includeLost} onChange={(e) => setQuery({ ...query, includeLost: e.target.checked })} />
            Show lost
          </label>
          <div role="radiogroup" aria-label="Brand" className="seg">
            {(["both", "gllarix", "arcadian"] as const).map((b) => (
              <button key={b} type="button" role="radio" aria-checked={query.brand === b} onClick={() => setQuery({ ...query, brand: b })} className={`capitalize ${query.brand === b ? "on" : ""}`}>
                {b === "both" ? "Both brands" : b}
              </button>
            ))}
          </div>
          {isAdmin || user.role === "viewer" ? (
            <select aria-label="Owner" className="input h-[42px] w-44 !rounded-full !bg-glass-2 px-4 text-[13px]" value={query.ownerId} onChange={(e) => setQuery({ ...query, ownerId: e.target.value })}>
              <option value="all">Every owner</option>
              {owners.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      </section>

      {openCount ? (
        <section className="flex shrink-0 flex-col gap-2.5" aria-label="Deals per stage">
          <div className="flex h-3 gap-1.5 overflow-hidden rounded-full">
            {stageCounts
              .filter((s) => s.n)
              .map((s) => (
                <div
                  key={s.stage}
                  title={`${DEAL_STAGE_LABEL[s.stage]}: ${s.n}`}
                  className="origin-left animate-[grow-x_0.9s_var(--ease)_both] rounded-full"
                  style={{ flex: s.n, background: hueVar(DEAL_STAGE_HUE[s.stage]) }}
                />
              ))}
          </div>
          <div className="flex flex-wrap gap-x-3.5 gap-y-1 text-[12px] text-text-3">
            {stageCounts
              .filter((s) => s.n)
              .map((s) => (
                <span key={s.stage} className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ background: hueVar(DEAL_STAGE_HUE[s.stage]) }} />
                  {DEAL_STAGE_LABEL[s.stage]} {Math.round((s.n / openCount) * 100)}%
                </span>
              ))}
          </div>
        </section>
      ) : null}

      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto pb-2">
        {(query.includeLost ? [...BOARD, "lost" as DealStage] : BOARD).map((stage, ci) => {
          const needle = q.trim().toLowerCase();
          const cards = rows
            .filter((r) => r.deal.stage === stage && (!needle || `${r.company.name} ${r.contactName ?? ""} ${r.ownerName ?? ""}`.toLowerCase().includes(needle)))
            .sort((a, b) => b.deal.setupMinor - a.deal.setupMinor);
          const won = stage === "won";
          const hue = DEAL_STAGE_HUE[stage];
          return (
            <section
              key={stage}
              data-col={stage}
              aria-label={DEAL_STAGE_LABEL[stage]}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(stage);
              }}
              onDragLeave={() => setDragOver((d) => (d === stage ? null : d))}
              onDrop={onDrop(stage)}
              className={`rv flex h-full min-h-[180px] w-[236px] shrink-0 flex-col overflow-hidden rounded-[24px] border transition-[background-color,border-color] duration-200 ${
                dragOver === stage ? "border-lime/40 bg-lime/[0.06]" : "border-line-soft bg-glass"
              }`}
              style={rv(3 + ci * 0.6)}
            >
              <div className="flex shrink-0 flex-col gap-1 px-4 pb-1.5 pt-3.5">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: hueVar(hue) }} />
                  <span className="truncate text-[13.5px] font-medium text-text">{won ? `Won · ${query.allWon ? "all" : month}` : DEAL_STAGE_LABEL[stage]}</span>
                  <span className="chip ml-auto bg-glass-2 tabular-nums text-text">{cards.length}</span>
                </div>
                <span className="text-[12px] text-text-3">{won ? `MRR ${sumText(cards, "monthlyMinor", money)}` : sumText(cards, "setupMinor")}</span>
              </div>
              <div className="flex min-h-0 flex-1 flex-col gap-[9px] overflow-y-auto px-3 pb-3 pt-1.5">
                {cards.map((r) => {
                  const age = daysIn(r.deal.stageChangedAt);
                  const tz = r.company.timezone ?? user.timezone;
                  const stale = !won && !r.nextMeetingAt && age > STALE_DAYS;
                  const meta = won
                    ? r.deal.depositPaid
                      ? "Deposit paid"
                      : "No deposit"
                    : r.nextMeetingAt
                      ? `${new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: tz }).format(new Date(r.nextMeetingAt))} ${localHHMM(new Date(r.nextMeetingAt), tz)}`
                      : `${age}d in stage`;
                  return (
                    <article
                      key={r.deal.id}
                      data-card={r.deal.id}
                      tabIndex={0}
                      draggable={canMove && (isAdmin || (r.deal.ownerId === user.id && r.deal.stage !== "won"))}
                      title={stage === "lost" ? "Drag into a stage to reopen" : undefined}
                      onDragStart={(e) => {
                        e.dataTransfer.setData("text/plain", r.deal.id);
                        setDragging(r.deal.id);
                      }}
                      onDragEnd={() => setDragging(null)}
                      onKeyDown={onCardKey(r)}
                      aria-label={`${r.company.name}, ${DEAL_STAGE_LABEL[stage]}. Shift and arrow keys move it.`}
                      className={`group flex shrink-0 flex-col gap-2 rounded-[18px] border border-line p-[13px] outline-none transition-[transform,box-shadow,opacity] duration-[250ms] ease-[var(--ease)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-lime ${
                        canMove ? "cursor-grab active:cursor-grabbing" : ""
                      } ${dragging === r.deal.id ? "rotate-2 scale-[0.98] opacity-40" : "hover:-translate-y-0.5 hover:shadow-[0_12px_26px_rgba(0,0,0,0.3)]"} ${moved === r.deal.id ? "pop-in" : ""}`}
                      style={{ background: `linear-gradient(170deg, color-mix(in srgb, ${hueVar(hue)} 18%, transparent), var(--glass) 72%)` }}
                    >
                      {dealLinks ? (
                        <Link to={`/deals/${r.deal.id}`} className="line-clamp-2 text-[14px] font-medium leading-[1.3] text-text hover:text-lime" draggable={false} title={r.company.name}>
                          {r.company.name}
                        </Link>
                      ) : (
                        <span className="line-clamp-2 text-[14px] font-medium leading-[1.3]" title={r.company.name}>
                          {r.company.name}
                        </span>
                      )}
                      {stage === "lost" && r.deal.lostReason ? <span className="truncate text-[12px] text-peach-2">{r.deal.lostReason}</span> : null}
                      <div className="flex flex-wrap items-baseline gap-x-1.5">
                        <span className="font-display text-[18px] font-medium tracking-[-0.02em] text-text">{money(r.deal.setupMinor, r.deal.currency)}</span>
                        <span className="text-[12px] text-text-3">+{money(r.deal.monthlyMinor, r.deal.currency)}/mo</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <span className="chip" style={{ background: r.deal.brand === "gllarix" ? "var(--lime)" : "var(--blue)", color: "#141311" }}>
                          {r.deal.brand === "gllarix" ? "Gllarix" : "Arcadian"}
                        </span>
                        {r.deal.pilot ? <span className="chip border-line-button font-medium text-text-2">Pilot</span> : null}
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[12px]">
                        <span className="flex min-w-0 items-center gap-2">
                          <Avatar id={r.deal.ownerId} name={r.ownerName ?? "Unassigned"} size={24} />
                          <span className={`truncate ${stale ? "text-amber" : r.nextMeetingAt ? "text-blue" : "text-text-3"}`}>{meta}</span>
                        </span>
                        {canMove && !won && allowedTarget(r, "lost") ? (
                          <button type="button" className="rounded-full px-2 py-0.5 text-[11.5px] text-text-3 opacity-0 transition-[opacity,color,background-color] duration-200 hover:bg-peach/15 hover:text-peach-2 focus:opacity-100 group-hover:opacity-100" onClick={() => move(r, "lost")}>
                            Lost
                          </button>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
                {!cards.length ? (
                  <div className="rounded-[18px] border border-dashed border-line-strong px-3.5 py-[22px] text-center text-[12.5px] text-text-3">
                    <div className="text-text">No deals</div>
                    {stage === "lost" ? "Nothing lost here." : "Drop a card here."}
                  </div>
                ) : null}
              </div>
              {won ? (
                <button type="button" className="btn-ghost mx-4 mb-3.5 shrink-0 self-start" onClick={() => setQuery({ ...query, allWon: !query.allWon })}>
                  {query.allWon ? "This month only" : "See earlier months"}
                </button>
              ) : null}
            </section>
          );
        })}
        {canMove ? (
          <section
            aria-label="Lost"
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver("lost");
            }}
            onDragLeave={() => setDragOver((d) => (d === "lost" ? null : d))}
            onDrop={onDrop("lost")}
            className={`rv grid h-full min-h-[180px] w-[200px] shrink-0 place-items-center rounded-[24px] border-[1.5px] border-dashed p-4 text-center text-[13px] text-peach-2 transition-[background-color,border-color] duration-200 ${
              dragOver === "lost" ? "border-peach/70 bg-peach/[0.12]" : "border-peach/40"
            }`}
            style={rv(7)}
          >
            Drop here to mark lost
          </section>
        ) : null}
      </div>
      <span className="shrink-0 px-1 text-[12px] text-dim">
        Drag cards between stages, or focus a card and press Shift + ← / →. Deals older than {STALE_DAYS} days in a stage show their age in amber. Values come from each deal's
        latest quote, or list prices from the price book until it has one.
      </span>

      <Modal open={pending?.stage === "lost"} onClose={() => setPending(null)} title={`Lost · ${pending?.row.company.name ?? ""}`}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (pending) move(pending.row, "lost", { lostReason: reason, lostNote: note });
          }}
        >
          <label className="flex flex-col gap-2">
            <span className="field-label">Reason</span>
            <select className="input" value={reason} onChange={(e) => setReason(e.target.value)}>
              {LOST_REASONS.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2">
            <span className="field-label">Note {reason === "Other" ? "" : "(optional)"}</span>
            <input className="input" value={note} required={reason === "Other"} onChange={(e) => setNote(e.target.value)} />
          </label>
          <button type="submit" className="btn-danger">
            Mark lost
          </button>
        </form>
      </Modal>

      <Modal open={pending?.stage === "won"} onClose={() => setPending(null)} title={`Won without a deposit · ${pending?.row.company.name ?? ""}`}>
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (pending) move(pending.row, "won", { overrideReason: note });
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
    </div>
  );
};

export default Pipeline;
