import { useCallback, useEffect, useState } from "react";
import { Route, Routes, useNavigate, useParams, useSearchParams } from "react-router-dom";
import CandidatePage, { CandidateRecord, daysIn, HireModal, ScoreBadge } from "./CandidateRecord";
import { usePageChrome } from "@/components/shell/PageChrome";
import { useDeleteWithUndo } from "@/components/ui/actions";
import { Drawer, Modal, useToast } from "@/components/ui/overlay";
import { EmptyState, Icon, ICONS, Pill, SkeletonRows } from "@/components/ui/primitives";
import type { Hue } from "@/config/colors";
import { rv } from "@/lib/motion";
import { data, HIRING_STAGE_HELP, HIRING_STAGE_LABEL, HIRING_STAGES, type Candidate, type Opening } from "@/data";

const OPENING_STATUS: Record<Opening["status"], { label: string; hue: Hue }> = {
  open: { label: "Hiring", hue: "mint" },
  draft: { label: "Draft", hue: "text-3" },
  waiting: { label: "Waiting for its gate", hue: "amber" },
  filled: { label: "Filled", hue: "cyan" },
  closed: { label: "Closed", hue: "text-3" },
};
const SOURCES: Candidate["source"][] = ["Venezuela groups", "LinkedIn", "Referral", "Other"];
/** People › Hiring: openings by stage gate, the SOP 8 pipeline with the weighted scorecard, the bench. Founders only. */
const HiringBoard = () => {
  const toast = useToast();
  const navigate = useNavigate();
  const [board, setBoard] = useState<{ openings: Opening[]; candidates: Candidate[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const openId = params.get("open");
  const setOpenId = (cid: string | null) => {
    const next = new URLSearchParams(params);
    if (cid) next.set("open", cid);
    else next.delete("open");
    setParams(next, { replace: !cid });
  };
  const [adding, setAdding] = useState(false);
  const [newCand, setNewCand] = useState({ name: "", source: "Venezuela groups" as Candidate["source"], voiceNoteUrl: "" });
  const [editingOpening, setEditingOpening] = useState<Partial<Opening> | null>(null);
  const [showPost, setShowPost] = useState(false);
  const [start, setStart] = useState<{ candidate: Candidate } | null>(null);
  const [q, setQ] = useState("");
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const remove = useDeleteWithUndo();
  usePageChrome({ context: "People · hiring" });

  const load = useCallback(() => data.hiringBoard().then(setBoard, (e: Error) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  if (error) return <EmptyState title={error} />;
  if (!board) return <SkeletonRows rows={8} />;

  const opening = board.openings.find((o) => o.id === openingId) ?? board.openings.find((o) => o.status === "open") ?? board.openings[0];
  const needle = q.trim().toLowerCase();
  const cands = board.candidates.filter((c) => c.openingId === opening?.id && (!needle || `${c.name} ${c.email ?? ""} ${c.source}`.toLowerCase().includes(needle)));
  const current = board.candidates.find((c) => c.id === openId) ?? null;
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    try {
      await fn();
      if (ok) toast(ok, "good");
      await load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const move = (c: Candidate, status: Candidate["status"]) => run(() => data.updateCandidate(c.id, { status }), `${c.name} → ${HIRING_STAGE_LABEL[status]}`);

  return (
    <div className="flex flex-col gap-[18px]">
      <section className="flex flex-wrap items-end gap-x-6 gap-y-3.5">
        <div className="flex-[1_1_480px]">
          <h1 className="page-title m-0">Hiring</h1>
          <p className="m-0 mt-2 max-w-[660px] text-[14px] text-text-3">
            Post → voice note → 15-minute screen → paid roleplay → paid trial week → offer. Keep the best 2 runners-up as a bench. Hire only when the role's gate is passed.
          </p>
        </div>
        <button type="button" className="btn-light" onClick={() => setEditingOpening({ role: "", status: "draft", when: "", pay: "", owns: "", post: "" })}>
          <Icon d={ICONS.plus} size={15} /> New opening
        </button>
      </section>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3.5">
        {board.openings.map((o, idx) => {
          const n = board.candidates.filter((c) => c.openingId === o.id && c.status !== "rejected").length;
          const on = o.id === opening?.id;
          return (
            <button
              key={o.id}
              type="button"
              aria-pressed={on}
              onClick={() => setOpeningId(o.id)}
              className="card hov rv flex flex-col gap-2 p-[22px] text-left"
              style={{ ...rv(idx), ...(on ? { background: "var(--glass-3)", borderColor: "var(--line-strong)" } : {}) }}
            >
              <span className="self-start">
                <Pill hue={OPENING_STATUS[o.status].hue}>{OPENING_STATUS[o.status].label}</Pill>
              </span>
              <span className="text-[15px] font-medium">{o.role}</span>
              <span className="text-[12.5px] text-text-3">{o.when}</span>
              <span className="mt-auto text-[12px]">{n ? `${n} candidate${n > 1 ? "s" : ""}` : "No candidates yet"}</span>
            </button>
          );
        })}
      </div>

      {opening ? (
        <section aria-label={`${opening.role} pipeline`} className="card flex min-w-0 flex-col gap-3.5 p-[22px]">
          <div className="flex flex-wrap items-start gap-2.5">
            <div className="flex min-w-0 flex-[1_1_320px] flex-col gap-1">
              <h2 className="m-0 text-[18px]">{opening.role}</h2>
              <span className="text-[13px] text-text-3">{opening.owns}</span>
              <span className="text-[13px] text-text-3">Pay: {opening.pay || "to define"}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input type="search" className="input h-9 w-44 rounded-full" placeholder="Find a candidate" aria-label="Find a candidate" value={q} onChange={(e) => setQ(e.target.value)} />
              {opening.post ? (
                <button type="button" className="btn-outline btn-sm" aria-expanded={showPost} onClick={() => setShowPost((x) => !x)}>
                  Job post
                </button>
              ) : null}
              <button type="button" className="btn-outline btn-sm" onClick={() => setEditingOpening(opening)}>
                Edit
              </button>
              <button type="button" className="btn-ghost btn-sm text-coral" onClick={() => remove(`Opening "${opening.role}"`, () => data.deleteOpening(opening.id), () => (setOpeningId(null), load()))}>
                Delete
              </button>
              <button type="button" className="btn-primary btn-sm" onClick={() => setAdding(true)}>
                <Icon d={ICONS.plus} size={15} /> Candidate
              </button>
            </div>
          </div>
          {showPost && opening.post ? (
            <div className="mini fade-up flex flex-col gap-2 text-[13px] leading-relaxed text-text-2">
              {opening.post}
              <button
                type="button"
                className="btn-ghost btn-sm self-start"
                onClick={async () => {
                  await navigator.clipboard?.writeText(opening.post).catch(() => undefined);
                  toast("Job post copied", "good");
                }}
              >
                Copy the post
              </button>
            </div>
          ) : null}

          <div className="-mx-1 overflow-x-auto px-1 pb-1">
          <div className="flex min-w-max gap-3">
            {HIRING_STAGES.map((st) => {
              const list = cands.filter((c) => c.status === st);
              return (
                <div
                  key={st}
                  className={`flex min-h-[200px] w-[210px] shrink-0 flex-col gap-[9px] rounded-[24px] border p-3 transition-colors duration-200 ${dropOn === st ? "border-lime/40 bg-lime/[0.06]" : "border-line bg-glass"}`}
                  onDragOver={(e) => {
                    if (!dragId) return;
                    e.preventDefault();
                    setDropOn(st);
                  }}
                  onDragLeave={() => setDropOn((x) => (x === st ? null : x))}
                  onDrop={(e) => {
                    e.preventDefault();
                    const c = board.candidates.find((x) => x.id === dragId);
                    setDragId(null);
                    setDropOn(null);
                    if (!c || c.status === st) return;
                    if (st === "hired") return setStart({ candidate: c });
                    move(c, st);
                  }}
                >
                  <div className="flex flex-col gap-0.5">
                    <span className="flex items-center gap-2 text-[13.5px] font-medium">
                      {HIRING_STAGE_LABEL[st]}
                      <span className="chip ml-auto bg-glass-2 text-text">{list.length}</span>
                    </span>
                    <span className="text-[11.5px] text-text-3">{HIRING_STAGE_HELP[st]}</span>
                  </div>
                  {list.map((c, ci) => (
                    <button
                      key={c.id}
                      type="button"
                      draggable
                      onDragStart={() => setDragId(c.id)}
                      onDragEnd={() => (setDragId(null), setDropOn(null))}
                      title="Drag to the next step, or click to open"
                      onClick={() => setOpenId(c.id)}
                      className={`rv flex cursor-grab flex-col gap-2 rounded-[18px] border border-line bg-glass-2 p-[13px] text-left transition-[transform,box-shadow,opacity] duration-200 hover:-translate-y-0.5 hover:shadow-lift active:cursor-grabbing ${dragId === c.id ? "scale-[0.98] opacity-50" : ""}`}
                      style={rv(ci)}
                    >
                      <span className="flex items-center justify-between gap-2">
                        <span className="truncate text-[14px] font-medium">{c.name}</span>
                        {c.redFlags.length ? <Icon d="M5 21V4M5 4h11l-2 4 2 4H5" size={14} className="text-coral" /> : null}
                      </span>
                      <ScoreBadge c={c} />
                      <span className="text-[11.5px] text-text-3">
                        {c.source} · {daysIn(c) ? `${daysIn(c)}d in stage` : "today"}
                      </span>
                    </button>
                  ))}
                  {!list.length ? <div className="rounded-[16px] border border-dashed border-line-strong p-[18px] text-center text-[12px] text-text-3">{dragId ? "Drop here" : "—"}</div> : null}
                </div>
              );
            })}
          </div>
          </div>

          <div className="flex flex-wrap gap-3">
            {(["bench", "rejected"] as const).map((st) => {
              const list = cands.filter((c) => c.status === st);
              return list.length ? (
                <div key={st} className="mini flex flex-[1_1_260px] flex-col gap-2 text-[13px]">
                  <span className="text-[12px] text-text-3">{HIRING_STAGE_LABEL[st]}</span>
                  <div className="flex flex-wrap gap-2">
                    {list.map((c) => (
                      <button key={c.id} type="button" onClick={() => setOpenId(c.id)} className="flex items-center gap-2.5 rounded-full px-1 py-0.5 font-medium transition-colors hover:text-lime">
                        {c.name} <ScoreBadge c={c} />
                      </button>
                    ))}
                  </div>
                </div>
              ) : null;
            })}
          </div>
        </section>
      ) : (
        <EmptyState title="No openings yet. Add the first role you'll hire for." />
      )}

      {/* Candidate: the same record as /hiring/:id, in a side panel. */}
      <Drawer open={!!current} onClose={() => setOpenId(null)} title={current ? current.name : "Candidate"} width={760}>
        {current ? (
          <div className="p-5">
            <CandidateRecord id={current.id} panel onChanged={load} onGone={() => setOpenId(null)} />
          </div>
        ) : null}
      </Drawer>

      <Modal open={adding} onClose={() => setAdding(false)} title={`New candidate · ${opening?.role ?? ""}`}>
        <form
          className="flex flex-col gap-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!opening) return;
            await run(() => data.addCandidate({ openingId: opening.id, name: newCand.name, source: newCand.source, voiceNoteUrl: newCand.voiceNoteUrl }), "Candidate added");
            setNewCand({ ...newCand, name: "", voiceNoteUrl: "" });
            setAdding(false);
          }}
        >
          <label className="flex flex-col gap-2">
            <span className="field-label">Name</span>
            <input className="input" required value={newCand.name} onChange={(e) => setNewCand({ ...newCand, name: e.target.value })} />
          </label>
          <label className="flex flex-col gap-2">
            <span className="field-label">Where they came from</span>
            <select className="input" value={newCand.source} onChange={(e) => setNewCand({ ...newCand, source: e.target.value as Candidate["source"] })}>
              {SOURCES.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-2">
            <span className="field-label">Voice note link (optional)</span>
            <input className="input" value={newCand.voiceNoteUrl} onChange={(e) => setNewCand({ ...newCand, voiceNoteUrl: e.target.value })} />
          </label>
          <button type="submit" className="btn-primary" disabled={!newCand.name.trim()}>
            Add candidate
          </button>
        </form>
      </Modal>

      <Modal open={!!editingOpening} onClose={() => setEditingOpening(null)} title={editingOpening?.id ? "Edit opening" : "New opening"} width={620}>
        {editingOpening ? (
          <form
            className="flex flex-col gap-4"
            onSubmit={async (e) => {
              e.preventDefault();
              await run(async () => {
                const o = await data.saveOpening({ ...editingOpening, role: editingOpening.role ?? "" });
                setOpeningId(o.id);
              }, "Opening saved");
              setEditingOpening(null);
            }}
          >
            <label className="flex flex-col gap-2">
              <span className="field-label">Role</span>
              <input className="input" required value={editingOpening.role ?? ""} onChange={(e) => setEditingOpening({ ...editingOpening, role: e.target.value })} />
            </label>
            <div className="grid gap-4 sm:grid-cols-[180px_minmax(0,1fr)]">
              <label className="flex flex-col gap-2">
                <span className="field-label">Status</span>
                <select className="input" value={editingOpening.status ?? "draft"} onChange={(e) => setEditingOpening({ ...editingOpening, status: e.target.value as Opening["status"] })}>
                  {(Object.keys(OPENING_STATUS) as Opening["status"][]).map((s) => (
                    <option key={s} value={s}>
                      {OPENING_STATUS[s].label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-2">
                <span className="field-label">When to hire (the gate)</span>
                <input className="input" value={editingOpening.when ?? ""} onChange={(e) => setEditingOpening({ ...editingOpening, when: e.target.value })} />
              </label>
            </div>
            <label className="flex flex-col gap-2">
              <span className="field-label">What they own</span>
              <input className="input" value={editingOpening.owns ?? ""} onChange={(e) => setEditingOpening({ ...editingOpening, owns: e.target.value })} />
            </label>
            <label className="flex flex-col gap-2">
              <span className="field-label">Pay</span>
              <input className="input" value={editingOpening.pay ?? ""} onChange={(e) => setEditingOpening({ ...editingOpening, pay: e.target.value })} />
            </label>
            <label className="flex flex-col gap-2">
              <span className="field-label">Job post</span>
              <textarea className="input min-h-[120px] py-2" value={editingOpening.post ?? ""} onChange={(e) => setEditingOpening({ ...editingOpening, post: e.target.value })} />
            </label>
            <button type="submit" className="btn-primary">
              Save opening
            </button>
          </form>
        ) : null}
      </Modal>

      <HireModal
        candidate={start?.candidate ?? null}
        role={opening?.role ?? "New hire"}
        onClose={() => setStart(null)}
        onHired={() => {
          setStart(null);
          load();
          navigate("/training");
        }}
      />
    </div>
  );
};

const CandidateRoute = () => {
  const { id = "" } = useParams();
  usePageChrome({ context: "People · hiring", action: { label: "All candidates", to: "/hiring" } });
  return <CandidatePage id={id} />;
};

/** /hiring (the board) and /hiring/:id (one candidate). */
const Hiring = () => (
  <Routes>
    <Route index element={<HiringBoard />} />
    <Route path=":id" element={<CandidateRoute />} />
  </Routes>
);

export default Hiring;
