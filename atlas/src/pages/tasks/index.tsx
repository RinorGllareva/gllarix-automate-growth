import Papa from "papaparse";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Drawer, Modal, useToast } from "@/components/ui/overlay";
import { EmptyState, Icon, ICONS, SkeletonRows } from "@/components/ui/primitives";
import { rv } from "@/lib/motion";
import { RowMenu } from "@/components/ui/actions";
import { CATEGORIES, PRIORITY_META, STATUS_META } from "@/config/tasks";
import { data, type NotionRow, type TaskPriority, type TasksHome, type TaskStatus } from "@/data";
import { isTypingTarget } from "@/lib/hotkeys";
import { isoWeekKey } from "@/services/time";
import { mapNotionRow } from "@/services/tasks";
import BoardView from "./BoardView";
import ListView from "./ListView";
import { pillt, TasksContext, todayKey, ToolbarSlot, useTasks } from "./shared";
import TaskDetailView from "./TaskDetailView";
import TimelineView from "./TimelineView";
import WorkloadView from "./WorkloadView";
import PlannerView from "./PlannerView";
import { GoalsView } from "./AutomationsView";

/** Row in the spaces and lists card (the mockup's .fr rows): glass highlight when on, lime tint for the open list. */
const sideCls = (on: boolean, lime = false) =>
  `flex h-9 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-[14px] px-2.5 text-[13px] transition-[background-color,color,transform] duration-200 ease lg:hover:translate-x-1 ${on ? (lime ? "bg-lime/10 text-text" : "bg-glass-3 text-text") : "text-text-2 hover:bg-glass hover:text-text"}`;
const Count = ({ n, tone }: { n: number; tone?: string }) => (n ? <span className={`ml-auto pl-2 text-[12.5px] tabular-nums ${tone ?? "text-text-3"}`}>{n}</span> : null);

/** Routes that show one space or list (and so the lists row). */
const SCOPED = /^\/tasks(\/(board|timeline))?\/?$/;

/** "More" menu: Goals, Automations, Notion import. */
const MoreMenu = () => {
  const { home } = useTasks();
  const user = useUser();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  const item = "flex h-9 items-center rounded-[12px] px-2.5 text-[13px] text-text-2 transition-colors hover:bg-glass-2 hover:text-text";
  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" aria-label="More task pages" aria-haspopup="menu" aria-expanded={open} className={`btn-outline btn-sm w-9 px-0 ${open ? "bg-glass-2" : ""}`} onClick={() => setOpen((o) => !o)}>
        <Icon d={ICONS.more} size={16} />
      </button>
      {open ? (
        <div role="menu" className="pop-surface pop-in absolute right-0 top-11 z-30 flex w-56 origin-top-right flex-col gap-0.5 rounded-[18px] border border-line-strong p-2" onClick={() => setOpen(false)}>
          <Link role="menuitem" to="/tasks/goals" className={item}>
            Goals
          </Link>
          <Link role="menuitem" to="/automations" className={item}>
            Automations and templates
          </Link>
          {user.role === "admin" ? (
            <Link role="menuitem" to="/tasks/trash" className={item}>
              Trash
            </Link>
          ) : null}
          {user.role === "admin" ? (
            <Link role="menuitem" to="/tasks/import" className={item}>
              {home.notionImportedAt ? `Notion imported ${home.notionImportedAt.slice(0, 10)}` : "Import from Notion…"}
            </Link>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

/** Spaces in the side card: My work, Inbox, then each space (a scrolling row on small screens). */
const SpacesRow = ({ activeSpace }: { activeSpace: string | null }) => {
  const { home } = useTasks();
  const loc = useLocation();
  const view = ["/tasks/board", "/tasks/timeline"].find((v) => loc.pathname.startsWith(v)) ?? "/tasks";
  return (
    <nav aria-label="Spaces" className="flex min-w-0 flex-col gap-0.5">
      {home.timer ? (
        <Link to={`/tasks/${home.timer.taskId}`} className="mb-1.5 flex h-9 min-w-0 items-center gap-2 rounded-full border border-lime/40 bg-lime/10 px-3 text-[12.5px] font-medium text-lime" title={`Timer running · ${home.timer.title}`}>
          <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-lime" aria-hidden="true" />
          <span className="truncate">{home.timer.title}</span>
        </Link>
      ) : null}
      <div className="flex min-w-0 gap-0.5 overflow-x-auto lg:flex-col lg:overflow-visible">
        <NavLink to="/tasks/my-work" className={({ isActive }) => sideCls(isActive)}>
          <Icon d={ICONS.user} size={15} className="text-lime" />
          My work
          <Count n={home.myWork} tone="text-lime" />
        </NavLink>
        <NavLink to="/tasks/inbox" className={({ isActive }) => sideCls(isActive)}>
          <Icon d={ICONS.inbox} size={15} className={home.inboxUnread ? "text-peach-2" : "text-text-3"} />
          Inbox
          <Count n={home.inboxUnread} tone="text-peach-2" />
        </NavLink>
        <span className="mx-1.5 my-1 w-px shrink-0 bg-line lg:mx-2.5 lg:h-px lg:w-auto" aria-hidden="true" />
        {home.spaces.map(({ space, open }) => (
          <Link key={space.id} to={`${view}?space=${space.id}`} aria-current={activeSpace === space.id ? "page" : undefined} className={sideCls(activeSpace === space.id)}>
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: `var(--${space.color})` }} aria-hidden="true" />
            {space.name}
            <Count n={open} />
          </Link>
        ))}
      </div>
    </nav>
  );
};

/** The active space's lists as small chips, with "All lists" and "+ List". Right-click (admin) renames or archives. */
const ListsRow = ({ spaceId, activeList }: { spaceId: string; activeList: string | null }) => {
  const { home, refresh } = useTasks();
  const user = useUser();
  const toast = useToast();
  const loc = useLocation();
  const view = ["/tasks/board", "/tasks/timeline"].find((v) => loc.pathname.startsWith(v)) ?? "/tasks";
  const entry = home.spaces.find((x) => x.space.id === spaceId);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string; was: string } | null>(null);
  if (!entry) return null;
  const active = entry.lists.find((l) => l.id === activeList);
  const chip = (on: boolean) => sideCls(on, true);
  return (
    <nav aria-label={`Lists in ${entry.space.name}`} className="flex min-w-0 items-center gap-0.5 overflow-x-auto border-t border-line-soft pt-2 lg:flex-col lg:items-stretch lg:overflow-visible">
      <span className="hidden px-2.5 pb-1 pt-1.5 text-[12px] text-text-3 lg:block">Lists in {entry.space.name}</span>
      <Link to={`${view}?space=${spaceId}`} className={chip(!activeList)}>
        All lists
        <Count n={entry.open} />
      </Link>
      {entry.lists.map((l) => (
        <Link
          key={l.id}
          to={`${view}?list=${l.id}`}
          aria-current={activeList === l.id ? "page" : undefined}
          className={chip(activeList === l.id)}
          onContextMenu={(e) => {
            if (user.role !== "admin") return;
            e.preventDefault();
            setEditing({ id: l.id, name: l.name, was: l.name });
          }}
        >
          {l.name}
          <Count n={l.open} />
        </Link>
      ))}
      {active && user.role === "admin" ? (
        <RowMenu
          label={`Actions for the ${active.name} list`}
          items={[
            { label: "Rename list", onSelect: () => setEditing({ id: active.id, name: active.name, was: active.name }) },
            {
              label: "Archive list",
              danger: true,
              onSelect: async () => {
                if (!window.confirm(`Archive "${active.name}"? Its tasks stay searchable; the list leaves this row.`)) return;
                try {
                  await data.archiveList(active.id);
                  toast(`${active.name} archived`, "good");
                  refresh();
                } catch (err) {
                  toast((err as Error).message, "error");
                }
              },
            },
          ]}
        />
      ) : null}
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing ? `Rename · ${editing.was}` : ""}>
        {editing ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await data.renameList(editing.id, editing.name.trim());
                setEditing(null);
                refresh();
              } catch (err) {
                toast((err as Error).message, "error");
              }
            }}
          >
            <label className="flex flex-col gap-2">
              <span className="field-label">List name</span>
              <input autoFocus className="input" value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </label>
            <button type="submit" className="btn-primary" disabled={!editing.name.trim() || editing.name.trim() === editing.was}>
              Save
            </button>
          </form>
        ) : null}
      </Modal>
      {adding ? (
        <form
          onSubmit={async (e: FormEvent) => {
            e.preventDefault();
            try {
              await data.createList(spaceId, name);
              setAdding(false);
              setName("");
              refresh();
            } catch (err) {
              toast((err as Error).message, "error");
            }
          }}
        >
          <input autoFocus aria-label="List name" className="input h-9 w-40 rounded-full px-3 text-[12.5px] lg:w-full" placeholder="List name" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => !name && setAdding(false)} onKeyDown={(e) => e.key === "Escape" && setAdding(false)} />
        </form>
      ) : (
        <button type="button" aria-label={`New list in ${entry.space.name}`} className="flex h-9 shrink-0 items-center gap-2.5 whitespace-nowrap rounded-[14px] px-2.5 text-[13px] text-lime transition-colors hover:bg-glass" onClick={() => setAdding(true)}>
          <Icon d={ICONS.plus} size={13} /> List
        </button>
      )}
    </nav>
  );
};

/** View row: icon tabs on the left, New task on the right, then the current view's controls (portal slot) on their own row. */
const ViewRow = ({ onNew, slotRef }: { onNew: () => void; slotRef: (el: HTMLDivElement | null) => void }) => {
  const [params] = useSearchParams();
  const qs = params.toString() ? `?${params}` : "";
  const tab = (to: string, label: string, icon: string, end = false, keepQs = true) => (
    <NavLink to={`${to}${keepQs ? qs : ""}`} end={end} className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
      <Icon d={icon} size={15} />
      {label}
    </NavLink>
  );
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2.5">
      <nav aria-label="Task views" className="seg max-w-full shrink-0 flex-nowrap overflow-x-auto">
        {tab("/tasks", "List", ICONS.list, true)}
        {tab("/tasks/board", "Board", ICONS.board)}
        {tab("/tasks/timeline", "Timeline", ICONS.timeline)}
        {tab("/tasks/workload", "Workload", ICONS.workload, false, false)}
        {tab("/tasks/planner", "AI planner", ICONS.sparkle, false, false)}
      </nav>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        <MoreMenu />
        <button type="button" className="btn-light btn-sm shrink-0" onClick={onNew} title="New task (T)">
          <Icon d={ICONS.plus} size={14} />
          New task
        </button>
      </div>
      {/* The current view's own controls get a full row of their own, so they never stack into a ragged pile. */}
      <div ref={slotRef} className="relative flex w-full min-w-0 flex-wrap items-center gap-2 empty:hidden" />
    </div>
  );
};

const NewTaskModal = ({ open, onClose, defaultList }: { open: boolean; onClose: () => void; defaultList: string | null }) => {
  const { home, refresh, openTask } = useTasks();
  const toast = useToast();
  const lists = home.spaces.flatMap((x) => x.lists.map((l) => ({ id: l.id, label: `${x.space.name} / ${l.name}` })));
  const [title, setTitle] = useState("");
  const [listId, setListId] = useState(defaultList ?? lists[0]?.id ?? "");
  const [due, setDue] = useState("");
  const blank = { status: "todo" as TaskStatus, priority: "normal" as TaskPriority, assigneeIds: [] as string[], startAt: "", estimate: "", category: "", description: "" };
  const [more, setMore] = useState(blank);
  useEffect(() => {
    if (open) {
      setTitle("");
      setDue("");
      setMore(blank);
      setListId(defaultList ?? lists[0]?.id ?? "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, defaultList]);
  return (
    <Modal open={open} onClose={onClose} title="New task">
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const t = await data.createTask({
              listId,
              title,
              dueAt: due || null,
              status: more.status,
              priority: more.priority,
              assigneeIds: more.assigneeIds,
              startAt: more.startAt || null,
              estimateMinutes: more.estimate ? Math.round(Number(more.estimate) * 60) : null,
              category: more.category || null,
              descriptionMd: more.description,
            });
            refresh();
            onClose();
            openTask(t.id);
          } catch (err) {
            toast((err as Error).message, "error");
          }
        }}
      >
        <label className="flex flex-col gap-2">
          <span className="field-label">Title</span>
          <input autoFocus required className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
          <label className="flex flex-col gap-2">
            <span className="field-label">List</span>
            <select className="input" value={listId} onChange={(e) => setListId(e.target.value)}>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2">
            <span className="field-label">Due</span>
            <input type="date" className="input" value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="flex flex-col gap-2">
            <span className="field-label">Status</span>
            <select className="input" value={more.status} onChange={(e) => setMore({ ...more, status: e.target.value as TaskStatus })}>
              {(Object.keys(STATUS_META) as TaskStatus[]).map((s) => (
                <option key={s} value={s}>
                  {STATUS_META[s].label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2">
            <span className="field-label">Priority</span>
            <select className="input" value={more.priority} onChange={(e) => setMore({ ...more, priority: e.target.value as TaskPriority })}>
              {(Object.keys(PRIORITY_META) as TaskPriority[]).map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_META[p].label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2">
            <span className="field-label">Start</span>
            <input type="date" className="input" value={more.startAt} onChange={(e) => setMore({ ...more, startAt: e.target.value })} />
          </label>
          <label className="flex flex-col gap-2">
            <span className="field-label">Estimate (h)</span>
            <input type="number" min={0} step={0.5} className="input" value={more.estimate} onChange={(e) => setMore({ ...more, estimate: e.target.value })} />
          </label>
        </div>
        <div className="grid gap-3 sm:grid-cols-[1fr_200px]">
          <div className="flex flex-col gap-2">
            <span className="field-label">Owners</span>
            <span className="flex flex-wrap gap-1.5">
              {home.users.map((u) => {
                const on = more.assigneeIds.includes(u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setMore({ ...more, assigneeIds: on ? more.assigneeIds.filter((a) => a !== u.id) : [...more.assigneeIds, u.id] })}
                    className={pillt(on, true)}
                  >
                    {u.name.split(" ")[0]}
                  </button>
                );
              })}
            </span>
          </div>
          <label className="flex flex-col gap-2">
            <span className="field-label">Category</span>
            <select className="input" value={more.category} onChange={(e) => setMore({ ...more, category: e.target.value })}>
              <option value="">None</option>
              {(home.categories.length ? home.categories : CATEGORIES).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="flex flex-col gap-2">
          <span className="field-label">Description</span>
          <textarea className="input h-auto min-h-24 py-2" value={more.description} onChange={(e) => setMore({ ...more, description: e.target.value })} placeholder="What done looks like. Markdown works." />
        </label>
        <div className="flex justify-end gap-3">
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn-primary">
            Create
          </button>
        </div>
      </form>
    </Modal>
  );
};

/** Trash (admin): deleted tasks for 30 days, with Restore. Subtasks come back with their parent. */
const TrashView = () => {
  const { refresh } = useTasks();
  const toast = useToast();
  const [rows, setRows] = useState<Awaited<ReturnType<typeof data.listDeletedTasks>> | null>(null);
  const load = useCallback(() => data.listDeletedTasks().then(setRows, (e: Error) => toast(e.message, "error")), [toast]);
  useEffect(() => {
    load();
  }, [load]);
  if (!rows) return <SkeletonRows rows={5} />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2 p-1">
        <h1 className="page-title m-0">Task trash</h1>
        <p className="m-0 max-w-[660px] text-[14px] text-text-3">Deleted tasks stay here for 30 days. Restoring brings back the subtasks too.</p>
      </div>
      {!rows.length ? (
        <EmptyState title="The trash is empty." />
      ) : (
        <div className="card flex flex-col gap-1.5 p-3.5">
          {rows.map((r, i) => (
            <div key={r.id} className="rv flex items-center gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition-[background-color,transform] duration-200 hover:translate-x-1 hover:bg-glass-2" style={rv(i)}>
              <span className="min-w-0 flex-1 truncate">{r.title}</span>
              <span className="hidden text-[12px] text-text-3 sm:inline">{r.listName}</span>
              <span className="w-28 text-right text-[12px] text-text-3">{r.daysLeft} day{r.daysLeft === 1 ? "" : "s"} left</span>
              <button
                type="button"
                className="btn-outline btn-sm"
                onClick={async () => {
                  try {
                    await data.restoreTask(r.id);
                    toast(`${r.title} restored`, "good");
                    load();
                    refresh();
                  } catch (e) {
                    toast((e as Error).message, "error");
                  }
                }}
              >
                Restore
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/** Inbox: mentions, assignments and comments on my tasks, newest first. */
const InboxView = () => {
  const { refresh, openTask } = useTasks();
  const [items, setItems] = useState<Awaited<ReturnType<typeof data.taskInbox>> | null>(null);
  const load = useCallback(() => data.taskInbox().then(setItems), []);
  useEffect(() => {
    load();
  }, [load]);
  if (!items) return <SkeletonRows rows={6} />;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3.5 p-1">
        <h1 className="page-title m-0">Inbox</h1>
        <button
          type="button"
          className="btn-outline btn-sm"
          onClick={async () => {
            await data.markInboxRead("all");
            load();
            refresh();
          }}
        >
          Mark all read
        </button>
      </div>
      {items.length ? (
        <div className="card flex flex-col gap-1.5 p-3.5">
          {items.map((i, n) => (
            <button
              key={i.id}
              type="button"
              style={rv(n)}
              className={`rv flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-left text-[13px] transition-[background-color,transform] duration-200 hover:translate-x-1 hover:bg-glass-2 ${i.readAt ? "text-text-2" : ""}`}
              onClick={async () => {
                await data.markInboxRead([i.id]);
                refresh();
                openTask(i.taskId);
                load();
              }}
            >
              <span className="flex items-center gap-3">
                {!i.readAt ? <span className="h-2 w-2 rounded-full bg-lime" aria-label="Unread" /> : <span className="w-2" />}
                <span className={`chip w-24 justify-center ${i.kind === "mention" ? "bg-lime/15 text-lime" : i.kind === "assigned" ? "bg-mint/15 text-mint" : "bg-glass-2 text-text-3"}`}>{i.kind}</span>
                {i.text}
              </span>
              <span className="num text-[12px] text-text-3">{new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(i.at))}</span>
            </button>
          ))}
        </div>
      ) : (
        <EmptyState title="Nothing in your inbox. Mentions, assignments and comments on your tasks land here." />
      )}
    </div>
  );
};

/** One-time Notion "✅ Tasks" CSV import (Tasks, Status, Deadline, Priority, Person, Category, Notes). */
const NotionImport = () => {
  const { home, refresh } = useTasks();
  const toast = useToast();
  const navigate = useNavigate();
  const [rows, setRows] = useState<NotionRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const onFile = (file: File) =>
    Papa.parse<Record<string, string>>(file, {
      header: true,
      skipEmptyLines: true,
      complete: (r) => setRows(r.data.map((x) => mapNotionRow(x, home.users)).filter((x) => x.title)),
    });
  const warnings = rows?.filter((r) => r.warnings.length) ?? [];
  return (
    <div className="flex max-w-4xl flex-col gap-[18px]">
      <h1 className="page-title m-0">Import from Notion</h1>
      <p className="m-0 max-w-[660px] text-[14px] text-text-3">
        Export the Notion "✅ Tasks" database as CSV and drop it here. Columns: Tasks, Status, Deadline, Priority, Person, Category, Notes. "Hight" becomes High. Each category lands in its space, in a list called "Imported from Notion". Run it once; after that Notion is read-only.
      </p>
      {home.notionImportedAt ? <p className="m-0 rounded-[14px] border border-gold/30 bg-gold/10 px-3.5 py-2.5 text-[13px] text-gold">Already imported on {home.notionImportedAt.slice(0, 10)}. Importing again creates duplicates.</p> : null}
      <label className="flex h-32 cursor-pointer items-center justify-center rounded-[18px] border border-dashed border-line-strong bg-glass text-[13px] text-text-2 transition-colors hover:border-lime/45 hover:bg-lime/5 hover:text-text" onDragOver={(e) => e.preventDefault()} onDrop={(e) => (e.preventDefault(), e.dataTransfer.files[0] && onFile(e.dataTransfer.files[0]))}>
        Drop the CSV here or click to choose
        <input type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && onFile(e.target.files[0])} />
      </label>
      {rows ? (
        <>
          <span className="text-[13px] text-text-2">
            {rows.length} tasks · {warnings.length} with warnings
          </span>
          <div className="card max-h-[420px] overflow-auto p-2">
            {rows.map((r, i) => (
              <div key={i} className="grid grid-cols-[minmax(0,1.6fr)_90px_90px_70px_minmax(0,1fr)_minmax(0,1fr)] gap-3 border-b border-line-soft px-3 py-2 text-[12px] last:border-b-0">
                <span className="truncate">{r.title}</span>
                <span className="text-text-2">{r.status}</span>
                <span className="text-text-2">{r.dueAt ?? "—"}</span>
                <span className="text-text-2">{r.priority}</span>
                <span className="truncate text-text-2">
                  {r.spaceName}
                  {r.category ? ` · ${r.category}` : ""}
                </span>
                <span className="truncate text-gold">{r.warnings.join("; ")}</span>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="btn-primary self-start"
            disabled={busy || !rows.length}
            onClick={async () => {
              setBusy(true);
              try {
                const res = await data.importNotionTasks(rows, { again: !!home.notionImportedAt });
                toast(`${res.created} tasks imported into ${res.lists.length} lists`, "good");
                refresh();
                navigate("/tasks/my-work");
              } catch (e) {
                toast((e as Error).message, "error");
              } finally {
                setBusy(false);
              }
            }}
          >
            Import {rows.length} tasks
          </button>
        </>
      ) : null}
    </div>
  );
};

const FullPageTask = () => {
  const { id = "" } = useParams();
  return <TaskDetailView id={id} />;
};

/** /tasks, /tasks/board, /tasks/my-work, /tasks/inbox, /tasks/import, /tasks/:id (screens 15–17). */
const TasksModule = () => {
  const [home, setHome] = useState<TasksHome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const loc = useLocation();
  const [newOpen, setNewOpen] = useState(false);
  const [panelKey, setPanelKey] = useState(0);
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const refresh = useCallback(() => data.tasksHome().then(setHome, (e: Error) => setError(e.message)), []);
  useEffect(() => {
    refresh();
  }, [refresh]);

  const allLists = home?.spaces.flatMap((x) => x.lists.map((l) => ({ ...l, spaceName: x.space.name }))) ?? [];
  const spaceParam = params.get("space");
  const listParam = params.get("list") ?? (spaceParam ? null : (allLists[0]?.id ?? null));
  const list = allLists.find((l) => l.id === listParam) ?? null;
  const space = home?.spaces.find((x) => x.space.id === (spaceParam ?? list?.spaceId))?.space ?? null;
  const panelTask = params.get("task");

  const openTask = useCallback(
    (id: string) => {
      if (window.innerWidth >= 1280 && !/^\/tasks\/(?!board|my-work|inbox|import|timeline|workload|planner|automations|goals)[^/]+$/.test(loc.pathname)) {
        const next = new URLSearchParams(params);
        next.set("task", id);
        setParams(next);
        setPanelKey((k) => k + 1);
      } else navigate(`/tasks/${id}`);
    },
    [loc.pathname, navigate, params, setParams],
  );
  const ctx = useMemo(() => (home ? { home, refresh, openTask } : null), [home, refresh, openTask]);

  const onTaskPage = /^\/tasks\/(?!board$|my-work$|inbox$|import$|timeline$|workload$|planner$|automations$|goals$)[^/]+$/.test(loc.pathname) && !loc.pathname.startsWith("/tasks/planner/");
  const context = onTaskPage
    ? "Task"
    : loc.pathname.startsWith("/tasks/planner")
      ? "AI planner · draft, nothing saved yet"
      : loc.pathname.startsWith("/tasks/goals")
        ? "Goals"
        : loc.pathname.startsWith("/tasks/workload")
          ? "Team workload · next 5 weeks"
          : loc.pathname.startsWith("/tasks/my-work")
            ? "My work"
            : loc.pathname.startsWith("/tasks/inbox")
              ? "Inbox"
              : `${space?.name ?? "Tasks"}${list ? ` / ${list.name}` : ""}`;
  usePageChrome({
    context: loc.pathname.startsWith("/tasks/planner") ? context : `${context} · week ${Number(isoWeekKey(todayKey()).slice(6))}`,
    action: loc.pathname.startsWith("/tasks/planner") ? { label: "Back to tasks", to: "/tasks" } : { label: "Plan with AI", to: "/tasks/planner" },
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "t" && !e.metaKey && !e.ctrlKey && !e.altKey && !isTypingTarget(e.target)) {
        e.preventDefault();
        setNewOpen(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (error) return <EmptyState title={error} />;
  if (!home || !ctx) return <SkeletonRows rows={8} />;
  const title = list?.name ?? space?.name ?? "Tasks";
  const scope = { listId: list?.id, spaceId: !list ? (space?.id ?? undefined) : undefined, title };
  const scoped = SCOPED.test(loc.pathname);

  return (
    <TasksContext.Provider value={ctx}>
      <div className="flex min-w-0 flex-col gap-[18px] lg:flex-row lg:items-start">
        <aside aria-label="Spaces and lists" className="card flex min-w-0 flex-col gap-2 p-3.5 lg:sticky lg:top-6 lg:w-[230px] lg:shrink-0">
          <SpacesRow activeSpace={scoped ? (space?.id ?? null) : null} />
          {scoped && space ? <ListsRow spaceId={space.id} activeList={list?.id ?? null} /> : null}
        </aside>
        <div className="flex min-w-0 flex-1 flex-col gap-3.5">
          <ViewRow onNew={() => setNewOpen(true)} slotRef={setSlot} />
          <ToolbarSlot.Provider value={slot}>
          <div className="min-w-0">
            <Routes>
              <Route index element={home.spaces.length ? <ListView key={`l-${scope.listId}-${scope.spaceId}`} {...scope} /> : <EmptyState title="No task spaces for your role yet." />} />
              <Route path="board" element={<BoardView key={`b-${scope.listId}-${scope.spaceId}`} {...scope} />} />
              <Route path="timeline" element={<TimelineView key={`t-${scope.listId}-${scope.spaceId}`} {...scope} />} />
              <Route path="workload" element={<WorkloadView />} />
              <Route path="planner" element={<PlannerView />} />
              <Route path="planner/:id" element={<PlannerView />} />
              <Route path="automations" element={<Navigate to="/automations" replace />} />
              <Route path="goals" element={<GoalsView />} />
              <Route path="my-work" element={<ListView myWork title="My work" />} />
              <Route path="inbox" element={<InboxView />} />
              <Route path="import" element={<NotionImport />} />
              <Route path="trash" element={<TrashView />} />
              <Route path=":id" element={<FullPageTask />} />
            </Routes>
          </div>
          </ToolbarSlot.Provider>
        </div>
      </div>
      <NewTaskModal open={newOpen} onClose={() => setNewOpen(false)} defaultList={list?.id ?? null} />
      <Drawer
        open={!!panelTask}
        onClose={() => {
          const next = new URLSearchParams(params);
          next.delete("task");
          setParams(next);
        }}
        title="Task"
        width={880}
      >
        {panelTask ? (
          <div className="px-10 py-8">
            <TaskDetailView key={`${panelTask}-${panelKey}`} id={panelTask} panel />
          </div>
        ) : null}
      </Drawer>
    </TasksContext.Provider>
  );
};

export default TasksModule;
