import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/components/ui/overlay";
import { EmptyState, SkeletonRows } from "@/components/ui/primitives";
import { data, type JobRun, type SourcesOverview } from "@/data";
import { rv } from "@/lib/motion";

const STATUS_CLS: Record<JobRun["status"], string> = { running: "chip bg-blue/20 text-blue", succeeded: "chip bg-lime/15 text-lime", failed: "chip bg-peach/20 text-peach-2", capped: "chip bg-gold/[0.18] text-gold" };
const when = (iso: string) => new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const usd = (minor: number) => `$${(minor / 100).toFixed(2)}`;

/** Admin › Background jobs (admin/08_BACKGROUND_JOBS.md): list build and enrichment, with runs, logs, retry and pause. */
const JobsSection = () => {
  const [o, setO] = useState<SourcesOverview | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const load = useCallback(() => data.sourcesOverview().then(setO, (e: Error) => setError(e.message)), []);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (key: string, fn: () => Promise<unknown>, done: string) => {
    setBusy(key);
    try {
      await fn();
      toast(done, "good");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(null);
      load();
    }
  };

  if (error) return <EmptyState title={error} />;
  if (!o) return <SkeletonRows rows={6} />;

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0 flex-[1_1_480px]">
          <h1 className="page-title m-0">Background jobs</h1>
          <p className="mb-0 mt-2 max-w-[660px] text-[14px] text-text-3">
            Other jobs (queue build, email sender, billing and usage import) run from their own screens in demo mode; in Supabase mode they're pg_cron Edge Functions and report here too.
          </p>
        </div>
      </header>

      <section aria-label="Queue shortfalls" className="card flex flex-col gap-1.5 p-[22px]">
        <h2 className="m-0 pb-2 text-[16px]">Queue shortfalls · what the list build tops up</h2>
        {o.shortfalls.map((s, i) => (
          <div key={s.ownerId} className="rv flex flex-wrap items-center justify-between gap-3 rounded-[14px] bg-glass px-3 py-2 text-[13px] transition hover:translate-x-1 hover:bg-glass-2" style={rv(i)}>
            <span>
              {s.name} <span className="text-text-3">· {s.listType}</span>
            </span>
            <span className="flex items-center gap-4">
              <span className={`chip num ${s.shortfall ? "bg-gold/[0.18] text-gold" : "bg-lime/15 text-lime"}`}>{s.shortfall ? `${s.shortfall} short` : "full"}</span>
              {s.shortfall ? (
                <button
                  type="button"
                  className="btn-outline btn-sm"
                  disabled={!!busy}
                  onClick={() =>
                    act(`lb-${s.ownerId}`, () => data.runListBuild({ ownerId: s.ownerId }), `List build ran for ${s.name}`)
                  }
                >
                  {busy === `lb-${s.ownerId}` ? "Running…" : "Top up"}
                </button>
              ) : null}
            </span>
          </div>
        ))}
      </section>

      <section aria-label="Job types" className="grid grid-cols-[repeat(auto-fit,minmax(min(420px,100%),1fr))] gap-3.5">
        {o.jobs.map((j) => (
          <div key={j.type} className="card hov flex flex-col gap-3.5 p-[22px] text-[13px]">
            <span className="flex min-w-[220px] flex-1 flex-col gap-0.5">
              <span className="font-display text-[17px] font-medium">{j.label}</span>
              {j.paused ? <span className="text-[12px] text-gold">Paused · {j.pausedReason}</span> : <span className="text-[12px] text-text-3">{j.type === "list_build" ? "Runs after the 05:00 queue build" : "Runs nightly"}</span>}
            </span>
            <span className="flex flex-wrap gap-x-5 gap-y-1 text-[12px] text-text-2">
              <span>
                Last run <span className="num text-text">{j.lastRun ? when(j.lastRun.startedAt) : "never"}</span>
              </span>
              {j.lastRun ? (
                <>
                  <span className={STATUS_CLS[j.lastRun.status]}>
                    {j.lastRun.status}
                    {j.consecutiveFailures >= 2 ? ` · ${j.consecutiveFailures} in a row` : ""}
                  </span>
                  <span className="num">{j.lastRun.durationMs} ms</span>
                  <span className="num">{j.lastRun.items} items</span>
                  <span className="num">{usd(j.lastRun.costMinor)}</span>
                </>
              ) : null}
            </span>
            <span className="flex gap-2">
              <button
                type="button"
                className="btn-light btn-sm"
                disabled={!!busy || j.paused}
                onClick={() =>
                  act(j.type, () => (j.type === "list_build" ? data.runListBuild() : data.runEnrichment()), j.type === "list_build" ? "List build finished" : "Enrichment finished")
                }
              >
                {busy === j.type ? "Running…" : "Run now"}
              </button>
              <button type="button" className="btn-outline btn-sm" disabled={!!busy} onClick={() => act(`p-${j.type}`, () => data.setJobPaused(j.type, !j.paused), j.paused ? "Resumed" : "Paused")}>
                {j.paused ? "Resume" : "Pause"}
              </button>
            </span>
          </div>
        ))}
      </section>

      <section aria-label="Runs" className="card flex flex-col px-3.5 pb-2.5 pt-[18px]">
        <h2 className="m-0 px-1.5 pb-2 text-[16px]">Runs</h2>
        {o.runs.length ? (
          o.runs.map((r, i) => (
            <div key={r.id} className="fade-up border-t border-line-soft" style={{ animationDelay: `${150 + Math.min(i, 20) * 30}ms` }}>
              <button type="button" onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id} className="flex w-full flex-wrap items-center justify-between gap-3 rounded-[12px] px-2 py-[11px] text-left text-[13.5px] transition-colors hover:bg-glass">
                <span>
                  {r.type === "list_build" ? "List build" : "Enrichment"} <span className="text-text-3">· {r.trigger}{r.retryOf ? " of a failed run" : ""}</span>
                </span>
                <span className="flex items-center gap-4">
                  <span className="num text-text-2">{when(r.startedAt)}</span>
                  <span className="num">{r.items} items</span>
                  <span className="num">{usd(r.costMinor)}</span>
                  <span className={STATUS_CLS[r.status]}>{r.status}</span>
                </span>
              </button>
              {open === r.id ? (
                <div className="fade-up mx-2 mb-2.5 flex flex-col gap-1.5 rounded-[14px] border border-line-soft bg-inset px-4 py-3 font-mono text-[12px] text-text-2">
                  {r.log.map((line, i) => (
                    <span key={i}>{line}</span>
                  ))}
                  {r.error ? <span className="text-coral">Error: {r.error}</span> : null}
                  {r.status === "failed" || r.status === "capped" ? (
                    <button type="button" className="btn-outline btn-sm mt-2 self-start font-sans" disabled={!!busy} onClick={() => act(`r-${r.id}`, () => data.retryJobRun(r.id), "Retried")}>
                      Retry
                    </button>
                  ) : null}
                </div>
              ) : null}
            </div>
          ))
        ) : (
          <p className="m-0 px-2 py-6 text-[13px] text-text-2">No runs yet. Run the list build to top up queue shortfalls.</p>
        )}
      </section>
    </div>
  );
};

export default JobsSection;
