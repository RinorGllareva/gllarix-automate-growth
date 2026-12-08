import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Route, Routes, useSearchParams } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Modal, useToast } from "@/components/ui/overlay";
import { EmptyState, KpiCard, SkeletonRows } from "@/components/ui/primitives";
import { rv } from "@/lib/motion";
import { CATEGORY_COLOR, CELL_STEP_HOURS, TIME_CATEGORIES } from "@/config/time";
import { data, type MyWeek, type ReportGroup, type TimeEntryView, type TimeLink, type TimeReport, type TimeReportRow, type Timesheet } from "@/data";
import { DataTable, type Column } from "@/components/DataTable";
import { clock, TIMER_EVENT, timerChanged } from "@/lib/timer";
import { shiftWeek } from "@/services/time";

const h1 = (h: number) => (h ? h.toFixed(1) : "—");
const catColor = (c: string) => `var(--${CATEGORY_COLOR[c] ?? "text-2"})`;
const STATUS_TONE: Record<Timesheet["status"], string> = { draft: "var(--text-3)", submitted: "var(--gold)", approved: "var(--lime)" };
/** The big timer panel (the mockup's clock card). */
const TIMER_BG = { background: "linear-gradient(150deg,var(--glass-2),var(--glass))" };
const STATUS_LABEL: Record<Timesheet["status"], string> = { draft: "Draft · not submitted", submitted: "Waiting for approval", approved: "Approved" };

/** Fix an entry: wrong day, wrong hours, wrong category or a missing note. Locked weeks can't be edited. */
const EntryEditModal = ({ entry, onClose, onSaved }: { entry: TimeEntryView; onClose: () => void; onSaved: () => void }) => {
  const toast = useToast();
  const [f, setF] = useState({ date: entry.date, hours: String(+(entry.minutes / 60).toFixed(2)), category: entry.category, billable: entry.billable, note: entry.note ?? "" });
  return (
    <Modal open onClose={onClose} title={`Edit entry · ${entry.label}`}>
      <form
        className="grid grid-cols-2 gap-4 text-[13px]"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await data.updateTimeEntry(entry.id, { date: f.date, minutes: Math.round(Number(f.hours) * 60), category: f.category, billable: f.billable, note: f.note.trim() || null });
            toast("Entry saved", "good");
            onClose();
            onSaved();
          } catch (err) {
            toast((err as Error).message, "error");
          }
        }}
      >
        <label className="flex flex-col gap-2">
          <span className="field-label">Day</span>
          <input type="date" className="input h-10" required value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </label>
        <label className="flex flex-col gap-2">
          <span className="field-label">Hours</span>
          <input type="number" min={0.25} step={0.25} className="input h-10" required value={f.hours} onChange={(e) => setF({ ...f, hours: e.target.value })} />
        </label>
        <label className="flex flex-col gap-2">
          <span className="field-label">Category</span>
          <select className="input h-10" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
            {[...new Set([f.category, ...TIME_CATEGORIES])].map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 self-end pb-2.5">
          <input type="checkbox" checked={f.billable} onChange={(e) => setF({ ...f, billable: e.target.checked })} />
          Billable
        </label>
        <label className="col-span-2 flex flex-col gap-2">
          <span className="field-label">Note</span>
          <input className="input h-10" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="What it was for" />
        </label>
        <button type="submit" className="btn-primary col-span-2 h-11" disabled={!(Number(f.hours) > 0)}>
          Save entry
        </button>
      </form>
    </Modal>
  );
};

/** Admin reopens a submitted or approved week; the person sees the reason on their timesheet. */
const ReopenModal = ({ open, onClose, onReopen }: { open: boolean; onClose: () => void; onReopen: (comment: string) => void }) => {
  const [comment, setComment] = useState("");
  return (
    <Modal open={open} onClose={onClose} title="Reopen this week">
      <form
        className="flex flex-col gap-4 text-[13px]"
        onSubmit={(e) => {
          e.preventDefault();
          onReopen(comment.trim());
          setComment("");
          onClose();
        }}
      >
        <span className="text-text-2">The week goes back to draft so it can be fixed and submitted again. If it was approved, its billable hours come off the next invoice until it's approved again.</span>
        <label className="flex flex-col gap-2">
          <span className="field-label">Why (the person sees this)</span>
          <textarea autoFocus className="input h-auto min-h-20 py-2" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="e.g. Tuesday's 9 h on Onboarding looks like a typo" />
        </label>
        <button type="submit" className="btn-primary" disabled={!comment.trim()}>
          Reopen week
        </button>
      </form>
    </Modal>
  );
};

type Targets = Awaited<ReturnType<typeof data.timeTargets>>;
const targetOptions = (t: Targets) => [
  ...t.projects.map((p) => ({ value: `project:${p.id}`, label: p.name, group: "Clients and projects" })),
  ...t.clients.map((c) => ({ value: `client:${c.id}`, label: c.name, group: "Clients" })),
  ...t.tasks.map((x) => ({ value: `task:${x.id}`, label: x.title, group: "My tasks", category: x.category })),
];
const parseTarget = (v: string): TimeLink | null => (v ? { type: v.split(":")[0] as TimeLink["type"], id: v.split(":").slice(1).join(":") } : null);

const TargetSelect = ({ targets, value, onChange, allowNone }: { targets: Targets; value: string; onChange: (v: string) => void; allowNone?: boolean }) => {
  const opts = targetOptions(targets);
  const groups = [...new Set(opts.map((o) => o.group))];
  return (
    <select className="input h-10" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Task, client or project">
      {allowNone ? <option value="">Not linked</option> : <option value="">Choose…</option>}
      {groups.map((g) => (
        <optgroup key={g} label={g}>
          {opts.filter((o) => o.group === g).map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
};

/** Start (or switch) the timer on a task, client or project. */
const StartTimerModal = ({ open, onClose, onStarted }: { open: boolean; onClose: () => void; onStarted: () => void }) => {
  const toast = useToast();
  const [targets, setTargets] = useState<Targets | null>(null);
  const [target, setTarget] = useState("");
  const [category, setCategory] = useState<string>("Sales");
  useEffect(() => {
    if (open) data.timeTargets().then(setTargets);
  }, [open]);
  return (
    <Modal open={open} onClose={onClose} title="Start a timer">
      {targets ? (
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const link = parseTarget(target);
            if (!link) return;
            try {
              const task = link.type === "task" ? targets.tasks.find((t) => t.id === link.id) : null;
              await data.startTimerOn(link, task?.category ?? category);
              timerChanged();
              onStarted();
              onClose();
            } catch (err) {
              toast((err as Error).message, "error");
            }
          }}
        >
          <label className="flex flex-col gap-1.5">
            <span className="field-label">On</span>
            <TargetSelect targets={targets} value={target} onChange={setTarget} />
          </label>
          {parseTarget(target)?.type !== "task" ? (
            <label className="flex flex-col gap-1.5">
              <span className="field-label">Category</span>
              <select className="input h-10" value={category} onChange={(e) => setCategory(e.target.value)}>
                {TIME_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          ) : null}
          <span className="text-[12px] text-text-3">One timer at a time: starting this stops and logs any running timer.</span>
          <button type="submit" className="btn-primary h-11 justify-between" disabled={!target}>
            <span>Start</span>
            <span aria-hidden>→</span>
          </button>
        </form>
      ) : (
        <SkeletonRows rows={2} />
      )}
    </Modal>
  );
};

/** Manual entry: a new row in the grid, or extra time on a day. */
const ManualEntryModal = ({ open, onClose, week, userId, onSaved }: { open: boolean; onClose: () => void; week: MyWeek; userId: string; onSaved: () => void }) => {
  const toast = useToast();
  const [targets, setTargets] = useState<Targets | null>(null);
  const [target, setTarget] = useState("");
  const [category, setCategory] = useState<string>("Sales");
  const [date, setDate] = useState(week.days[0].date);
  const [hours, setHours] = useState("1");
  const [billable, setBillable] = useState(false);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (open) data.timeTargets().then(setTargets);
  }, [open]);
  const link = parseTarget(target);
  const canBill = link?.type === "client" || link?.type === "project";
  return (
    <Modal open={open} onClose={onClose} title="Add a row or manual entry">
      {targets ? (
        <form
          className="grid grid-cols-2 gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              const task = link?.type === "task" ? targets.tasks.find((t) => t.id === link.id) : null;
              await data.addManualEntry({ date, minutes: Math.round(Number(hours) * 60), link, category: task?.category ?? category, billable: canBill && billable, note, userId });
              onSaved();
              onClose();
            } catch (err) {
              toast((err as Error).message, "error");
            }
          }}
        >
          <label className="col-span-2 flex flex-col gap-1.5">
            <span className="field-label">Task, client or project</span>
            <TargetSelect targets={targets} value={target} onChange={setTarget} allowNone />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">Day</span>
            <select className="input h-10" value={date} onChange={(e) => setDate(e.target.value)}>
              {week.days.map((d) => (
                <option key={d.date} value={d.date}>
                  {d.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">Hours</span>
            <input className="input h-10 font-mono" type="number" min={CELL_STEP_HOURS} max={24} step={CELL_STEP_HOURS} value={hours} onChange={(e) => setHours(e.target.value)} />
          </label>
          {link?.type !== "task" ? (
            <label className="flex flex-col gap-1.5">
              <span className="field-label">Category</span>
              <select className="input h-10" value={category} onChange={(e) => setCategory(e.target.value)}>
                {TIME_CATEGORIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          ) : null}
          <label className={`flex items-center gap-2 self-end pb-2.5 text-[13px] ${canBill ? "" : "text-text-3"}`}>
            <input type="checkbox" checked={canBill && billable} disabled={!canBill} onChange={(e) => setBillable(e.target.checked)} />
            Billable by the hour (custom software)
          </label>
          <label className="col-span-2 flex flex-col gap-1.5">
            <span className="field-label">Note</span>
            <input className="input h-10" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional" />
          </label>
          <button type="submit" className="btn-primary col-span-2 h-11 justify-between">
            <span>Add entry</span>
            <span aria-hidden>→</span>
          </button>
        </form>
      ) : (
        <SkeletonRows rows={3} />
      )}
    </Modal>
  );
};

/** One grid cell: type hours, saved on blur or Enter (rounded to a quarter hour). */
const Cell = ({ value, disabled, onSave, label }: { value: number; disabled: boolean; onSave: (h: number) => Promise<void>; label: string }) => {
  const [v, setV] = useState(value ? String(value) : "");
  useEffect(() => setV(value ? String(value) : ""), [value]);
  const commit = () => {
    const n = v.trim() === "" ? 0 : Number(v);
    if (Number.isNaN(n) || n === value) return setV(value ? String(value) : "");
    onSave(n).catch(() => setV(value ? String(value) : ""));
  };
  return (
    <input
      aria-label={label}
      className="h-9 w-full rounded-[10px] border border-line-soft bg-glass text-center text-[13px] tabular-nums text-text transition-[border-color,box-shadow,background-color] duration-200 placeholder:text-text-3 hover:bg-glass-2 focus:border-lime/50 focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--lime)_12%,transparent)] focus:outline-none disabled:bg-transparent disabled:text-text-2"
      inputMode="decimal"
      placeholder="—"
      disabled={disabled}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") setV(value ? String(value) : "");
      }}
    />
  );
};

const TimerCard = ({ timer, onChange }: { timer: NonNullable<MyWeek["timer"]>; onChange: () => void }) => {
  const toast = useToast();
  const [tick, setTick] = useState(Date.now());
  const [switching, setSwitching] = useState(false);
  useEffect(() => {
    const t = window.setInterval(() => setTick(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  return (
    <section aria-label="Running timer" className="card flex flex-wrap items-center gap-4 border-lime/30 p-[22px]" style={TIMER_BG}>
      <div className="flex min-w-0 flex-col">
        <span className="flex items-center gap-2 text-[12.5px] text-text-3">
          <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-lime" aria-hidden="true" />
          <span className="truncate">
            {timer.label} · {timer.sub}
          </span>
        </span>
        <span className="num font-display text-[44px] font-medium leading-[1.05] tracking-[-0.03em] text-lime sm:text-[52px]" aria-live="off">
          {clock(tick - new Date(timer.startedAt).getTime())}
        </span>
      </div>
      <span className="flex-1" />
      <button
        type="button"
        className="btn-danger"
        onClick={async () => {
          try {
            await data.stopRunningTimer();
            timerChanged();
            toast("Time logged", "good");
            onChange();
          } catch (e) {
            toast((e as Error).message, "error");
          }
        }}
      >
        Stop timer
      </button>
      <button type="button" className="btn-outline" onClick={() => setSwitching(true)}>
        Switch task
      </button>
      <StartTimerModal open={switching} onClose={() => setSwitching(false)} onStarted={onChange} />
    </section>
  );
};

/** /time (screen 24): my week. A global timer plus a weekly grid; submit the week for approval. */
const MyWeekPage = () => {
  const user = useUser();
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [w, setW] = useState<MyWeek | null>(null);
  const [entries, setEntries] = useState<TimeEntryView[]>([]);
  const [pending, setPending] = useState<Awaited<ReturnType<typeof data.pendingTimesheets>>>([]);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [starting, setStarting] = useState(false);
  const [showEntries, setShowEntries] = useState(false);
  const [editingEntry, setEditingEntry] = useState<TimeEntryView | null>(null);
  const [reopening, setReopening] = useState(false);
  const week = params.get("week") ?? undefined;
  const userId = params.get("user") ?? undefined;

  const load = useCallback(async () => {
    try {
      const v = await data.myWeek({ week, userId });
      setW(v);
      setEntries(await data.listWeekEntries({ week: v.week, userId }));
      if (user.role === "admin") setPending(await data.pendingTimesheets());
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [week, userId, user.role]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    window.addEventListener(TIMER_EVENT, load);
    return () => window.removeEventListener(TIMER_EVENT, load);
  }, [load]);

  const mine = !w || w.userId === user.id;
  usePageChrome({
    context: w ? `${mine ? "My time" : `Time · ${w.name}`} · week ${Number(w.week.slice(6))}` : "Time tracking",
    action: user.role === "admin" || user.role === "implementer" ? { label: "Team reports", to: "/time/reports" } : undefined,
  });

  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? next.set(k, v) : next.delete(k));
    setParams(next, { replace: true });
  };
  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) toast(ok, "good");
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  if (error) return <EmptyState title={error} />;
  if (!w) return <SkeletonRows rows={8} />;
  const ts = w.timesheet;
  const capacity = w.capacityHours;
  const est = w.estimates;

  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3.5 p-1">
        <div className="flex flex-col">
          <span className="text-[13px] text-text-3">{w.weekLabel}</span>
          <h1 className="page-title m-0 mt-1.5">{mine ? "My time" : `${w.name}'s time`}</h1>
        </div>
        <span className="flex-1" />
        <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
          {w.people ? (
            <select className="input h-[42px] w-auto rounded-full px-4" aria-label="Person" value={w.userId} onChange={(e) => go({ user: e.target.value === user.id ? null : e.target.value })}>
              {w.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          ) : null}
          <div className="seg" role="group" aria-label="Week">
            <button type="button" onClick={() => go({ week: shiftWeek(w.week, -1) })} aria-label="Previous week">
              ←
            </button>
            <button type="button" className={week ? "" : "on"} onClick={() => go({ week: null })}>
              This week
            </button>
            <button type="button" onClick={() => go({ week: shiftWeek(w.week, 1) })} aria-label="Next week">
              →
            </button>
          </div>
        </div>
      </div>

      {mine ? (
        w.timer ? (
          <TimerCard timer={w.timer} onChange={load} />
        ) : (
          <section aria-label="Timer" className="card flex flex-wrap items-center gap-4 p-[22px]" style={TIMER_BG}>
            <div className="flex flex-col">
              <span className="text-[12.5px] text-text-3">No timer running.</span>
              <span className="num font-display text-[44px] font-medium leading-[1.05] tracking-[-0.03em] text-text-2 sm:text-[52px]">00:00:00</span>
            </div>
            <span className="flex-1" />
            <button type="button" className="btn-primary" onClick={() => setStarting(true)}>
              Start timer
            </button>
          </section>
        )
      ) : null}
      <StartTimerModal open={starting} onClose={() => setStarting(false)} onStarted={load} />

      {user.role === "admin" && pending.length ? (
        <section aria-label="Waiting for approval" className="card flex flex-col gap-1.5 border-gold/30 p-[22px]">
          <h2 className="m-0 pb-1 text-[16px]">Waiting for approval · {pending.length}</h2>
          {pending.map((p, i) => (
            <div key={p.id} style={rv(i)} className="rv flex flex-wrap items-center gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px]">
              <span className="font-medium">{p.name}</span>
              <span className="text-text-3">{p.week}</span>
              <span className="tabular-nums">{p.hours.toFixed(1)} h</span>
              <button type="button" className="btn-ghost ml-auto" onClick={() => go({ user: p.userId === user.id ? null : p.userId, week: p.week })}>
                Open
              </button>
              {p.userId !== user.id ? (
                <button
                  type="button"
                  className="btn-outline btn-sm"
                  onClick={() => act(async () => {
                    const r = await data.approveWeek(p.userId, p.week);
                    if (r.invoiceItems) toast(`${r.invoiceItems} Stripe invoice item${r.invoiceItems > 1 ? "s" : ""} added for billable time`, "good");
                  }, "Week approved")}
                >
                  Approve
                </button>
              ) : (
                <span className="text-[12px] text-text-3">Another admin approves</span>
              )}
            </div>
          ))}
        </section>
      ) : null}

      <div className="grid items-start gap-[18px] xl:grid-cols-[minmax(0,1.6fr)_minmax(300px,1fr)]">
        <section aria-label="Timesheet" className="card overflow-x-auto px-3.5 py-2.5">
          <div className="min-w-[620px]">
            <div className="grid grid-cols-[1.7fr_repeat(7,48px)_60px] gap-1.5 px-1.5 py-3 text-[12px] font-medium text-text-3">
              <span />
              {w.days.map((d) => (
                <span key={d.date} className="text-center uppercase" title={d.date}>
                  {d.label.split(" ")[0]} {d.label.split(" ")[1]}
                </span>
              ))}
              <span className="text-right">TOTAL</span>
            </div>
            {w.rows.length ? (
              w.rows.map((r, i) => (
                <div key={r.key} style={rv(Math.min(i, 10))} className="rv grid min-h-12 grid-cols-[1.7fr_repeat(7,48px)_60px] items-center gap-1.5 border-t border-line-soft px-1.5 py-1.5 text-[13px] transition-colors hover:bg-glass">
                  <div className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate font-medium" title={r.sub}>
                      {r.link?.type === "task" ? <Link to={`/tasks/${r.link.id}`} className="text-text transition-colors hover:text-lime">{r.label}</Link> : r.label}
                    </span>
                    <span className="text-[11.5px] font-medium" style={{ color: catColor(r.category) }}>
                      {r.category}
                      {r.link && r.link.type !== "task" ? (r.billable ? " · BILLABLE" : " · NON-BILLABLE") : ""}
                    </span>
                  </div>
                  {r.cells.map((c, i) => (
                    <Cell
                      key={i}
                      label={`${r.label} · ${w.days[i].label}`}
                      value={c}
                      disabled={!w.canEdit}
                      onSave={(hours) =>
                        data.setTimeCell({ week: w.week, rowKey: r.key, day: i, hours, userId: mine ? undefined : w.userId }).then(load, (e: Error) => {
                          toast(e.message, "error");
                          throw e;
                        })
                      }
                    />
                  ))}
                  <span className="text-right font-semibold tabular-nums">{h1(r.total)}</span>
                </div>
              ))
            ) : (
              <p className="m-0 border-t border-line-soft px-1.5 py-6 text-[13px] text-text-3">No time this week yet. Start a timer or add a manual entry.</p>
            )}
            <div className="grid h-12 grid-cols-[1.7fr_repeat(7,48px)_60px] items-center gap-1.5 border-t border-line px-1.5 text-[13px]">
              <span className="font-medium">Day total</span>
              {w.dayTotals.map((d, i) => (
                <span key={i} className="text-center tabular-nums text-text-2">
                  {h1(d)}
                </span>
              ))}
              <span className="text-right font-bold tabular-nums text-lime">{w.total.toFixed(1)}</span>
            </div>
            <div className="flex flex-wrap items-center gap-4 border-t border-line-soft px-1.5 py-2.5">
              <button type="button" disabled={!w.canEdit} className="btn-ghost disabled:opacity-45" onClick={() => setAdding(true)}>
                + Add row or manual entry
              </button>
              <button type="button" className="btn-ghost text-text-2" onClick={() => setShowEntries((x) => !x)}>
                {showEntries ? "Hide entries" : `Entries · ${entries.length}`}
              </button>
            </div>
            {showEntries ? (
              <div className="fade-up flex flex-col gap-1.5 border-t border-line-soft px-1.5 py-2.5">
                {entries.map((e) => (
                  <div key={e.id} className="flex items-center gap-3 rounded-[14px] bg-glass px-3 py-2 text-[12.5px] transition-colors hover:bg-glass-2">
                    <span className="w-24 tabular-nums text-text-2">{e.date}</span>
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate">{e.label}</span>
                      {e.note ? <span className="truncate text-[11px] text-text-3">{e.note}</span> : null}
                    </span>
                    <span className="hidden text-text-3 sm:inline">
                      {e.category}
                      {e.billable ? " · billable" : ""}
                    </span>
                    <span className="text-text-3">{e.source === "timer" ? "Timer" : "Manual"}</span>
                    <span className="w-16 text-right tabular-nums">{(e.minutes / 60).toFixed(2)} h</span>
                    <button type="button" disabled={e.locked || !w.canEdit} className="btn-ghost text-[12.5px] disabled:opacity-40" onClick={() => setEditingEntry(e)}>
                      Edit
                    </button>
                    <button type="button" disabled={e.locked || !w.canEdit} className="btn-ghost text-[12.5px] text-peach-2 disabled:opacity-40" onClick={() => act(() => data.deleteManualEntry(e.id), "Entry removed")}>
                      Remove
                    </button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </section>

        <aside className="flex flex-col gap-3.5">
          <section aria-label="Week against capacity" className="card flex flex-col gap-3 p-[22px]">
            <div className="flex items-baseline justify-between">
              <h2 className="m-0 text-[16px]">This week</h2>
              <span className="num font-display text-[24px] font-medium tracking-[-0.02em]">
                {w.total.toFixed(1)} {capacity !== null ? <span className="text-[14px] text-text-3">/ {capacity} h</span> : null}
              </span>
            </div>
            {w.split.map((s) => (
              <div key={s.key} className="flex flex-col gap-1.5">
                <div className="flex justify-between text-[13px]">
                  <span>
                    {s.label} <span className="text-text-3">· target {s.target} h</span>
                  </span>
                  <span className="font-semibold tabular-nums">{s.hours.toFixed(1)}</span>
                </div>
                <div className="track h-1.5">
                  <div className="fill" style={{ width: `${s.target ? Math.min(100, Math.round((s.hours / s.target) * 100)) : 0}%`, background: catColor(s.label.split(" ")[0]) }} />
                </div>
              </div>
            ))}
            {!w.split.length ? <span className="text-[12.5px] text-text-3">No availability set yet (Tasks › Workload).</span> : null}
          </section>

          <section aria-label="Estimates" className="card flex flex-col gap-2 p-[22px] text-[13px]">
            <h2 className="m-0 pb-1 text-[16px]">Estimates vs actual</h2>
            <div className="flex justify-between">
              <span className="text-text-3">Tasks finished</span>
              <span className="font-semibold tabular-nums">{est.tasks}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-3">Estimated</span>
              <span className="font-semibold tabular-nums">{est.estimatedHours.toFixed(1)} h</span>
            </div>
            <div className="flex justify-between">
              <span className="text-text-3">Actual</span>
              <span className="font-semibold tabular-nums" style={{ color: est.ratio !== null && est.ratio > 1.1 ? "var(--gold)" : "var(--lime)" }}>
                {est.actualHours.toFixed(1)} h{est.ratio !== null ? ` · ${est.ratio}×` : ""}
              </span>
            </div>
            <span className="text-[12px] text-text-3">The AI planner uses this ratio for your future estimates.</span>
          </section>

          <section aria-label="Timesheet status" className="card flex flex-col gap-3 p-[22px]">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex min-w-0 flex-1 flex-col">
              <h2 className="m-0 text-[16px]">Timesheet</h2>
              <span className="text-[12.5px] font-medium" style={{ color: STATUS_TONE[ts.status] }}>
                {STATUS_LABEL[ts.status]}
              </span>
            </div>
            {ts.status === "draft" && mine ? (
              <button type="button" className="btn-light btn-sm" onClick={() => act(() => data.submitWeek(w.week), "Week submitted for approval")}>
                Submit week <span aria-hidden>→</span>
              </button>
            ) : null}
          </div>
          {ts.comment && ts.status === "draft" ? <p className="m-0 rounded-[14px] border border-gold/30 bg-gold/10 px-3 py-2 text-[12.5px] text-gold">Reopened: {ts.comment}</p> : null}
          {ts.status !== "draft" ? (
            <span className="text-[12.5px] text-text-3">
              {ts.status === "submitted" ? "Submitted: the week is locked until an admin approves or reopens it." : "Approved and locked. Billable hours went to the client's next invoice."}
            </span>
          ) : null}
          {user.role === "admin" && ts.status === "submitted" && w.userId !== user.id ? (
            <button
              type="button"
              className="btn-outline btn-sm self-start"
              onClick={() => act(async () => {
                const r = await data.approveWeek(w.userId, w.week);
                if (r.invoiceItems) toast(`${r.invoiceItems} Stripe invoice item${r.invoiceItems > 1 ? "s" : ""} added`, "good");
              }, "Week approved")}
            >
              Approve week
            </button>
          ) : null}
          {user.role === "admin" && ts.status !== "draft" ? (
            <button
              type="button"
              className="btn-ghost self-start"
              onClick={() => setReopening(true)}
            >
              Reopen week
            </button>
          ) : null}
          </section>
          <span className="px-1 text-[12px] text-text-3">You enter your own time. No activity, screen or idle tracking.</span>
        </aside>
      </div>
      <ManualEntryModal open={adding} onClose={() => setAdding(false)} week={w} userId={w.userId} onSaved={load} />
      {editingEntry ? <EntryEditModal entry={editingEntry} onClose={() => setEditingEntry(null)} onSaved={load} /> : null}
      <ReopenModal open={reopening} onClose={() => setReopening(false)} onReopen={(comment) => act(() => data.reopenWeek(w.userId, w.week, comment), "Week reopened")} />
    </div>
  );
};

const STATUS_COLOR: Record<string, string> = { HEALTHY: "var(--lime)", OK: "var(--blue)", SALES: "var(--text-3)", INTERNAL: "var(--text-3)" };
const money = (minor: number | null, c: "USD" | "EUR" | null) => (minor === null || !c ? "—" : `${minor < 0 ? "−" : ""}${c === "USD" ? "$" : "€"}${Math.round(Math.abs(minor) / 100).toLocaleString("en-US")}`);
const monthLabel = (m: string) => new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01T00:00:00Z`));
const lastMonths = (n: number) => {
  const d = new Date();
  return Array.from({ length: n }, (_, i) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - i, 1)).toISOString().slice(0, 7));
};

/** /time/reports (screen 25): hours by client, person and category; profitability; weekend hours; estimate accuracy. */
const ReportsPage = () => {
  const toast = useToast();
  const months = useMemo(() => lastMonths(6), []);
  const [month, setMonth] = useState(months[1]);
  const [group, setGroup] = useState<ReportGroup>("client");
  const [r, setR] = useState<TimeReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    data.timeReport({ month, group }).then(setR, (e: Error) => setError(e.message));
  }, [month, group]);
  usePageChrome({ context: `Time reports · ${monthLabel(month)} · ${r?.money ? "with money (admins)" : "hours only"}` });

  const exportCsv = async () => {
    try {
      const csv = await data.exportTimeCsv({ month, group });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
      a.download = `atlas-time-${month}-${group}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  if (error) return <EmptyState title={error} />;
  if (!r) return <SkeletonRows rows={8} />;
  const KPI_TONE: Record<string, "text" | "cyan" | "amber"> = { hours: "text", client: "cyan", billable: "text", estimates: "amber" };
  const maxWeek = Math.max(r.weekendTarget * 1.25, ...r.weekend.map((x) => x.hours));

  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3.5 p-1">
        <div className="flex flex-col">
          <Link to="/time" className="text-[13px] text-text-3 transition-colors hover:text-text">
            ← My time
          </Link>
          <h1 className="page-title m-0 mt-1.5">Time reports</h1>
        </div>
        <span className="flex-1" />
        <div className="flex flex-wrap items-center gap-2.5 text-[13px]">
          <div className="seg" role="group" aria-label="Group by">
            {(
              [
                ["client", "By client and project"],
                ["person", "By person"],
                ["category", "By category"],
              ] as const
            ).map(([g, label]) => (
              <button key={g} type="button" aria-pressed={group === g} onClick={() => setGroup(g)}>
                {label}
              </button>
            ))}
          </div>
          <select className="input h-[42px] w-auto rounded-full px-4" aria-label="Month" value={month} onChange={(e) => setMonth(e.target.value)}>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
          <button type="button" className="btn-outline btn-sm" onClick={exportCsv}>
            Export CSV
          </button>
        </div>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5">
        {r.kpis.map((k) => (
          <KpiCard key={k.key} title={k.label.charAt(0) + k.label.slice(1).toLowerCase()} value={k.value} caption={k.note} tone={KPI_TONE[k.key] ?? "text"} />
        ))}
      </div>

      <div className="grid gap-[18px] xl:grid-cols-[1fr_340px]">
        <DataTable<TimeReportRow>
          id={`time-${group}`}
          label={group === "client" ? "Clients and projects" : group === "person" ? "People" : "Categories"}
          minWidth={600}
          rowHeight={50}
          rows={r.rows}
          rowKey={(x) => x.key}
          defaultSort={{ key: "hours", dir: "desc" }}
          empty={<p className="m-0 text-[13px] text-text-3">No time logged in {monthLabel(month)}.</p>}
          columns={[
            {
              key: "label",
              header: group === "client" ? "Client or project" : group === "person" ? "Person" : "Category",
              width: "minmax(0,1.6fr)",
              sortValue: (x) => x.label.toLowerCase(),
              render: (x) => (
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate" style={group === "category" ? { color: catColor(x.label) } : undefined}>
                    {x.label}
                  </span>
                  {x.sub ? <span className="truncate text-[11px] text-text-3">{x.sub}</span> : null}
                </span>
              ),
            },
            { key: "type", header: "Type", width: "100px", hideable: true, sortValue: (x) => x.type, render: (x) => <span className="text-[12px] capitalize text-text-2">{x.type}</span> },
            { key: "hours", header: "Hours", width: "70px", align: "right", sortValue: (x) => x.hours, render: (x) => <span className="font-semibold tabular-nums">{x.hours.toFixed(1)}</span> },
            ...(r.money && group === "client"
              ? ([
                  { key: "revenue", header: "Revenue", width: "110px", align: "right", hideable: true, sortValue: (x) => x.revenueMinor ?? null, render: (x) => <span className="tabular-nums text-text-2">{money(x.revenueMinor, x.currency)}</span> },
                  {
                    key: "perHour",
                    header: "Per hour",
                    width: "100px",
                    align: "right",
                    hideable: true,
                    sortValue: (x) => x.perHourMinor ?? null,
                    render: (x) => (
                      <span className="tabular-nums" style={{ color: x.status ? STATUS_COLOR[x.status] : "var(--text-2)" }}>
                        {money(x.perHourMinor, x.currency)}
                      </span>
                    ),
                  },
                ] satisfies Column<TimeReportRow>[])
              : []),
            ...(group === "person" && r.money
              ? ([{ key: "cost", header: "Cost", width: "110px", align: "right", hideable: true, render: (x) => <span className="tabular-nums text-text-2">{money(x.marginMinor === null ? null : -x.marginMinor, x.currency)}</span> }] satisfies Column<TimeReportRow>[])
              : []),
            ...(group === "client"
              ? ([
                  {
                    key: "status",
                    header: "Status",
                    width: "90px",
                    hideable: true,
                    sortValue: (x) => x.status ?? "",
                    render: (x) => (
                      <span className="text-[12px] font-medium capitalize" style={{ color: x.status ? STATUS_COLOR[x.status] : "var(--text-2)" }}>
                        {x.status?.toLowerCase()}
                      </span>
                    ),
                  },
                ] satisfies Column<TimeReportRow>[])
              : group === "category"
                ? ([{ key: "share", header: "Share", width: "90px", align: "right", sortValue: (x) => x.hours, render: (x) => <span className="tabular-nums text-text-2">{r.totalHours ? Math.round((x.hours / r.totalHours) * 100) : 0}%</span> }] satisfies Column<TimeReportRow>[])
                : []),
          ]}
        />

        <div className="flex flex-col gap-3.5">
          <section aria-label="Hours by week" className="card flex flex-col gap-3 p-[22px]">
            <h2 className="m-0 text-[16px]">Rinor · weekend hours vs {r.weekendTarget} h</h2>
            <div className="relative flex h-[120px] items-end gap-3.5 border-b border-line">
              <div className="absolute left-0 right-0 border-t border-dashed" style={{ bottom: `${(r.weekendTarget / maxWeek) * 100}%`, borderColor: "var(--lilac)" }} />
              {r.weekend.map((x, i) => (
                <div key={x.week} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                  <span className="text-[11.5px] tabular-nums text-text-2">{x.hours} h</span>
                  <div className="rv w-full rounded-t-[8px]" style={{ height: `${(x.hours / maxWeek) * 100}%`, background: x.hours > r.weekendTarget ? "var(--peach)" : "var(--lilac)", ...rv(i + 2) }} />
                </div>
              ))}
            </div>
            <div className="flex justify-around text-[11.5px] text-text-3">
              {r.weekend.map((x) => (
                <span key={x.week}>{x.label}</span>
              ))}
            </div>
            <span className="text-[12.5px] text-text-3">Feeds the profit-split rule for buying back Rinor's time.</span>
          </section>

          <section aria-label="Estimate accuracy" className="card flex flex-col gap-2 p-[22px] text-[13px]">
            <h2 className="m-0 pb-1 text-[16px]">Estimate accuracy · actual ÷ estimate</h2>
            {r.accuracy.map((a) => (
              <div key={a.category} className="flex justify-between">
                <span className="text-text-2">{a.category}</span>
                <span className="font-semibold tabular-nums" style={{ color: a.ratio !== null && a.ratio > 1.2 ? "var(--gold)" : "var(--lime)" }}>
                  {a.ratio !== null ? `${a.ratio.toFixed(1)}×` : "—"}
                </span>
              </div>
            ))}
            {!r.accuracy.length ? <span className="text-text-3">No finished, estimated tasks with time yet.</span> : null}
            <span className="text-[12.5px] text-text-3">The AI planner and the scheduler use each person's ratio as their buffer.</span>
          </section>
        </div>
      </div>
    </div>
  );
};

const RequireReports = () => {
  const user = useUser();
  if (user.role !== "admin" && user.role !== "implementer") return <EmptyState title="Time reports are for admins (and hours only for the implementer)." action={<Link to="/time" className="btn-outline btn-sm">My time</Link>} />;
  return <ReportsPage />;
};

const TimeModule = () => (
  <Routes>
    <Route index element={<MyWeekPage />} />
    <Route path="reports" element={<RequireReports />} />
  </Routes>
);

export default TimeModule;
