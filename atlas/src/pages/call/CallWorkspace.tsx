import OfferPrices from "@/components/OfferPrices";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Modal, useToast } from "@/components/ui/overlay";
import { BrandChip, EmptyState, SkeletonRows } from "@/components/ui/primitives";
import { DISPOSITIONS, type Disposition, type DispositionKey } from "@/config/dispositions";
import { industryLabel, LIST_LABEL } from "@/config/leads";
import { QUEUE } from "@/config/queue";
import { fillScript, SCRIPTS } from "@/config/scripts";
import { AccessError, data, type CallContext, type Meeting, type TodayStats } from "@/data";
import { timelineDate } from "@/lib/format";
import { KPI_TARGETS, MEETING_BONUS_MINOR } from "@/config/targets";
import { InboundWaiting } from "@/pages/today/RoleCards";
import { isTypingTarget } from "@/lib/hotkeys";
import { CountUp, Ring } from "@/lib/motion";
import { Forbidden } from "@/pages/StatusPages";
import { CompanyEditModal } from "@/components/LeadForms";
import type { ContactInput } from "@/data";
import EmailCompose from "@/components/EmailCompose";
import { queueUpdated } from "@/lib/events";
import { addBusinessDays, localDateKey, localHHMM, parseWindow, zonedToUtc, zoneAbbr } from "@/services/time";
import { telephony, type CallHandle, type CallResult, type CallStatus } from "@/services/telephony";

type Pending = Extract<DispositionKey, "gatekeeper" | "call_back" | "meeting_booked" | "do_not_contact"> | "skip" | null;
const NEEDS_FORM = new Set<DispositionKey>(["gatekeeper", "call_back", "meeting_booked", "do_not_contact"]);
/** Allowed even when calling is blocked: they fix the data, not call it. */
const ALWAYS_ALLOWED = new Set<DispositionKey>(["wrong_number", "do_not_contact"]);
const NOTES_DEBOUNCE_MS = 1000;

const mmss = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
/** Score ring colour per tier. */
const TIER_RING = { A: "var(--lime)", B: "var(--blue)", C: "var(--lilac)", D: "var(--text-3)" } as const;

/** "YYYY-MM-DDTHH:MM" in the lead's zone → UTC ISO. */
const localInputToIso = (value: string, tz: string) => {
  const [date, time] = value.split("T");
  return new Date(zonedToUtc(date, time, tz)).toISOString();
};
const isoToLocalInput = (ms: number, tz: string) => `${localDateKey(ms, tz)}T${localHHMM(ms, tz)}`;

/** One-tap callback times, in the lead's local time. */
const callbackPresets = (tz: string) => {
  const today = localDateKey(Date.now(), tz);
  return [
    { label: "In 1 hour", value: isoToLocalInput(Math.ceil((Date.now() + 3_600_000) / 900_000) * 900_000, tz) },
    { label: "Tomorrow 9:00", value: `${addBusinessDays(today, 1)}T09:00` },
    { label: "Tomorrow 14:00", value: `${addBusinessDays(today, 1)}T14:00` },
    { label: "In 3 days", value: `${addBusinessDays(today, 3)}T10:00` },
  ];
};

const ShieldIcon = ({ ok }: { ok: boolean }) => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true" className={`mt-px shrink-0 ${ok ? "text-lime" : "text-coral"}`}>
    <path d={ok ? "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM8.5 12l2.5 2.5 4.5-5" : "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 9l6 6M15 9l-6 6"} />
  </svg>
);

const DIAL_GOAL = KPI_TARGETS.find((k) => k.key === "dials_per_day")!.min;
const TALK_GOAL = KPI_TARGETS.find((k) => k.key === "conversations_per_day")!.min;
const MEET_GOAL = KPI_TARGETS.find((k) => k.key === "meetings_booked")!.min;
const SKIP_REASONS = ["Already spoke today", "Business closed", "Not our industry", "Duplicate lead", "Asked for email only"];

/** The BDR's day while dialling: progress against the targets, and what it's worth. Refreshed after every outcome. */
const DayStrip = ({ refresh }: { refresh: string }) => {
  const [s, setS] = useState<TodayStats | null>(null);
  useEffect(() => {
    data.todayStats().then(setS, () => setS(null));
  }, [refresh]);
  if (!s) return null;
  const cells = [
    { label: "Dials today", v: s.dials, goal: DIAL_GOAL },
    { label: "Conversations", v: s.conversations, goal: TALK_GOAL },
    { label: "Meetings", v: s.meetingsBookedWeek, goal: MEET_GOAL },
  ];
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(110px,1fr))] gap-2.5" aria-label="Your day">
      {cells.map((c) => {
        const pct = Math.min(1, c.v / c.goal);
        return (
          <div key={c.label} title={c.label === "Meetings" ? "Meetings booked this week" : undefined} className="mini hov flex min-w-0 flex-col gap-1">
            <span className="truncate text-[12px] text-text-3">{c.label}</span>
            <span className="text-[19px] font-semibold leading-tight tabular-nums text-text">
              <CountUp value={c.v} />
              <span className="font-medium text-dim"> / {c.goal}</span>
            </span>
            <span className="track mt-1 h-1">
              <span className="fill block" style={{ width: `${pct * 100}%`, background: pct >= 1 ? "var(--lime)" : "var(--blue)" }} />
            </span>
          </div>
        );
      })}
      <Link to="/commissions" className="mini hov flex min-w-0 flex-col gap-1 border-lime/25 bg-lime/10" title="Meetings waiting for a founder to approve, $15 each">
        <span className="truncate text-[12px] text-text-2">Bonus pending</span>
        <span className="text-[19px] font-semibold leading-tight tabular-nums text-lime">
          <CountUp value={`+$${((s.meetingsAwaitingApproval * MEETING_BONUS_MINOR) / 100).toLocaleString("en-US")}`} />
        </span>
      </Link>
    </div>
  );
};

/** The last real conversation with this lead, so the BDR never opens with "have we spoken before?". */
const LastTouch = ({ activities, tz }: { activities: CallContext["detail"]["activities"]; tz: string }) => {
  const last = activities.find((a) => a.type === "call" && (a.detail || a.disposition)) ?? activities.find((a) => a.type === "call");
  if (!last) return <div className="rounded-[14px] border border-gold/25 bg-gold/10 px-3.5 py-3 text-[13px] text-text">First call to this business. Use the opener.</div>;
  return (
    <div className="flex flex-col gap-1 rounded-[14px] border border-line bg-glass px-3.5 py-3 text-[13px]">
      <span className="text-[12px] text-text-3">
        Last call · {timelineDate(last.at, tz)} · {last.title}
      </span>
      {last.detail ? <span className="text-text-2">"{last.detail}"</span> : null}
    </div>
  );
};

/** An approved answer, or, until the co-founder writes one, a safe move that makes no claims. */
const ObjectionAnswer = ({ answer }: { answer: string }) =>
  answer.startsWith("[") ? (
    <div className="fade-up flex flex-col gap-1 rounded-[16px] border border-line bg-glass px-4 py-3 text-[13px]">
      <span className="font-medium text-text">No approved answer yet. Don't improvise a claim.</span>
      <span className="text-text-2">Acknowledge it, ask "what would have to be true for this to be worth 15 minutes?", and offer the demo line. It's logged in your notes so a founder writes this answer next.</span>
    </div>
  ) : (
    <p className="fade-up m-0 rounded-[16px] border border-gold/30 bg-gold/10 px-4 py-3 text-[14px] leading-relaxed text-text">{answer}</p>
  );

const Finished = ({ onPull }: { onPull: () => void }) => {
  const [stats, setStats] = useState<TodayStats | null>(null);
  // An empty queue (nothing assigned yet) is not a finished one: don't congratulate a new BDR on 0 calls.
  const [empty, setEmpty] = useState(false);
  useEffect(() => {
    data.todayStats().then(setStats);
    data.getQueue().then((v) => setEmpty(!v || !v.queue.items.length));
  }, []);
  return (
    <div className="hero-card flex flex-col gap-6 px-7 py-[26px]">
      <h1 className="m-0 font-display text-[clamp(40px,5vw,56px)] font-medium leading-[0.95] tracking-[-0.04em]">{empty ? "Nothing in your queue yet." : "Queue done. Great work."}</h1>
      {empty ? (
        <p className="m-0 max-w-[560px] text-[15px] text-text-2">Your queue fills from the leads assigned to you. Once an admin assigns some from Leads, pull them in here.</p>
      ) : null}
      {stats && !empty ? (
        <p className="m-0 text-[15px] text-text-2">
          Today: <span className="font-semibold tabular-nums text-text"><CountUp value={stats.dials} /></span> dials · <span className="font-semibold tabular-nums text-text"><CountUp value={stats.conversations} /></span> conversations ·{" "}
          <span className="font-semibold tabular-nums text-text"><CountUp value={stats.meetingsBookedWeek} /></span> meetings booked this week.
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary" onClick={onPull}>
          {empty ? "Check for new leads" : "Pull more leads →"}
        </button>
        <Link to="/today" className="btn-outline">
          Back to Today
        </Link>
      </div>
    </div>
  );
};

/** Fix the contact mid-call: wrong name, a direct line, the email they just gave. */
const ContactEditModal = ({ leadId, contact, onClose, onSaved }: { leadId: string; contact: CallContext["detail"]["contact"]; onClose: () => void; onSaved: () => void }) => {
  const toast = useToast();
  const [f, setF] = useState<ContactInput>({
    id: contact?.id,
    firstName: contact?.firstName ?? "",
    lastName: contact?.lastName ?? "",
    title: contact?.title ?? null,
    email: contact?.email ?? null,
    phone: contact?.phone ?? null,
    isDecisionMaker: contact?.isDecisionMaker ?? false,
  });
  return (
    <Modal open onClose={onClose} title={contact ? "Edit contact" : "Add the person you're talking to"}>
      <form
        className="grid gap-3 text-[13px] sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await data.saveContact(leadId, f);
            toast("Contact saved", "good");
            onClose();
            onSaved();
          } catch (err) {
            toast((err as Error).message, "error");
          }
        }}
      >
        <label className="flex flex-col gap-1.5">
          <span className="field-label">First name</span>
          <input autoFocus className="input" required value={f.firstName} onChange={(e) => setF({ ...f, firstName: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="field-label">Last name</span>
          <input className="input" value={f.lastName} onChange={(e) => setF({ ...f, lastName: e.target.value })} />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="field-label">Role</span>
          <input className="input" value={f.title ?? ""} onChange={(e) => setF({ ...f, title: e.target.value || null })} placeholder="Owner, office manager…" />
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="field-label">Direct phone</span>
          <input className="input" value={f.phone ?? ""} onChange={(e) => setF({ ...f, phone: e.target.value || null })} />
        </label>
        <label className="flex flex-col gap-1.5 sm:col-span-2">
          <span className="field-label">Email</span>
          <input className="input" type="email" value={f.email ?? ""} onChange={(e) => setF({ ...f, email: e.target.value || null })} />
        </label>
        <label className="flex items-center gap-2 sm:col-span-2">
          <input type="checkbox" checked={f.isDecisionMaker} onChange={(e) => setF({ ...f, isDecisionMaker: e.target.checked })} />
          Decides on the purchase
        </label>
        <button type="submit" className="btn-primary sm:col-span-2" disabled={!f.firstName.trim()}>
          Save contact
        </button>
      </form>
    </Modal>
  );
};

const CallWorkspace = () => {
  const { leadId } = useParams();
  const [params] = useSearchParams();
  /** Opened from the lead page's Book meeting: book, then go back to the lead. */
  const bookOnly = params.get("book") === "1";
  const user = useUser();
  const toast = useToast();
  const navigate = useNavigate();

  const [ctx, setCtx] = useState<CallContext | null | undefined>(undefined);
  const [error, setError] = useState<Error | null>(null);
  const [status, setStatus] = useState<CallStatus>("ready");
  const [elapsed, setElapsed] = useState(0);
  const [muted, setMuted] = useState(false);
  const [held, setHeld] = useState(false);
  const [notes, setNotes] = useState("");
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState(false);
  const [help, setHelp] = useState(false);
  const [composing, setComposing] = useState(false);
  const [objection, setObjection] = useState<string | null>(null);
  /** The outcome button last pressed: it turns lime while its form is open or it is being logged. */
  const [chosen, setChosen] = useState<DispositionKey | null>(null);
  const [form, setForm] = useState({ gatekeeper: "", callback: "", meeting: "", withWhom: "", type: "video" as Meeting["type"], skip: "" });

  const handle = useRef<CallHandle | null>(null);
  const ended = useRef<Promise<CallResult> | null>(null);
  const result = useRef<CallResult | null>(null);
  const connectedAt = useRef<number | null>(null);
  const notesDirty = useRef(false);
  const notesRef = useRef(notes);
  notesRef.current = notes;
  const notesEl = useRef<HTMLTextAreaElement>(null);

  const [editing, setEditing] = useState<"company" | "contact" | null>(null);
  const [allHistory, setAllHistory] = useState(false);
  const load = useCallback(() => {
    setError(null);
    data
      .callContext(leadId)
      .then((c) => {
        setCtx(c);
        if (c && !leadId) navigate(`/call/${c.detail.lead.id}`, { replace: true });
      })
      .catch((e: Error) => setError(e));
  }, [leadId, navigate]);

  // New lead: reset the call state and load its context (and saved draft notes).
  useEffect(() => {
    setCtx(undefined);
    setStatus("ready");
    setElapsed(0);
    setMuted(false);
    setHeld(false);
    setPending(null);
    setObjection(null);
    setChosen(null);
    handle.current = null;
    ended.current = null;
    result.current = null;
    connectedAt.current = null;
    load();
  }, [load]);

  useEffect(() => {
    if (ctx && bookOnly) setPending("meeting_booked");
  }, [ctx, bookOnly]);

  useEffect(() => {
    if (!ctx) return;
    setNotes(ctx.draftNotes);
    notesDirty.current = false;
    const tz = ctx.detail.company.timezone ?? user.timezone;
    const contact = ctx.detail.contact;
    const firstWindow = parseWindow(QUEUE.windows[ctx.detail.lead.listType].call[0])[0];
    setForm({
      gatekeeper: "",
      callback: isoToLocalInput(Math.ceil((Date.now() + 3_600_000) / 900_000) * 900_000, tz),
      meeting: `${addBusinessDays(localDateKey(Date.now(), tz), 1)}T${firstWindow === "07:00" ? "10:00" : firstWindow}`,
      withWhom: contact ? `${contact.firstName} ${contact.lastName}`.trim() : "",
      type: "video",
      skip: "",
    });
  }, [ctx, user.timezone]);

  // Notes are saved automatically (1 s debounce) and flushed when leaving the lead.
  const currentLead = ctx?.detail.lead.id;
  useEffect(() => {
    if (!currentLead || !notesDirty.current) return;
    const t = window.setTimeout(() => {
      data.saveCallNotes(currentLead, notesRef.current);
      notesDirty.current = false;
    }, NOTES_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [notes, currentLead]);
  useEffect(
    () => () => {
      if (currentLead && notesDirty.current) data.saveCallNotes(currentLead, notesRef.current);
    },
    [currentLead],
  );

  // Call timer.
  useEffect(() => {
    if (status !== "connected") return;
    const t = window.setInterval(() => setElapsed(Math.round((Date.now() - (connectedAt.current ?? Date.now())) / 1000)), 250);
    return () => window.clearInterval(t);
  }, [status]);

  const tz = ctx?.detail.company.timezone ?? user.timezone;
  const phone = ctx ? (ctx.detail.contact?.phone ?? ctx.detail.company.phone) : null;
  const canCall = Boolean(ctx?.compliance.allowed && phone && telephony.available);
  const live = status === "ringing" || status === "connected";

  const startCall = () => {
    if (!ctx || !canCall || live || !phone) return;
    result.current = null;
    setElapsed(0);
    const { handle: h, ended: e } = telephony.call(phone, {
      onStatus: (s) => {
        if (s === "connected") connectedAt.current = Date.now();
        setStatus(s);
      },
    });
    handle.current = h;
    ended.current = e.then((r) => (result.current = r));
  };

  const hangUp = async () => {
    if (!handle.current || !live) return result.current;
    handle.current.hangUp();
    return ended.current;
  };

  const advance = useCallback(async () => {
    queueUpdated();
    const next = await data.callContext();
    if (next) navigate(`/call/${next.detail.lead.id}`);
    else {
      setCtx(null);
      navigate("/call", { replace: true });
    }
  }, [navigate]);

  const submit = async (key: DispositionKey) => {
    if (!ctx || busy) return;
    setBusy(true);
    try {
      const r = (await hangUp()) ?? result.current;
      const out = await data.logOutcome({
        leadId: ctx.detail.lead.id,
        disposition: key,
        notes: notesRef.current,
        durationS: r?.durationS ?? 0,
        recordingUrl: r?.recordingUrl ?? null,
        gatekeeperName: key === "gatekeeper" ? form.gatekeeper.trim() || undefined : undefined,
        callbackAt: key === "call_back" ? localInputToIso(form.callback, tz) : undefined,
        meeting: key === "meeting_booked" ? { at: localInputToIso(form.meeting, tz), withWhom: form.withWhom.trim() || "Contact", type: form.type } : undefined,
      });
      notesDirty.current = false;
      setPending(null);
      toast(`${ctx.detail.company.name} · ${out.message}`, "good");
      if (bookOnly && key === "meeting_booked") navigate(`/leads/${ctx.detail.lead.id}`);
      else await advance();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const choose = (d: Disposition) => {
    if (!ctx || busy) return;
    if (!ctx.compliance.allowed && !ALWAYS_ALLOWED.has(d.key) && status !== "ended") {
      toast("Calling is blocked for this lead. Skip it, or log Wrong number / Do not contact.", "error");
      return;
    }
    setChosen(d.key);
    if (NEEDS_FORM.has(d.key)) setPending(d.key as Pending);
    else submit(d.key);
  };

  const skip = async () => {
    if (!ctx || !form.skip.trim()) return;
    try {
      await hangUp();
      if (notesDirty.current) await data.saveCallNotes(ctx.detail.lead.id, notesRef.current);
      await data.skipLead(ctx.detail.lead.id, form.skip);
      setPending(null);
      toast(`Skipped ${ctx.detail.company.name}`, "info");
      await advance();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  // Keyboard: C call/hang up · 1–9 outcome · N skip · E email · B book · M mute · ? help. Never while typing.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (isTypingTarget(e.target)) {
        if (e.key === "Escape") (e.target as HTMLElement).blur();
        return;
      }
      if (!ctx || pending || help || composing) return;
      const k = e.key.toLowerCase();
      const d = DISPOSITIONS.find((x) => x.hotkey === k);
      if (d) {
        e.preventDefault();
        choose(d);
      } else if (k === "c") {
        e.preventDefault();
        if (live) hangUp();
        else startCall();
      } else if (k === "n") {
        e.preventDefault();
        setPending("skip");
      } else if (k === "b") {
        e.preventDefault();
        setPending("meeting_booked");
      } else if (k === "e") {
        e.preventDefault();
        setComposing(true);
      } else if (k === "m" && live) {
        setMuted((m) => {
          handle.current?.setMuted(!m);
          return !m;
        });
      } else if (e.key === "?") {
        setHelp(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  usePageChrome(
    ctx
      ? {
          context: ctx.position ? `Lead ${ctx.position.index} of ${ctx.position.total}` : `Lead · ${ctx.detail.company.name}`,
          action: { label: "Today", to: "/today" },
        }
      : null,
  );

  if (error instanceof AccessError && error.status === 403) return <Forbidden />;
  if (error)
    return (
      <div className="flex items-center gap-4 text-[14px] text-coral">
        {error.message}
        <button type="button" className="btn-outline h-9" onClick={load}>
          Retry
        </button>
      </div>
    );
  if (ctx === undefined) return <SkeletonRows rows={8} />;
  if (ctx === null)
    return user.dailyCapacity ? (
      <Finished
        onPull={async () => {
          await data.buildQueue();
          queueUpdated();
          load();
        }}
      />
    ) : (
      <EmptyState title="You don't have a daily queue. Open a lead from Leads and press Call there." action={<Link className="btn-outline" to="/leads">Go to leads →</Link>} />
    );

  const { lead, company, contact } = ctx.detail;
  const script = SCRIPTS[lead.listType];
  const why = lead.scoreBreakdown.filter((l) => l.points > 0);
  const contactName = contact ? `${contact.firstName} ${contact.lastName}`.trim() : "";
  const activities = ctx.detail.activities;

  return (
    <div className="grid gap-[18px] xl:grid-cols-[minmax(260px,300px)_minmax(0,1fr)_minmax(260px,300px)]">
      {/* Left: the lead */}
      <section aria-label="Lead" className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-col">
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            {company.brandInterest.slice(0, 1).map((b) => (
              <BrandChip key={b} brand={b} />
            ))}
            <span className="text-text-3">
              {LIST_LABEL[lead.listType]} · {industryLabel(company.industry)}
            </span>
          </div>
          <h1 className="m-0 mt-3 flex items-start gap-2.5 font-display text-[clamp(34px,3.6vw,42px)] font-medium leading-[1.02] tracking-[-0.03em]">
            <Link to={`/leads/${lead.id}`} className="min-w-0 text-text transition-colors hover:text-lime">
              {company.name}
            </Link>
            <button type="button" className="btn-ghost ml-auto shrink-0 pt-2 font-sans text-[13px] font-medium tracking-normal" onClick={() => setEditing("company")} title="Fix the company details">
              Edit
            </button>
          </h1>
          <div className="mt-2.5 text-[13px] text-text-3">
            {[company.city, company.region].filter(Boolean).join(", ")} · local time <span className="tabular-nums text-text">{company.timezone ? localHHMM(Date.now(), company.timezone) : "—"}</span>
            {company.reviewsCount ? ` · ${company.reviewsCount} reviews` : ""}
            {company.rating ? ` · ${company.rating}` : ""}
          </div>
          <div className="mt-3">
            <LastTouch activities={ctx.detail.activities} tz={user.timezone} />
          </div>
        </div>

        <article className="card hov flex items-center gap-4 p-[22px]">
          <Ring pct={Math.max(0, Math.min(1, lead.score / 100))} size={80} color={TIER_RING[lead.tier]} label={`Score ${lead.score}, tier ${lead.tier}`}>
            <text x="50" y="52" textAnchor="middle" fill="var(--text)" fontFamily="var(--display)" fontSize="26">
              {lead.score}
            </text>
            <text x="50" y="68" textAnchor="middle" fill="var(--text-3)" fontSize="11">
              Tier {lead.tier}
            </text>
          </Ring>
          <div className="flex min-w-0 flex-col gap-[3px]">
            <b className="truncate font-medium">{contactName || "No named contact"}</b>
            {contact?.title ? <span className="truncate text-[12px] text-text-3">{contact.title}</span> : null}
            <span className="text-[13px] tabular-nums">{phone ?? "No phone"}</span>
            <span className={`text-[11.5px] ${contact?.phoneInvalid ? "text-coral" : "text-lime"}`}>
              {contact?.phoneInvalid ? "Marked invalid" : contact?.phone ? "Direct line" : "Main line"}
              {contact?.phoneVerified ? " · verified" : ""}
            </span>
            <button type="button" className="btn-ghost self-start text-[12.5px]" onClick={() => setEditing("contact")}>
              {contact ? "Edit contact" : "+ Add contact"}
            </button>
          </div>
        </article>
        {editing === "company" ? <CompanyEditModal leadId={lead.id} company={company} onClose={() => setEditing(null)} onSaved={load} /> : null}
        {editing === "contact" ? <ContactEditModal leadId={lead.id} contact={contact} onClose={() => setEditing(null)} onSaved={load} /> : null}

        <article className="card flex flex-col gap-[11px] p-[22px]">
          <h2 className="m-0 text-[15px]">Why this score</h2>
          {why.slice(0, 6).map((l, n) => (
            <div key={l.ruleId} className="fade-up flex gap-3 text-[13px]" style={{ animationDelay: `${0.4 + n * 0.07}s` }}>
              <span className="flex-1 text-text-2">{l.label}</span>
              <b className="font-semibold tabular-nums text-lime">+{l.points}</b>
            </div>
          ))}
          {why.length > 6 ? (
            <Link to={`/leads/${lead.id}`} className="text-[12.5px] text-text-3 hover:text-text">
              + {why.length - 6} more rules · see lead detail
            </Link>
          ) : null}
        </article>

        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-[18px] border p-3.5 text-[12.5px] ${ctx.compliance.allowed ? "border-lime/20 bg-lime/[.08] text-text-2" : "border-coral/40 bg-coral/10 text-coral"}`}
        >
          <ShieldIcon ok={ctx.compliance.allowed} />
          <span>{ctx.compliance.allowed ? `Allowed to call: ${ctx.compliance.reasons.join(", ")}.` : `Blocked: ${ctx.compliance.reasons.join(" · ")}.`}</span>
        </div>
      </section>

      {/* Center: the call */}
      <section aria-label="Live call" className="flex min-w-0 flex-col gap-4">
        {/* Speed-to-lead beats the queue: an inbound request waiting is the best call of the day. */}
        {!live ? <InboundWaiting /> : null}
        <DayStrip refresh={lead.id} />
        <article className="hero-card flex flex-wrap items-center gap-[18px] p-[22px]">
          <div className="flex flex-col">
            <span className="flex items-center gap-2 text-[12.5px] text-text-3" aria-live="polite">
              <span
                className={`h-2 w-2 rounded-full ${status === "connected" ? "bg-peach" : status === "ringing" ? "animate-pulse bg-peach" : status === "ended" ? "bg-dim" : "bg-lime"}`}
                aria-hidden="true"
              />
              <span className={status === "connected" ? "text-peach-2" : status === "ringing" ? "text-text" : ""}>
                {status}
                {muted ? " · muted" : ""}
                {held ? " · on hold" : ""}
              </span>
            </span>
            <span className="font-display text-[60px] font-medium leading-[1.05] tracking-[-0.03em] tabular-nums">{mmss(elapsed)}</span>
            <span className="text-[12px] text-dim">
              {telephony.name} · calls over 60 s are recorded{result.current?.recordingUrl ? " · this call was recorded" : ""}
            </span>
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2.5">
            {live ? (
              <>
                <button
                  type="button"
                  className="btn-outline"
                  aria-pressed={muted}
                  onClick={() => {
                    handle.current?.setMuted(!muted);
                    setMuted(!muted);
                  }}
                >
                  {muted ? "Unmute" : "Mute"}
                </button>
                <button
                  type="button"
                  className="btn-outline"
                  aria-pressed={held}
                  onClick={() => {
                    handle.current?.setHeld(!held);
                    setHeld(!held);
                  }}
                >
                  {held ? "Resume" : "Hold"}
                </button>
                <button type="button" className="btn-outline" disabled title="Keypad arrives with Twilio calling">
                  Keypad
                </button>
                <button
                  type="button"
                  className="btn h-[62px] animate-[call-ring_1.6s_ease-out_infinite] border-transparent bg-peach px-[34px] text-[16px] font-semibold text-[#2A1610] hover:bg-peach-2"
                  onClick={() => hangUp()}
                >
                  End call
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn-primary h-[62px] px-[34px] text-[16px]"
                disabled={!canCall}
                title={canCall ? `Call ${phone} (C)` : ctx.compliance.reasons.join(" · ")}
                onClick={startCall}
              >
                {status === "ended" ? "Call again" : "Call"} <span aria-hidden="true">→</span>
              </button>
            )}
          </div>
        </article>

        <article className="card flex flex-col gap-3.5 p-[22px]">
          <span className="text-[12.5px] text-text-3">
            Script · {LIST_LABEL[lead.listType]} · opener under 20 seconds{script.draft ? " · draft" : ""}
          </span>
          <p className="m-0 font-display text-[21px] leading-[1.42] tracking-[-0.01em]">“{fillScript(script.opener, contact?.firstName ?? "", user.name.split(" ")[0])}”</p>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2.5">
            {script.questions.map((q, i) => (
              <div key={q} className="mini hov text-[13px]">
                <div className="mb-1.5 text-[11.5px] text-dim">0{i + 1}</div>
                {q}
              </div>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {script.objections.map((o) => (
              <button
                key={o.label}
                type="button"
                aria-expanded={objection === o.label}
                onClick={() => {
                  const open = objection !== o.label;
                  setObjection(open ? o.label : null);
                  // Logged in the notes, so the founders see which objections come up and write those answers first.
                  if (open && !notesRef.current.includes(`Objection: ${o.label}`)) {
                    notesDirty.current = true;
                    setNotes((n) => `${n}${n && !n.endsWith("\n") ? "\n" : ""}Objection: ${o.label}`);
                  }
                }}
                className={`${objection === o.label ? "btn-primary" : "btn-outline"} btn-sm`}
              >
                {o.label}
              </button>
            ))}
          </div>
          {objection ? <ObjectionAnswer answer={script.objections.find((o) => o.label === objection)?.answer ?? ""} /> : null}
        </article>

        <article className="card flex flex-col gap-3.5 p-[22px]">
          <label className="flex flex-col gap-2 text-[13px] text-text-3">
            Notes · saved automatically
            <textarea
              ref={notesEl}
              value={notes}
              onChange={(e) => {
                notesDirty.current = true;
                setNotes(e.target.value);
              }}
              rows={3}
              className="input h-auto resize-y rounded-[16px] p-3.5 text-[16px]"
              placeholder="What did you learn? Esc to leave the notes and use shortcuts."
            />
          </label>

          <div className="flex justify-between text-[13px] text-text-3">
            <span>Outcome</span>
            <span>press 1–9</span>
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2">
            {DISPOSITIONS.map((d) => {
              const disabled = busy || (!ctx.compliance.allowed && !ALWAYS_ALLOWED.has(d.key) && status !== "ended");
              const on = pending === d.key || (busy && chosen === d.key);
              return (
                <button
                  key={d.key}
                  type="button"
                  title={d.effect}
                  disabled={disabled && !on}
                  aria-pressed={on}
                  onClick={() => choose(d)}
                  className={`flex h-[46px] items-center gap-2.5 rounded-[14px] border px-3 text-left text-[13px] font-medium transition duration-200 active:scale-[.96] disabled:cursor-not-allowed disabled:opacity-40 ${
                    on
                      ? "border-lime bg-lime text-accent-ink"
                      : d.tone === "ice"
                        ? "border-lime/35 bg-glass text-lime hover:border-lime/60 hover:bg-glass-2"
                        : d.tone === "coral"
                          ? "border-peach/35 bg-glass text-peach-2 hover:border-peach/60 hover:bg-glass-2"
                          : "border-line-strong bg-glass text-text hover:border-line-button hover:bg-glass-2"
                  }`}
                >
                  <kbd className={`grid h-6 w-6 shrink-0 place-items-center rounded-lg font-sans text-[12px] font-normal ${on ? "bg-accent-ink/15" : "bg-glass-3 text-text-2"}`}>{d.hotkey}</kbd>
                  <span className="truncate">{d.label}</span>
                </button>
              );
            })}
          </div>
        </article>
      </section>

      {/* Right: offer and history */}
      <section aria-label="Offer and history" className="flex min-w-0 flex-col gap-4">
        <article className="card hov flex flex-col gap-3.5 p-[22px]">
          <div>
            <span className="text-[12px] text-text-3">Offer</span>
            <h2 className="m-0 mt-1 text-[18px]">{script.offerName}</h2>
          </div>
          <OfferPrices listType={lead.listType} country={company.country} heading={script.offerName} />
          <Link to={`/deals/new?lead=${lead.id}`} className="btn-light">
            Create quote <span aria-hidden="true">→</span>
          </Link>
          <button type="button" className="btn-outline" onClick={() => setComposing(true)}>
            Email (E) <span aria-hidden="true">↗</span>
          </button>
        </article>

        <article className="card flex flex-col gap-3 p-[22px]">
          <span className="flex items-center justify-between gap-3">
            <h2 className="m-0 text-[15px]">
              History <span className="font-normal text-text-3">· {activities.length}</span>
            </h2>
            {activities.length > 5 ? (
              <button type="button" className="btn-ghost text-[12.5px]" aria-expanded={allHistory} onClick={() => setAllHistory((x) => !x)}>
                {allHistory ? "Latest 5" : "Show all"}
              </button>
            ) : null}
          </span>
          <div className={`flex flex-col gap-3 ${allHistory ? "max-h-96 overflow-y-auto pr-1" : ""}`}>
            {(allHistory ? activities : activities.slice(0, 5)).map((a, i) => (
              <div key={a.id} className="fade-up flex gap-3 text-[13px]" style={{ animationDelay: `${i * 0.05}s` }}>
                <span className={`mt-[5px] h-2 w-2 shrink-0 rounded-full ${a.type === "call" ? "bg-lime" : "bg-blue"}`} />
                <span className="flex min-w-0 flex-col">
                  <span>{a.title}</span>
                  <span className="text-[12px] text-text-3">{timelineDate(a.at, user.timezone)}</span>
                  {allHistory && a.detail ? <span className="whitespace-pre-wrap text-[12px] text-text-3">{a.detail}</span> : null}
                </span>
              </div>
            ))}
          </div>
          {!activities.length ? <span className="text-[13px] text-text-2">No history yet.</span> : null}
        </article>
      </section>

      <section aria-label="Shortcuts and queue position" className="card flex flex-wrap items-center gap-x-5 gap-y-2.5 rounded-[18px] px-[18px] py-3.5 text-[12.5px] text-text-3 xl:col-span-3">
        <span>
          <span className="kbd">C</span> call · <span className="kbd">1–9</span> outcome · <span className="kbd">N</span> skip · <span className="kbd">B</span> book · <span className="kbd">?</span> help
        </span>
        <span className="flex-1" />
        {ctx.position ? (
          <span>
            {ctx.position.done} of {ctx.position.total} calls done today
          </span>
        ) : null}
        <span className="text-text">{ctx.nextUp ? `Next up: ${ctx.nextUp.company.name} · ${ctx.nextUp.company.city ?? ""}` : "Last call in today's queue"}</span>
      </section>

      <EmailCompose open={composing} leadId={lead.id} listType={lead.listType} companyName={company.name} onClose={() => setComposing(false)} onQueued={load} />

      {/* Outcome forms */}
      <Modal open={pending === "gatekeeper"} onClose={() => setPending(null)} title="3 · Gatekeeper">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit("gatekeeper");
          }}
        >
          <label className="flex flex-col gap-2">
            <span className="field-label">Gatekeeper's name (optional)</span>
            <input className="input" value={form.gatekeeper} onChange={(e) => setForm({ ...form, gatekeeper: e.target.value })} />
          </label>
          <button type="submit" className="btn-primary justify-between" disabled={busy}>
            <span>Log · retry next business day</span>
            <span aria-hidden="true">↵</span>
          </button>
        </form>
      </Modal>

      <Modal open={pending === "call_back"} onClose={() => setPending(null)} title="6 · Call back">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit("call_back");
          }}
        >
          <label className="flex flex-col gap-2">
            <span className="field-label">When · {company.name} local time ({zoneAbbr(tz)})</span>
            <input type="datetime-local" required className="input" value={form.callback} onChange={(e) => setForm({ ...form, callback: e.target.value })} />
          </label>
          <div className="flex flex-wrap gap-2">
            {callbackPresets(tz).map((p) => (
              <button key={p.label} type="button" className={`h-8 rounded-full border px-3.5 text-[12px] ${form.callback === p.value ? "border-ice bg-ice text-ice-ink" : "border-line-strong text-text-2 hover:text-text"}`} onClick={() => setForm({ ...form, callback: p.value })}>
                {p.label}
              </button>
            ))}
          </div>
          <button type="submit" className="btn-primary justify-between" disabled={busy}>
            <span>Schedule callback</span>
            <span aria-hidden="true">↵</span>
          </button>
        </form>
      </Modal>

      <Modal open={pending === "meeting_booked"} onClose={() => setPending(null)} title="8 · Meeting booked">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            submit("meeting_booked");
          }}
        >
          <label className="flex flex-col gap-2">
            <span className="field-label">Date and time · {company.name} local time ({zoneAbbr(tz)})</span>
            <input type="datetime-local" required className="input" value={form.meeting} onChange={(e) => setForm({ ...form, meeting: e.target.value })} />
          </label>
          <label className="flex flex-col gap-2">
            <span className="field-label">With whom</span>
            <input className="input" required value={form.withWhom} onChange={(e) => setForm({ ...form, withWhom: e.target.value })} />
          </label>
          <label className="flex flex-col gap-2">
            <span className="field-label">Type</span>
            <select className="input" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as Meeting["type"] })}>
              <option value="video">Video call</option>
              <option value="phone">Phone</option>
              <option value="in_person">In person</option>
            </select>
          </label>
          <span className="text-[12px] text-text-3">The contact gets a confirmation email with the invite, and reminders 24 h and 1 h before.</span>
          <span className="text-[12px] text-amber">+${MEETING_BONUS_MINOR / 100} for you once a founder approves it as held and qualified.</span>
          <button type="submit" className="btn-primary justify-between" disabled={busy}>
            <span>Book meeting</span>
            <span aria-hidden="true">↵</span>
          </button>
        </form>
      </Modal>

      <Modal open={pending === "do_not_contact"} onClose={() => setPending(null)} title="9 · Do not contact">
        <div className="flex flex-col gap-4">
          <p className="m-0 text-[14px] text-text-2">
            Removes {company.name} from all lists and channels: its phone and emails go on the opt-out list, every cadence stops, and the lead is closed as lost.
          </p>
          <button type="button" className="btn-danger" disabled={busy} onClick={() => submit("do_not_contact")} autoFocus>
            Confirm do not contact
          </button>
        </div>
      </Modal>

      <Modal open={pending === "skip"} onClose={() => setPending(null)} title="Skip without an outcome">
        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            skip();
          }}
        >
          <label className="flex flex-col gap-2">
            <span className="field-label">Reason</span>
            <input className="input" required value={form.skip} onChange={(e) => setForm({ ...form, skip: e.target.value })} placeholder="e.g. Already spoke yesterday" />
          </label>
          <div className="flex flex-wrap gap-2">
            {SKIP_REASONS.map((r) => (
              <button key={r} type="button" className={`h-8 rounded-full border px-3.5 text-[12px] ${form.skip === r ? "border-ice bg-ice text-ice-ink" : "border-line-strong text-text-2 hover:text-text"}`} onClick={() => setForm({ ...form, skip: r })}>
                {r}
              </button>
            ))}
          </div>
          <button type="submit" className="btn-outline" disabled={!form.skip.trim()}>
            Skip to next lead →
          </button>
        </form>
      </Modal>

      <Modal open={help} onClose={() => setHelp(false)} title="Shortcuts">
        <dl className="m-0 grid grid-cols-[60px_1fr] gap-y-2 text-[14px]">
          {[
            ["C", "Call / hang up"],
            ["1–9", "Log the outcome"],
            ["N", "Skip to the next lead (needs a reason)"],
            ["B", "Book a meeting"],
            ["E", "Email"],
            ["M", "Mute"],
            ["Esc", "Leave the notes field"],
            ["?", "This help"],
          ].map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="font-mono text-text-2">{k}</dt>
              <dd className="m-0">{v}</dd>
            </div>
          ))}
        </dl>
      </Modal>
    </div>
  );
};

export default CallWorkspace;
