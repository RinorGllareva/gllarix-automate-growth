import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Modal, useToast } from "@/components/ui/overlay";
import { Avatar, EmptyState, Icon, ICONS, KpiCard, Pill, SkeletonRows } from "@/components/ui/primitives";
import CalendarView from "@/components/CalendarView";
import NewMeetingModal from "@/components/NewMeetingModal";
import { GoogleCalendarCard } from "@/components/CalendarSettings";
import { MEETING_TYPE_HUE, type Hue } from "@/config/colors";
import { APPROVAL_CHECKS, MEETING_BONUS_MINOR, type ApprovalCheck } from "@/config/targets";
import { data, type MeetingRow, type MeetingStatus, type MeetingsWeek } from "@/data";
import { isoWeekKey, localDateKey, localHHMM, rangeLabel, shiftWeek, zoneAbbr } from "@/services/time";
import { CountUp, rv } from "@/lib/motion";

export const STATUS: Record<MeetingStatus, { label: string; hue: Hue }> = {
  upcoming: { label: "Upcoming", hue: "blue" },
  to_hold: { label: "Mark held", hue: "amber" },
  to_approve: { label: "To approve", hue: "lavender" },
  approved: { label: "Approved", hue: "mint" },
  rejected: { label: "Rejected", hue: "coral" },
  no_show: { label: "No-show", hue: "text-3" },
};

const usd = (minor: number) => `$${(minor / 100).toLocaleString("en-US")}`;

const when = (iso: string, tz: string) =>
  `${new Intl.DateTimeFormat("en-GB", { weekday: "short", timeZone: tz }).format(new Date(iso))} ${localHHMM(new Date(iso), tz)}`;

export const ApprovalPanel = ({ row, isAdmin, canMark, onChanged, embedded = false }: { row: MeetingRow; isAdmin: boolean; canMark: boolean; onChanged: () => void; embedded?: boolean }) => {
  const toast = useToast();
  const m = row.meeting;
  const [checks, setChecks] = useState<Record<ApprovalCheck, boolean>>(() =>
    Object.fromEntries(APPROVAL_CHECKS.map((c) => [c.key, Boolean(m.checks?.[c.key])])) as Record<ApprovalCheck, boolean>,
  );
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [duration, setDuration] = useState("30");
  useEffect(() => {
    setChecks(Object.fromEntries(APPROVAL_CHECKS.map((c) => [c.key, Boolean(m.checks?.[c.key] ?? (m.attended && c.key === "held"))])) as Record<ApprovalCheck, boolean>);
  }, [m.id, m.checks, m.attended]);

  const run = async (fn: () => Promise<void>, msg: string) => {
    try {
      await fn();
      toast(msg, "good");
      onChanged();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const allTrue = APPROVAL_CHECKS.every((c) => checks[c.key]);
  const decidable = isAdmin && m.attended === true && !row.locked;
  const tz = row.company.timezone ?? "UTC";

  return (
    <section aria-label={`Approve ${row.company.name}`} className={`card flex flex-col gap-3.5 self-start p-[22px] ${embedded ? "" : "xl:sticky xl:top-4"}`}>
      <span className="flex items-center justify-between gap-2">
        <span className="text-[12.5px] text-text-3">{embedded ? "Outcome and approval" : "Approve"}</span>
        {embedded ? null : (
          <Link to={`/meetings/${m.id}`} className="btn-ghost text-[12.5px]">
            Open meeting →
          </Link>
        )}
      </span>
      {embedded ? null : <h2 className="m-0 text-[22px] leading-tight">{row.company.name}</h2>}
      <span className="text-[13px] text-text-2">
        {m.attended === true ? "Held" : m.attended === false ? "No-show" : new Date(m.scheduledAt).getTime() > Date.now() ? "Scheduled" : "Was due"} {when(m.scheduledAt, tz)} {zoneAbbr(tz)} local
        {m.durationMin ? ` · ${m.durationMin} min` : ""}
        {m.recordingUrl ? " · recording available" : ""}
      </span>
      <span className="text-[12px] text-text-3">
        Booked by {row.bookedByName ?? "—"} · with {m.withWhom} · <Link to={`/leads/${row.lead.id}`} className="text-lime hover:underline">lead</Link>
      </span>

      {row.status === "to_hold" && canMark ? (
        <div className="fade-up flex flex-col gap-3 rounded-[18px] border border-gold/40 bg-gold/[0.06] p-4">
          <span className="text-[13.5px] font-medium">Did this meeting happen?</span>
          <label className="flex items-center gap-2 text-[13px] text-text-2">
            Duration (min)
            <input type="number" min={1} className="input h-9 w-20" value={duration} onChange={(e) => setDuration(e.target.value)} />
          </label>
          <div className="flex gap-2">
            <button type="button" className="btn-primary btn-sm" onClick={() => run(() => data.markMeeting(m.id, { attended: true, durationMin: Number(duration) || undefined }), "Marked held · waiting for approval")}>
              Held
            </button>
            <button type="button" className="btn-outline btn-sm" onClick={() => run(() => data.markMeeting(m.id, { attended: false }), "No-show · follow-up scheduled")}>
              No-show
            </button>
          </div>
        </div>
      ) : null}

      <fieldset className="m-0 flex flex-col gap-1.5 border-0 p-0" disabled={!decidable}>
        <legend className="mb-1.5 text-[14px] font-medium">Approval checks</legend>
        {APPROVAL_CHECKS.map((c) => (
          <label
            key={c.key}
            className={`flex cursor-pointer items-center gap-3 rounded-[14px] border px-3 py-2.5 text-[13.5px] transition-[background-color,border-color,transform] duration-200 active:scale-[0.99] ${
              checks[c.key] ? "border-lime/35 bg-lime/[0.08]" : "border-line bg-glass hover:bg-glass-2"
            } ${decidable ? "" : "cursor-default"}`}
          >
            <input
              type="checkbox"
              checked={checks[c.key]}
              onChange={(e) => setChecks({ ...checks, [c.key]: e.target.checked })}
              className="h-[18px] w-[18px] shrink-0 accent-[var(--accent)]"
            />
            <span className={checks[c.key] ? "text-text" : "text-text-2"}>{c.label}</span>
          </label>
        ))}
      </fieldset>
      <span className="text-[12px] text-text-3">Counts for the $15 bonus only if all are true.</span>

      {row.locked ? <span className="text-[12px] text-gold">This month is closed; the decision is locked.</span> : null}
      {m.approved === false && m.rejectReason ? <span className="text-[12px] text-peach-2">Rejected: {m.rejectReason}</span> : null}

      {isAdmin ? (
        <div className="flex gap-2">
          <button
            type="button"
            className="btn-primary btn-sm flex-1 justify-between"
            disabled={!decidable || !allTrue}
            onClick={() => run(() => data.approveMeeting(m.id, checks), `Approved · ${usd(MEETING_BONUS_MINOR)} bonus pending`)}
          >
            <span>Approve · {usd(MEETING_BONUS_MINOR)}</span>
            <span aria-hidden="true">→</span>
          </button>
          <button type="button" className="btn-outline btn-sm" disabled={!decidable} onClick={() => setRejecting(true)}>
            Reject
          </button>
        </div>
      ) : (
        <span className="text-[12px] text-text-3">Admins approve meetings. You'll see rejections and their reasons on your daily report.</span>
      )}
      <span className="text-[11.5px] text-dim">Rejections need a reason; the BDR sees it on the daily report.</span>

      <Modal open={rejecting} onClose={() => setRejecting(false)} title={`Reject · ${row.company.name}`}>
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            await run(() => data.rejectMeeting(m.id, reason), "Rejected · the reason is on the BDR's daily report");
            setRejecting(false);
            setReason("");
          }}
        >
          <label className="flex flex-col gap-2">
            <span className="field-label">Reason</span>
            <input className="input" required value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Decision-maker not on the call" />
          </label>
          <button type="submit" className="btn-danger" disabled={!reason.trim()}>
            Reject meeting
          </button>
        </form>
      </Modal>
    </section>
  );
};

const Meetings = () => {
  const user = useUser();
  const toast = useToast();
  const isAdmin = user.role === "admin";
  const [params, setParams] = useSearchParams();
  const thisWeek = isoWeekKey(localDateKey(Date.now(), user.timezone));
  const week = /^\d{4}-W\d{2}$/.test(params.get("week") ?? "") ? params.get("week")! : thisWeek;
  const [view, setView] = useState<MeetingsWeek | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bookingPath, setBookingPath] = useState<string | null>(null);
  // Phones open on the list: a week calendar doesn't fit 375 px.
  const narrow = typeof window !== "undefined" && window.matchMedia?.("(max-width: 1023px)").matches;
  const mode = (params.get("view") ?? (narrow ? "list" : "calendar")) === "list" ? "list" : "calendar";
  const [calendarUser, setCalendarUser] = useState(user.id);
  const [calendarKey, setCalendarKey] = useState(0);
  const [booking, setBooking] = useState<{ date: string; time: string } | null | false>(false);
  const canBook = ["admin", "bdr", "closer"].includes(user.role);
  const [statusFilter, setStatusFilter] = useState<MeetingStatus | "all">(params.get("status") === "to_approve" ? "to_approve" : "all");
  const [q, setQ] = useState("");
  const [team, setTeam] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (user.role === "admin") data.listUsers().then((us) => setTeam(us.filter((u) => u.active && u.role !== "viewer")));
  }, [user.role]);
  useEffect(() => {
    data.bookingPath().then(setBookingPath);
  }, []);

  const load = useCallback(() => {
    setError(null);
    data
      .listMeetings(week)
      .then(setView)
      .catch((e: Error) => setError(e.message));
  }, [week]);
  useEffect(load, [load]);

  const selectedId = params.get("id");
  const selected = useMemo(
    () => view?.rows.find((r) => r.meeting.id === selectedId) ?? view?.rows.find((r) => r.status === "to_approve" || r.status === "to_hold") ?? view?.rows[0] ?? null,
    [view, selectedId],
  );

  const go = (w: string) => setParams(w === thisWeek ? {} : { week: w });
  const weekNo = Number(week.split("W")[1]);
  usePageChrome({ context: view ? `Week ${weekNo} · ${rangeLabel(view.start, view.end)}` : `Week ${weekNo}` });

  if (error) return <EmptyState title={error} action={<button className="btn-outline" type="button" onClick={load}>Retry</button>} />;
  if (!view) return <SkeletonRows rows={8} />;

  const s = view.stats;
  const month = localDateKey(Date.now(), user.timezone).slice(0, 7);
  const [y, mo] = month.split("-").map(Number);
  const lastMonth = new Date(Date.UTC(y, mo - 2, 1)).toISOString().slice(0, 7);
  const cols = "grid-cols-[110px_minmax(0,1.6fr)_minmax(0,0.8fr)_120px_80px]";
  const needle = q.trim().toLowerCase();
  const rows = view.rows.filter(
    (r) =>
      (statusFilter === "all" || r.status === statusFilter) &&
      (!needle || `${r.company.name} ${r.meeting.withWhom} ${r.bookedByName ?? ""} ${r.ownerName ?? ""}`.toLowerCase().includes(needle)),
  );

  return (
    <div className="flex flex-col gap-[18px]">
      <section className="flex flex-wrap items-center gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0">
          <h1 className="page-title m-0">Meetings</h1>
          <p className="m-0 mt-2 max-w-[660px] text-[14px] text-text-3">
            {s.booked} booked this week · {s.toCome} still to come · {s.waiting} waiting for approval
          </p>
        </div>
        <span className="flex-1" />
        <div className="flex flex-wrap items-center gap-2">
          <div className="seg items-center">
            <button type="button" aria-label="Previous week" onClick={() => go(shiftWeek(week, -1))}>
              ←
            </button>
            <span className="min-w-44 px-1.5 text-center text-[13px] text-text">
              Week {weekNo} · {rangeLabel(view.start, view.end)}
            </span>
            <button type="button" aria-label="Next week" onClick={() => go(shiftWeek(week, 1))}>
              →
            </button>
          </div>
          {week !== thisWeek ? (
            <button type="button" className="btn-ghost mx-1" onClick={() => go(thisWeek)}>
              This week
            </button>
          ) : null}
          {bookingPath ? (
            <button
              type="button"
              className="btn-outline btn-sm"
              onClick={async () => {
                const url = `${location.origin}${bookingPath}`;
                try {
                  await navigator.clipboard.writeText(url);
                  toast(`Copied ${url}`, "good");
                } catch {
                  toast(url, "info");
                }
              }}
            >
              Booking link ↗
            </button>
          ) : null}
          {isAdmin && !view.closedMonths.includes(lastMonth) ? (
            <button
              type="button"
              className="btn-outline btn-sm"
              onClick={async () => {
                try {
                  await data.closeMonth(lastMonth);
                  toast(`Closed ${lastMonth} · approvals locked, bonuses earned`, "good");
                  load();
                } catch (e) {
                  toast((e as Error).message, "error");
                }
              }}
            >
              Close {lastMonth}
            </button>
          ) : null}
        </div>
      </section>

      {view.waitingElsewhere?.length && user.role !== "viewer" ? (
        <div role="status" className="rv flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[18px] border border-lavender/30 bg-lavender/10 px-4 py-3 text-[13.5px]" style={rv(0)}>
          <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-lavender/20 text-[12px] font-semibold text-lavender">
            {view.waitingElsewhere.reduce((n, w) => n + w.count, 0)}
          </span>
          <span className="text-text-2">{isAdmin ? "Meetings from other weeks still need your approval:" : "Your meetings from other weeks still waiting for approval:"}</span>
          {view.waitingElsewhere.map((w) => (
            <button
              key={w.week}
              type="button"
              className="chip bg-lavender/15 text-lavender transition-colors hover:bg-lavender/25"
              onClick={() => {
                setStatusFilter("to_approve");
                setParams({ week: w.week, view: "list" });
              }}
            >
              Week {Number(w.week.split("W")[1])} · {w.count}
            </button>
          ))}
        </div>
      ) : null}

      <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3.5">
        <KpiCard title="Booked" value={s.booked} caption="This week · target 4+" />
        <KpiCard title="Held" value={s.held} caption={`${s.toCome} still to come`} tone="cyan" />
        <KpiCard
          title="Show rate"
          value={s.showRate === null ? "—" : `${Math.round(s.showRate * 100)}%`}
          caption="Of meetings already due · target 70%+"
          tone={s.showRate !== null && s.showRate >= 0.7 ? "mint" : "text"}
        />
        <KpiCard title="Approved" value={s.approved} caption={`${s.waiting} waiting`} tone="lavender" />
        <div
          className="card hov flex flex-col border-lime/30 p-[22px]"
          style={{ background: "linear-gradient(160deg, color-mix(in srgb, var(--lime) 16%, transparent), color-mix(in srgb, var(--lime) 4%, transparent))" }}
        >
          <span className="text-[12.5px] text-text-3">Bonus this week</span>
          <span className="my-1.5 font-display text-[38px] font-medium leading-[1.05] tracking-[-0.03em] tabular-nums text-text">
            <CountUp value={usd(s.bonusMinor)} />
          </span>
          <span className="text-[12.5px] text-text-3">$15 per approved</span>
        </div>
      </div>

      {user.role !== "viewer" ? (
        <div className="flex flex-wrap items-center gap-2">
          <div role="radiogroup" aria-label="Meetings view" className="seg">
            {(["calendar", "list"] as const).map((m) => (
              <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => setParams({ ...Object.fromEntries(params), view: m })} className={`capitalize ${mode === m ? "on" : ""}`}>
                {m}
              </button>
            ))}
          </div>
          {canBook ? (
            <button type="button" className="btn-light btn-sm ml-auto" onClick={() => setBooking(null)}>
              + New meeting
            </button>
          ) : null}
          {mode === "calendar" && isAdmin ? (
            <select aria-label="Whose calendar" className={`input h-9 w-48 !rounded-full !bg-glass-2 px-4 text-[12.5px] ${canBook ? "" : "ml-auto"}`} value={calendarUser} onChange={(e) => setCalendarUser(e.target.value)}>
              {team.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.id === user.id ? "My calendar" : `${u.name}'s calendar`}
                </option>
              ))}
            </select>
          ) : null}
        </div>
      ) : null}

      {mode === "list" && user.role !== "viewer" && view.rows.length ? (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex h-[42px] w-60 items-center gap-2.5 rounded-full border border-line bg-glass-2 px-4 transition-[border-color,box-shadow] duration-200 focus-within:border-lime/50 focus-within:shadow-[0_0_0_4px_color-mix(in_srgb,var(--accent)_10%,transparent)]">
            <Icon d={ICONS.search} size={15} className="shrink-0 text-text-3" />
            <input
              type="search"
              className="w-full border-0 bg-transparent text-[13.5px] text-text outline-none placeholder:text-text-3"
              placeholder="Company or person"
              aria-label="Search meetings"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </label>
          <div role="radiogroup" aria-label="Status" className="seg">
            {(["all", "upcoming", "to_hold", "to_approve", "approved", "no_show", "rejected"] as const).map((st) => (
              <button key={st} type="button" role="radio" aria-checked={statusFilter === st} onClick={() => setStatusFilter(st)} className={statusFilter === st ? "on" : ""}>
                {st === "all" ? "All" : STATUS[st].label} <span className="opacity-65">{st === "all" ? view.rows.length : view.rows.filter((r) => r.status === st).length}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {user.role === "viewer" ? (
        <EmptyState title="Your role sees meeting totals only. Ask an admin if you need the individual meetings." />
      ) : mode === "calendar" ? (
        <div className="flex flex-col gap-3.5">
          {calendarUser === user.id ? <GoogleCalendarCard onChange={() => setCalendarKey((k) => k + 1)} /> : null}
          <CalendarView key={calendarKey} timezone={user.timezone} userId={calendarUser === user.id ? undefined : calendarUser} onSlot={canBook ? (date, time) => setBooking({ date, time }) : undefined} />
        </div>
      ) : !view.rows.length ? (
        <EmptyState title="No meetings scheduled this week. Booked meetings from the call workspace show up here." action={<Link className="btn-outline" to="/call">Start calling →</Link>} />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-[18px] xl:grid-cols-[minmax(0,1fr)_360px]">
          {/* Phones: one card per meeting, opening its page. */}
          <section aria-label="Meetings this week" className="flex flex-col gap-2 sm:hidden">
            {rows.map((r, i) => {
              const tz = r.company.timezone ?? user.timezone;
              return (
                <Link key={r.meeting.id} to={`/meetings/${r.meeting.id}`} className="card hov rv flex items-center gap-3 !rounded-[18px] p-3.5 text-text" style={rv(Math.min(i, 12) * 0.4)}>
                  <span className="flex w-16 shrink-0 flex-col text-[12px] font-medium">
                    {when(r.meeting.scheduledAt, tz)}
                    <span className="text-[10px] text-text-3">{zoneAbbr(tz)}</span>
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-[14px] font-medium">{r.company.name}</span>
                    <span className="truncate text-[12px] text-text-3">{r.meeting.withWhom}</span>
                  </span>
                  <Pill hue={STATUS[r.status].hue} dot>
                    {STATUS[r.status].label}
                  </Pill>
                </Link>
              );
            })}
          </section>
          <section aria-label="Meetings this week, table" className="card hidden min-w-0 overflow-x-auto px-3.5 py-1.5 sm:block">
            <div className={`grid ${cols} min-w-[640px] gap-3 px-2 py-3 text-[12px] font-medium text-text-3`}>
              <span>When</span>
              <span>Company</span>
              <span>Owner</span>
              <span>Status</span>
              <span>Bonus</span>
            </div>
            {rows.map((r, i) => {
              const tz = r.company.timezone ?? user.timezone;
              const active = selected?.meeting.id === r.meeting.id;
              return (
                <button
                  key={r.meeting.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setParams({ ...(week === thisWeek ? {} : { week }), id: r.meeting.id })}
                  className={`fade-up grid w-full ${cols} min-w-[640px] items-center gap-3 rounded-[14px] border-t border-line-soft px-2 py-3 text-left text-[13.5px] transition-colors duration-200 ${
                    active ? "bg-lime/[0.07]" : r.status === "to_approve" ? "bg-glass hover:bg-glass-2" : "hover:bg-glass"
                  }`}
                  style={{ animationDelay: `${Math.min(i, 15) * 0.025}s` }}
                >
                  <span className="text-[13px]" title={`Your time: ${when(r.meeting.scheduledAt, user.timezone)} ${zoneAbbr(user.timezone)}`}>
                    <b className="font-medium">{when(r.meeting.scheduledAt, tz)}</b>
                    <span className="block text-[11.5px] text-text-3">{zoneAbbr(tz)} local</span>
                  </span>
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate font-medium">{r.company.name}</span>
                    <span className="truncate text-[12px] text-text-3">
                      <span style={{ color: `var(--${MEETING_TYPE_HUE[r.meeting.type]})` }}>{r.meeting.type === "in_person" ? "In person" : r.meeting.type === "phone" ? "Phone" : "Video"}</span> · {r.contact?.title ?? r.meeting.withWhom}
                      {r.status === "rejected" && r.meeting.rejectReason ? ` · ${r.meeting.rejectReason}` : ""}
                    </span>
                  </span>
                  <span className="flex min-w-0 items-center gap-2 text-text-2">
                    <Avatar id={r.meeting.bookedBy} name={r.bookedByName} size={24} />
                    <span className="truncate">{r.bookedByName ?? "—"}</span>
                  </span>
                  <span className="justify-self-start">
                    <Pill hue={STATUS[r.status].hue} dot>
                      {STATUS[r.status].label}
                    </Pill>
                  </span>
                  <span className={`num ${r.bonus === "earned" ? "text-lime" : "text-text-3"}`}>{r.bonus === "earned" ? `+${usd(MEETING_BONUS_MINOR)}` : r.bonus === "pending" ? "pending" : "—"}</span>
                </button>
              );
            })}
          </section>
          {selected ? (
            <div className="hidden sm:contents">
            <ApprovalPanel
              row={selected}
              isAdmin={isAdmin}
              canMark={isAdmin || selected.meeting.bookedBy === user.id || selected.meeting.ownerId === user.id}
              onChanged={load}
            />
            </div>
          ) : null}
        </div>
      )}
      <NewMeetingModal
        open={booking !== false}
        initial={booking || null}
        onClose={() => setBooking(false)}
        onBooked={() => {
          load();
          setCalendarKey((k) => k + 1);
        }}
      />
    </div>
  );
};

export default Meetings;
