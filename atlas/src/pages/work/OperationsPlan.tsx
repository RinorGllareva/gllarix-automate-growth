import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Field, RowMenu, useDeleteWithUndo } from "@/components/ui/actions";
import { Modal, useToast } from "@/components/ui/overlay";
import { CountUp, rv } from "@/lib/motion";
import { CheckRow } from "@/pages/tasks/shared";
import { EmptyState, Icon, ICONS, Pill, SkeletonRows } from "@/components/ui/primitives";
import type { Hue } from "@/config/colors";
import { COMPLIANCE_OPS, DELIVERY_CAPACITY, PEOPLE_STAGE1, periodKey, RHYTHM, RISKS, SERVICE_LEVELS, SOP_FORMAT, VENDORS, type Cadence } from "@/config/operations";
import { data, type OpsHome, type Sop, type SopStatus } from "@/data";

const SOP_STATUS: Record<SopStatus, { label: string; hue: Hue }> = {
  not_started: { label: "Not started", hue: "text-3" },
  draft: { label: "Draft", hue: "amber" },
  in_review: { label: "In review", hue: "cyan" },
  done: { label: "Written", hue: "mint" },
};
const LEVEL_HUE: Record<string, Hue> = { High: "coral", Medium: "amber", Low: "mint" };
const GROUPS: { cadence: Cadence; label: string }[] = [
  { cadence: "daily", label: "Today" },
  { cadence: "weekly", label: "This week" },
  { cadence: "monthly", label: "This month" },
  { cadence: "quarterly", label: "This quarter" },
];
const WEEKDAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const SOPS_DEADLINE = "2026-10-26";

const Card = ({ title, help, children, action, className = "" }: { title: string; help?: string; children: ReactNode; action?: ReactNode; className?: string }) => (
  <section aria-label={title} className={`card flex min-w-0 flex-col gap-4 p-[22px] ${className}`}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex flex-col gap-1">
        <h2 className="m-0 text-[16px]">{title}</h2>
        {help ? <span className="text-[12.5px] text-text-3">{help}</span> : null}
      </div>
      {action}
    </div>
    {children}
  </section>
);

const Table = ({ cols, head, rows, minW = "min-w-[760px]" }: { cols: string; head: string[]; rows: ReactNode[][]; minW?: string }) => (
  <div className="overflow-x-auto">
    <div className={`grid ${minW} ${cols} gap-3 px-2 pb-2.5 text-[12px] font-medium text-text-3`}>
      {head.map((h) => (
        <span key={h}>{h}</span>
      ))}
    </div>
    {rows.map((r, i) => (
      <div key={i} style={rv(Math.min(i, 10) + 2)} className={`fade-up grid ${minW} ${cols} items-center gap-3 border-t border-line-soft px-2 py-[11px] text-[13px] transition-colors hover:bg-glass`}>
        {r.map((c, k) => (
          <span key={k} className={k === 0 ? "font-medium" : "text-text-2"}>
            {c}
          </span>
        ))}
      </div>
    ))}
  </div>
);

/** Work › Operations plan: the operating rhythm as a live checklist, the SOPs to write, delivery capacity and the implementer trigger, service levels, compliance, vendors and risks. */
const OperationsPlan = () => {
  const toast = useToast();
  const [home, setHome] = useState<OpsHome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linkDraft, setLinkDraft] = useState<Record<string, string>>({});
  const [sopEdit, setSopEdit] = useState<(Pick<Sop, "title" | "owner" | "due"> & { id: string; link: string }) | null>(null);
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const remove = useDeleteWithUndo();
  usePageChrome({ context: "Work · operations plan" });

  const load = useCallback(() => data.opsHome().then(setHome, (e: Error) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  if (error) return <EmptyState title={error} />;
  if (!home) return <SkeletonRows rows={8} />;
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) toast(ok, "good");
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const today = new Date().toISOString().slice(0, 10);
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay();
  const written = home.sops.filter((s) => s.status === "done").length;
  const firstFour = home.sops.filter((s) => s.num <= 4);
  const cap = home.capacity;

  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-col p-1">
        <h1 className="page-title m-0">Operations plan</h1>
        <p className="m-0 mt-2 max-w-[660px] text-[14px] text-text-3">How the company runs at Stage 1: who does what, the weekly rhythm, the SOPs to write, delivery capacity and the rules we work by.</p>
      </div>

        <Card title="Operating rhythm" help="Tick each item when it's done for this period. Weekly items turn amber once their day has passed.">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,340px),1fr))] items-start gap-5">
            {GROUPS.map((g) => {
              const items = RHYTHM.filter((r) => r.cadence === g.cadence);
              const period = periodKey(g.cadence, today);
              const done = items.filter((r) => r.auto || home.checks[`${r.key}:${period}`]).length;
              const isOpen = !closed[g.cadence];
              return (
                <div key={g.cadence} className="flex flex-col gap-1.5">
                  <button type="button" aria-expanded={isOpen} onClick={() => setClosed({ ...closed, [g.cadence]: isOpen })} className="flex items-center gap-2.5 rounded-[10px] py-1 text-left text-[13px] text-text-3 transition-colors hover:text-text">
                    <Icon d={ICONS.chevronRight} size={14} className={`shrink-0 transition-transform duration-300 ease-spring ${isOpen ? "rotate-90" : ""}`} />
                    <span className="font-medium text-text">{g.label}</span>
                    <span>
                      {done} of {items.length}
                    </span>
                    <span className="track ml-auto h-1 w-16">
                      <span className="fill block bg-lime" style={{ width: `${items.length ? (done / items.length) * 100 : 0}%` }} />
                    </span>
                  </button>
                  <div className={`grid transition-[grid-template-rows] duration-[450ms] ease-ease ${isOpen ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
                  <div className="flex min-h-0 flex-col gap-1.5 overflow-hidden">
                  {items.map((r) => {
                    const key = `${r.key}:${period}`;
                    const check = home.checks[key];
                    // Weekly items: Monday-first week, Sunday last.
                    const dayIdx = (d: number) => (d + 6) % 7;
                    const overdue = !check && !r.auto && r.cadence === "weekly" && r.weekday !== undefined && dayIdx(weekday) > dayIdx(r.weekday);
                    return (
                      <CheckRow
                        key={r.key}
                        warn={overdue}
                        done={!!check || !!r.auto}
                        disabled={r.auto}
                        onToggle={(next) => run(() => data.setOpsCheck(key, next))}
                        label={
                          <>
                            {r.what}
                            {r.auto ? <span className="ml-1.5 text-[11.5px] text-text-3 no-underline">(automatic)</span> : null}
                          </>
                        }
                        sub={
                          <>
                            {r.when} · {r.who} · {r.time}
                            {r.cadence === "weekly" && r.weekday !== undefined && r.weekday === weekday ? " · today" : ""}
                            {overdue ? ` · was due ${WEEKDAY[r.weekday!]}` : ""}
                            {check ? ` · ticked by ${home.names[check.by] ?? "someone"} ${new Date(check.at).toLocaleString("en-GB", { weekday: "short", hour: "2-digit", minute: "2-digit" })}` : ""}
                          </>
                        }
                      >
                        {r.href ? (
                          <Link to={r.href} className="shrink-0 self-center text-[12.5px] font-medium text-lime hover:text-text" onClick={(e) => e.stopPropagation()}>
                            Open ↗
                          </Link>
                        ) : null}
                      </CheckRow>
                    );
                  })}
                  </div>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>

      <div className="flex flex-wrap items-start gap-[18px]">
          <Card className="flex-[1.4_1_480px]" title="Delivery capacity" help="Rinor delivers on weekends. An implementer comes in at Gate 2, or earlier if setups pile up.">
            <div className={`flex items-start gap-2.5 rounded-[14px] border px-3.5 py-3 text-[13px] ${cap.hireImplementer ? "border-peach/30 bg-peach/[0.14] text-text" : "border-lime/25 bg-lime/10"}`}>
              <span style={{ color: cap.hireImplementer ? "var(--peach-2)" : "var(--lime)" }} className="mt-px shrink-0">
                <Icon d={cap.hireImplementer ? "M12 8v5M12 16h.01" : "M5 12l5 5L20 7"} size={15} />
              </span>
              <span>{cap.hireImplementer ? `Time to bring in a part-time implementer: ${cap.reasons.join("; ")}.` : "Setups are keeping up: no implementer needed yet."}</span>
            </div>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-2.5 text-[13px]">
              <div className="mini">
                <div className="text-[12px] text-text-3">Setups waiting</div>
                <div className="num font-display text-[28px] font-medium tracking-[-0.02em]">
                  <CountUp value={cap.onboarding.length} />
                </div>
              </div>
              <div className="mini">
                <div className="text-[12px] text-text-3">Deposit to go-live (90 days)</div>
                <div className={`num font-display text-[28px] font-medium tracking-[-0.02em] ${cap.avgDepositToLiveDays !== null && cap.avgDepositToLiveDays > 7 ? "text-gold" : ""}`}>{cap.avgDepositToLiveDays === null ? "—" : <CountUp value={`${cap.avgDepositToLiveDays.toFixed(1)} days`} />}</div>
              </div>
              {cap.onboarding.map((o) => (
                <Link key={o.clientId} to={`/clients/${o.clientId}`} className="mini hov block text-text">
                  <div className="truncate text-[12px] text-text-3">{o.companyName}</div>
                  <div className={`num font-display text-[28px] font-medium tracking-[-0.02em] ${o.waitingDays > 7 ? "text-peach-2" : "text-text"}`}>{o.waitingDays} days</div>
                </Link>
              ))}
            </div>
            <Table minW="min-w-0" cols="grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)]" head={["Work", "Hours", "Limit"]} rows={DELIVERY_CAPACITY.map((d) => [d.work, d.hours, d.limit])} />
          </Card>

          <Card className="flex-[1_1_360px]" title="Service levels to clients" help="First line: the BDR in US hours, the co-founder in European hours. Second line: Rinor on weekends.">
            <Table minW="min-w-0" cols="grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,0.8fr)]" head={["Issue", "First response", "Fix"]} rows={SERVICE_LEVELS.map((s) => [s.issue, s.first, s.fix])} />
          </Card>
      </div>

      <Card
        title="SOPs to write"
        help={`Format: ${SOP_FORMAT}.`}
        action={
          <span className="flex flex-col items-end gap-1 text-[12px]">
            <span className="flex items-center gap-3 text-text-2">
              {written} of {home.sops.length} written
              {home.canEdit ? (
                <button type="button" className="btn-outline btn-sm" onClick={() => setSopEdit({ id: "", title: "", owner: "", due: today, link: "" })}>
                  + SOP
                </button>
              ) : null}
            </span>
            <span className={firstFour.every((s) => s.status === "done") ? "text-lime" : "text-gold"}>SOPs 1–4 needed before {SOPS_DEADLINE.slice(8)} Oct: {firstFour.filter((s) => s.status === "done").length} of 4</span>
          </span>
        }
      >
        <div className="overflow-x-auto">
          <div className="grid min-w-[980px] grid-cols-[32px_minmax(0,0.9fr)_minmax(0,1.8fr)_100px_96px_120px_minmax(0,1fr)_32px] gap-3 px-2 pb-2.5 text-[12px] font-medium text-text-3">
            <span>#</span>
            <span>SOP</span>
            <span>Covers</span>
            <span>Owner</span>
            <span>Due</span>
            <span>Status</span>
            <span>Written SOP</span>
            <span />
          </div>
          {home.sops.map((s, i) => {
            const late = s.status !== "done" && s.due < today;
            return (
              <div key={s.id} style={rv(Math.min(i, 10))} className="rv grid min-w-[980px] grid-cols-[32px_minmax(0,0.9fr)_minmax(0,1.8fr)_100px_96px_120px_minmax(0,1fr)_32px] items-center gap-3 border-t border-line-soft px-2 py-2.5 text-[13px] transition-colors hover:bg-glass">
                <span className={`grid h-7 w-7 place-items-center rounded-full text-[12px] font-semibold ${s.status === "done" ? "bg-lime text-accent-ink" : "bg-glass-2 text-text-2"}`}>{s.num}</span>
                <span className="font-medium">{s.title}</span>
                <span className="text-[12px] text-text-2">{s.covers}</span>
                <span className="text-text-2">{s.owner}</span>
                <span className={`num text-[12.5px] ${late ? "text-peach-2" : "text-text-2"}`}>
                  {late ? "⚠ " : ""}
                  {s.due}
                </span>
                {home.canEdit ? (
                  <label className="relative">
                    <Pill hue={SOP_STATUS[s.status].hue} dot>
                      {SOP_STATUS[s.status].label}
                    </Pill>
                    <select aria-label={`SOP ${s.num} status`} className="absolute inset-0 cursor-pointer opacity-0" value={s.status} onChange={(e) => run(() => data.updateSop(s.id, { status: e.target.value as SopStatus }), `SOP ${s.num}: ${SOP_STATUS[e.target.value as SopStatus].label}`)}>
                      {(Object.keys(SOP_STATUS) as SopStatus[]).map((x) => (
                        <option key={x} value={x}>
                          {SOP_STATUS[x].label}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : (
                  <Pill hue={SOP_STATUS[s.status].hue} dot>
                    {SOP_STATUS[s.status].label}
                  </Pill>
                )}
                <span className="min-w-0">
                  {s.link ? (
                    <a href={s.link} target={s.link.startsWith("/") ? undefined : "_blank"} rel="noopener noreferrer" className="truncate font-medium text-lime hover:text-text">
                      Open ↗
                    </a>
                  ) : home.canEdit ? (
                    <form
                      className="flex gap-1"
                      onSubmit={(e) => {
                        e.preventDefault();
                        const v = (linkDraft[s.id] ?? "").trim();
                        if (v) run(() => data.updateSop(s.id, { link: v }), "Link saved");
                      }}
                    >
                      <input aria-label={`Link to SOP ${s.num}`} className="input h-8 min-w-0 flex-1 rounded-full px-3 text-[12px]" placeholder="https://…" value={linkDraft[s.id] ?? ""} onChange={(e) => setLinkDraft({ ...linkDraft, [s.id]: e.target.value })} />
                    </form>
                  ) : (
                    <span className="text-[12px] text-text-3">Not written yet</span>
                  )}
                </span>
                {home.canEdit ? (
                  <RowMenu
                    label={`Actions for SOP ${s.num}`}
                    items={[
                      { label: "Edit title, owner, due, link", onSelect: () => setSopEdit({ id: s.id, title: s.title, owner: s.owner, due: s.due, link: s.link ?? "" }) },
                      { label: "Delete", danger: true, onSelect: () => remove(`SOP ${s.num}`, () => data.deleteSop(s.id), load) },
                    ]}
                  />
                ) : (
                  <span />
                )}
              </div>
            );
          })}
        </div>
      </Card>

      <Modal open={!!sopEdit} onClose={() => setSopEdit(null)} title={sopEdit?.id ? "Edit SOP" : "New SOP"}>
        {sopEdit ? (
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const x = sopEdit;
              setSopEdit(null);
              await run(
                () =>
                  x.id
                    ? data.updateSop(x.id, { owner: x.owner.trim(), due: x.due, ...(x.link.trim() ? { link: x.link.trim() } : { link: null }) })
                    : data.addSop({ title: x.title, owner: x.owner, due: x.due }),
                x.id ? "SOP saved" : `${x.title} added`,
              );
            }}
          >
            {!sopEdit.id ? (
              <Field label="Title" wide>
                <input className="input" required value={sopEdit.title} onChange={(e) => setSopEdit({ ...sopEdit, title: e.target.value })} placeholder="e.g. Refund a client" />
              </Field>
            ) : null}
            <Field label="Owner">
              <input className="input" value={sopEdit.owner} onChange={(e) => setSopEdit({ ...sopEdit, owner: e.target.value })} />
            </Field>
            <Field label="Due">
              <input className="input" type="date" value={sopEdit.due} onChange={(e) => setSopEdit({ ...sopEdit, due: e.target.value })} />
            </Field>
            {sopEdit.id ? (
              <Field label="Link to the written SOP" wide>
                <input className="input" value={sopEdit.link} onChange={(e) => setSopEdit({ ...sopEdit, link: e.target.value })} placeholder="https://… or /docs/…" />
              </Field>
            ) : null}
            <button type="submit" className="btn-primary sm:col-span-2" disabled={!sopEdit.id && !sopEdit.title.trim()}>
              {sopEdit.id ? "Save" : "Add SOP"}
            </button>
          </form>
        ) : null}
      </Modal>

      <Card title="Who does what" help="Stage 1.">
        <Table minW="min-w-[460px]" cols="grid-cols-[minmax(0,0.8fr)_minmax(0,2fr)_minmax(0,0.9fr)_minmax(0,1fr)]" head={["Person", "Owns", "Hours", "Tools"]} rows={PEOPLE_STAGE1.map((p) => [p.who, p.owns, p.hours, p.tools])} />
      </Card>

      <div className="grid gap-[18px] xl:grid-cols-2">
        <Card title="Compliance operations">
          <Table
            minW="min-w-[460px]"
            cols="grid-cols-[minmax(0,0.8fr)_minmax(0,1.6fr)_minmax(0,0.7fr)_minmax(0,0.8fr)]"
            head={["Area", "Rule", "Owner", "Where"]}
            rows={COMPLIANCE_OPS.map((c) => [
              c.area,
              c.rule,
              c.owner,
              c.href ? (
                <Link key={c.area} to={c.href} className="font-medium text-lime hover:text-text">
                  {c.where} ↗
                </Link>
              ) : (
                c.where
              ),
            ])}
          />
        </Card>
        <Card title="Vendors">
          <Table minW="min-w-[460px]" cols="grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,0.6fr)_minmax(0,0.9fr)]" head={["Vendor", "Use", "Owner", "Review"]} rows={VENDORS.map((v) => [v.vendor, v.use, v.owner, v.review])} />
        </Card>
      </div>

      <Card title="Risk register">
        <Table
          cols="grid-cols-[minmax(0,1.2fr)_80px_80px_100px_minmax(0,1.6fr)]"
          head={["Risk", "Chance", "Impact", "Owner", "Mitigation"]}
          rows={RISKS.map((r) => [
            r.risk,
            <Pill key="c" hue={LEVEL_HUE[r.chance]}>{r.chance}</Pill>,
            <Pill key="i" hue={LEVEL_HUE[r.impact]}>{r.impact}</Pill>,
            r.owner,
            r.mitigation,
          ])}
        />
      </Card>
    </div>
  );
};

export default OperationsPlan;
