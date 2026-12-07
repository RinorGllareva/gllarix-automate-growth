import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Modal, useToast } from "@/components/ui/overlay";
import { Avatar, EmptyState, Icon, ICONS, Pill, SkeletonRows } from "@/components/ui/primitives";
import type { Hue } from "@/config/colors";
import { data, type InboundChannel, type InboundHome, type InboundStatus } from "@/data";
import { maybeCount, rv } from "@/lib/motion";

const CHANNEL: Record<InboundChannel, { label: string; hue: Hue }> = {
  website_form: { label: "Website form", hue: "cyan" },
  demo_line: { label: "Demo line", hue: "teal" },
  booking_link: { label: "Booking page", hue: "blue" },
  referral: { label: "Referral", hue: "mint" },
  google_profile: { label: "Google profile", hue: "orange" },
  chat: { label: "Chat", hue: "lavender" },
};
const STATUS: Record<InboundStatus, { label: string; hue: Hue }> = {
  new: { label: "New", hue: "amber" },
  contacted: { label: "Replied", hue: "cyan" },
  converted: { label: "Lead", hue: "mint" },
  not_fit: { label: "Not a fit", hue: "text-3" },
  spam: { label: "Spam", hue: "text-3" },
};
const FILTERS: { key: string; label: string; match: (s: InboundStatus) => boolean }[] = [
  { key: "open", label: "To answer", match: (s) => s === "new" },
  { key: "replied", label: "Replied", match: (s) => s === "contacted" },
  { key: "leads", label: "Became leads", match: (s) => s === "converted" },
  { key: "dismissed", label: "Dismissed", match: (s) => s === "not_fit" || s === "spam" },
  { key: "all", label: "All", match: () => true },
];

const ago = (iso: string, now: number) => {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  return m < 60 ? `${m} min` : m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
};
const mins = (m: number) => (m < 60 ? `${Math.round(m)} min` : m < 48 * 60 ? `${(m / 60).toFixed(1)} h` : `${Math.round(m / 1440)} d`);
/** How long a handled card takes to slide out before the list reloads. */
const LEAVE_MS = 380;

/** The mockup's .stat card; `tint` gives the highlighted (waiting) card its warm gradient. */
const Stat = ({ title, value, caption, valueClass = "text-text", tint }: { title: string; value: string; caption: string; valueClass?: string; tint?: Hue }) => (
  <div
    className="card hov flex flex-col p-[22px]"
    style={tint ? { background: `linear-gradient(160deg,color-mix(in srgb,var(--${tint}) 18%,transparent),color-mix(in srgb,var(--${tint}) 4%,transparent))`, borderColor: `color-mix(in srgb,var(--${tint}) 32%,transparent)` } : undefined}
  >
    <span className="text-[12.5px] text-text-3">{title}</span>
    <span className={`my-1.5 font-display text-[38px] font-medium leading-[1.05] tracking-[-0.03em] tabular-nums ${valueClass}`}>{maybeCount(value)}</span>
    <span className="text-[12.5px] text-text-3">{caption}</span>
  </div>
);

/** Sell › Inbound: one inbox for website forms, the demo line, referrals and booking-page bookings, with the speed-to-lead clock. */
const Inbound = () => {
  const me = useUser();
  const toast = useToast();
  const navigate = useNavigate();
  const [home, setHome] = useState<InboundHome | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState("open");
  const [now, setNow] = useState(Date.now());
  const [q, setQ] = useState("");
  const [channel, setChannel] = useState<InboundChannel | "">("");
  const [owner, setOwner] = useState("");
  const [replying, setReplying] = useState<{ id: string; who: string; note: string } | null>(null);
  const [sim, setSim] = useState<{ name: string; company: string; email: string; brand: "gllarix" | "arcadian"; channel: InboundChannel; message: string } | null>(null);
  /** Requests sliding out of the current tab after they were handled. */
  const [leaving, setLeaving] = useState<string[]>([]);
  usePageChrome({ context: "Sell · inbound" });

  const load = useCallback(() => data.inboundHome().then(setHome, (e: Error) => setError(e.message)), []);
  useEffect(() => {
    load();
    // The clock on unanswered requests keeps moving.
    const t = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, [load]);

  if (error) return <EmptyState title={error} />;
  if (!home) return <SkeletonRows rows={8} />;
  /** Slide a handled card out of the tab (not in "All", where it stays) before the list reloads. */
  const bye = async (id?: string) => {
    if (!id || filter === "all") return;
    setLeaving((l) => [...l, id]);
    await new Promise((r) => window.setTimeout(r, LEAVE_MS));
  };
  const run = async (fn: () => Promise<unknown>, ok?: string, leaveId?: string) => {
    try {
      await fn();
      if (ok) toast(ok, "good");
      await bye(leaveId);
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      if (leaveId) setLeaving((l) => l.filter((x) => x !== leaveId));
    }
  };
  const f = FILTERS.find((x) => x.key === filter)!;
  const needle = q.trim().toLowerCase();
  const matches = (r: InboundHome["requests"][number]) =>
    (!needle || `${r.name} ${r.company} ${r.email ?? ""} ${r.phone ?? ""} ${r.message}`.toLowerCase().includes(needle)) &&
    (!channel || r.channel === channel) &&
    (!owner || (owner === "none" ? !r.assignedTo : r.assignedTo === owner));
  const rows = home.requests.filter((r) => f.match(r.status) && matches(r));
  const dismiss = async (r: InboundHome["requests"][number], reason: "not_fit" | "spam") => {
    try {
      await data.dismissInbound(r.id, reason);
      await bye(r.id);
      await load();
      setLeaving((l) => l.filter((x) => x !== r.id));
      toast(reason === "spam" ? "Marked as spam" : "Marked not a fit", "info", {
        label: "Undo",
        run: async () => {
          await data.undoDismissInbound(r.id).catch((e: Error) => toast(e.message, "error"));
          await load();
        },
      });
    } catch (e) {
      setLeaving((l) => l.filter((x) => x !== r.id));
      toast((e as Error).message, "error");
    }
  };
  const { kpis, targetMinutes } = home;

  return (
    <div className="flex flex-col gap-[18px]">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-3.5">
        <div className="flex flex-[1_1_480px] flex-col gap-2">
          <h1 className="page-title m-0">Inbound</h1>
          <p className="m-0 max-w-[660px] text-[14px] text-text-3">
            Website forms, the demo line, referrals and booking-page bookings in one inbox. Answer within {targetMinutes} minutes in business hours (proposed target): the faster the reply, the more of them book.
          </p>
        </div>
        {me.role === "admin" ? (
          <button type="button" className="btn-outline" onClick={() => setSim({ name: "", company: "", email: "", brand: "gllarix", channel: "website_form", message: "" })} title="Until the website forms post to Atlas">
            <Icon d={ICONS.plus} size={15} /> Test request
          </button>
        ) : null}
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5">
        <Stat title="Waiting for a reply" value={String(kpis.open)} caption={kpis.open ? "Oldest first below" : "Nothing waiting"} valueClass={kpis.open ? "text-peach-2" : "text-mint"} tint={kpis.open ? "peach" : undefined} />
        <Stat title={`Answered within ${targetMinutes} min`} value={kpis.withinTarget === null ? "—" : `${Math.round(kpis.withinTarget * 100)}%`} caption="Last 30 days" valueClass={kpis.withinTarget !== null && kpis.withinTarget >= 0.8 ? "text-lime" : "text-text"} />
        <Stat title="Median first reply" value={kpis.medianResponseMin === null ? "—" : mins(kpis.medianResponseMin)} caption="Last 30 days" />
        <Stat title="Became leads" value={String(kpis.converted30d)} caption={`Of ${kpis.received30d} received in 30 days`} valueClass="text-blue" />
      </div>

      <div className="flex flex-wrap items-center gap-2.5">
        <div className="seg mr-auto" role="tablist" aria-label="Requests">
          {FILTERS.map((x) => {
            const n = home.requests.filter((r) => x.match(r.status) && matches(r)).length;
            return (
              <button key={x.key} type="button" role="tab" aria-selected={filter === x.key} onClick={() => setFilter(x.key)}>
                {x.label} <span className="tabular-nums opacity-65">{n}</span>
              </button>
            );
          })}
        </div>
        <label className="relative flex w-full items-center sm:w-[260px]">
          <Icon d={ICONS.search} size={15} className="pointer-events-none absolute left-3.5 text-text-3" />
          <input type="search" className="input h-10 rounded-full pl-10" placeholder="Name, company, message" aria-label="Search requests" value={q} onChange={(e) => setQ(e.target.value)} />
        </label>
        <select className="input h-9 w-auto rounded-full pr-8 text-[12.5px] font-medium" aria-label="Channel" value={channel} onChange={(e) => setChannel(e.target.value as InboundChannel | "")}>
          <option value="">Every channel</option>
          {(Object.keys(CHANNEL) as InboundChannel[]).map((c) => (
            <option key={c} value={c}>
              {CHANNEL[c].label}
            </option>
          ))}
        </select>
        <select className="input h-9 w-auto rounded-full pr-8 text-[12.5px] font-medium" aria-label="Owner" value={owner} onChange={(e) => setOwner(e.target.value)}>
          <option value="">Every owner</option>
          <option value="none">Nobody yet</option>
          {home.people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      <section aria-label="Inbound requests" className="flex flex-col gap-3">
        {rows.length ? (
          [...rows]
            .sort((a, b) => (filter === "open" ? a.receivedAt.localeCompare(b.receivedAt) : b.receivedAt.localeCompare(a.receivedAt)))
            .map((r, i) => {
              const waiting = r.status === "new";
              const waitedMin = (now - new Date(r.receivedAt).getTime()) / 60_000;
              const late = waiting && waitedMin > targetMinutes;
              const warn = waiting && !late && waitedMin > (targetMinutes * 2) / 3;
              const replyMin = r.firstResponseAt ? (new Date(r.firstResponseAt).getTime() - new Date(r.receivedAt).getTime()) / 60_000 : null;
              const gone = leaving.includes(r.id);
              return (
                <div key={r.id} className={`rv transition-[max-height,margin] duration-[450ms] ${gone ? "-mt-3 max-h-0 overflow-hidden" : "max-h-[1600px]"}`} style={rv(i)}>
                  <article
                    aria-hidden={gone || undefined}
                    className={`flex flex-wrap items-center gap-x-6 gap-y-[18px] rounded-[24px] border bg-glass px-6 py-[22px] transition-[transform,opacity,border-color] duration-[350ms] ${gone ? "translate-x-10 opacity-0" : ""} ${
                      late ? "border-peach/35 hover:border-peach/60" : "border-line-strong hover:border-line-button"
                    }`}
                  >
                    <div className="flex flex-[0_0_120px] flex-col gap-2">
                      <b className={`text-[14px] font-semibold tabular-nums ${late ? "text-peach-2" : warn ? "text-gold" : waiting ? "text-lime" : "text-text-2"}`}>{waiting ? `${ago(r.receivedAt, now)} waiting` : ago(r.receivedAt, now) + " ago"}</b>
                      <Pill hue={STATUS[r.status].hue} dot className="self-start">
                        {STATUS[r.status].label}
                      </Pill>
                      {waiting ? (
                        <div className="track h-[5px] w-[110px]" title={`Answer within ${targetMinutes} min`}>
                          <div className={`fill ${late ? "bg-peach" : warn ? "bg-gold" : "bg-lime"}`} style={{ width: `${Math.min(100, Math.max(2, (waitedMin / targetMinutes) * 100))}%` }} />
                        </div>
                      ) : null}
                      {replyMin !== null ? <span className={`text-[12px] ${replyMin <= targetMinutes ? "text-lime" : "text-text-3"}`}>Replied in {mins(replyMin)}</span> : null}
                    </div>
                    <div className="flex min-w-0 flex-[1_1_360px] flex-col gap-2">
                      <span className="flex flex-wrap items-center gap-2">
                        <b className="text-[16px] font-semibold">{r.company || r.name}</b>
                        <span className="chip bg-glass-2 font-medium text-text-2">{CHANNEL[r.channel].label}</span>
                        <Pill hue={r.brand === "gllarix" ? "cyan" : "amber"}>{r.brand === "gllarix" ? "Gllarix" : "Arcadian"}</Pill>
                        {r.country ? <span className="text-[12px] text-text-3">{r.country}</span> : null}
                      </span>
                      <span className="text-[13px] text-text-3">
                        {r.name}
                        {r.email ? ` · ${r.email}` : ""}
                        {r.phone ? ` · ${r.phone}` : ""}
                        {r.referredBy ? ` · referred by ${r.referredBy}` : ""}
                      </span>
                      <p className="m-0 whitespace-pre-wrap font-display text-[17px] leading-[1.45] tracking-[-0.01em]">“{r.message}”</p>
                      {r.replyNote ? <span className="text-[12px] text-text-2">Reply: {r.replyNote}</span> : null}
                    </div>
                    <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                      {me.role === "admin" && r.status !== "converted" ? (
                        <select className="input h-9 w-auto rounded-full pr-8 text-[12.5px] font-medium" aria-label={`Owner of ${r.company || r.name}`} value={r.assignedTo ?? ""} onChange={(e) => run(() => data.assignInbound(r.id, e.target.value || null), "Reassigned")}>
                          <option value="">Nobody</option>
                          {home.people.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name.split(" ")[0]}
                            </option>
                          ))}
                        </select>
                      ) : r.assigneeName ? (
                        <span className="flex items-center gap-1.5 text-[12.5px] text-text-2">
                          <Avatar id={r.assignedTo} name={r.assigneeName} size={22} />
                          {r.assigneeName.split(" ")[0]}
                        </span>
                      ) : home.canAct && waiting ? (
                        <button type="button" className="btn-outline btn-sm" onClick={() => run(() => data.claimInbound(r.id), "It's yours")}>
                          Take it
                        </button>
                      ) : null}
                      {r.leadId ? (
                        <Link to={`/leads/${r.leadId}`} className="btn-outline btn-sm">
                          Open lead
                        </Link>
                      ) : null}
                      {home.canAct && (r.status === "new" || r.status === "contacted") ? (
                        <>
                          {r.status === "new" ? (
                            <button type="button" className="btn-outline btn-sm" onClick={() => setReplying({ id: r.id, who: r.company || r.name, note: "" })}>
                              Mark replied
                            </button>
                          ) : null}
                          <button
                            type="button"
                            className="btn-primary btn-sm"
                            onClick={() =>
                              run(async () => {
                                const id = await data.convertInbound(r.id);
                                toast("Lead created", "good");
                                navigate(`/leads/${id}`);
                              })
                            }
                          >
                            Make it a lead
                          </button>
                          <button type="button" className="btn-ghost h-9 px-1.5 text-[12.5px] text-text-3 hover:text-text" onClick={() => dismiss(r, "not_fit")}>
                            Not a fit
                          </button>
                          <button type="button" className="btn-ghost h-9 px-1.5 text-[12.5px] text-text-3 hover:text-coral" onClick={() => dismiss(r, "spam")}>
                            Spam
                          </button>
                        </>
                      ) : null}
                      {home.canAct && (r.status === "not_fit" || r.status === "spam") ? (
                        <button type="button" className="btn-ghost h-9 px-1.5 text-[12.5px]" onClick={() => run(() => data.undoDismissInbound(r.id), "Back in the inbox", r.id)}>
                          Undo dismiss
                        </button>
                      ) : null}
                    </div>
                  </article>
                </div>
              );
            })
        ) : (
          <div className="card fade-up px-6 py-10 text-center text-[13px] text-text-3">{needle || channel || owner ? "No request matches these filters." : filter === "open" ? "Nothing waiting. New website forms, demo-line calls and referrals land here." : "Nothing here."}</div>
        )}
      </section>

      <Modal open={!!replying} onClose={() => setReplying(null)} title={replying ? `Replied to ${replying.who}` : ""}>
        {replying ? (
          <form
            className="flex flex-col gap-4 text-[13px]"
            onSubmit={async (e) => {
              e.preventDefault();
              const x = replying;
              setReplying(null);
              await run(() => data.respondInbound(x.id, x.note), "Reply logged: the clock stopped", x.id);
            }}
          >
            <span className="text-text-2">Log the first reply (call, email or WhatsApp). The speed-to-lead clock stops now.</span>
            <label className="flex flex-col gap-2">
              <span className="field-label">What you said or promised (optional)</span>
              <textarea autoFocus className="input min-h-[80px] py-2" value={replying.note} onChange={(e) => setReplying({ ...replying, note: e.target.value })} placeholder="e.g. Called, left a voicemail, sent the demo line number" />
            </label>
            <button type="submit" className="btn-primary">
              Log reply
            </button>
          </form>
        ) : null}
      </Modal>

      <Modal open={!!sim} onClose={() => setSim(null)} title="Test inbound request">
        {sim ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              await run(() => data.receiveInbound({ ...sim, email: sim.email || null, phone: null, country: sim.brand === "gllarix" ? "US" : null }), "Request received: the team is notified");
              setSim(null);
              setFilter("open");
            }}
          >
            <p className="m-0 text-[13px] text-text-2">Until the website forms and the demo line post to Atlas, use this to try the inbox. Use a test email (e.g. name@example.com).</p>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2">
                <span className="field-label">Name</span>
                <input className="input" required value={sim.name} onChange={(e) => setSim({ ...sim, name: e.target.value })} />
              </label>
              <label className="flex flex-col gap-2">
                <span className="field-label">Company</span>
                <input className="input" value={sim.company} onChange={(e) => setSim({ ...sim, company: e.target.value })} />
              </label>
              <label className="flex flex-col gap-2">
                <span className="field-label">Email</span>
                <input className="input" type="email" required value={sim.email} onChange={(e) => setSim({ ...sim, email: e.target.value })} />
              </label>
              <label className="flex flex-col gap-2">
                <span className="field-label">Came through</span>
                <select className="input" value={sim.channel} onChange={(e) => setSim({ ...sim, channel: e.target.value as InboundChannel })}>
                  {(Object.keys(CHANNEL) as InboundChannel[])
                    .filter((c) => c !== "booking_link")
                    .map((c) => (
                      <option key={c} value={c}>
                        {CHANNEL[c].label}
                      </option>
                    ))}
                </select>
              </label>
            </div>
            <div role="radiogroup" aria-label="Brand" className="seg self-start">
              {(["gllarix", "arcadian"] as const).map((b) => (
                <button key={b} type="button" role="radio" aria-checked={sim.brand === b} onClick={() => setSim({ ...sim, brand: b })} className={sim.brand === b ? "on" : ""}>
                  {b === "gllarix" ? "Gllarix" : "Arcadian"}
                </button>
              ))}
            </div>
            <label className="flex flex-col gap-2">
              <span className="field-label">Message</span>
              <textarea className="input min-h-[80px] py-2" value={sim.message} onChange={(e) => setSim({ ...sim, message: e.target.value })} />
            </label>
            <button type="submit" className="btn-primary">
              Send test request
            </button>
          </form>
        ) : null}
      </Modal>
    </div>
  );
};

export default Inbound;
