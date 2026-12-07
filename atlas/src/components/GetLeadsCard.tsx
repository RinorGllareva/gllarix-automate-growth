import { useEffect, useRef, useState } from "react";
import { useToast } from "@/components/ui/overlay";
import { LIST_LABEL, type ListType } from "@/config/leads";
import { count } from "@/lib/format";
import { rv } from "@/lib/motion";
import {
  asListType,
  leadGen,
  leadToRow,
  LEADGEN_HEADERS,
  autoStartLeadGen,
  CAN_AUTOSTART,
  loadLeadGenSettings,
  readyToImport,
  saveLeadGenSettings,
  STAGE_LABEL,
  type LeadGenIndustry,
  type LeadGenJob,
  type LeadGenSettings,
} from "@/services/leadGen";

export interface LeadGenBatch {
  jobId: string;
  fileName: string;
  sourceName: string;
  headers: string[];
  rows: Record<string, string>[];
  listType: ListType;
}

const POLL_MS = 3000;

/**
 * "Get leads": runs Gllarix Lead Gen on this PC (visible Chrome, Google Maps, then each business's website)
 * and hands the cleaned leads to the import, so they go through the same duplicate and opt-out checks as a file.
 */
const GetLeadsCard = ({ onLeads, autoStart = CAN_AUTOSTART }: { onLeads: (batch: LeadGenBatch) => void; autoStart?: boolean }) => {
  const toast = useToast();
  const [settings, setSettings] = useState<LeadGenSettings>(loadLeadGenSettings);
  const [showSettings, setShowSettings] = useState(() => !loadLeadGenSettings().key);
  const [online, setOnline] = useState<boolean | null>(null);
  const [industries, setIndustries] = useState<LeadGenIndustry[]>([]);
  const [industry, setIndustry] = useState("home_services");
  const [city, setCity] = useState("");
  const [max, setMax] = useState("100");
  const [job, setJob] = useState<LeadGenJob | null>(null);
  const [pending, setPending] = useState<LeadGenJob[]>([]);
  const [busy, setBusy] = useState(false);
  const [starting, setStarting] = useState(false);
  const timer = useRef<number | null>(null);

  const connect = async (s = settings): Promise<boolean> => {
    try {
      await leadGen.health(s);
      const list = s.key ? await leadGen.industries(s) : [];
      setIndustries(list);
      setOnline(true);
      // Pick up a job that is still running (e.g. after a page reload).
      if (s.key) {
        const recent = await leadGen.jobs(s);
        const active = recent.find((j) => j.status === "queued" || j.status === "running");
        if (active) setJob(active);
        setPending(readyToImport(recent));
      }
      return true;
    } catch {
      setOnline(false);
      return false;
    }
  };

  useEffect(() => {
    connect();
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Poll the job until it finishes.
  useEffect(() => {
    if (!job || !["queued", "running"].includes(job.status)) return;
    timer.current = window.setTimeout(async () => {
      try {
        setJob(await leadGen.job(settings, job.id));
      } catch (e) {
        toast((e as Error).message, "error");
      }
    }, POLL_MS);
    return () => {
      if (timer.current) window.clearTimeout(timer.current);
    };
  }, [job, settings, toast]);

  const save = () => {
    saveLeadGenSettings(settings);
    setShowSettings(false);
    connect(settings);
  };

  const start = async () => {
    if (city.trim().length < 2) return toast("Type a city, e.g. Austin, TX or Berlin, Germany.", "error");
    setBusy(true);
    try {
      if (!online && autoStart) {
        // Local Atlas: start Lead Gen on this laptop first, then search.
        setStarting(true);
        await autoStartLeadGen(settings);
        if (!(await connect(settings))) throw new Error("Lead Gen started but refused the connection. Check the API key in Settings.");
      }
      setJob(await leadGen.start(settings, { industry, city: city.trim(), max_results: Math.min(300, Math.max(1, Number(max) || 100)) }));
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
      setStarting(false);
    }
  };

  const review = async (target: LeadGenJob | null = job) => {
    if (!target) return;
    setBusy(true);
    try {
      const got = await leadGen.leads(settings, target.id);
      if (!got.leads.length) {
        toast("No new leads in this run: everything found was already sent or had no phone or email.", "info");
        return;
      }
      const listType = asListType(got.atlas_list);
      onLeads({
        jobId: target.id,
        fileName: `lead-gen-${target.id}.json`,
        sourceName: `Lead Gen · ${LIST_LABEL[listType]} · ${got.city}`,
        headers: LEADGEN_HEADERS,
        rows: got.leads.map(leadToRow),
        listType,
      });
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const running = job && ["queued", "running"].includes(job.status);
  const c = job?.counts ?? {};

  return (
    <section aria-label="Get leads" className="card flex flex-col gap-4 p-[22px]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-3">
          <span className="grid h-[38px] w-[38px] shrink-0 place-items-center rounded-[12px] text-[15px] font-bold" style={{ background: "var(--cream)", color: "#141311" }} aria-hidden="true">
            G
          </span>
          <span className="flex min-w-0 flex-col">
            <h2 className="m-0 text-[16px]">Get leads</h2>
            <span className="text-[12.5px] text-text-3">Google Maps, then each business's website</span>
          </span>
        </span>
        <span className="flex items-center gap-3">
          <span className={`chip ${online ? "bg-mint/15 text-mint" : online === false ? "bg-gold/[0.18] text-gold" : "bg-glass-2 text-text-3"}`}>
            <span className={`h-1.5 w-1.5 rounded-full bg-current ${online || starting ? "animate-pulse" : ""}`} aria-hidden="true" />
            {starting ? "Starting Lead Gen…" : online ? "Lead Gen running" : online === false ? (autoStart ? "Starts when you click" : "Lead Gen offline") : "Checking…"}
          </span>
          <button type="button" className="btn-ghost text-[12.5px]" aria-expanded={showSettings} onClick={() => setShowSettings(!showSettings)}>
            Settings
          </button>
        </span>
      </div>

      {showSettings ? (
        <div className="mini fade-up flex flex-col gap-3 text-[13px]">
          <span className="text-text-2">
            Start it on this PC with <code className="kbd font-mono">python run_server.py</code> in the atlas/leadgen folder. The key is LEADGEN_API_KEY in its .env file; it stays in
            this browser.
          </span>
          <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
            <label className="flex flex-col gap-1.5">
              <span className="field-label">Address</span>
              <input className="input" value={settings.url} onChange={(e) => setSettings({ ...settings, url: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="field-label">API key</span>
              <input className="input" type="password" autoComplete="off" value={settings.key} onChange={(e) => setSettings({ ...settings, key: e.target.value })} />
            </label>
            <button type="button" className="btn-outline self-end" onClick={save}>
              Save and connect
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col gap-4">
        {running ? (
          <div className="fade-up flex flex-col gap-3 text-[13px]">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span>
                {STAGE_LABEL[job.stage] ?? job.stage}
                {job.detail ? <span className="text-text-3"> · {job.detail}</span> : null}
              </span>
              <button type="button" className="btn-ghost text-[12.5px] !text-peach-2 hover:!text-text" onClick={async () => setJob(await leadGen.cancel(settings, job.id).catch(() => job))}>
                Cancel
              </button>
            </div>
            <div className="track">
              <div className="h-full w-1/3 animate-pulse rounded-full bg-lime" />
            </div>
            <span className="text-[12px] text-text-3">
              A Chrome window opens on this PC. If Google shows a captcha, solve it there; otherwise the search is skipped after a few minutes.
            </span>
            {job.log.length ? (
              <pre className="m-0 max-h-32 overflow-auto whitespace-pre-wrap rounded-[14px] border border-line-soft bg-glass px-3.5 py-2.5 font-mono text-[11px] text-text-3">{job.log.slice(-6).join("\n")}</pre>
            ) : null}
          </div>
        ) : job && job.status === "done" ? (
          <div className="pop-in flex flex-col gap-3 rounded-[18px] border border-lime/30 bg-lime/[0.06] p-4 text-[13px]">
            <span>
              <b className="font-medium">{job.spec.city}</b> · <span className="num font-medium text-lime">{count(c.ready ?? 0)}</span> new leads ready · {count(c.scraped ?? 0)} found · {count(c.already_sent ?? 0)} already sent ·{" "}
              {count(c.rejected ?? 0)} without phone or email · {count(c.with_email ?? 0)} with email
            </span>
            {Object.keys(job.skipped_sources).length ? (
              <span className="text-[12px] text-gold">Skipped: {Object.entries(job.skipped_sources).map(([k, v]) => `${k} (${v.slice(0, 80)})`).join(" · ")}</span>
            ) : null}
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" className="btn-primary btn-sm" disabled={busy || !c.ready} onClick={() => review()}>
                Review and import {count(c.ready ?? 0)} leads →
              </button>
              <button type="button" className="btn-ghost" onClick={() => setJob(null)}>
                New search
              </button>
            </div>
          </div>
        ) : (
          <>
            {job && job.status !== "done" ? (
              <span role="alert" className="text-[13px] text-coral">
                Last run {job.status}
                {job.error ? `: ${job.error}` : "."}
              </span>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_120px_auto]">
              <label className="flex flex-col gap-1.5">
                <span className="field-label">Industry</span>
                <select className="input" value={industry} onChange={(e) => setIndustry(e.target.value)}>
                  {(industries.length ? industries : [{ key: "home_services", label: "Home services", atlas_list: "trades", queries: [] }]).map((i) => (
                    <option key={i.key} value={i.key}>
                      {i.label} → {LIST_LABEL[asListType(i.atlas_list)]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="field-label">City</span>
                <input className="input" placeholder="Austin, TX · Berlin, Germany" value={city} onChange={(e) => setCity(e.target.value)} onKeyDown={(e) => e.key === "Enter" && start()} />
              </label>
              <label className="flex flex-col gap-1.5">
                <span className="field-label">Per source</span>
                <input className="input" inputMode="numeric" value={max} onChange={(e) => setMax(e.target.value)} />
              </label>
              <button type="button" className="btn-primary self-end" disabled={(!online && !autoStart) || !settings.key || busy} onClick={start}>
                {starting ? "Starting…" : "Get leads"}
              </button>
            </div>
            <span className="text-[12px] text-text-3">
              Takes about 10–25 minutes for 100 per source. Businesses already imported are skipped, so running the same city again finds new ones only.
            </span>
          </>
        )}
      </div>

      {pending.filter((p) => p.id !== job?.id).length ? (
        <div className="flex flex-col gap-1.5 border-t border-line-soft pt-4">
          <span className="label-caps mb-1">Ready to import</span>
          {pending
            .filter((p) => p.id !== job?.id)
            .map((p, i) => (
              <div
                key={p.id}
                className="rv flex items-center justify-between gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition-[background-color,transform] duration-200 hover:translate-x-1 hover:bg-glass-2"
                style={rv(i * 0.5)}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <span className="grid h-7 min-w-7 shrink-0 place-items-center rounded-full px-1.5 text-[12px] font-bold" style={{ background: "var(--lime)", color: "#141311" }}>
                    {count(p.counts.ready ?? 0)}
                  </span>
                  <span className="min-w-0 truncate">
                    {LIST_LABEL[asListType(p.atlas_list)]} · {p.spec.city} · <span className="num">{count(p.counts.ready ?? 0)}</span> new
                  </span>
                </span>
                <button type="button" className="btn-ghost shrink-0 text-[12.5px]" disabled={busy} onClick={() => review(p)}>
                  Review and import →
                </button>
              </div>
            ))}
        </div>
      ) : null}
    </section>
  );
};

export default GetLeadsCard;
