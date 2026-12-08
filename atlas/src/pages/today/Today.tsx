import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { useToast } from "@/components/ui/overlay";
import { Avatar, EmptyState, SkeletonRows, TierBadge } from "@/components/ui/primitives";
import { QUEUE } from "@/config/queue";
import { KPI_TARGETS } from "@/config/targets";
import { data, ROLE_LABEL, type QueueRow, type QueueView, type TeamMemberToday, type TodayStats, type User } from "@/data";
import { count } from "@/lib/format";
import { QUEUE_UPDATED, queueUpdated } from "@/lib/events";
import { isTypingTarget } from "@/lib/hotkeys";
import { CountUp, maybeCount, Ring, rv } from "@/lib/motion";
import { shiftFor } from "@/services/queue";
import { localDateKey, localHHMM, zonedToUtc, zoneAbbr } from "@/services/time";
import { DealsToMove, FounderDecisions, InboundWaiting, MyMoney } from "./RoleCards";

const REFRESH_MS = 60_000;
const UP_NEXT = 8;

const todayLabel = (user: User) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: user.timezone }).format(new Date()).replace(",", "");

/** "41% done · on pace for 150 by 15:40 VET" */
const paceText = (user: User, done: number, capacity: number) => {
  const tz = user.timezone;
  const [from, to] = shiftFor(user);
  const start = zonedToUtc(localDateKey(Date.now(), tz), from, tz);
  const pct = capacity ? Math.round((done / capacity) * 100) : 0;
  if (!done || Date.now() <= start) return `${pct}% done · shift ${from}–${to} ${zoneAbbr(tz)}`;
  const rate = done / (Date.now() - start);
  const finish = start + capacity / rate;
  return `${pct}% done · on pace for ${capacity} by ${localHHMM(finish, tz)} ${zoneAbbr(tz)}`;
};

/** "Today's queue", or "Queue for Fri 2 Oct" when it was built ahead for the next business day. */
const queueLabel = (date: string, tz: string) => {
  if (date === localDateKey(Date.now(), tz)) return "Today's queue";
  const [y, m, d] = date.split("-").map(Number);
  return `Queue for ${new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(Date.UTC(y, m - 1, d)).replace(",", "")}`;
};

const stepText = (row: QueueRow) => {
  if (row.channel === "call" && row.kind !== "callback" && row.windowStartAt && new Date(row.windowStartAt).getTime() > Date.now() + 60_000) {
    const tz = row.company.timezone ?? "UTC";
    return `Opens ${localHHMM(new Date(row.windowStartAt), tz)} ${zoneAbbr(tz)}`;
  }
  return row.step;
};

/** Targets come from the KPI definitions (People › KPIs per role), so Today, Reports and KPIs agree. */
const target = (key: (typeof KPI_TARGETS)[number]["key"]) => KPI_TARGETS.find((t) => t.key === key)!;

/** The mockup's row: glass pill that nudges right on hover. */
const FR = "flex items-center gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] leading-snug text-text transition duration-300 hover:translate-x-1 hover:bg-glass-2";
/** Round 28px number badge. */
const NB = "grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12.5px] font-bold tabular-nums";

/** The mockup's .stat card, with room for a track or a chip under the number. */
const Stat = ({ index, title, value, valueClass = "text-text", caption, children }: { index: string; title: string; value: ReactNode; valueClass?: string; caption: string; children?: ReactNode }) => (
  <div className="card hov flex h-full flex-col p-[22px]">
    <div className="flex items-baseline gap-1.5 text-[12.5px] text-text-3">
      <span className="text-dim">{index}</span>
      <span>{title}</span>
    </div>
    <span className={`my-1.5 font-display text-[38px] font-medium leading-[1.05] tracking-[-0.03em] tabular-nums ${valueClass}`}>{maybeCount(value)}</span>
    {children}
    <span className="mt-2 text-[12.5px] text-text-3">{caption}</span>
  </div>
);

const OnTarget = ({ ok, yes = "on target" }: { ok: boolean; yes?: string }) => <span className={`chip self-start ${ok ? "bg-lime/15 text-lime" : "bg-peach/15 text-peach-2"}`}>{ok ? yes : "below"}</span>;

const UpNext = ({ rows, onOpen, onRebuild, building, noLeads = false }: { rows: QueueRow[]; onOpen: (row: QueueRow) => void; onRebuild?: () => void; building?: boolean; /** Nothing callable is assigned to this person at all (a new BDR). */ noLeads?: boolean }) => {
  const open = rows.filter((r) => r.status === "open");
  const first = open.find((r) => r.windowName) ?? open[0];
  return (
    <section aria-label="Up next" className="card min-w-0 p-[22px] pb-2.5">
      <div className="mb-1.5 flex flex-wrap items-center gap-3">
        <h2 className="m-0 text-[16px]">Up next</h2>
        {first?.windowName ? <span className="truncate text-[12.5px] text-text-3">{first.windowName} local</span> : null}
        <Link to="/call" className="btn-ghost ml-auto shrink-0">
          Open full queue ↗
        </Link>
      </div>
      {open.length ? (
        <div className="-mx-1 overflow-x-auto px-1">
          <table className="glass-table w-full min-w-[520px] border-collapse text-[14px]">
            <thead>
              <tr>
                <th>Tier</th>
                <th>Company</th>
                <th>Location · local time</th>
                <th>Why now</th>
                <th>Step</th>
              </tr>
            </thead>
            <tbody>
              {open.slice(0, UP_NEXT).map((r, i) => (
                <tr key={`${r.leadId}-${r.channel}`} className="rv cursor-pointer" style={rv(i * 0.6)} onClick={() => onOpen(r)}>
                  <td>
                    <TierBadge tier={r.lead.tier} score={r.lead.score} />
                  </td>
                  <td className="max-w-[200px]">
                    <button
                      type="button"
                      className="line-clamp-2 max-w-full text-left font-medium leading-[1.3] text-text hover:text-lime"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpen(r);
                      }}
                    >
                      {r.company.name}
                    </button>
                  </td>
                  <td className="whitespace-nowrap text-[13px] text-text-2">
                    {[r.company.city, r.company.country === "US" ? r.company.region : r.company.country].filter(Boolean).join(", ")}
                    {r.company.timezone ? <span className="text-text tabular-nums"> · {localHHMM(Date.now(), r.company.timezone)}</span> : null}
                  </td>
                  <td className="min-w-[120px] text-[13px] leading-[1.35] text-text-2">{r.whyNow}</td>
                  <td className="whitespace-nowrap text-[13px] text-text-2">{stepText(r)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="pb-3 pt-2">
          <EmptyState
            title={noLeads ? "No leads are assigned to you yet. An admin assigns them from Leads, then your queue fills itself." : "No calls due right now."}
            action={
              <span className="flex flex-wrap justify-center gap-2">
                {onRebuild ? (
                  <button type="button" className="btn-primary" disabled={building} onClick={onRebuild}>
                    {building ? "Building…" : "Rebuild the queue"}
                  </button>
                ) : null}
                <Link to="/tasks/my-work" className="btn-outline">
                  Open my tasks
                </Link>
              </span>
            }
          />
        </div>
      )}
    </section>
  );
};

/** Admins top up the queue from the lead sources (M8 list build); new leads join the next queue build. */
const RunListBuild = () => {
  const user = useUser();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className="btn-outline btn-sm mt-1 justify-between"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await data.runListBuild({ ownerId: user.id });
          const o = r.owners[0];
          toast(r.run.status === "succeeded" ? `List build added ${o?.added ?? 0} leads (${o?.queueReady ?? 0} queue-ready). Rebuild the queue to use them.` : `List build ${r.run.status}: ${r.run.error ?? ""}`, r.run.status === "succeeded" ? "good" : "error");
        } catch (e) {
          toast((e as Error).message, "error");
        } finally {
          setBusy(false);
        }
      }}
    >
      <span>{busy ? "Running list build…" : "Run list build"}</span>
      <span aria-hidden="true">→</span>
    </button>
  );
};

const NeedsAttention = ({ stats, shortfall, isAdmin, tz }: { stats: TodayStats; shortfall: number; isAdmin: boolean; tz: string }) => (
  <section aria-label="Needs attention" className="card flex flex-col gap-2 p-[22px]">
    <h2 className="m-0 mb-1.5 text-[16px]">Needs attention</h2>
    {stats.callbacksSoon.map((c, i) => (
      <Link key={c.leadId} to={`/call/${c.leadId}`} className={`${FR} rv`} style={rv(i)}>
        <span className="shrink-0 rounded-full bg-lime/15 px-2 py-0.5 text-[12px] font-semibold tabular-nums text-lime">{localHHMM(new Date(c.at), tz)}</span>
        <span className="min-w-0 flex-1 truncate">Callback · {c.company}</span>
        <span className="text-dim" aria-hidden="true">
          ›
        </span>
      </Link>
    ))}
    {stats.meetingsAwaitingApproval && !isAdmin ? (
      <Link to="/meetings" className={FR}>
        <span className={`${NB} bg-blue/20 text-blue`}>{stats.meetingsAwaitingApproval}</span>
        <span className="min-w-0 flex-1">Meeting{stats.meetingsAwaitingApproval === 1 ? "" : "s"} waiting for approval</span>
        <span className="text-dim" aria-hidden="true">
          ›
        </span>
      </Link>
    ) : null}
    {shortfall ? (
      <div className={FR}>
        <span className={`${NB} bg-gold/20 text-gold`}>{shortfall}</span>
        <span className="min-w-0 flex-1">More A/B leads needed to fill today's queue</span>
      </div>
    ) : null}
    {!stats.callbacksSoon.length && (isAdmin || !stats.meetingsAwaitingApproval) && !shortfall ? (
      <div className="flex items-center gap-3 rounded-2xl border border-dashed border-line-strong p-4 text-[13px] text-text-2">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--lime)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
          <path d="M12 21a9 9 0 100-18 9 9 0 000 18zM8 12.5l2.7 2.7L16 9.8" />
        </svg>
        <span>
          <span className="font-medium text-text">Nothing waiting.</span> Callbacks due in the next 30 minutes show up here first.
        </span>
      </div>
    ) : null}
    {isAdmin && shortfall ? <RunListBuild /> : null}
  </section>
);

const QueueMix = ({ view, tz, onRebuild, building }: { view: QueueView; tz: string; onRebuild?: () => void; building?: boolean }) => {
  const s = view.queue.summary;
  const calls = view.queue.items.filter((i) => i.channel === "call" && i.kind !== "callback" && i.kind !== "follow_up").length;
  const mix = [
    { label: "Calls", n: calls, c: "var(--lime)" },
    { label: "Emails", n: s.byChannel.email, c: "var(--blue)" },
    { label: "LinkedIn tasks", n: s.byChannel.linkedin, c: "var(--peach)" },
    { label: "Follow-ups and callbacks", n: s.followUps, c: "var(--cream)" },
  ].filter((m) => m.n > 0 || m.label === "Calls");
  const bars = mix.filter((m) => m.n > 0);
  return (
    <section aria-label="Queue mix" className="card flex flex-col gap-3.5 p-[22px]">
      <h2 className="m-0 text-[16px]">Queue mix</h2>
      <div className="flex h-[34px] gap-[5px]" aria-hidden="true">
        {bars.length ? (
          bars.map((m, i) => <div key={m.label} className="origin-left rounded-[10px]" style={{ flex: m.n, background: m.c, animation: `grow-x .9s var(--ease) ${i * 0.1}s both` }} />)
        ) : (
          <div className="flex-1 rounded-[10px] bg-glass-2" />
        )}
      </div>
      {mix.map((m) => (
        <div key={m.label} className="flex items-center gap-2.5 text-[13.5px]">
          <span className="h-[9px] w-[9px] shrink-0 rounded-full" style={{ background: m.c }} />
          <span>{m.label}</span>
          <b className="ml-auto font-semibold tabular-nums">
            <CountUp value={m.n} />
          </b>
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2.5 border-t border-line pt-3 text-[12px] text-text-3">
        <span className="flex-[1_1_180px]">
          Built {localHHMM(new Date(view.queue.builtAt), tz)} {zoneAbbr(tz)} in {view.queue.summary.buildMs} ms
          {view.queue.summary.blocked ? ` · ${view.queue.summary.blocked} blocked by calling rules` : ""}
        </span>
        {onRebuild ? (
          <button type="button" className="btn-outline btn-sm group" disabled={building} onClick={onRebuild}>
            <span>{building ? "Building…" : "Rebuild queue now"}</span>
            <span aria-hidden="true" className={`inline-block transition-transform duration-700 group-hover:rotate-180 ${building ? "animate-spin" : ""}`}>
              ↻
            </span>
          </button>
        ) : null}
      </div>
    </section>
  );
};

const TeamToday = ({ team }: { team: TeamMemberToday[] }) => (
  <section aria-label="Team today" className="card flex min-w-0 flex-col gap-2 p-[22px]">
    <h2 className="m-0 mb-1.5 text-[16px]">Today's team</h2>
    {team.length ? (
      team.map((m, i) => (
        <div key={m.userId} className="rv grid grid-cols-1 items-center gap-2 rounded-[14px] bg-glass px-3 py-3 text-[14px] transition duration-300 hover:bg-glass-2 sm:grid-cols-[1fr_auto] sm:gap-4" style={rv(i)}>
          <div className="flex min-w-0 items-center gap-3">
            <Avatar id={m.userId} name={m.name} size={28} />
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="truncate font-medium">{m.name}</span>
              <div className="track h-1.5 max-w-80">
                <div className="fill bg-lime" style={{ width: `${m.capacity ? Math.min(100, (m.done / m.capacity) * 100) : 0}%` }} />
              </div>
            </div>
          </div>
          <span className="text-[13px] tabular-nums text-text-2 sm:text-right">
            {m.done} of {m.capacity} · {m.dials} dials · {m.conversations} conv. · {m.meetingsBookedWeek} booked this week
          </span>
        </div>
      ))
    ) : (
      <EmptyState title="Nobody has a daily queue yet. Give a user a daily capacity in Admin › Users." />
    )}
  </section>
);

const Today = () => {
  const user = useUser();
  const toast = useToast();
  const navigate = useNavigate();
  const isAdmin = user.role === "admin";
  const hasQueue = Boolean(user.dailyCapacity);
  const [view, setView] = useState<QueueView | null>(null);
  const [stats, setStats] = useState<TodayStats | null>(null);
  const [team, setTeam] = useState<TeamMemberToday[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [building, setBuilding] = useState(false);

  const refresh = useCallback(() => {
    setError(null);
    Promise.all([hasQueue ? data.getQueue() : Promise.resolve(null), data.todayStats(), isAdmin ? data.teamToday() : Promise.resolve([])])
      .then(([v, s, t]) => {
        setView(v);
        setStats(s);
        setTeam(t);
      })
      .catch((e: Error) => setError(e.message));
  }, [hasQueue, isAdmin]);

  useEffect(() => {
    refresh();
    const timer = window.setInterval(refresh, REFRESH_MS);
    window.addEventListener(QUEUE_UPDATED, refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(QUEUE_UPDATED, refresh);
    };
  }, [refresh]);

  // C start calling · R refresh (never while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (e.key === "c" && hasQueue) navigate("/call");
      if (e.key === "r") refresh();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hasQueue, navigate, refresh]);

  const [shiftFrom, shiftTo] = shiftFor(user);
  usePageChrome({
    context: hasQueue ? `${todayLabel(user)} · ${ROLE_LABEL[user.role]} shift ${shiftFrom}–${shiftTo} ${zoneAbbr(user.timezone)}` : todayLabel(user),
    action: hasQueue ? { label: "Start calling", to: "/call" } : undefined,
  });

  const build = async () => {
    setBuilding(true);
    try {
      const v = await data.buildQueue();
      setView(v);
      if (v.queue.items.length) toast(`Queue rebuilt · ${v.queue.items.length} items in ${v.queue.summary.buildMs} ms`, "good");
      else toast(v.queue.summary.shortfall ? "Queue rebuilt, still empty: no callable leads are assigned to you yet" : "Queue rebuilt · nothing is due right now", "info");
      queueUpdated();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBuilding(false);
    }
  };

  if (error)
    return (
      <div className="flex items-center gap-4 text-[14px] text-coral">
        {error}
        <button type="button" className="btn-outline btn-sm" onClick={refresh}>
          Retry
        </button>
      </div>
    );
  if (!stats || (hasQueue && !view)) return <SkeletonRows rows={8} />;

  const capacity = user.dailyCapacity ?? 0;
  const done = view?.done ?? 0;
  const teamDials = team.reduce((n, m) => n + m.dials, 0);
  const teamConv = team.reduce((n, m) => n + m.conversations, 0);
  const teamCapacity = team.reduce((n, m) => n + m.capacity, 0);
  const convOnTrack = stats.conversations >= target("conversations_per_day").min;
  // Without a queue of your own (admins), every card shows the team so the numbers match the rows below.
  const booked = hasQueue ? stats.meetingsBookedWeek : team.reduce((n, m) => n + m.meetingsBookedWeek, 0);
  const approved = hasQueue ? stats.approvedWeek : team.reduce((n, m) => n + m.approvedWeek, 0);
  const approvedPct = booked ? Math.round((approved / booked) * 100) : 0;
  const dials = hasQueue ? stats.dials : teamDials;
  const dialGoal = hasQueue ? capacity : teamCapacity;
  const bookedGoal = hasQueue ? target("meetings_booked").min : target("meetings_booked").min * Math.max(1, team.length);
  const queuePct = capacity ? Math.min(100, (done / capacity) * 100) : 0;

  return (
    <div className="flex flex-col gap-[18px]">
      {hasQueue && view ? (
        <section aria-label="Queue progress" className="hero-card flex flex-wrap items-end gap-x-12 gap-y-5 px-7 py-[26px]">
          <div>
            <div className="flex items-center gap-2.5 text-[13px] text-text-3">
              <span className="h-px w-7 bg-dim" />
              <span>{queueLabel(view.queue.date, user.timezone)}</span>
            </div>
            <h1 className="m-0 mt-2.5 font-display text-[clamp(64px,8vw,96px)] font-medium leading-[0.9] tracking-[-0.045em] tabular-nums">
              <CountUp value={done} />
              <span className="text-dim"> of </span>
              {capacity}
            </h1>
          </div>
          <div className="flex flex-[1_1_320px] flex-col gap-2.5 pb-1.5">
            <div className="track h-2.5" role="progressbar" aria-label="Queue progress" aria-valuemin={0} aria-valuemax={capacity} aria-valuenow={done}>
              <div className="fill bg-lime" style={{ width: `${Math.max(2, queuePct)}%` }} />
            </div>
            <div className="flex justify-between gap-3 text-[13px] text-text-3">
              <span>{paceText(user, done, capacity)}</span>
              <b className="shrink-0 font-semibold tabular-nums text-text">{Math.max(0, view.queue.items.length - done)} left</b>
            </div>
          </div>
        </section>
      ) : (
        // Founders without a queue of their own get the team's queue in the same shape as a BDR's hero.
        <section aria-label="Team progress" className="hero-card flex flex-wrap items-end gap-x-12 gap-y-5 px-7 py-[26px]">
          <h1 className="sr-only">Today</h1>
          <div>
            <div className="flex items-center gap-2.5 text-[13px] text-text-3">
              <span className="h-px w-7 bg-dim" />
              <span>Team dials today</span>
            </div>
            <p className="m-0 mt-2.5 font-display text-[clamp(56px,7vw,88px)] font-medium leading-[0.9] tracking-[-0.045em] tabular-nums">
              <CountUp value={teamDials} />
              {teamCapacity ? (
                <>
                  <span className="text-dim"> of </span>
                  {teamCapacity}
                </>
              ) : null}
            </p>
          </div>
          {teamCapacity ? (
            <div className="flex flex-[1_1_320px] flex-col gap-2.5 pb-1.5">
              <div className="track h-2.5" role="progressbar" aria-label="Team dials" aria-valuemin={0} aria-valuemax={teamCapacity} aria-valuenow={teamDials}>
                <div className="fill bg-lime" style={{ width: `${Math.max(2, Math.min(100, (teamDials / teamCapacity) * 100))}%` }} />
              </div>
              <div className="flex justify-between gap-3 text-[13px] text-text-3">
                <span>
                  {Math.round((teamDials / teamCapacity) * 100)}% of today's queues · {team.length} {team.length === 1 ? "person" : "people"} calling
                </span>
                <b className="shrink-0 font-semibold tabular-nums text-text">{teamConv} conversations</b>
              </div>
            </div>
          ) : null}
        </section>
      )}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5">
        <Stat index="01" title="Dials" value={count(dials)} caption={hasQueue ? `Target ${capacity} today` : "Team · today"}>
          {dialGoal ? (
            <div className="track h-1.5">
              <div className="fill bg-peach" style={{ width: `${Math.min(100, (dials / dialGoal) * 100)}%` }} />
            </div>
          ) : null}
        </Stat>
        <Stat
          index="02"
          title="Conversations"
          value={count(hasQueue ? stats.conversations : teamConv)}
          caption={hasQueue ? `Target ${target("conversations_per_day").text}` : "Team · today"}
        >
          {hasQueue ? <OnTarget ok={convOnTrack} yes="on track" /> : null}
        </Stat>
        <Stat
          index="03"
          title="Meetings booked"
          value={count(booked)}
          valueClass="text-blue"
          caption={hasQueue ? `This week · target ${target("meetings_booked").text}` : `Team · this week · target ${bookedGoal}+`}
        >
          <OnTarget ok={booked >= bookedGoal} />
        </Stat>
        <div
          className="card hov flex h-full items-center gap-4 border-lime/30 p-[22px]"
          style={{ background: "linear-gradient(160deg,color-mix(in srgb,var(--lime) 16%,transparent),color-mix(in srgb,var(--lime) 4%,transparent))" }}
        >
          <Ring pct={booked ? approved / booked : 0} size={84} color="var(--lime)" label={`Approved ${approved} of ${booked} booked`}>
            <text x="50" y="58" textAnchor="middle" fill="var(--text)" fontFamily="var(--display)" fontSize="24">
              {approved}
            </text>
          </Ring>
          <div className="flex min-w-0 flex-col">
            <span className="text-[12.5px] text-text-2">
              <span className="text-dim">04</span> Approved
            </span>
            <span className="font-display text-[22px] font-semibold tabular-nums">
              <CountUp value={`${approvedPct}%`} />
            </span>
            <span className="text-[12.5px] text-text-2">Of {booked} booked</span>
          </div>
        </div>
      </div>

      <div className="grid gap-[18px] xl:grid-cols-[minmax(0,1.6fr)_minmax(340px,1fr)]">
        {hasQueue && view ? (
          <UpNext rows={view.rows} onOpen={(r) => navigate(r.channel === "call" ? `/call/${r.leadId}` : `/leads/${r.leadId}`)} onRebuild={build} building={building} noLeads={!view.queue.items.length && view.queue.summary.shortfall >= view.queue.summary.capacity} />
        ) : (
          <TeamToday team={team} />
        )}
        <div className="flex min-w-0 flex-col gap-[18px]">
          {isAdmin ? <FounderDecisions stats={stats} /> : <InboundWaiting />}
          {!isAdmin ? <DealsToMove /> : null}
          {!isAdmin || hasQueue ? <NeedsAttention stats={stats} shortfall={view?.queue.summary.shortfall ?? 0} isAdmin={isAdmin} tz={user.timezone} /> : null}
          {hasQueue && !isAdmin ? <MyMoney stats={stats} /> : null}
          {view ? <QueueMix view={view} tz={user.timezone} onRebuild={hasQueue ? build : undefined} building={building} /> : null}
        </div>
      </div>

      <p className="m-0 text-[12px] text-text-3">
        Queues build at 05:00 your time · windows {QUEUE.windows.trades.call.join(", ")} lead-local for trades · <span className="kbd">C</span> start calling · <span className="kbd">R</span> refresh
      </p>
    </div>
  );
};

export default Today;
