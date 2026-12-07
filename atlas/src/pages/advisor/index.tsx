import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Link, Route, Routes, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { RowMenu } from "@/components/ui/actions";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Drawer, useToast } from "@/components/ui/overlay";
import { EmptyState, Icon, ICONS, SkeletonRows } from "@/components/ui/primitives";
import { ADVISOR_EVAL } from "@/config/advisorEval";
import { data, type AdvisorHome, type AdvisorMessage, type AdvisorRole, type AdvisorThreadView, type MemoOption, type ProposedAction } from "@/data";

const PICK_COLOR: Record<MemoOption["pick"], string> = { NO: "var(--coral)", YES: "var(--mint)", "WITH A": "var(--mint)", "WITH B": "var(--mint)", "WITH C": "var(--mint)", MAYBE: "var(--amber)" };
const EXAMPLES = [1, 2, 3, 6, 8, 14].map((n) => ADVISOR_EVAL.find((e) => e.n === n)!.question);
const fmtCall = (name: string, args: Record<string, unknown>) => {
  const a = Object.entries(args)
    .filter(([, v]) => v !== undefined && v !== "" && !(Array.isArray(v) && v.length > 3) && typeof v !== "object")
    .map(([k, v]) => `${k}=${typeof v === "string" ? `"${v.length > 24 ? `${v.slice(0, 24)}…` : v}"` : String(v)}`)
    .slice(0, 2)
    .join(", ");
  return `${name}(${a})`;
};
/** Small inner panel inside the answer and side panel. */
const PANEL = "flex flex-col gap-2 rounded-[14px] border border-line-soft bg-glass p-3.5";

/** Threads list (left column, or a drawer on a phone). */
const Threads = ({ home, activeId, onPick, onChanged }: { home: AdvisorHome; activeId: string | null; onPick: () => void; onChanged: (deletedId?: string) => void }) => {
  const [q, setQ] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const toast = useToast();
  const act = async (fn: () => Promise<unknown>, deletedId?: string) => {
    try {
      await fn();
      onChanged(deletedId);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const list = home.threads.filter((t) => !q || t.title.toLowerCase().includes(q.toLowerCase()));
  return (
    <nav aria-label="Threads" className="flex min-h-0 flex-col gap-1.5">
      <span className="px-2 pb-1 pt-1 text-[13px] text-text-3">Threads</span>
      <input className="input h-10 rounded-full px-4 text-[13px]" placeholder="Search threads" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search threads" />
      <div className="flex min-h-0 flex-col gap-1.5 overflow-y-auto pt-1">
        {list.map((t, i) =>
          renaming?.id === t.id ? (
            <form
              key={t.id}
              className="flex gap-1.5 px-1 py-1"
              onSubmit={(e) => {
                e.preventDefault();
                const r = renaming;
                setRenaming(null);
                act(() => data.renameAdvisorThread(r.id, r.title));
              }}
            >
              <input autoFocus aria-label="Thread title" className="input h-9 min-w-0 flex-1 text-[13px]" value={renaming.title} onChange={(e) => setRenaming({ ...renaming, title: e.target.value })} onKeyDown={(e) => e.key === "Escape" && setRenaming(null)} />
              <button type="submit" className="btn-outline btn-sm" disabled={!renaming.title.trim()}>
                Save
              </button>
            </form>
          ) : (
            <div
              key={t.id}
              className={`fade-up group flex items-start rounded-[14px] transition-[background-color,transform] duration-200 hover:translate-x-1 ${t.id === activeId ? "bg-glass-3 text-text" : "bg-glass text-text hover:bg-glass-2"}`}
              style={{ animationDelay: `${150 + i * 40}ms` }}
            >
              <Link to={`/advisor/${t.id}`} onClick={onPick} className="flex min-w-0 flex-1 flex-col items-start gap-1.5 px-3 py-2.5">
                <span className={`chip ${t.kind === "alert" ? "bg-peach/20 text-peach-2" : "bg-glass-2 text-text-3"}`}>{t.meta}</span>
                <span className="line-clamp-2 text-[13px] leading-[1.4]">{t.title}</span>
              </Link>
              <span className="pr-1 pt-1.5">
                <RowMenu
                  label={`Actions for ${t.title}`}
                  items={[
                    { label: "Rename", onSelect: () => setRenaming({ id: t.id, title: t.title }) },
                    { label: "Delete", danger: true, onSelect: () => window.confirm(`Delete "${t.title}" and its messages?`) && act(() => data.deleteAdvisorThread(t.id), t.id) },
                  ]}
                />
              </span>
            </div>
          ),
        )}
        {!list.length ? <span className="px-2 text-[12.5px] text-text-3">{q ? "No threads match." : "No threads yet."}</span> : null}
      </div>
    </nav>
  );
};

/** Admin: draft facts waiting for approval. */
const MemoryReview = ({ home, onChange }: { home: AdvisorHome; onChange: () => void }) => {
  const toast = useToast();
  const drafts = home.memory.filter((m) => m.status === "draft");
  const approved = home.memory.filter((m) => m.status === "approved");
  return (
    <section aria-label="Memory" className="flex flex-col gap-1.5 rounded-[14px] bg-glass-2 p-3 text-[12.5px]">
      <span className="font-medium">Memory · {approved.length}</span>
      {approved.slice(-3).map((m) => (
        <span key={m.id} className="text-text-3">
          {m.fact}
        </span>
      ))}
      {home.can.admin
        ? drafts.map((m) => (
            <div key={m.id} className="pop-in mt-1 flex flex-col gap-2 rounded-[12px] border border-gold/35 bg-gold/[0.08] p-2.5 text-[12px]">
              <span>{m.fact}</span>
              <div className="flex gap-2">
                <button type="button" className="btn-outline h-8 px-3 text-[12px]" onClick={() => data.reviewMemory(m.id, true).then(() => { toast("Remembered", "good"); onChange(); })}>
                  Approve
                </button>
                <button type="button" className="btn-ghost h-8 px-1 text-[12px] !text-text-3 hover:!text-text" onClick={() => data.reviewMemory(m.id, false).then(onChange)}>
                  Reject
                </button>
              </div>
            </div>
          ))
        : drafts.length ? <span className="text-[11.5px] text-text-3">{drafts.length} waiting for an admin</span> : null}
    </section>
  );
};

/** 0 → 1 over `ms` from when `key` changes, by elapsed time (so throttled timers in a background tab still finish). */
const useProgress = (key: string | null, animate: boolean, ms: number) => {
  const [p, setP] = useState(animate ? 0 : 1);
  useEffect(() => {
    if (!animate || ms <= 0) return setP(1);
    const start = Date.now();
    setP(0);
    const t = window.setInterval(() => {
      const v = Math.min(1, (Date.now() - start) / ms);
      setP(v);
      if (v >= 1) window.clearInterval(t);
    }, 30);
    return () => window.clearInterval(t);
  }, [key, animate, ms]);
  return p;
};

/** Reveals text progressively (the demo's stand-in for the streamed answer). */
const useReveal = (text: string, animate: boolean) => text.slice(0, Math.ceil(text.length * useProgress(text, animate, 600)));

const AnswerCard = ({ m, selected, onSelect, fresh, onRemember }: { m: AdvisorMessage; selected: boolean; onSelect: () => void; fresh: boolean; onRemember: () => void }) => {
  const a = m.answer!;
  const shortText = useReveal(a.short, fresh);
  const done = shortText.length === a.short.length;
  return (
    <article
      onClick={onSelect}
      className={`fade-up flex max-w-[88%] cursor-pointer flex-col gap-3.5 rounded-[18px_18px_18px_4px] border p-4 text-[14px] leading-[1.55] transition-[border-color,background-color] duration-300 ${
        selected ? "border-line-strong bg-glass-3" : "border-line bg-glass-2 hover:border-line-strong"
      }`}
      aria-label={a.kind === "memo" ? "Board memo" : "Answer"}
    >
      {a.kind === "memo" ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="chip bg-blue/20 text-blue">Board memo</span>
          {a.hats.map((h) => (
            <span key={h} className="chip bg-glass-2 font-medium text-text-2">
              {h}
            </span>
          ))}
          <span className="chip ml-auto bg-gold/[0.18] text-gold">Confidence · {a.confidence}</span>
        </div>
      ) : a.hats.length ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {a.hats.map((h) => (
            <span key={h} className="chip bg-glass-2 font-medium text-text-3">
              {h}
            </span>
          ))}
        </div>
      ) : null}
      <p className={`m-0 leading-[1.5] ${a.kind === "memo" ? "font-display text-[18px] tracking-[-0.01em]" : "text-[15px]"} ${a.kind === "refusal" ? "text-gold" : ""}`}>
        {shortText}
        {done ? null : <span className="typing" aria-hidden="true" />}
      </p>
      {done && a.body ? <p className="fade-up m-0 whitespace-pre-line text-[13.5px] leading-relaxed text-text-2">{a.body}</p> : null}
      {done && a.options?.length ? (
        <div className="fade-up overflow-x-auto rounded-[14px] border border-line-soft bg-glass px-1.5">
          <table className="glass-table w-full min-w-[560px] border-collapse text-[13px]">
            <thead>
              <tr>
                <th>Option</th>
                <th>Cost / mo</th>
                <th>Effect in</th>
                <th>Risk</th>
                <th>Pick</th>
              </tr>
            </thead>
            <tbody>
              {a.options.map((o) => (
                <tr key={o.name}>
                  <td className="font-medium">{o.name}</td>
                  <td className="num whitespace-nowrap text-text-2">{o.cost}</td>
                  <td className="text-text-2">{o.effect}</td>
                  <td className="text-[12px] text-text-2">{o.risk}</td>
                  <td>
                    <span className="chip" style={{ color: PICK_COLOR[o.pick], background: `color-mix(in srgb, ${PICK_COLOR[o.pick]} 16%, transparent)` }}>
                      {o.pick}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {done && (a.fastest || a.profitable) ? (
        <div className="fade-up grid gap-2.5 sm:grid-cols-2">
          {a.fastest ? (
            <div className={PANEL}>
              <span className="text-[12.5px] font-medium text-lime">Fastest route</span>
              <span className="text-[13px] text-text-2">{a.fastest}</span>
            </div>
          ) : null}
          {a.profitable ? (
            <div className={PANEL}>
              <span className="text-[12.5px] font-medium text-lilac">Most profitable</span>
              <span className="text-[13px] text-text-2">{a.profitable}</span>
            </div>
          ) : null}
        </div>
      ) : null}
      {done && a.risks?.length ? (
        <div className="fade-up flex flex-col gap-1.5">
          <span className="text-[12.5px] font-medium text-gold">Risks</span>
          {a.risks.map((r) => (
            <span key={r} className="text-[13px] text-text-2">
              {r}
            </span>
          ))}
        </div>
      ) : null}
      {done && a.measure?.length ? <span className="text-[12px] text-text-3">Measure: {a.measure.join(" · ")}</span> : null}
      {done && a.professional ? <span className="rounded-[12px] border border-gold/30 bg-gold/[0.08] px-3 py-2 text-[12.5px] text-gold">{a.professional}</span> : null}
      {done && a.unsourced.length ? <span className="rounded-[12px] border border-peach/30 bg-peach/[0.12] px-3 py-2 text-[12.5px] text-peach-2">Unsourced figures: {a.unsourced.join(", ")}. Treat them as judgment.</span> : null}
      <div className="flex flex-wrap items-center gap-3 border-t border-line-soft pt-3 text-[11.5px] text-text-3">
        <span>{m.model}</span>
        <span>${(m.costMinor / 100).toFixed(3)}</span>
        <span>{m.knowledgeVersion}</span>
        <button
          type="button"
          className="ml-auto font-medium text-lime transition-colors hover:text-text"
          onClick={(e) => {
            e.stopPropagation();
            onRemember();
          }}
        >
          Remember this
        </button>
      </div>
    </article>
  );
};

const ActionCard = ({ a, canDecide, onDone }: { a: ProposedAction; canDecide: boolean; onDone: () => void }) => {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const accept = async () => {
    setBusy(true);
    try {
      const r = await data.acceptAdvisorAction(a.id);
      toast(a.kind === "tasks" ? `${r.createdIds.length} tasks created` : a.kind === "decision" ? "Logged as a proposed decision" : "Draft saved", "good");
      onDone();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };
  const status = a.status !== "draft" ? <span className={`chip self-start capitalize ${a.status === "accepted" ? "bg-lime/15 text-lime" : "bg-glass-2 text-text-3"}`}>{a.status}</span> : null;
  if (a.kind === "tasks")
    return (
      <div className="flex flex-col gap-2">
        {a.tasks!.map((t, i) => (
          <div key={t.title} className="fade-up flex flex-col gap-0.5 rounded-[12px] bg-glass px-3 py-2.5 text-[13px]" style={{ animationDelay: `${i * 50}ms` }}>
            <span>{t.title}</span>
            <span className="text-[11.5px] text-text-3">
              {t.ownerName} · {t.hours} h · {t.due}
            </span>
          </div>
        ))}
        {status ?? (
          <div className="flex gap-2">
            <button type="button" className="btn-primary btn-sm flex-1" disabled={busy} onClick={accept}>
              Accept {a.tasks!.length} tasks
            </button>
            <button type="button" className="btn-outline btn-sm" onClick={() => data.dismissAdvisorAction(a.id).then(onDone)}>
              Dismiss
            </button>
          </div>
        )}
      </div>
    );
  return (
    <div className="flex flex-col gap-2 rounded-[12px] bg-glass p-3 text-[13px]">
      <span className="font-medium">{a.kind === "decision" ? a.decision!.title : a.document!.title}</span>
      {a.document ? <pre className="m-0 max-h-48 overflow-y-auto whitespace-pre-wrap font-sans text-[12px] text-text-2">{a.document.content}</pre> : null}
      {status ?? (
        <button type="button" className="btn-outline btn-sm" disabled={busy || (a.kind === "decision" && !canDecide)} onClick={accept}>
          {a.kind === "decision" ? "Log as proposed decision" : "Save draft"}
        </button>
      )}
    </div>
  );
};

/** Right panel for the selected answer: every tool call, the assumptions, and the proposed actions. */
const SidePanel = ({ m, actions, admin, onChange, reveal }: { m: AdvisorMessage | null; actions: ProposedAction[]; admin: boolean; onChange: () => void; reveal: boolean }) => {
  const toast = useToast();
  // Tool calls appear one by one, as they would while the answer streams.
  const progress = useProgress(m?.id ?? null, reveal && !!m, 140 * (m?.toolCalls.length ?? 0));
  const shown = Math.round(progress * (m?.toolCalls.length ?? 0));
  if (!m) return <p className="m-0 text-[13px] text-text-3">Select an answer to see the data it used.</p>;
  const mine = actions.filter((a) => a.messageId === m.id);
  const memo = m.answer?.kind === "memo";
  return (
    <div className="flex flex-col gap-3.5">
      <section aria-label="Data used" className="flex flex-col gap-2.5">
        <h2 className="m-0 text-[16px]">Data it used</h2>
        {m.toolCalls.slice(0, shown).map((c, i) => (
          <div key={i} className="pop-in flex gap-2.5 rounded-[12px] bg-glass px-3 py-2.5 text-[12px]">
            <span
              className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold"
              style={{ color: c.ok ? "var(--lime)" : "var(--coral)", background: `color-mix(in srgb, ${c.ok ? "var(--lime)" : "var(--coral)"} 16%, transparent)` }}
            >
              {c.ok ? "✓" : "✗"}
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="truncate font-mono text-text">{fmtCall(c.name, c.args)}</span>
              <span className="text-text-2">{c.summary}</span>
            </div>
          </div>
        ))}
        {shown < m.toolCalls.length ? <span className="typing text-[12px] text-text-3">Running tools… </span> : null}
        {!m.toolCalls.length ? <span className="text-[12px] text-text-3">No tools needed.</span> : null}
      </section>
      {m.answer?.assumptions.length ? (
        <section aria-label="Assumptions" className="flex flex-col gap-1.5 rounded-[14px] border border-gold/30 bg-gold/[0.06] p-3.5 text-[12.5px]">
          <span className="font-medium text-gold">Assumptions</span>
          {m.answer.assumptions.map((x) => (
            <span key={x.text} className="text-text-2">
              {x.text} <span className="text-text-3">· {x.source}</span>
            </span>
          ))}
        </section>
      ) : null}
      {mine.length || (memo && admin) ? (
        <section aria-label="Proposed actions" className={PANEL}>
          <span className="text-[13px] font-medium">Proposed actions</span>
          {mine.map((a) => (
            <ActionCard key={a.id} a={a} canDecide={admin} onDone={onChange} />
          ))}
          {memo && admin ? (
            <button
              type="button"
              className="btn-outline btn-sm"
              onClick={() => data.logMemoAsDecision(m.id).then(() => toast("Logged as a proposed decision", "good"), (e: Error) => toast(e.message, "error"))}
            >
              Log as proposed decision
            </button>
          ) : null}
          <span className="text-[11.5px] text-text-3">Nothing is created, sent or changed until a person accepts.</span>
        </section>
      ) : null}
    </div>
  );
};

/** /advisor and /advisor/:threadId (screen 26). */
const AdvisorPage = () => {
  const user = useUser();
  const toast = useToast();
  const navigate = useNavigate();
  const { threadId = null } = useParams();
  const [home, setHome] = useState<AdvisorHome | null>(null);
  const [view, setView] = useState<AdvisorThreadView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [role, setRole] = useState<AdvisorRole | "">("");
  const [pending, setPending] = useState<string | null>(null);
  const [fresh, setFresh] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  // "Ask about this" on a lead, deal or client opens here with the question filled in (sent only when you press Ask).
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    const ask = params.get("ask");
    if (!ask) return;
    setText(ask);
    setParams({}, { replace: true });
  }, [params, setParams]);
  const threadsChanged = async (deletedId?: string) => {
    setHome(await data.advisorHome());
    if (deletedId && deletedId === threadId) navigate("/advisor", { replace: true });
  };

  const loadHome = useCallback(async () => {
    try {
      if (user.role === "admin") await data.runAdvisorJobs();
      setHome(await data.advisorHome());
    } catch (e) {
      setError((e as Error).message);
    }
  }, [user.role]);
  const loadThread = useCallback(async () => {
    if (!threadId) return setView(null);
    try {
      setView(await data.getAdvisorThread(threadId));
    } catch (e) {
      toast((e as Error).message, "error");
      navigate("/advisor", { replace: true });
    }
  }, [threadId, navigate, toast]);
  useEffect(() => {
    loadHome();
  }, [loadHome]);
  useEffect(() => {
    loadThread();
    setSelectedId(null);
  }, [loadThread]);
  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [view?.messages.length, pending]);

  usePageChrome({ context: "AI CO-FOUNDER · ADVISES, NEVER ACTS ALONE", action: { label: "New question", to: "/advisor" } });

  const answers = useMemo(() => view?.messages.filter((m) => m.role === "assistant") ?? [], [view]);
  const selected = answers.find((m) => m.id === selectedId) ?? answers[answers.length - 1] ?? null;

  const send = async (q = text) => {
    const question = q.trim();
    if (!question || pending) return;
    setPending(question);
    setText("");
    try {
      const r = await data.askAdvisor({ threadId: threadId ?? undefined, text: question, roleHint: role || null });
      setFresh(r.message.id);
      setSelectedId(r.message.id);
      if (r.threadId !== threadId) navigate(`/advisor/${r.threadId}`);
      else await loadThread();
      setHome(await data.advisorHome());
    } catch (e) {
      toast((e as Error).message, "error");
      setText(question);
    } finally {
      setPending(null);
    }
  };
  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  };
  const remember = async (m: AdvisorMessage) => {
    const fact = window.prompt("Fact for the AI co-founder to remember (an admin approves it):", m.answer?.short ?? "");
    if (!fact?.trim()) return;
    try {
      await data.rememberFromMessage(m.id, fact);
      toast(user.role === "admin" ? "Draft fact added: approve it under Memory" : "Sent to an admin for approval", "good");
      setHome(await data.advisorHome());
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  if (error) return <EmptyState title={error} />;
  if (!home) return <SkeletonRows rows={8} />;

  const userBubble = "fade-up max-w-[80%] self-end rounded-[18px_18px_4px_18px] bg-text px-4 py-3 text-[14px] text-bg";

  return (
    <div className="grid grid-cols-1 items-start gap-[18px] lg:grid-cols-[minmax(0,300px)_minmax(0,1fr)] 2xl:grid-cols-[minmax(0,280px)_minmax(0,1fr)_300px]">
      <aside className="card hidden flex-col gap-3 p-3.5 lg:flex">
        <Threads home={home} activeId={threadId} onPick={() => undefined} onChanged={threadsChanged} />
        <MemoryReview home={home} onChange={loadHome} />
      </aside>
      <Drawer open={drawer} onClose={() => setDrawer(false)} title="Threads">
        <div className="flex flex-col gap-4 p-[22px]">
          <Threads home={home} activeId={threadId} onPick={() => setDrawer(false)} onChanged={threadsChanged} />
          <MemoryReview home={home} onChange={loadHome} />
        </div>
      </Drawer>

      <section
        aria-label="Conversation"
        className="card flex min-h-[560px] min-w-0 flex-col gap-[18px] p-[22px]"
        style={{ background: "linear-gradient(160deg,color-mix(in srgb,var(--blue) 10%,transparent),var(--glass))" }}
      >
        <div className="flex flex-wrap items-center gap-2 lg:hidden">
          <button type="button" className="btn-outline btn-sm" onClick={() => setDrawer(true)}>
            Threads · {home.threads.length}
          </button>
          <Link to="/advisor" className="btn-ghost h-9 px-2 text-[12.5px]">
            New question
          </Link>
        </div>
        <div className="flex items-center gap-3.5">
          <span className="grid h-[52px] w-[52px] shrink-0 place-items-center rounded-[16px] bg-blue text-[#141311]">
            <Icon d={ICONS.sparkle} size={26} />
          </span>
          <div className="min-w-0">
            <h1 className="m-0 text-[clamp(24px,3vw,32px)] leading-tight">Ask anything about the business</h1>
            <p className="m-0 text-[13px] text-text-3">
              Answers use the company files and live Atlas data you're allowed to see. Every number shows its source; nothing is sent, paid, priced or signed without a person.
            </p>
          </div>
        </div>

        <div className="flex flex-1 flex-col gap-3.5">
          {!view && !pending ? (
            <div className="flex flex-1 flex-col justify-end gap-3.5">
              <p className="fade-up m-0 font-display text-[22px] tracking-[-0.02em] text-text-2">What should we decide?</p>
              <div className="flex flex-wrap gap-2">
                {EXAMPLES.map((q, i) => (
                  <button
                    key={q}
                    type="button"
                    className="fade-up h-9 rounded-full border border-line-strong px-3.5 text-left text-[12.5px] font-medium text-text-2 transition-[color,border-color,background-color,transform] duration-200 hover:-translate-y-0.5 hover:border-lime/45 hover:bg-lime/10 hover:text-lime active:scale-95"
                    style={{ animationDelay: `${200 + i * 50}ms` }}
                    onClick={() => send(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {view?.messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className={userBubble}>
                {m.roleHint ? <span className="mr-2 text-[12px] font-semibold opacity-60">As {m.roleHint}</span> : null}
                {m.content}
              </div>
            ) : (
              <div key={m.id} className="flex flex-col gap-3">
                <AnswerCard m={m} selected={selected?.id === m.id} onSelect={() => setSelectedId(m.id)} fresh={fresh === m.id} onRemember={() => remember(m)} />
                {/* On narrow screens the panel sits under its answer. */}
                {selected?.id === m.id ? (
                  <div className="mini 2xl:hidden">
                    <SidePanel m={m} actions={view.actions} admin={user.role === "admin"} onChange={loadThread} reveal={fresh === m.id} />
                  </div>
                ) : null}
              </div>
            ),
          )}
          {pending ? (
            <>
              <div className={userBubble}>{pending}</div>
              <div className="fade-up max-w-[88%] rounded-[18px_18px_18px_4px] border border-line bg-glass-2 px-4 py-3.5 text-[14px] text-text-3">
                Reading the files and running tools as you… <span className="typing" aria-hidden="true" />
              </div>
            </>
          ) : null}
          <div ref={endRef} />
        </div>

        {home.blocked ? (
          <p className="m-0 rounded-[12px] border border-gold/30 bg-gold/[0.08] px-3.5 py-2.5 text-[12.5px] text-gold">
            The monthly AI cap (€{home.capMinor / 100}) is reached. Questions start again next month, or an admin raises the cap.
          </p>
        ) : null}
        {home.can.roles.length ? (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] text-text-3">Role</span>
            <div role="radiogroup" aria-label="Role" className="seg">
              <button type="button" role="radio" aria-checked={role === ""} className={role === "" ? "on" : ""} onClick={() => setRole("")}>
                All roles
              </button>
              {home.can.roles.map((r) => (
                <button key={r} type="button" role="radio" aria-checked={role === r} className={role === r ? "on" : ""} onClick={() => setRole(r)}>
                  {r}
                </button>
              ))}
            </div>
          </div>
        ) : null}
        <form
          className="flex items-end gap-2.5"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <label className="flex min-h-[52px] flex-1 items-center rounded-[26px] border border-line bg-glass-2 px-[18px] transition-[border-color,box-shadow] duration-200 focus-within:border-lime/50 focus-within:shadow-[0_0_0_4px_color-mix(in_srgb,var(--lime)_10%,transparent)]">
            <textarea
              aria-label="Ask the AI co-founder"
              className="max-h-40 min-h-[24px] w-full resize-none border-0 bg-transparent py-3.5 text-[14px] text-text outline-none placeholder:text-text-3"
              rows={1}
              placeholder="Ask about pricing, cash, hiring, a client, a risk…"
              value={text}
              disabled={home.blocked}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKey}
            />
          </label>
          <button type="submit" aria-label="Send" className="btn-primary h-[52px] w-[52px] shrink-0 justify-center px-0 text-[18px]" disabled={!text.trim() || !!pending || home.blocked}>
            →
          </button>
        </form>
        <span className="text-[11.5px] text-text-3">
          Knowledge: {home.knowledgeVersion} · AI this month €{(home.spendMinor / 100).toFixed(2)} of €{home.capMinor / 100}
        </span>
      </section>

      <aside className="card hidden p-[22px] 2xl:block">
        <SidePanel m={selected} actions={view?.actions ?? []} admin={user.role === "admin"} onChange={loadThread} reveal={fresh === selected?.id} />
      </aside>
    </div>
  );
};

const AdvisorModule = () => (
  <Routes>
    <Route index element={<AdvisorPage />} />
    <Route path=":threadId" element={<AdvisorPage />} />
  </Routes>
);

export default AdvisorModule;
