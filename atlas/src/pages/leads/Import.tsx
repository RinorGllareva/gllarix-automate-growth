import { useEffect, useMemo, useState, type DragEvent } from "react";
import { Link } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { parseTable } from "@/services/fileParse";
import { usePageChrome } from "@/components/shell/PageChrome";
import { useToast } from "@/components/ui/overlay";
import { EmptyState } from "@/components/ui/primitives";
import { countryLabel, LAWFUL_BASES, LIST_LABEL, LIST_TYPES, type ListType } from "@/config/leads";
import GetLeadsCard, { type LeadGenBatch } from "@/components/GetLeadsCard";
import { leadGen, LEADGEN_MAPPING, loadLeadGenSettings } from "@/services/leadGen";
import { data, type ImportJob, type User } from "@/data";
import { CSV_TEMPLATES } from "@/config/leadSources";
import { QUEUE } from "@/config/queue";
import { count, downloadText, tableDate } from "@/lib/format";
import { CountUp, rv } from "@/lib/motion";
import {
  autoMap,
  failedRowsCsv,
  IMPORT_FIELDS,
  mappingErrors,
  MAX_BYTES,
  MAX_ROWS,
  normalizeRow,
  planImport,
  type ColumnMapping,
  type DuplicateDecision,
  type ImportField,
  type ImportPlan,
} from "@/services/importPlan";
import { Forbidden } from "@/pages/StatusPages";

type Step = 1 | 2 | 3 | 4;
const STEP_LABELS = ["Upload", "Map columns", "Review duplicates", "Assign and import"];

interface Parsed {
  fileName: string;
  headers: string[];
  rows: Record<string, string>[];
  seconds: number;
}

const Stepper = ({ step, marks }: { step: Step; marks: string[] }) => (
  <ol aria-label="Steps" className="m-0 grid list-none grid-cols-2 gap-2.5 p-0 lg:grid-cols-4">
    {STEP_LABELS.map((label, i) => {
      const n = (i + 1) as Step;
      const state = n < step ? "done" : n === step ? "current" : "todo";
      return (
        <li
          key={label}
          aria-current={state === "current" ? "step" : undefined}
          className={`rv flex h-[56px] items-center gap-3 rounded-[18px] border px-3.5 text-[13.5px] transition-[background-color,border-color,color] duration-300 ${
            state === "current" ? "border-lime/45 bg-lime/10 text-text" : state === "done" ? "border-line bg-glass text-text-3" : "border-line-soft bg-glass text-text-2"
          }`}
          style={rv(i * 0.6)}
        >
          <span
            className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-[12.5px] font-bold transition-colors duration-300 ${
              state === "todo" ? "border border-line-strong text-text-3" : "text-[#141311]"
            }`}
            style={state === "todo" ? undefined : { background: "var(--lime)" }}
          >
            {state === "done" ? "✓" : n}
          </span>
          <span className="truncate font-medium">{label}</span>
          <span className={`ml-auto shrink-0 text-[12px] ${state === "current" ? "text-lime" : "text-text-3"}`}>{state === "current" ? marks[i] : ""}</span>
        </li>
      );
    })}
  </ol>
);

const Stat = ({ label, value, tone }: { label: string; value: number; tone: string }) => (
  <div className="card hov flex flex-col p-[22px]">
    <span className="text-[12.5px] text-text-3">{label}</span>
    <span className={`my-1.5 font-display text-[38px] font-medium leading-[1.05] tracking-[-0.03em] tabular-nums ${tone}`}>
      <CountUp value={count(value)} />
    </span>
  </div>
);

const Import = () => {
  const user = useUser();
  const toast = useToast();
  const [step, setStep] = useState<Step>(1);
  const [parsed, setParsed] = useState<Parsed | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [sourceName, setSourceName] = useState("");
  const [defaultCountry, setDefaultCountry] = useState("US");
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const [decisions, setDecisions] = useState<Record<number, DuplicateDecision>>({});
  const [users, setUsers] = useState<User[]>([]);
  const [ownerId, setOwnerId] = useState("");
  const [listType, setListType] = useState<ListType>("trades");
  const [lawfulBasis, setLawfulBasis] = useState<string>(LAWFUL_BASES[0]);
  const [suppressedMode, setSuppressedMode] = useState<"suppress" | "skip">("suppress");
  const [cadence, setCadence] = useState<string>("default");
  const [report, setReport] = useState<ImportJob | null>(null);
  const [running, setRunning] = useState(false);
  const [history, setHistory] = useState<ImportJob[]>([]);
  const [dragging, setDragging] = useState(false);
  /** Set while the rows come from a Lead Gen job: its list wins, and the job is told what was imported. */
  const [batch, setBatch] = useState<LeadGenBatch | null>(null);

  const refreshHistory = () => data.listImports().then(setHistory).catch(() => undefined);
  useEffect(() => {
    data.listUsers().then(setUsers);
    refreshHistory();
  }, []);

  usePageChrome({
    context: parsed ? `Leads / import · ${parsed.fileName} · ${count(parsed.rows.length)} rows` : "Leads / import",
    action: { label: "Back to leads", to: "/leads" },
  });

  const normalized = useMemo(
    () => (parsed ? parsed.rows.map((r, i) => normalizeRow(r, i + 1, mapping, defaultCountry)) : []),
    [parsed, mapping, defaultCountry],
  );

  if (user.role !== "admin") return <Forbidden />;

  const onFile = (file: File | undefined) => {
    setParseError(null);
    if (!file) return;
    setBatch(null);
    if (file.size > MAX_BYTES) return setParseError("That file is over 20 MB. Split it and import the parts.");
    const started = performance.now();
    // CSV, Excel (.xlsx) or JSON: the same reader as the Import Center.
    parseTable(file).then(
      async ({ headers, rows }) => {
        if (!headers.length || !rows.length) return setParseError("That file has no rows we can read. Check it has a header row.");
        if (rows.length > MAX_ROWS) return setParseError(`That file has ${count(rows.length)} rows; the limit is ${count(MAX_ROWS)}.`);
        const src = sourceName || file.name.replace(/\.(csv|xlsx|json)$/i, "");
        setParsed({ fileName: file.name, headers, rows, seconds: (performance.now() - started) / 1000 });
        // A mapping saved for this source wins over matching by name (HubSpot, Pipedrive, Apollo and Notion names are built in).
        const saved = await data.getImportMapping("lead", src).catch(() => null);
        const auto = autoMap(headers);
        setMapping(saved ? (Object.fromEntries(headers.map((h) => [h, h in saved ? saved[h] : auto[h]])) as ColumnMapping) : auto);
        if (!sourceName) setSourceName(src);
        setPlan(null);
        setReport(null);
        setStep(2);
      },
      (err: Error) => setParseError(`Couldn't read the file: ${err.message}`),
    );
  };

  const onLeadGen = (b: LeadGenBatch) => {
    setBatch(b);
    setParsed({ fileName: b.fileName, headers: b.headers, rows: b.rows, seconds: 0 });
    setMapping(LEADGEN_MAPPING);
    setSourceName(b.sourceName);
    setPlan(null);
    setReport(null);
    setStep(2);
  };

  const buildPlan = async () => {
    const ctx = await data.dedupContext();
    const next = planImport(normalized, ctx);
    setPlan(next);
    // Suggest merging near-certain matches; everything else defaults to "keep both".
    setDecisions(Object.fromEntries(next.possible.filter((p) => p.score >= 95).map((p) => [p.row.row, "merge" as const])));
    const developers = next.candidates.filter((r) => r.industry === "property_developer").length;
    setListType(batch ? batch.listType : developers > next.candidates.length / 2 ? "developers" : "trades");
    setStep(3);
  };

  const run = async () => {
    if (!plan || !parsed) return;
    setRunning(true);
    try {
      await data.saveImportMapping("lead", sourceName || parsed.fileName, mapping).catch(() => undefined);
      const job = await data.commitImport({
        fileName: parsed.fileName,
        sourceName,
        plan,
        decisions,
        ownerId: ownerId || null,
        listType,
        lawfulBasis,
        suppressedMode,
        cadenceId: cadence === "default" ? undefined : cadence === "none" ? null : cadence,
      });
      setReport(job);
      refreshHistory();
      if (batch) {
        // Lead Gen remembers these businesses, so the next run of the same city only brings new ones.
        await leadGen.ack(loadLeadGenSettings(), batch.jobId).catch(() => toast("Imported, but Lead Gen couldn't be told; the next run may show some of these again.", "info"));
        setBatch(null);
      }
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setRunning(false);
    }
  };

  const undo = async (job: ImportJob) => {
    try {
      const r = await data.undoImport(job.id);
      toast(`Undone · removed ${r.removed} leads${r.kept ? `, kept ${r.kept} that were already worked on` : ""}`, "good");
      refreshHistory();
      if (report?.id === job.id) setReport({ ...job, undoneAt: new Date().toISOString() });
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const errors = mappingErrors(mapping);
  const merges = plan ? plan.possible.filter((p) => decisions[p.row.row] === "merge").length : 0;
  const suppressedCount = plan?.suppressedRows.length ?? 0;
  const toCreate = plan ? plan.candidates.length - merges - (suppressedMode === "skip" ? suppressedCount : 0) : 0;
  const owners = users.filter((u) => ["admin", "bdr", "closer"].includes(u.role) && u.active);
  const usedFields = new Set(Object.values(mapping).filter(Boolean));

  const marks = [
    parsed ? `${count(parsed.rows.length)} rows` : "",
    errors.length ? "Needs mapping" : "Ready",
    plan ? `${plan.possible.length} to check` : "",
    plan ? `${count(toCreate)} new` : "",
  ];

  return (
    <div className="flex flex-col gap-[18px]">
      <section className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="flex min-w-0 flex-col">
          <h1 className="page-title m-0">Import leads</h1>
          <p className="m-0 mt-2 max-w-[660px] text-[14px] text-text-3">
            {parsed
              ? `${sourceName || parsed.fileName} · ${count(parsed.rows.length)} rows · parsed in ${parsed.seconds < 1 ? "under 1" : parsed.seconds.toFixed(1)} s`
              : "CSV import · up to 50,000 rows · 20 MB"}
          </p>
        </div>
        <span className="flex-1" />
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12.5px] text-text-3">
          CSV templates for licensed or manual lists:
          {Object.values(CSV_TEMPLATES).map((t) => (
            <button
              key={t.fileName}
              type="button"
              className="chip bg-glass-2 text-text-2 transition-colors hover:bg-lime/15 hover:text-lime"
              onClick={() => downloadText(t.fileName, [t.headers, t.example].map((r) => r.map((v) => (/[",]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(",")).join("\n"))}
            >
              {t.label}
            </button>
          ))}
        </span>
      </section>

      <Stepper step={report ? 4 : step} marks={marks} />

      {report ? (
        <section aria-label="Import report" className="flex flex-col gap-5">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3.5">
            <Stat label="Imported" value={report.created} tone="text-lime" />
            <Stat label="Merged" value={report.merged} tone="text-blue" />
            <Stat label="Skipped" value={report.skipped} tone="text-text-3" />
            <Stat label="On opt-out list" value={report.suppressed} tone="text-peach-2" />
            <Stat label="Failed" value={report.failed} tone={report.failed ? "text-gold" : "text-text-3"} />
          </div>
          <p className="m-0 max-w-[760px] text-[14px] text-text-3">
            Skipped rows were exact duplicates (same phone or domain){suppressedMode === "skip" ? " or on the opt-out list" : ""}. Opt-out rows were imported as suppressed and will never be queued.
            {report.undoneAt ? " This import was undone." : " You can undo this import for 24 hours; leads someone has already worked on are kept."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Link to={`/leads?source=${report.sourceId}&tier=all&stage=all`} className="btn-primary">
              See imported leads →
            </Link>
            {plan?.invalid.length ? (
              <button type="button" className="btn-outline" onClick={() => downloadText(`failed-rows-${parsed?.fileName ?? "import"}.csv`, failedRowsCsv(plan.invalid))}>
                Download failed rows
              </button>
            ) : null}
            {!report.undoneAt ? (
              <button type="button" className="btn-outline" onClick={() => undo(report)}>
                Undo import
              </button>
            ) : null}
            <button
              type="button"
              className="btn-ghost ml-2"
              onClick={() => {
                setParsed(null);
                setPlan(null);
                setReport(null);
                setSourceName("");
                setStep(1);
              }}
            >
              Import another file
            </button>
          </div>
        </section>
      ) : step === 1 ? (
        <div className="grid gap-[18px] xl:grid-cols-[minmax(0,1fr)_380px]">
          <section aria-label="Upload" className="flex flex-col gap-[18px]">
            <GetLeadsCard onLeads={onLeadGen} />
            <label
              onDragOver={(e: DragEvent) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(e: DragEvent) => {
                e.preventDefault();
                setDragging(false);
                onFile(e.dataTransfer.files[0]);
              }}
              className={`flex cursor-pointer flex-col items-start gap-3 rounded-[26px] border-[1.5px] border-dashed px-8 py-12 transition-[background-color,border-color,transform] duration-300 ease-spring ${
                dragging ? "scale-[1.01] border-lime/60 bg-lime/[0.07]" : "border-line-strong bg-glass hover:border-line-button hover:bg-glass-2"
              }`}
            >
              <span className="font-display text-[26px] font-medium tracking-[-0.025em]">Drop a CSV, Excel or JSON file here, or choose one</span>
              <span className="text-[13px] text-text-3">One company per row, with a header row. Needs a company name and a phone or website.</span>
              <input
                type="file"
                accept=".csv,.xlsx,.json,text/csv,application/json"
                className="text-[13px] text-text-2 file:mr-4 file:h-9 file:cursor-pointer file:rounded-full file:border file:border-solid file:border-line-strong file:bg-glass-2 file:px-4 file:text-[12.5px] file:font-medium file:text-text"
                onChange={(e) => onFile(e.target.files?.[0])}
              />
            </label>
            {parseError ? (
              <p role="alert" className="m-0 text-[13px] text-coral">
                {parseError}
              </p>
            ) : null}
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2">
                <span className="field-label">Source name</span>
                <input className="input" placeholder="Places API · Florida HVAC" value={sourceName} onChange={(e) => setSourceName(e.target.value)} />
              </label>
              <label className="flex flex-col gap-2">
                <span className="field-label">Country for numbers without one</span>
                <select className="input" value={defaultCountry} onChange={(e) => setDefaultCountry(e.target.value)}>
                  {["US", "CA", "GB", "CH", "AE", "XK", "AL", "DE", "AT"].map((c) => (
                    <option key={c} value={c}>
                      {countryLabel(c)}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>
          <section aria-label="Recent imports" className="card flex flex-col gap-2 self-start p-[22px]">
            <h2 className="m-0 mb-1 text-[16px]">Recent imports</h2>
            {history.length ? (
              history.slice(0, 6).map((j, i) => {
                const undoable = !j.undoneAt && Date.now() - new Date(j.createdAt).getTime() < 24 * 3_600_000;
                return (
                  <div
                    key={j.id}
                    className="rv flex items-center justify-between gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition-[background-color,transform] duration-200 hover:translate-x-1 hover:bg-glass-2"
                    style={rv(2 + i * 0.5)}
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate">{j.sourceName}</span>
                      <span className="text-[12px] font-medium text-text-3">
                        {tableDate(j.createdAt)} · {count(j.created)} new · {count(j.merged)} merged{j.undoneAt ? " · undone" : ""}
                      </span>
                    </div>
                    {undoable ? (
                      <button type="button" className="btn-ghost shrink-0" onClick={() => undo(j)}>
                        Undo
                      </button>
                    ) : null}
                  </div>
                );
              })
            ) : (
              <span className="text-[13px] text-text-3">No imports yet.</span>
            )}
          </section>
        </div>
      ) : step === 2 && parsed ? (
        <div className="flex flex-col gap-[18px]">
          <section aria-label="Column mapping" className="card overflow-hidden">
            <div className="grid grid-cols-[1fr_1.4fr_220px] gap-3 border-b border-line px-[18px] py-3 text-[12px] font-medium text-text-3">
              <span>CSV column</span>
              <span>First value</span>
              <span>Atlas field</span>
            </div>
            {parsed.headers.map((h) => (
              <div key={h} className="grid grid-cols-[1fr_1.4fr_220px] items-center gap-3 border-b border-line-soft px-[18px] py-2 text-[13px] transition-colors duration-200 last:border-b-0 hover:bg-glass">
                <span className="truncate">{h}</span>
                <span className="truncate text-text-2">{parsed.rows.find((r) => r[h])?.[h] ?? "—"}</span>
                <select
                  aria-label={`Atlas field for ${h}`}
                  className="input h-9"
                  value={mapping[h] ?? ""}
                  onChange={(e) => setMapping({ ...mapping, [h]: (e.target.value || null) as ImportField | null })}
                >
                  <option value="">Ignore</option>
                  {IMPORT_FIELDS.map((f) => (
                    <option key={f.key} value={f.key} disabled={usedFields.has(f.key) && mapping[h] !== f.key}>
                      {f.label}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </section>

          <section aria-label="Preview" className="flex flex-col gap-3">
            <h2 className="m-0 px-1 text-[16px]">Preview · first 10 rows after cleaning</h2>
            <div className="card overflow-x-auto">
              <div className="grid min-w-[900px] grid-cols-[40px_1.6fr_150px_1.2fr_1fr_60px_1.4fr] gap-3 border-b border-line px-4 py-3 text-[12px] font-medium text-text-3">
                <span>Row</span>
                <span>Company</span>
                <span>Phone</span>
                <span>Domain</span>
                <span>City</span>
                <span>Ctry</span>
                <span>Problems</span>
              </div>
              {normalized.slice(0, 10).map((r) => (
                <div key={r.row} className="grid min-w-[900px] grid-cols-[40px_1.6fr_150px_1.2fr_1fr_60px_1.4fr] items-center gap-3 border-b border-line-soft px-4 py-2.5 text-[13px] transition-colors duration-200 last:border-b-0 hover:bg-glass">
                  <span className="num text-text-3">{r.row}</span>
                  <span className="truncate">{r.companyName || "—"}</span>
                  <span className="truncate font-mono text-[12px]">{r.phone ?? "—"}</span>
                  <span className="truncate text-text-2">{r.domain ?? "—"}</span>
                  <span className="truncate text-text-2">{r.city ?? "—"}</span>
                  <span>{countryLabel(r.country)}</span>
                  <span className="truncate text-[12px] text-gold">{r.errors.join("; ")}</span>
                </div>
              ))}
            </div>
          </section>

          {errors.length ? (
            <p role="alert" className="m-0 text-[13px] text-coral">
              {errors.join(" ")}
            </p>
          ) : null}
          <div className="flex gap-2">
            <button type="button" className="btn-outline" onClick={() => setStep(1)}>
              ← Back
            </button>
            <button type="button" className="btn-primary" disabled={errors.length > 0} onClick={buildPlan}>
              Check for duplicates →
            </button>
          </div>
        </div>
      ) : step === 3 && plan ? (
        <div className="flex flex-col gap-[18px]">
          <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-3.5">
            <Stat label="Rows" value={plan.rows.length} tone="text-text" />
            <Stat label="New" value={plan.candidates.length - plan.possible.length} tone="text-lime" />
            <Stat label="Exact duplicates" value={plan.exact.length} tone="text-text-3" />
            <Stat label="Possible duplicates" value={plan.possible.length} tone="text-gold" />
          </div>
          {plan.invalid.length ? (
            <p className="m-0 text-[13px] text-gold">
              {count(plan.invalid.length)} rows can't be imported (no company name, or no phone and no website). They're listed in the report.
            </p>
          ) : null}

          {plan.possible.length ? (
            <section aria-label="Possible duplicates" className="card overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-[18px] py-3.5">
                <h2 className="m-0 text-[16px]">Possible duplicates · fuzzy name + city ≥ 90</h2>
                <span className="flex gap-4">
                  <button type="button" className="btn-ghost" onClick={() => setDecisions(Object.fromEntries(plan.possible.filter((p) => p.score >= 95).map((p) => [p.row.row, "merge" as const])))}>
                    Merge all ≥ 95
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => setDecisions({})}>
                    Keep all
                  </button>
                </span>
              </div>
              <div className="grid grid-cols-[1.4fr_1.4fr_70px_200px] gap-3 border-b border-line px-[18px] py-3 text-[12px] font-medium text-text-3">
                <span>In this file</span>
                <span>Already in Atlas</span>
                <span>Match</span>
                <span>Action</span>
              </div>
              {plan.possible.map((p) => {
                const decision = decisions[p.row.row] ?? "keep";
                const other = p.match.kind === "atlas" ? p.match.company : null;
                const otherRow = p.match.kind === "file" ? p.match.row : null;
                return (
                  <div key={p.row.row} className="grid min-h-14 grid-cols-[1.4fr_1.4fr_70px_200px] items-center gap-3 border-b border-line-soft px-[18px] py-2 text-[13px] transition-colors duration-200 last:border-b-0 hover:bg-glass">
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate">{p.row.companyName}</span>
                      <span className="truncate text-[12px] font-medium text-text-3">{[p.row.city, p.row.phone ?? p.row.domain].filter(Boolean).join(" · ")}</span>
                    </div>
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-text-2">{other?.name ?? otherRow?.companyName}</span>
                      <span className="truncate text-[12px] font-medium text-text-3">
                        {other ? [other.city, other.phone ?? other.domain].filter(Boolean).join(" · ") : `Row ${otherRow?.row} of this file`}
                      </span>
                    </div>
                    <span className="chip justify-self-start bg-gold/[0.18] text-gold">{p.score}</span>
                    <div className="seg justify-self-start" role="radiogroup" aria-label={`Decision for ${p.row.companyName}`}>
                      {(["merge", "keep"] as const).map((d) => (
                        <button
                          key={d}
                          type="button"
                          role="radio"
                          aria-checked={decision === d}
                          onClick={() => setDecisions({ ...decisions, [p.row.row]: d })}
                          className={`!h-[28px] !px-3 !text-[12px] ${decision === d ? "on" : ""}`}
                        >
                          {d === "merge" ? "Merge" : "Keep both"}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
              <div className="px-[18px] py-3 text-[12px] text-text-3">Merge fills empty fields on the existing company only. It never overwrites.</div>
            </section>
          ) : (
            <EmptyState title="No possible duplicates to review. Exact duplicates are skipped automatically." />
          )}
          <div className="flex gap-2">
            <button type="button" className="btn-outline" onClick={() => setStep(2)}>
              ← Back
            </button>
            <button type="button" className="btn-primary" onClick={() => setStep(4)}>
              Continue →
            </button>
          </div>
        </div>
      ) : step === 4 && plan ? (
        <div className="grid gap-[18px] xl:grid-cols-[minmax(0,1fr)_380px]">
          <section aria-label="Summary" className="flex flex-col gap-3.5 self-start text-[14px] text-text-2">
            <div className="grid grid-cols-[repeat(auto-fit,minmax(160px,1fr))] gap-3.5">
              <Stat label="New leads" value={toCreate} tone="text-lime" />
              <Stat label="Merges" value={merges} tone="text-blue" />
              <Stat label="Skipped" value={plan.exact.length + (suppressedMode === "skip" ? suppressedCount : 0)} tone="text-text-3" />
              <Stat label="On opt-out list" value={suppressedCount} tone="text-peach-2" />
            </div>
            {plan.noChannelRows.length ? (
              <p className="m-0 text-gold">
                {count(plan.noChannelRows.length)} rows are in markets with no allowed cold channel (Germany, Austria). They'll import but can't be called or emailed.
              </p>
            ) : null}
          </section>
          <section aria-label="Assign" className="card flex flex-col gap-4 p-[22px]">
            <h2 className="m-0 text-[16px]">Assign the {count(toCreate)} new leads</h2>
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] text-text-2">Owner</span>
              <select className="input h-10" value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                <option value="">Unassigned</option>
                {owners.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] text-text-2">List</span>
              <select className="input h-10" value={listType} onChange={(e) => setListType(e.target.value as ListType)}>
                {LIST_TYPES.map((l) => (
                  <option key={l} value={l}>
                    {LIST_LABEL[l]}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] text-text-2">Cadence</span>
              <select className="input h-10" value={cadence} onChange={(e) => setCadence(e.target.value)}>
                <option value="default">Default for the list ({QUEUE.cadenceFor[listType]})</option>
                {Object.keys(QUEUE.cadences).filter((c) => c !== QUEUE.cadenceFor[listType]).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
                <option value="none">No cadence</option>
              </select>
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] text-text-2">Source</span>
              <input className="input h-10" value={sourceName} onChange={(e) => setSourceName(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="text-[12px] text-text-2">Reason on record</span>
              <select className="input h-10" value={lawfulBasis} onChange={(e) => setLawfulBasis(e.target.value)}>
                {LAWFUL_BASES.map((b) => (
                  <option key={b}>{b}</option>
                ))}
              </select>
            </label>
            {suppressedCount ? (
              <label className="flex flex-col gap-1.5">
                <span className="text-[12px] text-text-2">Rows on the opt-out list</span>
                <select className="input h-10" value={suppressedMode} onChange={(e) => setSuppressedMode(e.target.value as "suppress" | "skip")}>
                  <option value="suppress">Import as suppressed (never queued)</option>
                  <option value="skip">Skip them</option>
                </select>
              </label>
            ) : null}
            <label className="flex items-center gap-2.5 text-[13px] text-text-2">
              <input type="checkbox" checked disabled className="h-4 w-4 accent-[var(--accent)]" />
              <span>Scored on import · A/B leads join their owner's next daily queue</span>
            </label>
            <button type="button" className="btn-primary h-[46px] justify-between" disabled={running || (!toCreate && !merges)} onClick={run}>
              <span>{running ? "Importing…" : `Import ${count(toCreate)} leads`}</span>
              <span aria-hidden="true">→</span>
            </button>
            <span className="text-[12px] text-text-3">Opt-out list and country rules are checked before anything is queued.</span>
            <button type="button" className="btn-ghost self-start" onClick={() => setStep(3)}>
              ← Back to duplicates
            </button>
          </section>
        </div>
      ) : null}
    </div>
  );
};

export default Import;
