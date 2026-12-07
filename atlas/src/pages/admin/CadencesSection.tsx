import { useEffect, useState } from "react";
import { Field, RowMenu, useRun } from "@/components/ui/actions";
import { Modal, useToast } from "@/components/ui/overlay";
import { SkeletonRows } from "@/components/ui/primitives";
import { TEMPLATE_VARIABLES } from "@/config/emailTemplates";
import { CADENCE_LABEL, QUEUE } from "@/config/queue";
import { data, type EmailTemplate, type NewTemplateInput } from "@/data";
import { validateTemplate } from "@/services/templates";

/** Timeline dot and chip colour per step channel (call lime, email blue, LinkedIn lilac). */
const STEP_HUE: Record<string, string> = { call: "var(--lime)", email: "var(--blue)", linkedin: "var(--lilac)" };
const stepLabel = (c: string) => (c === "linkedin" ? "LinkedIn" : c.charAt(0).toUpperCase() + c.slice(1));

/** Admin › Cadences (admin/05_CADENCES.md): cadence steps and the template library with preview. */
const CadencesSection = () => {
  const toast = useToast();
  const [templates, setTemplates] = useState<EmailTemplate[] | null>(null);
  const [key, setKey] = useState<string | null>(null);
  const [draft, setDraft] = useState({ name: "", subject: "", body: "" });
  const [creating, setCreating] = useState<(NewTemplateInput & { copyOf?: string }) | null>(null);
  const run = useRun();
  const [preview, setPreview] = useState<{ subject: string; body: string; problems: string[]; leadName: string | null } | null>(null);

  const load = () =>
    data.listTemplates().then((t) => {
      setTemplates(t);
      setKey((k) => k ?? t[0]?.key ?? null);
    });
  useEffect(() => {
    load();
  }, []);

  const current = templates?.find((t) => t.key === key) ?? null;
  useEffect(() => {
    if (current) setDraft({ name: current.name, subject: current.subject, body: current.body });
  }, [current]);
  useEffect(() => {
    if (key) data.previewTemplate(key).then(setPreview);
  }, [key, templates]);

  const errors = current ? validateTemplate(draft.subject, draft.body) : [];
  const dirty = current && (draft.subject !== current.subject || draft.body !== current.body || draft.name !== current.name);
  const blank = (): NewTemplateInput => ({
    name: "",
    channel: "email",
    list: "trades",
    subject: "",
    body: "Hi {{contact.first_name}},\n\n[TO WRITE]\n\n{{bdr.name}}\n\n{{footer_address}}\nUnsubscribe: {{unsubscribe_url}}",
  });
  const duplicate = (t: EmailTemplate) => setCreating({ name: `${t.name} (copy)`, channel: t.channel, list: t.list, subject: t.subject, body: t.body, copyOf: t.key });
  const remove = async (t: EmailTemplate) => {
    if (!window.confirm(`Delete the "${t.name}" template?`)) return;
    if (await run(() => data.deleteTemplate(t.key), `${t.name} deleted`)) {
      setKey(null);
      load();
    }
  };

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0 flex-[1_1_480px]">
          <h1 className="page-title m-0">Cadences</h1>
        </div>
      </header>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(420px,100%),1fr))] gap-3.5">
        {Object.entries(QUEUE.cadences).map(([id, steps]) => (
          <section key={id} aria-label={CADENCE_LABEL[id] ?? id} className="card flex flex-col gap-3 p-[22px]">
            <h2 className="m-0 text-[16px]">{CADENCE_LABEL[id] ?? id}</h2>
            <div className="relative flex flex-col gap-2 pl-[18px]">
              <span aria-hidden="true" className="absolute bottom-1.5 left-[5px] top-1.5 w-0.5 rounded-sm bg-line" />
              {steps.map((s, i) => (
                <div
                  key={i}
                  className="fade-up relative flex items-center gap-3 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition hover:translate-x-1 hover:bg-glass-2"
                  style={{ animationDelay: `${300 + i * 70}ms` }}
                >
                  <span aria-hidden="true" className="absolute -left-[18px] h-3 w-3 rounded-full ring-4 ring-bg" style={{ background: STEP_HUE[s.channel] ?? "var(--text-3)" }} />
                  <span className="w-[52px] shrink-0 text-[12.5px] font-medium text-text-3">Day {s.day}</span>
                  <span className="chip shrink-0 text-[#141311]" style={{ background: STEP_HUE[s.channel] ?? "var(--text-3)" }}>
                    {stepLabel(s.channel)}
                  </span>
                  <span className="truncate">{s.template ? (templates?.find((t) => t.key === s.template)?.name ?? s.template) : "Script · call workspace"}</span>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>

      <section aria-label="Templates" className="flex flex-wrap items-start gap-[18px]">
        <div className="card flex min-w-0 flex-[1_1_300px] flex-col gap-0.5 p-3.5">
          <span className="flex items-center px-2 pb-2 pt-1">
            <h2 className="m-0 flex-1 text-[16px]">Templates</h2>
            <button type="button" className="btn-ghost h-9 px-2" onClick={() => setCreating(blank())}>
              + Template
            </button>
          </span>
          {!templates ? (
            <SkeletonRows rows={4} />
          ) : (
            <nav aria-label="Templates" className="flex flex-col gap-0.5">
              {templates.map((t) => (
                <span
                  key={t.key}
                  className={`flex items-center rounded-[14px] transition-[background-color,color,transform] duration-200 hover:translate-x-1 ${
                    t.key === key ? "bg-glass-3 text-text" : "text-text-2 hover:bg-glass hover:text-text"
                  }`}
                >
                  <button type="button" onClick={() => setKey(t.key)} className="flex h-10 min-w-0 flex-1 items-center justify-between gap-2 px-2.5 text-left text-[13px]">
                    <span className="truncate">{t.name}</span>
                    {/\[TO WRITE/.test(t.body) ? <span className="chip shrink-0 bg-gold/[0.18] text-gold">To write</span> : null}
                  </button>
                  <RowMenu
                    label={`Actions for ${t.name}`}
                    items={[
                      { label: "Duplicate", onSelect: () => duplicate(t) },
                      { label: "Delete", danger: true, hidden: !t.custom, onSelect: () => remove(t) },
                    ]}
                  />
                </span>
              ))}
            </nav>
          )}
        </div>

        {templates ? (
          <div key={key ?? ""} className="card fade-up flex min-w-0 flex-[2_1_520px] flex-col gap-3.5 p-[22px]">
            {current ? (
              <form
                className="flex flex-col gap-3.5"
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await data.saveTemplate({ key: current.key, subject: draft.subject, body: draft.body, ...(current.custom ? { name: draft.name } : {}) });
                    toast("Template saved", "good");
                    load();
                  } catch (err) {
                    toast((err as Error).message, "error");
                  }
                }}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="m-0 min-w-0 flex-1 text-[16px]">{current.name}</h2>
                  <span className="chip bg-glass-2 font-medium text-text-3">{current.transactional ? "Transactional / requested" : "Cold outreach · country rules apply"}</span>
                </div>
                {current.custom ? (
                  <label className="flex flex-col gap-1.5">
                    <span className="field-label">Name</span>
                    <input className="input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
                  </label>
                ) : null}
                <label className="flex flex-col gap-1.5">
                  <span className="field-label">Subject</span>
                  <input className="input" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="field-label">Body</span>
                  <textarea className="input h-auto min-h-72 py-2.5 font-mono text-[12px]" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
                </label>
                {errors.length ? (
                  <p role="alert" className="m-0 rounded-[12px] border border-peach/30 bg-peach/[0.12] px-3.5 py-2.5 text-[12.5px] text-peach-2">
                    {errors.join(" ")}
                  </p>
                ) : null}
                <div className="flex flex-wrap items-start gap-2">
                  <button type="submit" className="btn-light btn-sm" disabled={!dirty || errors.length > 0}>
                    Save template
                  </button>
                  <details className="min-w-0 flex-1 text-[12px] text-text-2">
                    <summary className="btn-outline btn-sm cursor-pointer list-none [&::-webkit-details-marker]:hidden">Variables</summary>
                    <ul className="m-0 mt-2.5 flex list-none flex-col gap-1 p-0">
                      {TEMPLATE_VARIABLES.map((v) => (
                        <li key={v.key}>
                          <span className="font-mono text-text">{`{{${v.key}}}`}</span> · {v.hint}
                        </li>
                      ))}
                    </ul>
                  </details>
                </div>
              </form>
            ) : null}

            <section aria-label="Preview" className="mini flex min-w-0 flex-col gap-2.5 leading-[1.55]">
              <span className="text-[12px] text-text-3">Preview{preview?.leadName ? ` · ${preview.leadName}` : ""}</span>
              {preview ? (
                <>
                  <span className="text-[15px] font-semibold">{preview.subject}</span>
                  <pre className="m-0 whitespace-pre-wrap font-sans text-[13.5px] leading-[1.55] text-text-2">{preview.body}</pre>
                  {preview.problems.map((p) => (
                    <span key={p} className="rounded-[12px] border border-peach/30 bg-peach/[0.12] px-3.5 py-2.5 text-[12.5px] text-peach-2">
                      Won't send yet: {p}
                    </span>
                  ))}
                  <span className="text-[11.5px] text-text-3">Preview of the saved version. Save to update it.</span>
                </>
              ) : (
                <div className="skeleton h-40" />
              )}
            </section>
          </div>
        ) : null}
      </section>

      <Modal open={!!creating} onClose={() => setCreating(null)} title={creating?.copyOf ? "Duplicate template" : "New template"} width={640}>
        {creating ? (
          <form
            className="grid gap-4 sm:grid-cols-2"
            onSubmit={async (e) => {
              e.preventDefault();
              let made = "";
              if (await run(async () => void (made = await data.createTemplate(creating)), `${creating.name} created`)) {
                setCreating(null);
                await load();
                setKey(made);
              }
            }}
          >
            <Field label="Name" wide>
              <input className="input" required value={creating.name} onChange={(e) => setCreating({ ...creating, name: e.target.value })} placeholder="e.g. Trades: seasonal follow-up" />
            </Field>
            <Field label="Channel">
              <select className="input" value={creating.channel} onChange={(e) => setCreating({ ...creating, channel: e.target.value as NewTemplateInput["channel"] })}>
                <option value="email">Email</option>
                <option value="linkedin">LinkedIn</option>
              </select>
            </Field>
            <Field label="For which list">
              <select className="input" value={creating.list} onChange={(e) => setCreating({ ...creating, list: e.target.value as NewTemplateInput["list"] })}>
                <option value="trades">Trades</option>
                <option value="developers">Developers</option>
                <option value="any">Any list</option>
              </select>
            </Field>
            <Field label="Subject" wide>
              <input className="input" value={creating.subject} onChange={(e) => setCreating({ ...creating, subject: e.target.value })} />
            </Field>
            <Field label="Body" wide>
              <textarea className="input h-auto min-h-48 py-2.5 font-mono text-[12px]" value={creating.body} onChange={(e) => setCreating({ ...creating, body: e.target.value })} />
            </Field>
            {validateTemplate(creating.subject, creating.body).length ? (
              <p role="alert" className="m-0 text-[12px] text-coral sm:col-span-2">
                {validateTemplate(creating.subject, creating.body).join(" ")}
              </p>
            ) : null}
            <button type="submit" className="btn-primary sm:col-span-2" disabled={!creating.name.trim() || validateTemplate(creating.subject, creating.body).length > 0}>
              Create template
            </button>
          </form>
        ) : null}
      </Modal>
    </div>
  );
};

export default CadencesSection;
