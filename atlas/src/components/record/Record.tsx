import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { Avatar, Icon } from "@/components/ui/primitives";
import { data, type AtlasEvent } from "@/data";
import { timelineDate } from "@/lib/format";
import { rv } from "@/lib/motion";

/**
 * The one record layout (docs/pages/00-PAGE-STANDARD.md §2): breadcrumb, title, status and actions, a property row,
 * tabs on the left, the next step and key facts on the right. Used as a full page and in a side panel.
 */
// Written out in full so Tailwind sees every class.
const SIDE_COLS = {
  xl: { 300: "xl:grid-cols-[minmax(0,1fr)_300px]", 340: "xl:grid-cols-[minmax(0,1fr)_340px]", 380: "xl:grid-cols-[minmax(0,1fr)_380px]" },
  "2xl": { 300: "2xl:grid-cols-[minmax(0,1fr)_300px]", 340: "2xl:grid-cols-[minmax(0,1fr)_340px]", 380: "2xl:grid-cols-[minmax(0,1fr)_380px]" },
} as const;

export interface RecordTab {
  id: string;
  label: string;
  count?: number;
  content: ReactNode;
}

export const RecordPage = ({
  breadcrumb = [],
  title,
  status,
  actions,
  properties,
  tabs,
  side,
  sideWidth = 300,
  sideFrom = "xl",
  panel = false,
}: {
  breadcrumb?: { label: string; to?: string }[];
  title: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
  properties?: ReactNode;
  tabs: RecordTab[];
  side?: ReactNode;
  /** Width of the right column on wide screens (the deal's price panel needs more). */
  sideWidth?: 300 | 340 | 380;
  /** From which screen width the side column sits on the right ("2xl" when the page already has a list on the left). */
  sideFrom?: "xl" | "2xl";
  /** In a side panel: tabs live in local state, one column. */
  panel?: boolean;
}) => {
  const [params, setParams] = useSearchParams();
  const [local, setLocal] = useState(tabs[0]?.id ?? "");
  const fromUrl = params.get("tab");
  const current = (panel ? local : fromUrl) ?? tabs[0]?.id;
  const active = tabs.find((t) => t.id === current) ?? tabs[0];
  const pick = (id: string) => {
    if (panel) return setLocal(id);
    const next = new URLSearchParams(params);
    if (id === tabs[0]?.id) next.delete("tab");
    else next.set("tab", id);
    setParams(next, { replace: true });
  };
  const tabBar =
    tabs.length > 1 ? (
      <div role="tablist" aria-label="Record sections" className="seg max-w-full self-start overflow-x-auto">
        {tabs.map((t) => (
          <button key={t.id} role="tab" type="button" aria-selected={t.id === active?.id} onClick={() => pick(t.id)} className="whitespace-nowrap">
            {t.label}
            {t.count ? <span className="ml-1.5 text-[11.5px] opacity-65">{t.count}</span> : null}
          </button>
        ))}
      </div>
    ) : null;
  return (
    <div className="flex min-w-0 flex-col gap-[18px]">
      {/* The mockup's record hero: breadcrumb, chips, title and actions, properties, then the section tabs. */}
      <div className={panel ? "flex flex-col gap-3" : "hero-card flex flex-col gap-[18px] p-6"}>
        {breadcrumb.length ? (
          <nav aria-label="Breadcrumb" className="flex flex-wrap items-center gap-1 text-[12.5px] text-text-3">
            {breadcrumb.map((b, i) => (
              <span key={i} className="flex items-center gap-1">
                {b.to ? (
                  <Link to={b.to} className="transition-colors hover:text-text">
                    {b.label}
                  </Link>
                ) : (
                  <span>{b.label}</span>
                )}
                <span aria-hidden="true">/</span>
              </span>
            ))}
          </nav>
        ) : null}
        <div className="flex flex-wrap items-start justify-between gap-3.5">
          <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-2.5">
            {status ? <div className="flex flex-wrap items-center gap-1.5">{status}</div> : null}
            <h1 className={`m-0 font-display font-medium leading-[1.1] tracking-[-0.02em] text-text ${panel ? "text-[22px]" : "text-[clamp(26px,3vw,34px)]"}`}>{title}</h1>
          </div>
          {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
        </div>
        {properties}
        {tabBar}
      </div>
      <div className={`grid items-start gap-[18px] ${side && !panel ? SIDE_COLS[sideFrom][sideWidth] : ""}`}>
        <div className="flex min-w-0 flex-col gap-4">
          <div key={active?.id} role={tabs.length > 1 ? "tabpanel" : undefined} className="fade-up min-w-0">
            {active?.content}
          </div>
        </div>
        {side ? <aside className="flex flex-col gap-4 self-start">{side}</aside> : null}
      </div>
    </div>
  );
};

/** One property in the row: small label above, value below. Put an inline editor in `value` to edit in place. */
export const PropertyRow = ({ items }: { items: { label: string; value: ReactNode; hidden?: boolean }[] }) => (
  <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-x-6 gap-y-3.5">
    {items
      .filter((i) => !i.hidden)
      .map((i) => (
        <div key={i.label} className="flex min-w-0 flex-col gap-1">
          <span className="text-[12px] text-text-3">{i.label}</span>
          <span className="flex min-h-7 min-w-0 items-center text-[13px] [overflow-wrap:anywhere] text-text">{i.value}</span>
        </div>
      ))}
  </div>
);

/** A select that looks like text until you open it: edit a property in place. */
export const InlineSelect = <V extends string>({ label, value, options, onChange }: { label: string; value: V; options: { value: V; label: string; disabled?: boolean }[]; onChange: (v: V) => void }) => (
  <select aria-label={label} className="-ml-2 h-8 max-w-[220px] cursor-pointer truncate rounded-full border border-transparent bg-transparent px-2 text-[13px] text-text transition-colors hover:border-line hover:bg-glass-2 focus:border-lime/50 focus:outline-none" value={value} onChange={(e) => onChange(e.target.value as V)}>
    {options.map((o) => (
      <option key={o.value} value={o.value} disabled={o.disabled}>
        {o.label}
      </option>
    ))}
  </select>
);

/** "The one thing to do on this record now." */
export const NextStepCard = ({ text, action }: { text: string; action?: ReactNode }) => (
  <section
    aria-label="Next step"
    className="card flex flex-col gap-2.5 border-lime/30 p-[18px]"
    style={{ background: "linear-gradient(160deg,color-mix(in srgb,var(--lime) 12%,transparent),color-mix(in srgb,var(--lime) 3%,transparent))" }}
  >
    <span className="flex items-center gap-1.5 text-[12px] font-medium text-lime">
      <Icon d="M5 12h14M13 6l6 6-6 6" size={13} /> Next step
    </span>
    <span className="text-[13.5px] leading-[1.45]">{text}</span>
    {action}
  </section>
);

/** Linked records as a small list, with "+ link / + create". */
export const RelatedList = ({ title, items, empty, action }: { title: string; items: { id: string; label: string; sub?: string; to?: string }[]; empty?: string; action?: ReactNode }) => (
  <section aria-label={title} className="card flex flex-col gap-1.5 p-[18px]">
    <span className="mb-1 flex items-center justify-between gap-2">
      <span className="text-[14px] font-medium text-text">
        {title}
        {items.length ? <span className="ml-1.5 text-[12px] text-text-3">{items.length}</span> : null}
      </span>
      {action}
    </span>
    {items.map((i) =>
      i.to ? (
        <Link key={i.id} to={i.to} className="-mx-2 flex flex-col rounded-lg px-2 py-1.5 text-[13px] transition hover:translate-x-1 hover:bg-glass-2">
          <span className="truncate">{i.label}</span>
          {i.sub ? <span className="truncate text-[12px] text-text-3">{i.sub}</span> : null}
        </Link>
      ) : (
        <span key={i.id} className="flex flex-col py-1.5 text-[13px]">
          <span className="truncate">{i.label}</span>
          {i.sub ? <span className="truncate text-[12px] text-text-3">{i.sub}</span> : null}
        </span>
      ),
    )}
    {!items.length ? <span className="text-[12px] text-text-3">{empty ?? "Nothing linked yet."}</span> : null}
  </section>
);

const VERB: Record<string, string> = {
  create: "created",
  add: "added",
  update: "updated",
  delete: "deleted",
  restore: "restored",
  reply: "replied",
  note: "added a note",
  assign: "reassigned",
  field_update: "changed a field",
  import: "imported",
};

/** "ticket.update" + payload → "updated · priority: urgent". */
export const describeEvent = (e: AtlasEvent) => {
  const verb = e.type.split(".").slice(1).join(".") || e.type;
  const text = VERB[verb] ?? verb.replace(/_/g, " ");
  const p = e.payload;
  let detail = "";
  if (p && typeof p === "object" && !Array.isArray(p)) {
    const parts = Object.entries(p as Record<string, unknown>)
      .filter(([, v]) => v === null || ["string", "number", "boolean"].includes(typeof v))
      .slice(0, 4)
      .map(([k, v]) => `${k.replace(/([A-Z])/g, " $1").toLowerCase()}: ${v === null ? "—" : String(v).slice(0, 60)}`);
    detail = parts.join(" · ");
  }
  return { text, detail };
};

/**
 * Every record's history from the events table: who did what and when. Pages with their own timeline (calls, emails)
 * pass those as `extra` so it all reads as one list.
 */
export const ActivityTimeline = ({
  entity,
  id,
  extra = [],
  reloadKey,
}: {
  entity: string;
  id: string;
  extra?: { id: string; at: string; who: string | null; text: string; detail?: string }[];
  reloadKey?: unknown;
}) => {
  const user = useUser();
  const [events, setEvents] = useState<AtlasEvent[] | null>(null);
  const [mine, setMine] = useState(false);
  useEffect(() => {
    data.recordEvents(entity, id).then(setEvents, () => setEvents([]));
  }, [entity, id, reloadKey]);
  const items = useMemo(() => {
    const fromEvents = (events ?? []).map((e) => ({ id: e.id, at: e.at, who: e.actorName, whoId: e.actor, ...describeEvent(e) }));
    return [...fromEvents, ...extra.map((x) => ({ ...x, whoId: null as string | null, detail: x.detail ?? "" }))]
      .filter((x) => !mine || x.whoId === user.id)
      .sort((a, b) => b.at.localeCompare(a.at));
  }, [events, extra, mine, user.id]);
  if (!events) return <span className="text-[13px] text-text-3">Loading the history…</span>;
  return (
    <section aria-label="Activity" className="flex flex-col gap-3">
      <label className="flex cursor-pointer items-center gap-2 self-end text-[12.5px] text-text-2">
        <input type="checkbox" className="h-4 w-4 accent-lime" checked={mine} onChange={(e) => setMine(e.target.checked)} />
        Only mine
      </label>
      <ol className="m-0 flex list-none flex-col gap-0 p-0">
        {items.map((x, n) => (
          <li key={x.id} className="rv flex gap-3 border-l border-line pb-3.5 pl-4 text-[13px] last:pb-0" style={rv(Math.min(n, 10))}>
            <span className="-ml-[21px] mt-1.5 h-2 w-2 shrink-0 rounded-full bg-blue" aria-hidden="true" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span>
                {x.who ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Avatar id={x.whoId ?? x.who} name={x.who} size={18} />
                    <span className="font-medium">{x.who.split(" ")[0]}</span>
                  </span>
                ) : (
                  <span className="font-medium text-text-2">Atlas</span>
                )}{" "}
                <span className="text-text-2">{x.text}</span>
              </span>
              {x.detail ? <span className="truncate text-[12px] text-text-3">{x.detail}</span> : null}
            </span>
            <span className="num shrink-0 text-[11.5px] text-text-3">{timelineDate(x.at, user.timezone)}</span>
          </li>
        ))}
      </ol>
      {!items.length ? <span className="text-[13px] text-text-3">No history yet. Changes made from now on show here.</span> : null}
    </section>
  );
};
