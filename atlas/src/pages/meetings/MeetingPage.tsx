import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import LinkedTasks from "@/components/LinkedTasks";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Avatar, EmptyState, Pill, SkeletonRows } from "@/components/ui/primitives";
import { MEETING_TYPE_HUE } from "@/config/colors";
import { AccessError, data, type Activity, type MeetingRow } from "@/data";
import { timelineDate } from "@/lib/format";
import { Forbidden } from "@/pages/StatusPages";
import { localHHMM, zoneAbbr } from "@/services/time";
import { rv } from "@/lib/motion";
import { ApprovalPanel, STATUS } from "./Meetings";
import { MeetingActions } from "@/components/MeetingActions";
import { ActivityTimeline, NextStepCard, PropertyRow, RecordPage } from "@/components/record/Record";
import { RowMenu } from "@/components/ui/actions";

const TYPE_LABEL = { video: "Video call", phone: "Phone", in_person: "In person" } as const;
const NOTES_DEBOUNCE_MS = 800;

const longWhen = (iso: string, tz: string) =>
  `${new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: tz }).format(new Date(iso))} · ${localHHMM(new Date(iso), tz)} ${zoneAbbr(tz)}`;

/**
 * /meetings/:id: everything about one meeting in one place. Prep and notes, who's on it, the recording, the outcome
 * (held / no-show, the $15 approval) and what happens next (tasks, a quote, a follow-up meeting).
 */
const MeetingPage = () => {
  const { id = "" } = useParams();
  const user = useUser();
  const navigate = useNavigate();
  const [row, setRow] = useState<MeetingRow | null>(null);
  const [history, setHistory] = useState<Activity[]>([]);
  const [error, setError] = useState<Error | null>(null);
  const [notes, setNotes] = useState("");
  const [saved, setSaved] = useState<"saved" | "saving" | null>(null);
  const dirty = useRef(false);

  const load = useCallback(() => {
    data.getMeeting(id).then(
      (r) => {
        setRow(r);
        if (!dirty.current) setNotes(r.meeting.notes ?? "");
        data.getLead(r.lead.id).then((d) => setHistory(d.activities.slice(0, 6)), () => setHistory([]));
      },
      (e: Error) => setError(e),
    );
  }, [id]);
  useEffect(load, [load]);

  // Notes save themselves.
  useEffect(() => {
    if (!dirty.current) return;
    setSaved("saving");
    const t = window.setTimeout(async () => {
      await data.saveMeetingNotes(id, notes);
      dirty.current = false;
      setSaved("saved");
    }, NOTES_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [notes, id]);

  usePageChrome(row ? { context: `Meeting · ${row.company.name}`, action: { label: "All meetings", to: "/meetings" } } : null);

  if (error instanceof AccessError && error.status === 403) return <Forbidden />;
  if (error) return <EmptyState title={error instanceof AccessError && error.status === 404 ? "This meeting doesn't exist or was removed." : error.message} action={<Link to="/meetings" className="btn-outline">Back to meetings</Link>} />;
  if (!row) return <SkeletonRows rows={8} />;

  const m = row.meeting;
  const tz = row.company.timezone ?? user.timezone;
  const upcoming = new Date(m.scheduledAt).getTime() > Date.now();
  const isAdmin = user.role === "admin";
  const canEdit = user.role !== "viewer";
  const canMark = isAdmin || m.bookedBy === user.id || m.ownerId === user.id;
  const c = row.contact;

  const step =
    row.status === "upcoming"
      ? notes.trim()
        ? `Ready. Join ${longWhen(m.scheduledAt, user.timezone)}.`
        : "Write the prep notes: what we know, who decides, what we want from this meeting."
      : row.status === "to_hold"
        ? "Mark it held or no-show, and write what they said."
        : row.status === "to_approve"
          ? "A founder checks the 6 approval points (the $15 bonus depends on it)."
          : row.status === "no_show"
            ? "They didn't show: call them and book a new time."
            : "Send the quote, or book the follow-up meeting.";

  const notesTab = (
    <div className="flex min-w-0 flex-col gap-[18px]">
      <section aria-label="Notes" className="card flex flex-col gap-3 p-[22px]">
        <span className="flex items-center justify-between">
          <h2 className="m-0 text-[16px]">{upcoming ? "Prep" : "Notes"}</h2>
          <span className={`flex items-center gap-1.5 text-[12px] ${saved === "saving" ? "text-text-2" : "text-text-3"}`} aria-live="polite">
            <span className={`h-1.5 w-1.5 rounded-full ${saved === "saving" ? "animate-pulse bg-gold" : "bg-lime"}`} aria-hidden="true" />
            {saved === "saving" ? "Saving…" : saved === "saved" ? "Saved" : "Saved automatically"}
          </span>
        </span>
        <textarea
          className="input h-auto min-h-[180px] resize-y !rounded-[16px] py-3 text-[14px] leading-relaxed"
          aria-label={upcoming ? "Prep notes" : "Meeting notes"}
          readOnly={!canEdit}
          value={notes}
          placeholder={
            upcoming
              ? "What do we know? Calls they miss, job value, who decides. What do we want from this meeting?"
              : "What did they say? Objections, the decision-maker, budget, timing, next step agreed."
          }
          onChange={(e) => {
            dirty.current = true;
            setNotes(e.target.value);
          }}
        />
      </section>

      <section aria-label="Recording" className="card flex flex-col gap-3 p-[22px]">
        <h2 className="m-0 text-[16px]">Recording</h2>
        {m.recordingUrl ? (
          <>
            <audio controls src={m.recordingUrl} className="w-full" aria-label={`Recording of the meeting with ${row.company.name}`} />
            <a href={m.recordingUrl} target="_blank" rel="noreferrer" className="btn-ghost self-start text-[12.5px]">
              Open the recording ↗
            </a>
          </>
        ) : (
          <span className="text-[13px] text-text-3">
            {upcoming ? "Phone and video meetings over 60 seconds are recorded and attached here." : "No recording attached. Add the key points to the notes instead."}
          </span>
        )}
      </section>
    </div>
  );

  return (
    <RecordPage
      breadcrumb={[{ label: "Meetings", to: "/meetings" }, { label: row.company.name }]}
      status={
        <>
          <Pill hue={STATUS[row.status].hue} dot>
            {STATUS[row.status].label}
          </Pill>
          <Pill hue={MEETING_TYPE_HUE[m.type]}>{TYPE_LABEL[m.type]}</Pill>
        </>
      }
      title={
        <Link to={`/leads/${row.lead.id}`} className="transition-colors hover:text-lime" title="Open the lead">
          {row.company.name}
        </Link>
      }
      actions={
        <>
          {canEdit && user.role !== "implementer" ? (
            <Link to={`/deals/new?lead=${row.lead.id}`} className="btn-primary btn-sm">
              Create quote
            </Link>
          ) : null}
          <MeetingActions row={row} onChanged={load} />
          <RowMenu
            label="More meeting actions"
            items={[
              { label: "Book a follow-up meeting", hidden: !canEdit, onSelect: () => navigate(`/call/${row.lead.id}?book=1`) },
              { label: "Open the lead", onSelect: () => navigate(`/leads/${row.lead.id}`) },
            ]}
          />
        </>
      }
      properties={
        <PropertyRow
          items={[
            { label: "When (for them)", value: longWhen(m.scheduledAt, tz) },
            { label: "For you", hidden: tz === user.timezone, value: <span className="text-text-2">{longWhen(m.scheduledAt, user.timezone)}</span> },
            { label: "Length", hidden: !m.durationMin, value: `${m.durationMin} min` },
            { label: "With", value: m.withWhom },
            {
              label: "Runs it",
              value: (
                <span className="flex items-center gap-2">
                  <Avatar id={m.ownerId ?? m.bookedBy} name={row.ownerName} size={24} />
                  {row.ownerName ?? "No owner"}
                </span>
              ),
            },
            { label: "Booked by", hidden: !row.bookedByName || row.bookedByName === row.ownerName, value: row.bookedByName },
          ]}
        />
      }
      tabs={[
        { id: "notes", label: upcoming ? "Prep" : "Notes", content: notesTab },
        { id: "tasks", label: "Tasks", content: <LinkedTasks type="meeting" id={m.id} /> },
        {
          id: "before",
          label: "Before this meeting",
          count: history.length || undefined,
          content: (
            <section aria-label="History with this lead" className="card flex flex-col gap-1 p-[22px]">
              {history.length ? (
                history.map((a, i) => (
                  <div key={a.id} className="rv flex gap-3 rounded-[14px] px-2 py-2.5 text-[13px] transition-colors duration-200 hover:bg-glass" style={rv(i * 0.5)}>
                    <span className="num w-14 shrink-0 text-[12px] text-text-3">{timelineDate(a.at, user.timezone)}</span>
                    <span className="mt-[6px] h-2 w-2 shrink-0 rounded-full bg-blue" aria-hidden="true" />
                    <span className="min-w-0">
                      <span className="block text-text">{a.title}</span>
                      {a.detail ? <span className="block truncate text-[12px] text-text-3">{a.detail}</span> : null}
                    </span>
                  </div>
                ))
              ) : (
                <span className="text-[13px] text-text-3">No calls or emails logged yet.</span>
              )}
              <Link to={`/leads/${row.lead.id}`} className="btn-ghost mt-2 self-start text-[12.5px]">
                Full history on the lead →
              </Link>
            </section>
          ),
        },
        { id: "activity", label: "Activity", content: <ActivityTimeline entity="meeting" id={m.id} reloadKey={row} /> },
      ]}
      side={
        <>
          <NextStepCard text={step} />
          <ApprovalPanel row={row} isAdmin={isAdmin} canMark={canMark} onChanged={load} embedded />
          <section aria-label="Attendees" className="card flex flex-col gap-3 p-[22px]">
            <h2 className="m-0 text-[16px]">Who's on it</h2>
            <div className="mini flex items-start gap-3 text-[13px]">
              <Avatar id={c?.id ?? m.id} name={m.withWhom} size={34} />
              <span className="flex min-w-0 flex-col">
                <span className="font-medium">{m.withWhom}</span>
                <span className="text-[12px] text-text-3">
                  {c?.title ?? "Contact"} · {row.company.name}
                </span>
                {c?.phone ? <span className="num text-[12px] text-text-2">{c.phone}</span> : null}
                {c?.email ? <span className="truncate text-[12px] text-text-2">{c.email}</span> : null}
              </span>
            </div>
          </section>
        </>
      }
    />
  );
};

export default MeetingPage;
