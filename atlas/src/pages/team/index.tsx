import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, Navigate, Route, Routes, useNavigate, useParams } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { useToast } from "@/components/ui/overlay";
import { Avatar, EmptyState, Icon, SkeletonRows } from "@/components/ui/primitives";
import { maybeCount, Ring, rv } from "@/lib/motion";
import { CALL_RUBRIC } from "@/config/callRubric";
import { data, type AgendaPoint, type CallReviewView, type Scorecard, type TeamOverview } from "@/data";
import { timestamp } from "@/services/coach";
import { shiftWeek } from "@/services/time";
import { hash01 } from "@/services/usagePortal";

const TONE = { met: "var(--mint)", watch: "var(--amber)", neutral: "var(--text)" } as const;
const scoreColor = (v: number | null) => (v === null ? "var(--text-3)" : v >= 80 ? "var(--mint)" : v >= 70 ? "var(--cyan)" : "var(--amber)");
const money = (minor: number | null, c: "USD" | "EUR") => (minor === null ? "—" : `${c === "USD" ? "$" : "€"}${(minor / 100).toLocaleString("en-US", { minimumFractionDigits: 0 })}`);

/** The legal go/no-go switch (A17): AI scoring stays off until counsel confirms the obligations. */
const LegalFlag = ({ aiOn, onChange }: { aiOn: boolean; onChange: () => void }) => {
  const user = useUser();
  const toast = useToast();
  if (aiOn && user.role !== "admin") return null;
  return (
    <section aria-label="AI scoring" className={`flex flex-wrap items-center gap-3 rounded-[18px] border px-[18px] py-3.5 text-[13px] ${aiOn ? "border-line bg-glass" : "border-gold/30 bg-gold/10"}`}>
      <span className={`flex-[1_1_320px] ${aiOn ? "text-text-3" : "text-gold"}`}>
        {aiOn
          ? "AI call scoring is on (legal check recorded). Scores are advice; a founder checks a weekly sample."
          : "AI scoring is off until the legal check is done: AI used to evaluate workers is high-risk under the EU AI Act. Only results and discipline show."}
      </span>
      {user.role === "admin" ? (
        <button
          type="button"
          className="btn-outline btn-sm"
          onClick={async () => {
            if (!aiOn && !window.confirm("Turn on AI call scoring? Only after counsel has confirmed the obligations (notice, logs, human oversight, accuracy checks). In demo mode this uses the fake coach.")) return;
            await data.setAiScoring(!aiOn);
            toast(aiOn ? "AI scoring off" : "AI scoring on · scoring this week's calls", "good");
            onChange();
          }}
        >
          {aiOn ? "Turn off" : "Legal check done · turn on"}
        </button>
      ) : null}
    </section>
  );
};

/** /team (screen 21): each person against their targets. No single score, no ranking. */
const TeamPage = () => {
  const user = useUser();
  const toast = useToast();
  const [o, setO] = useState<TeamOverview | { redirectTo: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [week, setWeek] = useState<string | undefined>(undefined);
  const load = useCallback(async () => {
    try {
      await data.runCoachingJobs();
      setO(await data.teamOverview(week));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [week]);
  useEffect(() => {
    load();
  }, [load]);
  const view = o && "week" in o ? o : null;
  usePageChrome({ context: view ? `${view.weekLabel} · visible to each person` : "Team performance", action: user.role === "admin" ? { label: "Prepare 1:1s", to: "/team?prepare=1" } : undefined });
  useEffect(() => {
    if (!view || user.role !== "admin" || !new URLSearchParams(location.search).has("prepare")) return;
    data.prepareOneOnOnes().then((n) => toast(`${n} weekly 1:1 agendas drafted`, "good"), (e: Error) => toast(e.message, "error"));
    history.replaceState(null, "", "/team");
  }, [view, user.role, toast]);

  if (error) return <EmptyState title={error} />;
  if (!o) return <SkeletonRows rows={6} />;
  if ("redirectTo" in o) return <Navigate to={`/team/${o.redirectTo}`} replace />;

  return (
    <div className="flex flex-col gap-[18px]">
      <section className="flex flex-wrap items-center gap-x-6 gap-y-3.5">
        <div className="flex-[1_1_320px]">
          <span className="text-[13px] text-text-3">Results, quality and reliability against your targets</span>
          <h1 className="page-title m-0 mt-1.5">Team performance</h1>
        </div>
        <div role="group" aria-label="Week" className="seg items-center">
          <button type="button" aria-label="Previous week" onClick={() => setWeek(shiftWeek(o.week, -1))}>
            ←
          </button>
          <span className="min-w-[120px] px-2 text-center text-[13px] text-text">{o.weekLabel}</span>
          <button type="button" aria-label="Next week" onClick={() => setWeek(shiftWeek(o.week, 1))}>
            →
          </button>
          {week ? (
            <button type="button" onClick={() => setWeek(undefined)}>
              This week
            </button>
          ) : null}
        </div>
        <span className="chip bg-glass-2 font-medium text-text-3">No single "employee score" · AI suggests, people decide</span>
      </section>
      <LegalFlag aiOn={o.aiOn} onChange={load} />

      {o.totals.length ? (
        <section aria-label="Team totals" className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5">
          {o.totals.map((t) => (
            <div key={t.key} className="card hov flex flex-col p-[22px]">
              <span className="text-[12.5px] text-text-3">{t.label}</span>
              <span className="my-1.5 font-display text-[38px] font-medium leading-[1.05] tracking-[-0.03em] tabular-nums">{maybeCount(t.value)}</span>
              <span className="text-[12.5px] text-text-3">{t.target}</span>
            </div>
          ))}
        </section>
      ) : null}

      {o.cards.length ? (
        <section aria-label="People" className="grid grid-cols-[repeat(auto-fit,minmax(300px,1fr))] gap-3.5">
          {o.cards.map((c, ci) => {
            const body = (
              <>
                <span className="flex items-center gap-3">
                  <span className="num text-[12px] text-dim">{c.n}</span>
                  <Avatar id={c.href?.split("/").pop() ?? c.name} name={c.name} size={40} />
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-[15px] font-medium">{c.name}</span>
                    <span className="truncate text-[12px] text-text-3">{c.role}</span>
                  </span>
                </span>
                <div className="grid grid-cols-2 gap-2.5">
                  {c.stats.map((s) => (
                    <div key={s.key} className="mini flex flex-col">
                      <span className="text-[11px] uppercase tracking-[0.04em] text-text-3">{s.label}</span>
                      <span className="num my-1 font-display text-[26px] font-medium leading-tight tracking-[-0.02em]" style={{ color: TONE[s.status] }}>
                        {maybeCount(s.value)}
                      </span>
                      <span className="text-[11.5px] text-text-3">{s.target}</span>
                    </div>
                  ))}
                </div>
                {c.focus ? (
                  <div className="flex flex-col gap-0.5 rounded-[14px] bg-glass-2 px-3.5 py-3 text-[12.5px]">
                    <span className="font-medium text-text">AI coaching focus</span>
                    <span className="text-text-2">{c.focus}</span>
                  </div>
                ) : null}
              </>
            );
            return c.href ? (
              <Link key={c.name} to={c.href} className="card hov rv flex flex-col gap-4 p-[22px]" style={rv(ci)}>
                {body}
              </Link>
            ) : (
              <div key={c.name} className="card hov rv flex flex-col gap-4 p-[22px]" style={rv(ci)}>
                {body}
              </div>
            );
          })}
        </section>
      ) : null}

      {o.humanChecks.length ? (
        <section aria-label="Human checks" className="card flex flex-col gap-2 p-[22px]">
          <h2 className="m-0 pb-1 text-[16px]">Your human checks this week · {o.humanChecks.length}</h2>
          {o.humanChecks.map((h, i) => (
            <Link key={h.reviewId} to={`/team/calls/${h.reviewId}`} className="rv flex items-center justify-between gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition-[background-color,transform] duration-200 hover:translate-x-1 hover:bg-glass-2" style={rv(i)}>
              <span>
                {h.repName.split(" ")[0]} · {h.companyName}
              </span>
              {h.reason === "dispute" ? <span className="chip bg-gold/15 text-gold">disputed</span> : <span className="num text-text-3">{new Date(h.at).toISOString().slice(0, 10)}</span>}
            </Link>
          ))}
        </section>
      ) : null}

      {o.insights ? (
        <section aria-label="What's working" className="card flex flex-col gap-2 p-[22px]">
          <h2 className="m-0 pb-1 text-[16px]">What's working · from {o.scoredCalls} scored calls</h2>
          {o.insights.map((i, n) => (
            <div key={i.key} className="rv grid grid-cols-[minmax(0,1fr)_110px_minmax(0,0.8fr)] items-center gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px]" style={rv(n)}>
              <span>{i.pattern}</span>
              <span className="num font-semibold text-lime">{i.effect}</span>
              <span className="text-text-2">
                {i.metric} <span className="text-text-3">· {i.calls} calls</span>
              </span>
            </div>
          ))}
          {!o.insights.length ? <span className="rounded-[14px] border border-dashed border-line-strong p-4 text-[13px] text-text-3">Patterns show once at least 30 calls are behind them.</span> : null}
        </section>
      ) : null}

      {o.rubricFlags.length && user.role === "admin" ? (
        <section aria-label="Rubric review" className="flex flex-col gap-1.5 rounded-[18px] border border-gold/30 bg-gold/10 px-[18px] py-3.5 text-[13px]">
          <span className="font-medium text-gold">Rubric review · human and AI disagree by more than 15 points</span>
          {o.rubricFlags.slice(-5).map((f) => (
            <Link key={f.reviewId} to={`/team/calls/${f.reviewId}`} className="text-text-2 transition-colors hover:text-text">
              Gap {f.gap} points · {f.at.slice(0, 10)}
            </Link>
          ))}
        </section>
      ) : null}

      <section aria-label="How this is measured" className="card flex flex-col gap-2.5 p-[22px]">
        <h2 className="m-0 text-[16px]">How this is measured</h2>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(320px,1fr))] gap-x-6 gap-y-2">
          {o.guardrails.map((g, i) => (
            <span key={g} className="fade-up flex gap-2.5 text-[13px] text-text-2" style={{ animationDelay: `${0.4 + i * 0.05}s` }}>
              <Icon d="M5 12.5l4.5 4.5L19 7.5" size={16} className="mt-px shrink-0 text-lime" />
              <span>{g}</span>
            </span>
          ))}
        </div>
      </section>
    </div>
  );
};

const AgendaEditor = ({ points, onSave, onCancel }: { points: AgendaPoint[]; onSave: (p: AgendaPoint[]) => void; onCancel: () => void }) => {
  const [p, setP] = useState(points);
  return (
    <div className="flex flex-col gap-2">
      {p.map((x, i) => (
        <textarea key={x.kind} className="input min-h-[56px] text-[13px]" value={x.text} onChange={(e) => setP(p.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)))} aria-label={x.kind} />
      ))}
      <div className="flex gap-2">
        <button type="button" className="btn-outline btn-sm" onClick={() => onSave(p)}>
          Save agenda
        </button>
        <button type="button" className="btn-ghost btn-sm" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
};

/** /team/:userId (screen 22): the person sees exactly this page too. */
const ScorecardPage = () => {
  const { userId = "" } = useParams();
  const user = useUser();
  const toast = useToast();
  const [sc, setSc] = useState<Scorecard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [editingComment, setEditingComment] = useState<{ id: string; body: string } | null>(null);
  const [editAgenda, setEditAgenda] = useState(false);
  const load = useCallback(() => data.scorecard(userId).then(setSc, (e: Error) => setError(e.message)), [userId]);
  useEffect(() => {
    load();
  }, [load]);
  usePageChrome({ context: sc ? `The ${sc.role.toLowerCase()} sees this page too` : "Scorecard", action: user.role === "admin" ? { label: "Back to team", to: "/team" } : undefined });
  if (error) return <EmptyState title={error} />;
  if (!sc) return <SkeletonRows rows={8} />;
  const cur = sc.weeks.length - 1;

  return (
    <div className="flex flex-col gap-[18px]">
      <section className="flex flex-wrap items-end gap-x-6 gap-y-3.5">
        <div className="flex-[1_1_480px]">
          <h1 className="page-title m-0">{sc.name} · scorecard</h1>
          <p className="m-0 mt-2 max-w-[660px] text-[14px] text-text-3">{sc.tenure}</p>
        </div>
      </section>
      <LegalFlag aiOn={sc.aiOn} onChange={load} />
      <div className="flex flex-wrap items-start gap-[18px]">
        <div className="flex min-w-0 flex-[1.8_1_520px] flex-col gap-[18px]">
          <section aria-label="Weekly KPIs" className="card flex min-w-0 flex-col px-3.5 pb-2.5 pt-[18px]">
            <h2 className="m-0 px-1.5 pb-2 text-[16px]">Weekly KPIs</h2>
            <div className="overflow-x-auto">
              <table className="glass-table w-full min-w-[560px] border-collapse text-[13px]">
                <thead>
                  <tr>
                    <th>KPI</th>
                    {sc.weeks.map((w) => (
                      <th key={w.key} className="!text-right">
                        {w.label}
                      </th>
                    ))}
                    <th className="!text-right">Target</th>
                    <th className="!text-right">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {sc.kpis.map((k, n) => (
                    <tr key={k.label} className="fade-up" style={{ animationDelay: `${0.25 + n * 0.035}s` }}>
                      <td className="max-w-[260px] truncate font-medium">{k.label}</td>
                      {k.values.map((v, i) => (
                        <td key={i} className={`num whitespace-nowrap text-right ${i === cur ? "font-semibold text-text" : "text-text-3"}`}>
                          {v ?? "—"}
                        </td>
                      ))}
                      <td className="num whitespace-nowrap text-right text-text-2">{k.target}</td>
                      <td className="whitespace-nowrap text-right">
                        {k.status === "on_track" ? <span className="chip bg-lime/15 text-lime">On track</span> : k.status ? <span className="chip bg-gold/15 text-gold">Watch</span> : <span className="text-text-3">—</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {sc.quality ? (
            <section aria-label="Call quality" className="card flex flex-col gap-3 p-[22px]">
              <h2 className="m-0 text-[16px]">
                Call quality · {sc.quality.scored} calls scored · {sc.quality.humanChecked} human-checked
              </h2>
              <span className="flex items-center gap-4">
                <Ring pct={(sc.quality.overall ?? 0) / 100} size={72} color={scoreColor(sc.quality.overall)} label={`Call quality ${sc.quality.overall ?? "not scored"} of 100`}>
                  <text x="50" y="57" textAnchor="middle" fill="var(--text)" fontSize="24" style={{ fontFamily: "var(--display)" }}>
                    {sc.quality.overall ?? "—"}
                  </text>
                </Ring>
                <span className="text-[13px] text-text-3">/ 100 · discovery counts double</span>
              </span>
              {sc.quality.items.map((i, n) => (
                <div key={i.key} className="flex flex-col">
                  <span className="flex justify-between text-[13px] text-text-2">
                    <span>{i.label}</span>
                    <b className="num font-semibold text-text">{i.value ?? "—"}</b>
                  </span>
                  <span className="track mt-1.5 block !h-1.5">
                    <span className="fill block" style={{ width: `${i.value ?? 0}%`, background: scoreColor(i.value), animationDelay: `${0.2 + n * 0.07}s` }} />
                  </span>
                </div>
              ))}
              <span className="flex justify-between border-t border-line pt-3 text-[13px] text-text-2">
                <span>Compliance: AI and recording notice, honest claims</span>
                <span className="num font-semibold" style={{ color: sc.quality.compliancePassRate === 1 ? "var(--mint)" : "var(--amber)" }}>
                  {sc.quality.compliancePassRate === null ? "—" : `${Math.round(sc.quality.compliancePassRate * 100)}% pass`}
                </span>
              </span>
            </section>
          ) : null}

          {sc.reviews.length ? (
            <section aria-label="Scored calls" className="card flex flex-col gap-1.5 p-[22px]">
              <h2 className="m-0 pb-1.5 text-[16px]">Calls · this week and last</h2>
              {sc.reviews.slice(0, 30).map((r, i) => (
                <Link key={r.id} to={`/team/calls/${r.id}`} className={`rv flex items-center justify-between gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition-[background-color,transform] duration-200 ${r.status === "scored" ? "hover:translate-x-1 hover:bg-glass-2" : "pointer-events-none text-text-3"}`} style={rv(Math.min(i, 12))}>
                  <span className="truncate">
                    {r.companyName} <span className="text-text-3">· {r.at.slice(5, 10)} · {timestamp(r.durationS)}</span>
                  </span>
                  <span className="flex shrink-0 gap-3">
                    {r.disputed ? <span className="chip bg-gold/15 text-gold">disputed</span> : null}
                    {!r.compliancePass ? <span className="chip bg-coral/15 text-coral">compliance</span> : null}
                    <span className="num font-semibold" style={{ color: scoreColor(r.total) }}>
                      {r.status === "scored" ? r.total : "not scored"}
                    </span>
                  </span>
                </Link>
              ))}
            </section>
          ) : null}
        </div>

        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-[18px]">
          {sc.aiOn ? (
            <section aria-label="1:1 agenda" className="card flex flex-col gap-2.5 p-[22px] text-[13px]" style={{ background: "linear-gradient(160deg, color-mix(in srgb, var(--lime) 12%, transparent), color-mix(in srgb, var(--lime) 3%, transparent))", borderColor: "color-mix(in srgb, var(--lime) 28%, transparent)" }}>
              <span className="flex items-center justify-between">
                <h2 className="m-0 text-[15px]">1:1 agenda · {sc.agenda?.editedBy ? "edited" : "AI draft"}</h2>
                {sc.canEditAgenda && sc.agenda && !editAgenda ? (
                  <button type="button" className="btn-ghost btn-sm text-lime" onClick={() => setEditAgenda(true)}>
                    Edit
                  </button>
                ) : null}
              </span>
              {!sc.agenda ? (
                <span className="text-text-3">No agenda yet. Admins prepare 1:1s from Team performance.</span>
              ) : editAgenda ? (
                <AgendaEditor
                  points={sc.agenda.points}
                  onCancel={() => setEditAgenda(false)}
                  onSave={async (p) => {
                    await data.updateAgenda(sc.userId, sc.agenda!.week, p);
                    setEditAgenda(false);
                    load();
                  }}
                />
              ) : (
                <>
                  {sc.agenda.points.map((p, i) => (
                    <span key={p.kind} className="rv flex gap-2.5" style={rv(i)}>
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-lime/20 text-[11.5px] font-bold text-lime">{i + 1}</span>
                      <span className="text-text-2">{p.text}</span>
                    </span>
                  ))}
                  {sc.agenda.points.find((p) => p.kind === "focus")?.reviewIds.length ? (
                    <span className="flex flex-wrap gap-3 text-[12px]">
                      {sc.agenda.points
                        .find((p) => p.kind === "focus")!
                        .reviewIds.map((id, i) => (
                          <Link key={id} to={`/team/calls/${id}`} className="text-lime hover:underline">
                            Listen to example call {i + 1} ↗
                          </Link>
                        ))}
                    </span>
                  ) : null}
                  <span className="text-[11px] text-text-3">Week {Number(sc.agenda.week.slice(6))} · AI suggests, people decide.</span>
                </>
              )}
            </section>
          ) : null}

          <section aria-label="Earnings" className="card flex flex-col gap-2 p-[22px] text-[13px]">
            <h2 className="m-0 pb-1 text-[15px]">Earnings · {sc.earnings.month} · fixed rules</h2>
            {sc.earnings.lines.map((l) => (
              <div key={l.label} className="flex justify-between gap-3">
                <span className="text-text-2">{l.label}</span>
                <b className="num font-semibold">{money(l.amountMinor, l.currency)}</b>
              </div>
            ))}
            <div className="flex items-baseline justify-between border-t border-line pt-2.5">
              <span>Total from commissions</span>
              <b className="num font-display text-[22px] font-medium text-gold">{maybeCount(money(sc.earnings.totalMinor, sc.earnings.currency))}</b>
            </div>
            <span className="text-[11px] text-text-3">Read from the commission rows only. AI scores never affect pay.</span>
          </section>

          <section aria-label="Comments" className="card flex flex-col gap-2.5 p-[22px] text-[13px]">
            <h2 className="m-0 text-[15px]">Comments</h2>
            {sc.comments.map((c) => (
              <div key={c.id} className="mini fade-up flex flex-col gap-1 !px-3.5 !py-3">
                <span className="text-[11px] text-text-3">
                  {c.authorName} · {c.at.slice(0, 16).replace("T", " ")}
                  {c.kind === "dispute" ? <span className="text-amber"> · disputes a call score</span> : null}
                  {c.kind === "comment" && (c.authorId === user.id || user.role === "admin") ? (
                    <span className="ml-2 inline-flex gap-2">
                      {c.authorId === user.id ? (
                        <button type="button" className="hover:text-text" onClick={() => setEditingComment({ id: c.id, body: c.body })}>
                          Edit
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="hover:text-coral"
                        onClick={async () => {
                          if (!window.confirm("Delete this comment?")) return;
                          try {
                            await data.deleteScorecardComment(c.id);
                            load();
                          } catch (err) {
                            toast((err as Error).message, "error");
                          }
                        }}
                      >
                        Delete
                      </button>
                    </span>
                  ) : null}
                </span>
                {editingComment?.id === c.id ? (
                  <form
                    className="flex flex-col gap-1.5"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await data.editScorecardComment(c.id, editingComment.body);
                        setEditingComment(null);
                        load();
                      } catch (err) {
                        toast((err as Error).message, "error");
                      }
                    }}
                  >
                    <textarea autoFocus aria-label="Edit comment" className="input h-14 resize-none" value={editingComment.body} onChange={(e) => setEditingComment({ ...editingComment, body: e.target.value })} />
                    <span className="flex gap-2">
                      <button type="submit" className="btn-outline btn-sm" disabled={!editingComment.body.trim()}>
                        Save
                      </button>
                      <button type="button" className="btn-ghost btn-sm" onClick={() => setEditingComment(null)}>
                        Cancel
                      </button>
                    </span>
                  </form>
                ) : (
                  <span>{c.body}</span>
                )}
              </div>
            ))}
            <form
              className="flex flex-col gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await data.addScorecardComment(sc.userId, comment);
                  setComment("");
                  load();
                } catch (err) {
                  toast((err as Error).message, "error");
                }
              }}
            >
              <textarea className="input h-14 resize-none" placeholder="Comment on this scorecard" value={comment} onChange={(e) => setComment(e.target.value)} />
              <button type="submit" className="btn-light btn-sm self-start" disabled={!comment.trim()}>
                Comment
              </button>
            </form>
          </section>
        </aside>
      </div>
    </div>
  );
};

/** /team/calls/:id (screen 23). The player is simulated in demo mode (no audio); recordings are signed, expiring URLs. */
const CallReviewPage = () => {
  const { id = "" } = useParams();
  const user = useUser();
  const toast = useToast();
  const navigate = useNavigate();
  const [v, setV] = useState<CallReviewView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pos, setPos] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [human, setHuman] = useState("");
  const [dispute, setDispute] = useState("");
  const [resolveNote, setResolveNote] = useState("");
  const lineRefs = useRef<(HTMLDivElement | null)[]>([]);
  const load = useCallback(() => data.getCallReview(id).then(setV, (e: Error) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);
  const duration = v?.review.durationS ?? 0;
  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => setPos((p) => (p + 1 >= duration ? (setPlaying(false), duration) : p + 1)), 1000);
    return () => window.clearInterval(t);
  }, [playing, duration]);
  const bars = useMemo(() => Array.from({ length: 60 }, (_, i) => 4 + Math.round(hash01(`${id}:${i}`) * 24)), [id]);
  usePageChrome({ context: v ? `Team / ${v.repName} / call review` : "Call review", action: v?.review.userId ? { label: "Back to scorecard", to: `/team/${v.review.userId}` } : undefined });

  if (error) return <EmptyState title={error} />;
  if (!v) return <SkeletonRows rows={8} />;
  const r = v.review;
  const lines = r.lines ?? [];
  const seek = (t: number) => {
    setPos(Math.max(0, Math.min(duration, t)));
    const i = lines.findIndex((l, k) => l.t <= t && (lines[k + 1]?.t ?? Infinity) > t);
    lineRefs.current[i]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  };
  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest("input, textarea")) return;
    if (e.key === " ") {
      e.preventDefault();
      setPlaying((p) => !p);
    } else if (e.key === "ArrowLeft") seek(pos - 5);
    else if (e.key === "ArrowRight") seek(pos + 5);
  };
  const outcome = (r.disposition ?? "").toUpperCase();
  const tz = new Intl.DateTimeFormat("en-US", { weekday: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(r.at));
  const items = r.result.items;

  return (
    <div className="flex flex-col gap-[18px] outline-none" tabIndex={0} onKeyDown={onKey} aria-label="Call review. Space plays or pauses; arrows move 5 seconds.">
      <section className="flex flex-col gap-2.5">
        <span className="flex flex-wrap gap-2">
          <span className={`chip ${/booked/i.test(outcome) ? "bg-lime/15 text-lime" : "bg-glass-2 text-text-2"}`}>{outcome || "CALL"}</span>
          <span className="chip bg-glass-2 text-text-2">COLD CALL · {timestamp(duration)}</span>
          {!r.result.compliancePass ? <span className="chip bg-coral/15 text-coral">COMPLIANCE CHECK</span> : null}
          {r.disputed && !r.disputed.resolvedAt ? <span className="chip bg-gold/15 text-gold">DISPUTED</span> : null}
        </span>
        <h1 className="page-title m-0">
          {r.companyName} · {tz}
        </h1>
      </section>

      <div className="flex flex-wrap items-start gap-[18px]">
        <div className="flex min-w-0 flex-[1.8_1_520px] flex-col gap-3.5">
          <section aria-label="Player" className="card flex items-center gap-4 p-4">
            <button type="button" aria-label={playing ? "Pause" : "Play"} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-accent text-accent-ink transition-transform duration-200 ease-spring hover:scale-105 active:scale-95 disabled:opacity-40" onClick={() => setPlaying((p) => !p)} disabled={!r.recording.url}>
              {playing ? "❚❚" : "▶"}
            </button>
            <div
              className="flex h-10 flex-1 cursor-pointer items-center gap-[2px]"
              role="slider"
              aria-label="Seek"
              aria-valuemin={0}
              aria-valuemax={duration}
              aria-valuenow={pos}
              tabIndex={-1}
              onClick={(e) => {
                const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                seek(Math.round(((e.clientX - rect.left) / rect.width) * duration));
              }}
            >
              {bars.map((h, i) => (
                <span key={i} className="min-w-0 flex-1 rounded-full transition-colors duration-300" style={{ height: h, background: i / bars.length <= pos / Math.max(1, duration) ? "var(--accent)" : "var(--line-strong)" }} />
              ))}
            </div>
            <span className="num shrink-0 text-[12px] text-text-2">
              {timestamp(pos)} / {timestamp(duration)}
            </span>
          </section>
          {!r.recording.url ? <span className="text-[12px] text-text-3">Recording deleted (kept {90} days). The transcript stays for 12 months.</span> : <span className="text-[11px] text-text-3">Demo: no audio. In Supabase mode recordings stream from a signed URL that expires.</span>}

          <section aria-label="Transcript" className="card flex flex-col overflow-hidden p-1.5">
            {lines.map((l, i) => {
              const active = pos >= l.t && pos < (lines[i + 1]?.t ?? Infinity);
              const flagged = r.result.flaggedLine === i;
              return (
                <div key={i} ref={(el) => (lineRefs.current[i] = el)} className={`grid grid-cols-[52px_82px_minmax(0,1fr)] gap-3 rounded-[14px] px-3 py-3 text-[13px] transition-colors duration-300 ${flagged ? "bg-gold/10" : ""} ${active ? "bg-lime/10 ring-1 ring-lime/40" : ""}`}>
                  <button type="button" className="num text-left text-[12px] text-text-3 transition-colors hover:text-lime" onClick={() => seek(l.t)}>
                    {timestamp(l.t)}
                  </button>
                  <span className="pt-px text-[11px] font-semibold tracking-[0.06em]" style={{ color: l.speaker === "rep" ? "var(--lime)" : "var(--lilac)" }}>
                    {l.speaker === "rep" ? "BDR" : "PROSPECT"}
                  </span>
                  <span className="flex flex-col gap-1">
                    <span>{l.text}</span>
                    {(r.result.tags[i] ?? []).map((t) => (
                      <span key={t.text} className={`chip self-start ${t.tone === "good" ? "bg-mint/15 text-mint" : "bg-gold/15 text-gold"}`}>
                        {t.text}
                      </span>
                    ))}
                  </span>
                </div>
              );
            })}
          </section>
        </div>

        <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5">
          <section aria-label="AI score" className="card flex flex-col gap-2.5 p-[22px] text-[13px]">
            <h2 className="m-0 text-[15px]">AI score · discovery counts double</h2>
            <Ring pct={(r.result.total ?? 0) / 100} size={84} color={scoreColor(r.result.total)} label={`AI score ${r.result.total ?? "not scored"}`}>
              <text x="50" y="58" textAnchor="middle" fill="var(--text)" fontSize="26" style={{ fontFamily: "var(--display)" }}>
                {r.result.total ?? "—"}
              </text>
            </Ring>
            {items.map((it) => {
              const label = CALL_RUBRIC.items.find((x) => x.key === it.key)?.short ?? it.key;
              return (
                <button key={it.key} type="button" className="flex justify-between gap-3 rounded-[10px] px-1 py-0.5 text-left transition-colors hover:text-lime disabled:hover:text-text" disabled={!it.evidence.length} onClick={() => it.evidence[0] && seek(it.evidence[0].t)} title={it.evidence.map((e) => `${timestamp(e.t)} “${e.text}”`).join("\n")}>
                  <span className="text-text-2">{label}</span>
                  <span className="num font-semibold" style={{ color: scoreColor(it.score) }}>
                    {it.score ?? "n/a"}
                  </span>
                </button>
              );
            })}
            <div className="flex justify-between gap-3 border-t border-line pt-2">
              <span className="text-text-2">Compliance</span>
              <span className={`chip ${r.result.compliancePass ? "bg-mint/15 text-mint" : "bg-coral/15 text-coral"}`}>{r.result.compliancePass ? "Pass" : "Fail"}</span>
            </div>
            {r.result.compliance
              .filter((c) => !c.pass)
              .map((c) => (
                <span key={c.key} className="text-[12px] text-coral">
                  {CALL_RUBRIC.compliance.find((x) => x.key === c.key)?.label}: {c.evidence[0] ? `“${c.evidence[0].text}”` : "missing"}
                </span>
              ))}
            <span className="text-[11px] text-text-3">Click an item to jump to its evidence. {r.model} · rubric {r.rubricVersion}</span>
          </section>

          {r.result.tryNext.length || r.result.keepDoing.length ? (
            <section aria-label="Try next time" className="card flex flex-col gap-2.5 p-[22px] text-[13px]" style={{ background: "linear-gradient(160deg, color-mix(in srgb, var(--lime) 12%, transparent), color-mix(in srgb, var(--lime) 3%, transparent))", borderColor: "color-mix(in srgb, var(--lime) 28%, transparent)" }}>
              <h2 className="m-0 text-[15px]">Try next time</h2>
              {r.result.tryNext.map((t) => (
                <span key={t.text} className="flex flex-col gap-1">
                  <span className="text-text-2">{t.text}</span>
                  <button type="button" className="text-left text-[12px] text-text-3 transition-colors hover:text-lime" onClick={() => seek(t.t)}>
                    {timestamp(t.t)} · “{t.example}”
                  </button>
                </span>
              ))}
              {r.result.keepDoing.length ? <span className="text-[12px] text-mint">Keep doing: {r.result.keepDoing.join(" ")}</span> : null}
            </section>
          ) : null}

          {v.canHumanCheck ? (
            <section aria-label="Human check" className="card flex flex-col gap-2.5 p-[22px] text-[13px]">
              <h2 className="m-0 text-[15px]">Human check · {user.name.split(" ")[0]}</h2>
              {r.human ? (
                <span className={r.human.flagged ? "text-amber" : "text-mint"}>
                  Your score {r.human.score} vs AI {r.result.total}: {r.human.flagged ? `gap ${r.human.gap}, flagged for the rubric review` : "accepted"}.
                </span>
              ) : null}
              <form
                className="flex gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await data.humanCheck(r.id, Number(human));
                    toast("Review confirmed", "good");
                    setHuman("");
                    load();
                  } catch (err) {
                    toast((err as Error).message, "error");
                  }
                }}
              >
                <input className="input num h-9 w-24 rounded-full" inputMode="numeric" placeholder="0–100" value={human} onChange={(e) => setHuman(e.target.value)} aria-label="Your score" />
                <button type="submit" className="btn-light btn-sm flex-1" disabled={!human}>
                  Confirm review
                </button>
              </form>
              <span className="text-[11px] text-text-3">Within 15 points of the AI: accepted. Bigger gaps flag the rubric for review.</span>
              {r.disputed && !r.disputed.resolvedAt ? (
                <div className="flex flex-col gap-2 border-t border-line pt-2.5">
                  <span className="text-amber">Disputed: "{r.disputed.note}"</span>
                  <span className="text-[12px] text-text-2">Score it yourself above, or keep the AI score and tell them why.</span>
                  <textarea className="input h-14 resize-none" aria-label="Why the score stands" placeholder="Why the score stands" value={resolveNote} onChange={(e) => setResolveNote(e.target.value)} />
                  <button
                    type="button"
                    className="btn-outline btn-sm self-start"
                    disabled={!resolveNote.trim()}
                    onClick={async () => {
                      try {
                        await data.resolveDispute(r.id, resolveNote);
                        toast("Dispute resolved · they've been told", "good");
                        setResolveNote("");
                        load();
                      } catch (e) {
                        toast((e as Error).message, "error");
                      }
                    }}
                  >
                    Keep the score and resolve
                  </button>
                </div>
              ) : null}
            </section>
          ) : null}

          {v.canDispute ? (
            <section aria-label="Dispute" className="card flex flex-col gap-2 p-[22px] text-[13px]">
              <h2 className="m-0 text-[15px]">Disagree with this score?</h2>
              <textarea className="input h-14 resize-none" placeholder="What did the score miss?" value={dispute} onChange={(e) => setDispute(e.target.value)} />
              <button
                type="button"
                className="btn-outline btn-sm self-start"
                disabled={!dispute.trim()}
                onClick={async () => {
                  try {
                    await data.disputeReview(r.id, dispute);
                    toast("Dispute sent · a founder re-checks this call", "good");
                    setDispute("");
                    load();
                  } catch (e) {
                    toast((e as Error).message, "error");
                  }
                }}
              >
                Dispute score
              </button>
            </section>
          ) : null}
          <button type="button" className="btn-ghost btn-sm self-start" onClick={() => navigate(-1)}>
            ← Back
          </button>
        </aside>
      </div>
    </div>
  );
};

const TeamModule = () => (
  <Routes>
    <Route index element={<TeamPage />} />
    <Route path="calls/:id" element={<CallReviewPage />} />
    <Route path=":userId" element={<ScorecardPage />} />
  </Routes>
);

export default TeamModule;
