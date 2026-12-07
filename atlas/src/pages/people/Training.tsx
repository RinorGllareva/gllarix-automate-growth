import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Field, RowMenu } from "@/components/ui/actions";
import { Modal, useToast } from "@/components/ui/overlay";
import { Avatar, EmptyState, Icon, ICONS, Pill, SkeletonRows } from "@/components/ui/primitives";
import { data, TRAINING_ASSETS, TRAINING_BLOCKS, type TrainingView, type User } from "@/data";
import { tableDate } from "@/lib/format";
import { Ring, rv } from "@/lib/motion";
import { gateEvidence, QUIZ_PASS, ROLEPLAY_PASS } from "@/services/people";

type TraineeRow = TrainingView["trainees"][number];

const ONGOING = [
  { text: "Daily coaching in the overlap hours", to: null },
  { text: "3 recorded calls scored every week", to: "/team" },
  { text: "Saturday 1:1 on the scorecard", to: "/team" },
  { text: "Monthly update of the objection library", to: null },
];

/** People › Training: the 10-day program with a gate per block, the assets needed before day 1, and the weekly rhythm after. */
const Training = () => {
  const me = useUser();
  const toast = useToast();
  const [view, setView] = useState<TrainingView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [scoreInput, setScoreInput] = useState<Record<string, string>>({});
  const [starting, setStarting] = useState<{ userId: string; name: string; role: string; date: string } | null>(null);
  const [people, setPeople] = useState<User[]>([]);
  const [noteInput, setNoteInput] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<{ id: string; name: string; role: string; startDate: string } | null>(null);
  const [cancelling, setCancelling] = useState<{ id: string; name: string; reason: string } | null>(null);
  usePageChrome({ context: view?.canEdit ? "People · training" : "People · your training" });

  const load = useCallback(() => data.trainingView().then(setView, (e: Error) => setError(e.message)), []);
  useEffect(() => {
    load();
    if (me.role === "admin") data.listUsers().then(setPeople, () => setPeople([]));
  }, [load, me.role]);

  if (error) return <EmptyState title={error} />;
  if (!view) return <SkeletonRows rows={8} />;

  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) toast(ok, "good");
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const t: TraineeRow | undefined = view.trainees.find((x) => x.id === selected) ?? view.trainees[0];
  const assetsReady = TRAINING_ASSETS.filter((a) => view.assets[a]).length;

  const CHECK = "M5 12.5l4.5 4.5L19 7.5";
  const maxObj = Math.max(1, ...view.objections.map((o) => o.count));
  const bump = (key: string, d: number) => {
    const cur = scoreInput[key];
    const base = cur === undefined || cur === "" ? 7 : Number(cur) || 0;
    setScoreInput({ ...scoreInput, [key]: String(Math.min(10, Math.max(0, base + d))) });
  };

  return (
    <div className="flex flex-col gap-[18px]">
      <section className="flex flex-wrap items-end gap-x-6 gap-y-3.5">
        <div className="flex-[1_1_480px]">
          <h1 className="page-title m-0">Training</h1>
          <p className="m-0 mt-2 max-w-[660px] text-[14px] text-text-3">
            Ten working days, six blocks. Each block ends with a gate; the next one opens when the gate is passed. Day 10 ends with being certified to close alone.
          </p>
        </div>
        {view.canEdit ? (
          <button type="button" className="btn-light" onClick={() => setStarting({ userId: "", name: "", role: "BDR, full-cycle", date: new Date().toISOString().slice(0, 10) })}>
            <Icon d={ICONS.plus} size={15} /> Start a program
          </button>
        ) : null}
      </section>

      {!view.trainees.length ? (
        <EmptyState title={view.canEdit ? "Nobody is in training. Hire from People › Hiring, or start a program for someone on the team." : "You don't have a training program. Your founder starts one when you join."} />
      ) : (
        <div className="flex flex-wrap items-start gap-[18px]">
          <div className="flex min-w-0 flex-[1.8_1_520px] flex-col gap-3.5">
            {view.trainees.length > 1 ? (
              <nav aria-label="People in training" className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-2.5">
                {view.trainees.map((x, xi) => {
                  const on = x.id === t?.id;
                  const done = TRAINING_BLOCKS.filter((b) => x.blocks[b.key].passedAt).length;
                  return (
                    <button
                      key={x.id}
                      type="button"
                      aria-current={on || undefined}
                      onClick={() => setSelected(x.id)}
                      className="card hov rv flex flex-col gap-2 p-3.5 text-left"
                      style={{ ...rv(xi), ...(on ? { background: "var(--glass-3)", borderColor: "var(--line-strong)" } : {}) }}
                    >
                      <span className="flex items-center gap-2.5">
                        <Avatar id={x.userId ?? x.id} name={x.name} size={28} />
                        <span className="flex min-w-0 flex-col">
                          <span className="truncate text-[14px] font-medium">{x.name}</span>
                          <span className="truncate text-[12px] text-text-3">{x.role}</span>
                        </span>
                      </span>
                      <span className="track !h-1.5">
                        <span className="fill block bg-blue" style={{ width: `${(done / TRAINING_BLOCKS.length) * 100}%` }} />
                      </span>
                      <span className="text-[12px] text-text-2">{x.certifiedAt ? "Certified" : x.day ? `Day ${x.day} of 10 · ${done} of 6 gates` : `Starts ${tableDate(`${x.startDate}T12:00:00Z`)}`}</span>
                    </button>
                  );
                })}
              </nav>
            ) : null}

            {t ? (
              <section aria-label={`${t.name}'s program`} className="flex min-w-0 flex-col gap-3.5">
                <div
                  className="card flex flex-wrap items-center gap-[18px] p-[22px]"
                  style={{ background: "linear-gradient(150deg, color-mix(in srgb, var(--blue) 14%, transparent), color-mix(in srgb, var(--blue) 3%, transparent))", borderColor: "color-mix(in srgb, var(--blue) 28%, transparent)" }}
                >
                  <Avatar id={t.userId ?? t.id} name={t.name} size={52} />
                  <div className="flex min-w-0 flex-[1_1_220px] flex-col">
                    <h2 className="m-0 text-[22px]">{t.name}</h2>
                    <span className="text-[13px] text-text-2">
                      {t.role} · started {tableDate(`${t.startDate}T12:00:00Z`)}
                    </span>
                  </div>
                  {(() => {
                    const done = TRAINING_BLOCKS.filter((b) => t.blocks[b.key].passedAt).length;
                    const day = t.certifiedAt ? 10 : t.day ?? 0;
                    return (
                      <>
                        <Ring pct={day / 10} size={84} color="var(--blue)" label={t.certifiedAt ? "Certified" : `Day ${day} of 10`}>
                          <text x="50" y="50" textAnchor="middle" fill="var(--text)" fontSize="22" style={{ fontFamily: "var(--display)" }}>
                            {day}
                          </text>
                          <text x="50" y="66" textAnchor="middle" fill="var(--text-2)" fontSize="10">
                            of 10
                          </text>
                        </Ring>
                        <div className="flex flex-col gap-1 text-[13px] text-text-2">
                          {t.certifiedAt ? (
                            <Pill hue="mint" dot>
                              Certified {tableDate(t.certifiedAt)}
                            </Pill>
                          ) : (
                            <span>{t.day ? `Day ${t.day} of 10` : "Not started"}</span>
                          )}
                          <b className="font-medium text-text">
                            {done} of {TRAINING_BLOCKS.length} gates
                          </b>
                        </div>
                      </>
                    );
                  })()}
                  {view.canEdit ? (
                    <RowMenu
                      label={`Actions for ${t.name}'s program`}
                      items={[
                        { label: "Edit name, role, start date", onSelect: () => setEditing({ id: t.id, name: t.name, role: t.role, startDate: t.startDate }) },
                        { label: "Cancel the program", danger: true, onSelect: () => setCancelling({ id: t.id, name: t.name, reason: "" }) },
                      ]}
                    />
                  ) : null}
                </div>
                <ol className="m-0 flex list-none flex-col gap-3.5 p-0">
                  {TRAINING_BLOCKS.map((b, i) => {
                    const p = t.blocks[b.key];
                    const ev = gateEvidence(b.key, p, t.firstApprovedMeetingAt);
                    const passed = !!p.passedAt;
                    const isCurrent = i === t.current;
                    const locked = i > t.current;
                    const pass = b.kind === "quiz" ? QUIZ_PASS : ROLEPLAY_PASS;
                    return (
                      <li
                        key={b.key}
                        aria-current={isCurrent ? "step" : undefined}
                        className={`card rv flex gap-4 p-[22px] ${locked ? "opacity-60" : "hov"}`}
                        style={{ ...rv(i), ...(isCurrent && !passed ? { background: "color-mix(in srgb, var(--lime) 5%, transparent)", borderColor: "color-mix(in srgb, var(--lime) 35%, transparent)" } : {}) }}
                      >
                        <span
                          className={`grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full text-[12.5px] font-bold ${passed ? "bg-accent text-accent-ink" : isCurrent ? "bg-lime/20 text-lime" : "bg-glass-2 text-text-3"}`}
                        >
                          {passed ? (
                            <span className="pop-in grid place-items-center" style={{ animationDelay: `${0.3 + i * 0.07}s` }}>
                              <Icon d={CHECK} size={15} />
                            </span>
                          ) : (
                            i + 1
                          )}
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="text-[15px] font-medium">{b.title}</span>
                            <span className="text-[12px] text-text-3">{b.days}</span>
                            {passed ? <span className="chip ml-auto bg-lime/15 text-lime">Passed</span> : isCurrent ? <span className="chip ml-auto bg-gold/15 text-gold">Now</span> : null}
                          </div>
                          <span className="text-[13px] text-text-2">{b.content}</span>
                          <span className="text-[12.5px]">
                            <span className="text-text-3">Gate: </span>
                            {b.gate}
                          </span>

                          {!locked ? (
                            <div className="flex flex-col gap-2.5 border-t border-line pt-3">
                              {b.kind === "roleplays" || b.kind === "quiz" ? (
                                <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
                                  <span className="text-text-3">{b.kind === "quiz" ? "Quiz" : "Roleplays"}:</span>
                                  {p.scores.length ? (
                                    p.scores.map((sc, k) => (
                                      <span key={k} className={`chip pop-in num ${sc >= pass ? "bg-lime/15 text-lime" : "bg-peach/20 text-peach-2"}`}>
                                        {sc}/10
                                        {view.canEdit && !passed ? (
                                          <button type="button" aria-label={`Remove score ${k + 1} (${sc}/10)`} title="Remove this score (entered by mistake)" className="opacity-70 transition-opacity hover:text-coral hover:opacity-100" onClick={() => run(() => data.removeBlockScore(t.id, b.key, k), "Score removed")}>
                                            ×
                                          </button>
                                        ) : null}
                                      </span>
                                    ))
                                  ) : (
                                    <span className="text-text-3">none yet</span>
                                  )}
                                  {view.canEdit && !passed ? (
                                    <form
                                      className="flex items-center gap-1.5"
                                      onSubmit={async (e) => {
                                        e.preventDefault();
                                        const v = Number(scoreInput[b.key]);
                                        if (scoreInput[b.key] === undefined || scoreInput[b.key] === "") return;
                                        await run(() => data.addBlockScore(t.id, b.key, v));
                                        setScoreInput({ ...scoreInput, [b.key]: "" });
                                      }}
                                    >
                                      <span className="ml-1 inline-flex items-center gap-1.5 rounded-full bg-glass-2 p-[3px]">
                                        <button type="button" aria-label="Lower score" className="grid h-[30px] w-[30px] place-items-center rounded-full bg-glass-2 text-[15px] transition-[background-color,transform] duration-150 hover:bg-glass-3 active:scale-[0.88]" onClick={() => bump(b.key, -0.5)}>
                                          −
                                        </button>
                                        <input type="number" min={0} max={10} step={0.5} aria-label={`Add a ${b.kind === "quiz" ? "quiz" : "roleplay"} score`} className="num h-[30px] w-12 border-0 bg-transparent text-center text-[13px] font-semibold text-text outline-none [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none" placeholder="/10" value={scoreInput[b.key] ?? ""} onChange={(e) => setScoreInput({ ...scoreInput, [b.key]: e.target.value })} />
                                        <button type="button" aria-label="Higher score" className="grid h-[30px] w-[30px] place-items-center rounded-full bg-glass-2 text-[15px] transition-[background-color,transform] duration-150 hover:bg-glass-3 active:scale-[0.88]" onClick={() => bump(b.key, 0.5)}>
                                          +
                                        </button>
                                      </span>
                                      <button type="submit" className="btn-outline btn-sm">
                                        Add score
                                      </button>
                                    </form>
                                  ) : null}
                                </div>
                              ) : null}
                              <span className={`flex items-center gap-1.5 text-[12.5px] ${ev.met ? "text-lime" : "text-text-2"}`}>
                                <Icon d={ev.met ? CHECK : "M12 8v5M12 16h.01"} size={14} />
                                {b.kind === "meeting" && t.firstApprovedMeetingAt ? `Approved meeting on ${tableDate(t.firstApprovedMeetingAt)}` : ev.text}
                              </span>
                              {p.note ? <span className="text-[12px] text-text-3">Note: {p.note}</span> : null}
                              {view.canEdit ? (
                                <div className="flex flex-wrap gap-2">
                                  <input
                                    className="input h-9 min-w-0 flex-1 rounded-full text-[12.5px]"
                                    aria-label={`Note for the ${b.title} gate`}
                                    placeholder={passed ? "Why reopen (optional)" : "Gate note: what you saw (optional)"}
                                    value={noteInput[`${t.id}:${b.key}`] ?? ""}
                                    onChange={(e) => setNoteInput({ ...noteInput, [`${t.id}:${b.key}`]: e.target.value })}
                                  />
                                  {!passed ? (
                                    <button type="button" className="btn-primary btn-sm" disabled={!ev.met || !isCurrent} title={!ev.met ? `Not yet: ${ev.text}` : undefined} onClick={() => run(() => data.setBlockPassed(t.id, b.key, true, noteInput[`${t.id}:${b.key}`]?.trim() || undefined), `${b.title}: gate passed`)}>
                                      {b.key === "certify" ? "Certify to close alone" : "Pass the gate"}
                                    </button>
                                  ) : (
                                    <button type="button" className="btn-outline btn-sm" onClick={() => run(() => data.setBlockPassed(t.id, b.key, false, noteInput[`${t.id}:${b.key}`]?.trim() || undefined), `${b.title} reopened`)}>
                                      Reopen
                                    </button>
                                  )}
                                </div>
                              ) : null}
                            </div>
                          ) : null}
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            ) : null}
          </div>

          <aside className="flex min-w-0 flex-[1_1_320px] flex-col gap-3.5">
            <section aria-label="Before day 1" className="card flex flex-col gap-1.5 p-[22px]">
              <div className="flex items-center gap-2.5 pb-1 text-[13px] text-text-3">
                <h2 className="m-0 text-[15px] text-text">Ready before day 1</h2>
                <span className="num">
                  {assetsReady} of {TRAINING_ASSETS.length}
                </span>
              </div>
              {TRAINING_ASSETS.map((a, i) => {
                const on = !!view.assets[a];
                return (
                  <label
                    key={a}
                    className={`rv group flex w-full items-start gap-3 rounded-[14px] border border-line bg-glass px-3 py-2.5 text-[13.5px] transition-[background-color,transform] duration-200 ${view.canEdit ? "cursor-pointer hover:bg-glass-2 active:scale-[0.99]" : ""}`}
                    style={rv(i)}
                  >
                    <input type="checkbox" className="peer sr-only" checked={on} disabled={!view.canEdit} onChange={(e) => run(() => data.setTrainingAsset(a, e.target.checked))} />
                    <span
                      className={`mt-px grid h-5 w-5 shrink-0 place-items-center rounded-[6px] border-[1.5px] text-accent-ink transition-colors duration-[250ms] peer-focus-visible:ring-2 peer-focus-visible:ring-lime ${on ? "border-accent bg-accent" : "border-dim"}`}
                      aria-hidden="true"
                    >
                      <span className={`grid place-items-center transition-[opacity,transform] duration-[350ms] ease-spring ${on ? "scale-100 opacity-100" : "scale-[0.4] opacity-0"}`}>
                        <Icon d={CHECK} size={12} />
                      </span>
                    </span>
                    <span className={`flex-1 transition-colors ${on ? "text-text-3 line-through" : ""}`}>{a}</span>
                  </label>
                );
              })}
            </section>
            {view.canEdit ? (
              <section aria-label="Objections heard" className="card flex flex-col gap-2.5 p-[22px]">
                <h2 className="m-0 text-[15px]">Objections heard · 30 days</h2>
                {view.objections.length ? (
                  view.objections.slice(0, 8).map((o, i) => (
                    <div key={o.label} className="rv flex flex-col gap-1.5" style={rv(i)}>
                      <span className="flex items-center gap-2.5 text-[13px]">
                        <span className="min-w-0 flex-1 truncate">“{o.label}”</span>
                        <b className="num font-semibold">{o.count}</b>
                        {o.answered ? <Pill hue="mint">Answered</Pill> : <Pill hue="amber">Write it</Pill>}
                      </span>
                      <span className="track !h-1.5">
                        <span className="fill block bg-peach" style={{ width: `${(o.count / maxObj) * 100}%`, animationDelay: `${0.2 + i * 0.06}s` }} />
                      </span>
                    </div>
                  ))
                ) : (
                  <span className="rounded-[14px] border border-dashed border-line-strong p-4 text-[12.5px] text-text-3">None logged yet. BDRs log one by tapping it in the script while on a call.</span>
                )}
                <span className="text-[12px] text-text-3">Write the most-heard unanswered one first, in config/scripts.ts. Until then BDRs see a safe move, never an improvised claim.</span>
              </section>
            ) : null}
            <section aria-label="After training" className="card flex flex-col gap-2 p-[22px] text-[13px]">
              <h2 className="m-0 mb-1 text-[15px]">Every week after</h2>
              {ONGOING.map((o) => (
                <span key={o.text} className="flex items-start gap-2.5 text-text-2">
                  <Icon d={CHECK} size={15} className="mt-0.5 shrink-0 text-lime" />
                  {o.to ? (
                    <Link to={o.to} className="transition-colors hover:text-text">
                      {o.text} ↗
                    </Link>
                  ) : (
                    o.text
                  )}
                </span>
              ))}
              <span className="mt-1.5 text-[12px] text-dim">Day 30: trial review. If activity is on target but there are no meetings, fix the script and the list first.</span>
            </section>
          </aside>
        </div>
      )}

      <Modal open={!!starting} onClose={() => setStarting(null)} title="Start a training program">
        {starting ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              await run(() => data.startTraining({ userId: starting.userId || undefined, name: starting.name, role: starting.role, startDate: starting.date }), "Program started");
              setStarting(null);
            }}
          >
            <label className="flex flex-col gap-2">
              <span className="field-label">Who</span>
              <select className="input" value={starting.userId} onChange={(e) => setStarting({ ...starting, userId: e.target.value })}>
                <option value="">Someone without an Atlas account yet</option>
                {people
                  .filter((u) => u.active && u.role !== "viewer" && !view.trainees.some((x) => x.userId === u.id))
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} · {u.role}
                    </option>
                  ))}
              </select>
            </label>
            {!starting.userId ? (
              <label className="flex flex-col gap-2">
                <span className="field-label">Name</span>
                <input className="input" required value={starting.name} onChange={(e) => setStarting({ ...starting, name: e.target.value })} />
              </label>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2">
                <span className="field-label">Role</span>
                <input className="input" value={starting.role} onChange={(e) => setStarting({ ...starting, role: e.target.value })} />
              </label>
              <label className="flex flex-col gap-2">
                <span className="field-label">Starts</span>
                <input type="date" className="input" value={starting.date} onChange={(e) => setStarting({ ...starting, date: e.target.value })} />
              </label>
            </div>
            <button type="submit" className="btn-primary" disabled={!starting.userId && !starting.name.trim()}>
              Start the program
            </button>
          </form>
        ) : null}
      </Modal>
      <Modal open={!!editing} onClose={() => setEditing(null)} title="Edit program">
        {editing ? (
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const x = editing;
              setEditing(null);
              await run(() => data.updateProgram(x.id, { name: x.name.trim(), role: x.role.trim(), startDate: x.startDate }), "Program saved");
            }}
          >
            <Field label="Name">
              <input className="input" required value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </Field>
            <Field label="Role">
              <input className="input" value={editing.role} onChange={(e) => setEditing({ ...editing, role: e.target.value })} />
            </Field>
            <Field label="Start date" wide>
              <input className="input" type="date" required value={editing.startDate} onChange={(e) => setEditing({ ...editing, startDate: e.target.value })} />
            </Field>
            <button type="submit" className="btn-primary sm:col-span-2" disabled={!editing.name.trim()}>
              Save
            </button>
          </form>
        ) : null}
      </Modal>
      <Modal open={!!cancelling} onClose={() => setCancelling(null)} title={cancelling ? `Cancel ${cancelling.name}'s program` : ""}>
        {cancelling ? (
          <form
            className="flex flex-col gap-4 text-[13px]"
            onSubmit={async (e) => {
              e.preventDefault();
              const x = cancelling;
              setCancelling(null);
              setSelected(null);
              await run(() => data.cancelProgram(x.id, x.reason), "Program cancelled. An admin can restore it from Settings › Trash for 30 days.");
            }}
          >
            <span className="text-text-2">Scores and gate notes are kept in the trash for 30 days.</span>
            <Field label="Why it stops">
              <input autoFocus className="input" value={cancelling.reason} onChange={(e) => setCancelling({ ...cancelling, reason: e.target.value })} placeholder="e.g. Left after day 3" />
            </Field>
            <button type="submit" className="btn-danger" disabled={!cancelling.reason.trim()}>
              Cancel the program
            </button>
          </form>
        ) : null}
      </Modal>
    </div>
  );
};

export default Training;
