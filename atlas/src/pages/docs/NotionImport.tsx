import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { Modal, useToast } from "@/components/ui/overlay";
import { Icon } from "@/components/ui/primitives";
import { data, type NotionMove } from "@/data";
import { tableDate } from "@/lib/format";
import { rv } from "@/lib/motion";

/** Founders: the move off Notion as four steps, each with its state. */
export const NotionMoveChecklist = ({ move, onChanged }: { move: NotionMove; onChanged: () => void }) => {
  const toast = useToast();
  const [importing, setImporting] = useState(false);
  const steps = [
    { done: !!move.tasksImportedAt, title: "Import the tasks", detail: move.tasksImportedAt ? `Done ${tableDate(move.tasksImportedAt)}` : "Tasks › Import, from the Notion CSV", to: "/tasks/import" },
    { done: move.docsFromNotion > 0, title: "Import the docs and wiki", detail: move.docsFromNotion ? `${move.docsFromNotion} pages imported` : "Notion › Settings › Export › Markdown & CSV, then pick the unzipped folder", action: () => setImporting(true) },
    { done: move.docsFromNotion > 0 && move.brokenLinks === 0, title: "Fix links to pages that weren't exported", detail: move.docsFromNotion ? (move.brokenLinks ? `${move.brokenLinks} links say "not in this export"` : "Every link points inside Atlas") : "After the import" },
    { done: !!move.readOnlyAt, title: "Make Notion read-only", detail: move.readOnlyAt ? `Done ${tableDate(move.readOnlyAt)}${move.readOnlyBy ? ` by ${move.readOnlyBy}` : ""}` : "In Notion: Settings › People, set everyone to Can view. Then tick it here." },
  ];
  const done = steps.filter((s) => s.done).length;
  return (
    <section aria-label="Moving off Notion" className="card flex flex-col gap-3 p-[18px]">
      <span className="flex items-center justify-between gap-2 px-1">
        <h2 className="m-0 text-[15px]">Moving off Notion</h2>
        <span className={`chip ${done === steps.length ? "border-lime/30 bg-lime/10 text-lime" : ""}`}>
          {done} of {steps.length}
        </span>
      </span>
      <span className="track h-1">
        <span className="fill block bg-lime" style={{ width: `${(done / steps.length) * 100}%` }} />
      </span>
      {steps.map((s, i) => (
        <div key={s.title} style={rv(i)} className="rv flex items-start gap-3 rounded-[14px] border border-line bg-glass px-3 py-2.5 text-[13px] transition-colors hover:bg-glass-2">
          <span className={`mt-px flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-[background-color,border-color,transform] duration-300 ease-spring ${s.done ? "scale-100 border-lime bg-lime text-accent-ink" : "border-line-strong text-text-3"}`}>
            {s.done ? <Icon d="M5 12l5 5L20 7" size={11} className="pop-in" /> : <span className="text-[10.5px]">{i + 1}</span>}
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            {s.to ? (
              <Link to={s.to} className={`font-medium transition-colors hover:text-lime ${s.done ? "text-text-3 line-through decoration-text-3" : ""}`}>
                {s.title}
              </Link>
            ) : s.action ? (
              <button type="button" className={`text-left font-medium transition-colors hover:text-lime ${s.done ? "text-text-3 line-through decoration-text-3" : ""}`} onClick={s.action}>
                {s.title}
              </button>
            ) : (
              <span className={`font-medium ${s.done ? "text-text-3 line-through decoration-text-3" : ""}`}>{s.title}</span>
            )}
            <span className="text-[12px] text-text-3">{s.detail}</span>
          </span>
          {i === 3 ? (
            <input
              type="checkbox"
              aria-label="Notion is read-only"
              className="mt-0.5 h-[18px] w-[18px] cursor-pointer accent-[var(--lime)]"
              checked={!!move.readOnlyAt}
              onChange={async (e) => {
                try {
                  await data.setNotionReadOnly(e.target.checked);
                  onChanged();
                } catch (err) {
                  toast((err as Error).message, "error");
                }
              }}
            />
          ) : null}
        </div>
      ))}
      <NotionImport open={importing} onClose={() => setImporting(false)} onDone={onChanged} />
    </section>
  );
};

/** Pick the unzipped Notion export folder (or its .md files) and import the pages. */
const NotionImport = ({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => void }) => {
  const toast = useToast();
  const folder = useRef<HTMLInputElement>(null);
  const filesInput = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ created: number; updated: number; skipped: string[] } | null>(null);

  const run = async (list: FileList | null) => {
    if (!list?.length) return;
    setBusy(true);
    try {
      const files = await Promise.all(
        Array.from(list).map(async (f) => ({ path: (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name, text: /\.md$/i.test(f.name) ? await f.text() : "" })),
      );
      const r = await data.importNotionDocs(files);
      setResult(r);
      toast(`${r.created} pages imported${r.updated ? `, ${r.updated} updated` : ""}`, "good");
      onDone();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
      if (folder.current) folder.current.value = "";
      if (filesInput.current) filesInput.current.value = "";
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Import from Notion">
      <div className="flex flex-col gap-4 text-[13px]">
        <ol className="m-0 flex list-decimal flex-col gap-1.5 pl-5 text-text-2">
          <li>In Notion: Settings › Export all workspace content, format Markdown & CSV, include subpages.</li>
          <li>Unzip the file you get by email.</li>
          <li>Pick the unzipped folder below. Pages keep their nesting and links between them.</li>
        </ol>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary btn-sm" disabled={busy} onClick={() => folder.current?.click()}>
            {busy ? "Importing…" : "Pick the export folder"}
          </button>
          <button type="button" className="btn-outline btn-sm" disabled={busy} onClick={() => filesInput.current?.click()}>
            Or pick .md files
          </button>
        </div>
        <input ref={folder} type="file" className="sr-only" aria-label="Notion export folder" multiple onChange={(e) => run(e.target.files)} {...({ webkitdirectory: "" } as Record<string, string>)} />
        <input ref={filesInput} type="file" className="sr-only" aria-label="Notion markdown files" multiple accept=".md,text/markdown" onChange={(e) => run(e.target.files)} />
        <span className="text-[12px] text-text-3">
          Importing again updates the same pages instead of duplicating them. Images stay in Notion for now (shown as [image: …]); databases come in through Tasks › Import.
        </span>
        {result ? (
          <div className="pop-in rounded-[14px] border border-lime/25 bg-lime/10 p-3.5">
            {result.created} created · {result.updated} updated
            {result.skipped.length ? <span className="block text-[12px] text-text-3">{result.skipped.length} non-page files skipped (CSV databases, images).</span> : null}
          </div>
        ) : null}
      </div>
    </Modal>
  );
};

export default NotionImport;
