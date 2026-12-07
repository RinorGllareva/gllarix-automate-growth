import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Field, RowMenu, useDeleteWithUndo } from "@/components/ui/actions";
import { Modal, useToast } from "@/components/ui/overlay";
import { EmptyState, Icon, ICONS, KpiCard, Pill, SkeletonRows } from "@/components/ui/primitives";
import type { Hue } from "@/config/colors";
import { BANNED_PHRASES, checkClaims, MESSAGING_KIT, OBJECTIONS, OUTBOUND_LISTS, POSITIONING } from "@/config/marketing";
import { data, type ChannelStatus, type Experiment, type MarketingChannel, type MarketingKpis } from "@/data";
import { rv } from "@/lib/motion";
import { eurWhole } from "@/services/money";

const CHANNEL_STATUS: Record<ChannelStatus, { label: string; hue: Hue }> = {
  not_started: { label: "Not started", hue: "text-3" },
  in_progress: { label: "In progress", hue: "amber" },
  live: { label: "Live", hue: "mint" },
  paused: { label: "Paused", hue: "coral" },
};
const TEST_STATUS: Record<Experiment["status"], { label: string; hue: Hue }> = {
  planned: { label: "Planned", hue: "text-3" },
  running: { label: "Running", hue: "cyan" },
  won: { label: "Worked", hue: "mint" },
  stopped: { label: "Stopped", hue: "coral" },
};

const Card = ({ title, help, action, children, className = "" }: { title: string; help?: string; action?: ReactNode; children: ReactNode; className?: string }) => (
  <section aria-label={title} className={`card flex min-w-0 flex-col gap-3.5 p-[22px] ${className}`}>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex flex-col gap-0.5">
        <h2 className="m-0 text-[16px]">{title}</h2>
        {help ? <span className="text-[12.5px] text-text-3">{help}</span> : null}
      </div>
      {action}
    </div>
    {children}
  </section>
);

const today = () => new Date().toISOString().slice(0, 10);

/** Growth › Marketing: KPIs, positioning and the claim check, inbound channels, tests with stop rules, outbound lists and the messaging kit. */
const Marketing = () => {
  const toast = useToast();
  const [home, setHome] = useState<{ channels: MarketingChannel[]; experiments: Experiment[]; kpis: MarketingKpis; canEdit: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copy, setCopy] = useState("");
  const [test, setTest] = useState<Partial<Experiment> | null>(null);
  usePageChrome({ context: "Growth · marketing" });

  const load = useCallback(() => data.marketingHome().then(setHome, (e: Error) => setError(e.message)), []);
  const [channel, setChannel] = useState<{ id: string; name: string; build: string; owner: string; due: string; kpi: string; note: string } | null>(null);
  const remove = useDeleteWithUndo();
  useEffect(() => {
    load();
  }, [load]);
  const issues = useMemo(() => checkClaims(copy), [copy]);

  if (error) return <EmptyState title={error} />;
  if (!home) return <SkeletonRows rows={8} />;
  const { kpis, canEdit } = home;
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) toast(ok, "good");
      await load();
      return true;
    } catch (e) {
      toast((e as Error).message, "error");
      return false;
    }
  };
  const moving = home.channels.filter((c) => c.status === "live" || c.status === "in_progress").length;
  const share = kpis.referralInboundShare;

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0 flex-[1_1_480px]">
          <h1 className="page-title m-0">Marketing</h1>
          <p className="mb-0 mt-2 max-w-[660px] text-[14px] text-text-3">
            Two outbound lists and the inbound channels to build. Budget is €0 until a test is approved, and no paid ads before the first case study.
          </p>
        </div>
      </header>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(170px,1fr))] gap-3.5">
        <KpiCard title="Meetings booked this week" value={String(kpis.meetingsThisWeek)} caption="Trades target: 4+ a week" tone={kpis.meetingsThisWeek >= 4 ? "mint" : "amber"} />
        <KpiCard title="Approved meetings" value={String(kpis.approved30d)} caption="Last 30 days" tone="cyan" />
        <KpiCard title="Inbound leads" value={String(kpis.inboundLeadsMonth)} caption="This month · target 5 a month by Jan" tone="coral" />
        <KpiCard title="From referrals + inbound" value={share === null ? "—" : `${Math.round(share * 100)}%`} caption="Of meetings, last 90 days · 30% by June" tone={share !== null && share >= 0.3 ? "mint" : "text"} />
        <KpiCard title="Cost per approved meeting" value={kpis.costPerApprovedMeetingEur === null ? "—" : eurWhole(kpis.costPerApprovedMeetingEur)} caption="Sales + marketing cost, 30 days" />
      </div>

      <div className="flex flex-wrap items-start gap-[18px]">
        <section aria-label="Positioning" className="flex min-w-0 flex-[1.4_1_480px] flex-col gap-3.5">
          <div className="flex flex-col gap-0.5 px-1">
            <h2 className="m-0 text-[18px]">Positioning</h2>
            <span className="text-[12.5px] text-text-3">What we say, to whom, and the proof we use.</span>
          </div>
          {POSITIONING.map((p, i) => (
            <article key={p.brand} className="card hov rv flex flex-col gap-2.5 p-[22px]" style={rv(i + 1)}>
              <span className={`chip self-start ${p.brand === "gllarix" ? "bg-lime text-accent-ink" : "bg-blue text-[#141311]"}`}>{p.name}</span>
              <p className="m-0 font-display text-[21px] leading-[1.4] tracking-[-0.02em]">“{p.promise}”</p>
              <span className="text-[12.5px] text-text-2">
                <span className="text-text-3">For </span>
                {p.for}
              </span>
              <span className="text-[12.5px] text-text-2">
                <span className="text-text-3">Proof </span>
                {p.proof}
              </span>
            </article>
          ))}
        </section>

        <Card className="flex-[1_1_340px]" title="Check copy before it goes out" help="Paste website, post or email text. Atlas flags banned words and claims that need client data.">
          <textarea
            aria-label="Copy to check"
            className="input min-h-[140px] rounded-[16px] p-3.5 text-[15px]"
            placeholder="e.g. Never miss a call again: our AI answers 100% of calls and saves you 30+ hours saved a week."
            value={copy}
            onChange={(e) => setCopy(e.target.value)}
          />
          {copy.trim() ? (
            issues.length ? (
              <div className="flex flex-col gap-1.5">
                {issues.map((i, k) => (
                  <span key={k} className="pop-in flex items-start gap-2 text-[13px]" style={{ animationDelay: `${k * 40}ms` }}>
                    <span className={`chip mt-px shrink-0 ${i.severity === "banned" ? "bg-peach/20 text-peach-2" : "bg-gold/[0.18] text-gold"}`}>
                      <Icon d="M12 8v5M12 16h.01" size={13} />
                      {i.severity === "banned" ? "Banned" : "Needs client data"}
                    </span>
                    <span>
                      <span className="font-medium">“{i.text}”</span> <span className="text-text-2">· {i.reason}</span>
                    </span>
                  </span>
                ))}
              </div>
            ) : (
              <span className="chip pop-in self-start bg-lime/15 text-lime">
                <Icon d="M5 12l5 5L20 7" size={13} /> No banned words or unproven claims found.
              </span>
            )
          ) : (
            <span className="text-[13px] text-text-3">Nothing checked yet.</span>
          )}
          <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
            <span className="font-medium text-text">Words we don't use:</span>
            {BANNED_PHRASES.map((b) => (
              <span key={b} className="chip bg-peach/15 font-medium text-peach-2 line-through">
                {b}
              </span>
            ))}
            <span className="text-text-3">· or any claim without client data.</span>
          </div>
        </Card>
      </div>

      <section aria-label="Inbound channels" className="card flex min-w-0 flex-col px-3.5 pb-2.5 pt-[18px]">
        <div className="flex flex-wrap items-start justify-between gap-3 px-1.5 pb-2">
          <div className="flex flex-col gap-0.5">
            <h2 className="m-0 text-[16px]">Inbound channels</h2>
            <span className="text-[12.5px] text-text-3">{`${moving} of ${home.channels.length} in progress or live.`}</span>
          </div>
          {canEdit ? (
            <button type="button" className="btn-outline btn-sm" onClick={() => setChannel({ id: "", name: "", build: "", owner: "", due: "", kpi: "", note: "" })}>
              <Icon d={ICONS.plus} size={15} /> Channel
            </button>
          ) : null}
        </div>
        <div className="overflow-x-auto">
          <table className="glass-table w-full min-w-[980px] border-collapse text-[13.5px]">
            <thead>
              <tr>
                <th>Channel</th>
                <th>What to build</th>
                <th>Owner</th>
                <th>Due</th>
                <th>KPI</th>
                <th>Status</th>
                <th className="w-8">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {home.channels.map((c, i) => (
                <tr key={c.id} className="fade-up" style={{ animationDelay: `${250 + i * 35}ms` }}>
                  <td className="font-medium">{c.name}</td>
                  <td className="text-[12.5px] text-text-2">{c.build}</td>
                  <td>{c.owner}</td>
                  <td className={`num whitespace-nowrap ${/^\d/.test(c.due) && c.due < today() && c.status !== "live" ? "text-coral" : "text-text-3"}`}>{c.due}</td>
                  <td className="text-[12.5px]">{c.kpi}</td>
                  <td>
                    {canEdit ? (
                      <label className="relative inline-flex">
                        <Pill hue={CHANNEL_STATUS[c.status].hue} dot>
                          {CHANNEL_STATUS[c.status].label}
                        </Pill>
                        <select
                          aria-label={`${c.name} status`}
                          className="absolute inset-0 cursor-pointer opacity-0"
                          value={c.status}
                          onChange={(e) => run(() => data.updateChannel(c.id, { status: e.target.value as ChannelStatus }), `${c.name}: ${CHANNEL_STATUS[e.target.value as ChannelStatus].label}`)}
                        >
                          {(Object.keys(CHANNEL_STATUS) as ChannelStatus[]).map((s) => (
                            <option key={s} value={s}>
                              {CHANNEL_STATUS[s].label}
                            </option>
                          ))}
                        </select>
                      </label>
                    ) : (
                      <Pill hue={CHANNEL_STATUS[c.status].hue} dot>
                        {CHANNEL_STATUS[c.status].label}
                      </Pill>
                    )}
                  </td>
                  <td>
                    {canEdit ? (
                      <RowMenu
                        label={`Actions for ${c.name}`}
                        items={[
                          { label: "Edit owner, due date, note", onSelect: () => setChannel({ id: c.id, name: c.name, build: c.build, owner: c.owner, due: c.due, kpi: c.kpi, note: c.note }) },
                          { label: "Delete", danger: true, onSelect: () => remove(c.name, () => data.deleteChannel(c.id), load) },
                        ]}
                      />
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <Card
        title="Tests"
        help="Every test has a budget and a stop rule. Check whether it's worth it in Money › ROI first."
        action={
          canEdit ? (
            <span className="flex gap-2">
              <Link to="/roi" className="btn-outline btn-sm">
                Check ROI
              </Link>
              <button type="button" className="btn-light btn-sm" onClick={() => setTest({ name: "", channel: "", budgetEur: 200, stopRule: "", goal: 2, status: "planned", startDate: today() })}>
                <Icon d={ICONS.plus} size={15} /> New test
              </button>
            </span>
          ) : null
        }
      >
        <div className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-3.5">
          {home.experiments.map((x, i) => (
            <div key={x.id} className="mini hov rv flex flex-col gap-2.5 text-[13px]" style={rv(i)}>
              <span className="flex items-start justify-between gap-2">
                <span className="text-[14px] font-medium">{x.name}</span>
                <Pill hue={TEST_STATUS[x.status].hue} dot>
                  {TEST_STATUS[x.status].label}
                </Pill>
              </span>
              <span className="text-[12.5px] text-text-3">
                {x.channel} · stop rule: {x.stopRule}
              </span>
              <div className="flex flex-col gap-1.5">
                <span className="flex justify-between text-[12px] text-text-3">
                  <span>
                    Spent {eurWhole(x.spentEur)} of {eurWhole(x.budgetEur)}
                  </span>
                  <span>
                    {x.qualifiedLeads} of {x.goal} qualified leads
                  </span>
                </span>
                <span className="track h-1.5">
                  <span className="fill block bg-lime" style={{ width: `${Math.min(100, (x.spentEur / x.budgetEur) * 100)}%` }} />
                </span>
              </div>
              {x.note ? <span className="text-[12px] text-text-3">{x.note}</span> : null}
              {canEdit ? (
                <span className="flex gap-3">
                  <button type="button" className="btn-ghost" onClick={() => setTest(x)}>
                    Update
                  </button>
                  <button type="button" className="btn-ghost !text-coral" onClick={() => remove(`Test "${x.name}"`, () => data.deleteExperiment(x.id), load)}>
                    Delete
                  </button>
                </span>
              ) : null}
            </div>
          ))}
        </div>
      </Card>

      <div className="flex flex-wrap items-start gap-[18px]">
        <Card className="flex-[1_1_380px]" title="Outbound lists" help="Both brands on every call: two lists, each with one lead offer.">
          {OUTBOUND_LISTS.map((l, i) => (
            <div key={l.name} className="mini rv flex flex-col gap-1.5 text-[13px]" style={rv(i)}>
              <span className="text-[14px] font-medium">{l.name}</span>
              <span className="text-text-2">
                <span className="text-text-3">Who calls </span>
                {l.who}
              </span>
              <span className="text-text-2">
                <span className="text-text-3">Lead offer </span>
                {l.offer}
              </span>
              <span className="text-text-2">
                <span className="text-text-3">Cross-sell </span>
                {l.crossSell}
              </span>
              <span className="text-text-2">
                <span className="text-text-3">Channels </span>
                {l.channels}
              </span>
              <span className="text-text-2">
                <span className="text-text-3">Cadence </span>
                {l.cadence}
              </span>
            </div>
          ))}
          {canEdit ? (
            <Link to="/admin/cadences" className="btn-ghost self-start">
              Edit the cadences ↗
            </Link>
          ) : null}
        </Card>

        <Card className="flex-[1_1_380px]" title="Messaging kit" help="What every call says. Updated monthly from real calls.">
          {MESSAGING_KIT.map((m, i) => (
            <div
              key={m.key}
              className="rv flex items-start justify-between gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition hover:translate-x-1 hover:bg-glass-2"
              style={rv(i)}
            >
              <span className="flex flex-col gap-1">
                <span className="text-[12px] font-medium text-text-3">{m.label}</span>
                <span>{m.text}</span>
              </span>
              <button
                type="button"
                aria-label={`Copy ${m.label}`}
                className="btn-outline h-8 shrink-0 px-3 text-[12px]"
                onClick={async () => {
                  await navigator.clipboard?.writeText(m.text).catch(() => undefined);
                  toast(`${m.label} copied`, "good");
                }}
              >
                Copy
              </button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
            <span className="text-text-3">Top objections:</span>
            {OBJECTIONS.map((o) => (
              <span key={o} className="chip bg-glass-2 font-medium text-text-2">
                {o}
              </span>
            ))}
          </div>
        </Card>
      </div>

      <Modal open={!!channel} onClose={() => setChannel(null)} title={channel?.id ? `Edit · ${channel.name}` : "New channel"}>
        {channel ? (
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = channel.id
                ? await run(() => data.updateChannel(channel.id, { owner: channel.owner, due: channel.due, note: channel.note }), "Channel saved")
                : await run(() => data.addChannel({ name: channel.name, build: channel.build, owner: channel.owner, kpi: channel.kpi }), `${channel.name} added`);
              if (ok) {
                setChannel(null);
                load();
              }
            }}
          >
            {!channel.id ? (
              <>
                <Field label="Channel" wide>
                  <input className="input" required value={channel.name} onChange={(e) => setChannel({ ...channel, name: e.target.value })} placeholder="e.g. Partner referrals" />
                </Field>
                <Field label="What to build" wide>
                  <input className="input" value={channel.build} onChange={(e) => setChannel({ ...channel, build: e.target.value })} />
                </Field>
                <Field label="KPI" wide>
                  <input className="input" value={channel.kpi} onChange={(e) => setChannel({ ...channel, kpi: e.target.value })} placeholder="e.g. 3 qualified leads a month" />
                </Field>
              </>
            ) : null}
            <Field label="Owner">
              <input className="input" value={channel.owner} onChange={(e) => setChannel({ ...channel, owner: e.target.value })} />
            </Field>
            <Field label="Due">
              <input className="input" value={channel.due} onChange={(e) => setChannel({ ...channel, due: e.target.value })} placeholder="2026-11-15" />
            </Field>
            {channel.id ? (
              <Field label="Note" wide>
                <input className="input" value={channel.note} onChange={(e) => setChannel({ ...channel, note: e.target.value })} />
              </Field>
            ) : null}
            <button type="submit" className="btn-primary sm:col-span-2" disabled={!channel.name.trim()}>
              {channel.id ? "Save" : "Add channel"}
            </button>
          </form>
        ) : null}
      </Modal>

      <Modal open={!!test} onClose={() => setTest(null)} title={test?.id ? "Update test" : "New test"} width={620}>
        {test ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              await run(() => data.saveExperiment({ ...test, name: test.name ?? "" }), test.id ? "Test updated" : "Test added");
              setTest(null);
            }}
          >
            <label className="flex flex-col gap-2">
              <span className="field-label">Test</span>
              <input className="input" required value={test.name ?? ""} onChange={(e) => setTest({ ...test, name: e.target.value })} />
            </label>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="flex flex-col gap-2">
                <span className="field-label">Channel</span>
                <input className="input" value={test.channel ?? ""} onChange={(e) => setTest({ ...test, channel: e.target.value })} />
              </label>
              <label className="flex flex-col gap-2">
                <span className="field-label">Budget (€)</span>
                <input type="number" min={1} className="input" value={test.budgetEur ?? 0} onChange={(e) => setTest({ ...test, budgetEur: Number(e.target.value) || 0 })} />
              </label>
              <label className="flex flex-col gap-2">
                <span className="field-label">Spent so far (€)</span>
                <input type="number" min={0} className="input" value={test.spentEur ?? 0} onChange={(e) => setTest({ ...test, spentEur: Number(e.target.value) || 0 })} />
              </label>
            </div>
            <label className="flex flex-col gap-2">
              <span className="field-label">Stop rule</span>
              <input className="input" required placeholder="e.g. At least 2 qualified leads within the budget, or stop" value={test.stopRule ?? ""} onChange={(e) => setTest({ ...test, stopRule: e.target.value })} />
            </label>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="flex flex-col gap-2">
                <span className="field-label">Qualified leads needed</span>
                <input type="number" min={1} className="input" value={test.goal ?? 1} onChange={(e) => setTest({ ...test, goal: Number(e.target.value) || 1 })} />
              </label>
              <label className="flex flex-col gap-2">
                <span className="field-label">Qualified leads so far</span>
                <input type="number" min={0} className="input" value={test.qualifiedLeads ?? 0} onChange={(e) => setTest({ ...test, qualifiedLeads: Number(e.target.value) || 0 })} />
              </label>
              <label className="flex flex-col gap-2">
                <span className="field-label">Status</span>
                <select className="input" value={test.status ?? "planned"} onChange={(e) => setTest({ ...test, status: e.target.value as Experiment["status"] })}>
                  {(Object.keys(TEST_STATUS) as Experiment["status"][]).map((s) => (
                    <option key={s} value={s}>
                      {TEST_STATUS[s].label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-2">
              <span className="field-label">Note</span>
              <input className="input" value={test.note ?? ""} onChange={(e) => setTest({ ...test, note: e.target.value })} />
            </label>
            <button type="submit" className="btn-primary">
              Save test
            </button>
          </form>
        ) : null}
      </Modal>
    </div>
  );
};

export default Marketing;
