import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { usePageChrome } from "@/components/shell/PageChrome";
import { Modal, useToast } from "@/components/ui/overlay";
import { EmptyState, SkeletonRows, type Brand } from "@/components/ui/primitives";
import { rv } from "@/lib/motion";
import { COUNTRY_RULES } from "@/config/countryRules";
import { countryLabel, industryLabel, LIST_LABEL, STAGE_LABEL, STAGES, type Stage } from "@/config/leads";
import { SCORING, SIGNAL_LABEL } from "@/config/scoring";
import { AccessError, data, type Activity, type ActivityType, type Contact, type ContactInput, type LeadDetail as Detail, type User, type DealRow, DEAL_STAGE_LABEL } from "@/data";
import { localTime, nextActionText, tableDate, timelineDate } from "@/lib/format";
import { Forbidden } from "@/pages/StatusPages";
import EmailCompose from "@/components/EmailCompose";
import LinkedTasks from "@/components/LinkedTasks";
import OfferPrices from "@/components/OfferPrices";
import RecordFiles from "@/components/RecordFiles";
import { CompanyEditModal } from "@/components/LeadForms";
import { RowMenu, useDeleteWithUndo, useRun } from "@/components/ui/actions";
import { askAboutHref } from "@/lib/askAbout";
import { CustomFieldsPanel } from "@/components/CustomFields";
import { ActivityTimeline, InlineSelect, NextStepCard, PropertyRow, RecordPage } from "@/components/record/Record";
import { canAccess } from "@/lib/nav";

/** Brand chip as in the mockups: Gllarix solid lime, Arcadian solid blue (dark ink on both themes). */
const BrandChip = ({ brand }: { brand: Brand }) => (
  <span className="chip" style={{ background: brand === "gllarix" ? "var(--lime)" : "var(--blue)", color: "#141311" }}>
    {brand === "gllarix" ? "Gllarix" : "Arcadian"}
  </span>
);

/** Deals tab: this lead's deals, linking into the deal builder. */
const LeadDeals = ({ leadId }: { leadId: string }) => {
  const [rows, setRows] = useState<DealRow[] | null>(null);
  useEffect(() => {
    data
      .listDeals()
      .then((all) => setRows(all.filter((r) => r.lead.id === leadId)))
      .catch(() => setRows([]));
  }, [leadId]);
  if (!rows) return <SkeletonRows rows={2} />;
  return (
    <div className="flex flex-col gap-3">
      {rows.map((r, i) => (
        <Link key={r.deal.id} to={`/deals/${r.deal.id}`} className="card hov rv flex items-center justify-between gap-4 !rounded-[18px] px-4 py-3.5 text-[13px] text-text" style={rv(i)}>
          <span className="flex items-center gap-3">
            <BrandChip brand={r.deal.brand} />
            {DEAL_STAGE_LABEL[r.deal.stage]}
            {r.deal.pilot ? " · pilot" : ""}
          </span>
          <span className="num text-text-2">
            {r.deal.currency === "USD" ? "$" : "€"}
            {Math.round(r.deal.setupMinor / 100).toLocaleString("en-US")} + {Math.round(r.deal.monthlyMinor / 100).toLocaleString("en-US")}/mo
          </span>
        </Link>
      ))}
      {rows.length ? null : <EmptyState title="No deals for this lead yet." />}
      <Link to={`/deals/new?lead=${leadId}`} className="btn-outline btn-sm self-start">
        Create deal
      </Link>
    </div>
  );
};


/** Timeline dots (the mockups' .tl i): blue by default, a hue per kind. */
const DOT: Record<ActivityType, string> = {
  call: "bg-lime",
  email: "bg-blue",
  linkedin: "bg-lilac",
  meeting: "bg-blue",
  sms: "bg-lime",
  note: "bg-cream",
  stage_change: "bg-lilac",
  owner_change: "bg-lilac",
  score_change: "bg-mint",
  signal: "bg-gold",
  created: "bg-dim",
};

const TYPE_FILTERS: { label: string; types: ActivityType[] }[] = [
  { label: "All", types: [] },
  { label: "Calls", types: ["call"] },
  { label: "Notes", types: ["note"] },
  { label: "Emails", types: ["email"] },
  { label: "Meetings", types: ["meeting"] },
  { label: "Changes", types: ["stage_change", "owner_change", "score_change"] },
  { label: "Created", types: ["created"] },
];

const SideCard = ({ title, children, surface }: { title: string; children: ReactNode; surface?: boolean }) => (
  <section aria-label={title} className={`card flex flex-col gap-2.5 p-[22px] ${surface ? "!bg-glass-2" : ""}`}>
    <h2 className="m-0 text-[16px]">{title}</h2>
    {children}
  </section>
);

/** A note row: your own notes can be edited for 15 minutes and deleted any time; founders can do both. */
const NoteActions = ({ a, me, onChanged }: { a: Activity; me: User; onChanged: () => void }) => {
  const run = useRun();
  const remove = useDeleteWithUndo();
  const [editing, setEditing] = useState<string | null>(null);
  const own = a.userId === me.id;
  const fresh = Date.now() - new Date(a.at).getTime() < 15 * 60_000;
  const canEdit = me.role === "admin" || (own && fresh);
  const canDelete = me.role === "admin" || own;
  if (editing !== null)
    return (
      <form
        className="flex flex-col gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => data.updateNote(a.id, editing), "Note saved")) {
            setEditing(null);
            onChanged();
          }
        }}
      >
        <textarea aria-label="Edit note" className="input h-auto min-h-[60px] py-2" value={editing} onChange={(e) => setEditing(e.target.value)} autoFocus />
        <span className="flex gap-2">
          <button type="submit" className="btn-primary btn-sm">
            Save
          </button>
          <button type="button" className="btn-ghost" onClick={() => setEditing(null)}>
            Cancel
          </button>
        </span>
      </form>
    );
  return (
    <RowMenu
      label="Note actions"
      items={[
        { label: "Edit", hidden: !canEdit, onSelect: () => setEditing(a.detail ?? a.title) },
        { label: "Delete", danger: true, hidden: !canDelete, onSelect: () => remove("Note", () => data.deleteNote(a.id), onChanged) },
      ]}
    />
  );
};

const Timeline = ({ detail, users, tz, onNote, me, onChanged }: { detail: Detail; users: User[]; tz: string; onNote: (text: string) => Promise<void>; me: User; onChanged: () => void }) => {
  const [filter, setFilter] = useState(0);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const types = TYPE_FILTERS[filter].types;
  const items = detail.activities.filter((a) => !types.length || types.includes(a.type));
  const who = (a: Activity) => users.find((u) => u.id === a.userId)?.name;

  return (
    <section aria-label="Timeline" className="flex flex-col">
      <form
        className="flex flex-col gap-3 pb-4"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!note.trim()) return;
          setBusy(true);
          await onNote(note);
          setNote("");
          setBusy(false);
        }}
      >
        <label className="sr-only" htmlFor="lead-note">
          Add a note
        </label>
        <textarea
          id="lead-note"
          rows={2}
          placeholder="Add a note"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          className="input h-auto min-h-[60px] resize-y !rounded-[16px] py-2.5"
        />
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="seg" role="group" aria-label="Filter by type">
            {TYPE_FILTERS.map((f, i) => (
              <button key={f.label} type="button" aria-pressed={filter === i} onClick={() => setFilter(i)} className="!h-[30px] !px-3 !text-[12.5px]">
                {f.label}
              </button>
            ))}
          </div>
          <button type="submit" className="btn-outline btn-sm" disabled={busy || !note.trim()}>
            Add note
          </button>
        </div>
      </form>
      {items.length ? (
        items.map((a, i) => (
          <div key={a.id} className="rv grid grid-cols-[70px_14px_1fr_auto] gap-3 rounded-[14px] px-2 py-3 transition-colors duration-200 hover:bg-glass" style={rv(Math.min(i, 12) * 0.5)}>
            <span className="num pt-px text-[12px] text-text-3">{timelineDate(a.at, tz)}</span>
            <span className="relative flex justify-center" aria-hidden="true">
              <span className={`mt-[6px] h-2 w-2 rounded-full ${DOT[a.type]}`} />
              {i < items.length - 1 ? <span className="absolute bottom-[-14px] top-[18px] w-px bg-line" /> : null}
            </span>
            <div className="flex min-w-0 flex-col gap-1">
              <span className="text-[13.5px]">{a.title}</span>
              {a.detail || who(a) ? (
                <span className="whitespace-pre-line text-[12px] text-text-2">
                  {[a.detail, a.type !== "note" ? who(a) : null].filter(Boolean).join(" · ")}
                </span>
              ) : null}
            </div>
            {a.type === "note" ? <NoteActions a={a} me={me} onChanged={onChanged} /> : <span />}
          </div>
        ))
      ) : (
        <p className="m-0 py-4 text-[14px] text-text-3">Nothing of this type yet.</p>
      )}
    </section>
  );
};

const blankContact: ContactInput = { firstName: "", lastName: "", title: null, email: null, phone: null, isDecisionMaker: false };

/** Add or edit one contact on the lead's company. A changed email or phone goes back to "not verified". */
const ContactForm = ({ leadId, contact, onClose, onSaved }: { leadId: string; contact: Contact | null; onClose: () => void; onSaved: () => void }) => {
  const toast = useToast();
  const [f, setF] = useState<ContactInput>(
    contact ? { id: contact.id, firstName: contact.firstName, lastName: contact.lastName, title: contact.title, email: contact.email, phone: contact.phone, isDecisionMaker: contact.isDecisionMaker } : blankContact,
  );
  const [busy, setBusy] = useState(false);
  const field = (key: "firstName" | "lastName" | "title" | "email" | "phone", label: string, type = "text") => (
    <label className="flex flex-col gap-1.5">
      <span className="field-label">{label}</span>
      <input className="input" type={type} required={key === "firstName"} value={f[key] ?? ""} onChange={(e) => setF({ ...f, [key]: e.target.value })} />
    </label>
  );
  return (
    <Modal open onClose={onClose} title={contact ? `Edit ${contact.firstName} ${contact.lastName}`.trim() : "Add a contact"}>
      <form
        className="flex flex-col gap-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await data.saveContact(leadId, f);
            toast(contact ? "Contact updated" : "Contact added", "good");
            onSaved();
          } catch (err) {
            toast((err as Error).message, "error");
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          {field("firstName", "First name")}
          {field("lastName", "Last name")}
        </div>
        {field("title", "Role, e.g. Owner, Office manager")}
        <div className="grid gap-4 sm:grid-cols-2">
          {field("email", "Email", "email")}
          {field("phone", "Phone", "tel")}
        </div>
        <label className="flex items-center gap-2.5 text-[13px]">
          <input type="checkbox" className="h-4 w-4 accent-[var(--mint)]" checked={f.isDecisionMaker} onChange={(e) => setF({ ...f, isDecisionMaker: e.target.checked })} />
          Makes the buying decision
        </label>
        <button type="submit" className="btn-primary" disabled={busy || !f.firstName.trim()}>
          {contact ? "Save contact" : "Add contact"}
        </button>
      </form>
    </Modal>
  );
};

/** Lead tags: short labels the team sets by hand ("referral", "has-crew"). Enter adds, x removes. */
const LeadTags = ({ detail, canEdit, onChanged }: { detail: Detail; canEdit: boolean; onChanged: () => void }) => {
  const toast = useToast();
  const [draft, setDraft] = useState("");
  const tags = detail.lead.tags ?? [];
  const save = async (next: string[]) => {
    try {
      await data.setLeadTags(detail.lead.id, next);
      onChanged();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  if (!canEdit && !tags.length) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Tags">
      {tags.map((t) => (
        <span key={t} className="pop-in inline-flex h-6 items-center gap-1 rounded-full border border-line bg-glass-2 px-2.5 text-[12px] text-text-2">
          #{t}
          {canEdit ? (
            <button type="button" aria-label={`Remove tag ${t}`} className="-mr-1 px-1 text-text-3 hover:text-coral" onClick={() => save(tags.filter((x) => x !== t))}>
              ×
            </button>
          ) : null}
        </span>
      ))}
      {canEdit ? (
        <input
          aria-label="Add a tag"
          className="h-6 w-28 rounded-full border border-dashed border-line-strong bg-transparent px-2.5 text-[12px] text-text outline-none placeholder:text-text-3 focus:border-lime/50"
          placeholder="+ tag"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && draft.trim()) {
              e.preventDefault();
              save([...tags, draft]);
              setDraft("");
            }
          }}
        />
      ) : null}
    </div>
  );
};

const Contacts = ({ detail, onChanged, canEdit }: { detail: Detail; onChanged: () => void; canEdit: boolean }) => {
  const [editing, setEditing] = useState<Contact | null | false>(false);
  const remove = useDeleteWithUndo();
  const toast = useToast();
  const act = async (fn: () => Promise<void>, msg: string) => {
    try {
      await fn();
      toast(msg, "good");
      onChanged();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const form =
    editing !== false ? (
      <ContactForm
        leadId={detail.lead.id}
        contact={editing}
        onClose={() => setEditing(false)}
        onSaved={() => {
          setEditing(false);
          onChanged();
        }}
      />
    ) : null;
  const add = canEdit ? (
    <button type="button" className="btn-outline btn-sm self-start" onClick={() => setEditing(null)}>
      + Add contact
    </button>
  ) : null;
  if (!detail.contacts.length)
    return (
      <div className="flex flex-col gap-3">
        <EmptyState title="No contacts yet. Add the person you spoke to, or wait for enrichment." action={add} />
        {form}
      </div>
    );
  const cols = "grid-cols-[1.2fr_1.2fr_1.6fr_1.1fr_90px_250px]";
  return (
    <div className="flex flex-col gap-3">
      {add}
      {form}
      <div className="card overflow-x-auto">
      <div className={`grid ${cols} min-w-[820px] gap-3 border-b border-line px-4 py-3 text-[12px] font-medium text-text-3`}>
        <span>Name</span>
        <span>Role</span>
        <span>Email</span>
        <span>Phone</span>
        <span>Decides</span>
        <span />
      </div>
      {detail.contacts.map((c) => {
        const primary = c.id === detail.lead.primaryContactId;
        return (
          <div key={c.id} className={`grid ${cols} min-w-[820px] items-center gap-3 border-b border-line-soft px-4 py-3 text-[13px] transition-colors duration-200 last:border-b-0 hover:bg-glass`}>
            <span>
              {c.firstName} {c.lastName}
              {primary ? <span className="chip ml-2 bg-lime/15 text-lime">Primary</span> : null}
              {detail.lead.suppressed ? <span className="ml-2 text-[12px] font-medium text-coral">Opt-out</span> : null}
            </span>
            <span className="text-text-2">{c.title ?? "—"}</span>
            <span className="flex min-w-0 flex-col">
              <span className={`truncate ${c.emailStatus === "invalid" ? "text-text-3 line-through" : ""}`}>{c.email ?? "—"}</span>
              {c.email ? <span className={`text-[11px] ${c.emailStatus === "valid" ? "text-mint" : c.emailStatus === "invalid" ? "text-coral" : "text-text-3"}`}>{c.emailStatus === "valid" ? "Verified" : c.emailStatus === "invalid" ? "Invalid" : "Not verified"}</span> : null}
            </span>
            <span className="flex flex-col">
              <span className={`font-mono text-[12px] ${c.phoneInvalid ? "text-text-3 line-through" : ""}`}>{c.phone ?? detail.company.phone ?? "—"}</span>
              <span className="text-[11px] text-text-3">
                {c.phone ? c.phoneType : "Company line"}
                {c.phoneVerified ? " · verified" : ""}
              </span>
            </span>
            <span className={c.isDecisionMaker ? "text-mint" : "text-text-3"}>{c.isDecisionMaker ? "Yes" : "No"}</span>
            <span className="flex flex-wrap gap-x-3 gap-y-1">
              {canEdit ? (
                <button type="button" className="btn-ghost" onClick={() => setEditing(c)}>
                  Edit
                </button>
              ) : null}
              {canEdit ? (
                <button type="button" className="btn-ghost text-coral" onClick={() => remove(`${c.firstName} ${c.lastName}`.trim(), () => data.deleteContact(c.id), onChanged)}>
                  Delete
                </button>
              ) : null}
              {!primary ? (
                <button type="button" className="btn-ghost" onClick={() => act(() => data.setPrimaryContact(detail.lead.id, c.id), "Primary contact changed")}>
                  Make primary
                </button>
              ) : null}
              {c.email ? (
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={() => act(() => data.markContact(c.id, { emailInvalid: c.emailStatus !== "invalid" }), c.emailStatus === "invalid" ? "Email restored" : "Email marked invalid")}
                >
                  {c.emailStatus === "invalid" ? "Email OK" : "Email bad"}
                </button>
              ) : null}
              <button
                type="button"
                className="btn-ghost"
                onClick={() => act(() => data.markContact(c.id, { phoneInvalid: !c.phoneInvalid }), c.phoneInvalid ? "Phone restored" : "Phone marked invalid")}
              >
                {c.phoneInvalid ? "Phone OK" : "Phone bad"}
              </button>
            </span>
          </div>
        );
      })}
      </div>
    </div>
  );
};

/** Admin: GDPR access (export) and erasure for this lead's people. */
const GdprActions = ({ leadId, erased, onDone }: { leadId: string; erased: boolean; onDone: () => void }) => {
  const toast = useToast();
  const exportData = async () => {
    try {
      const json = await data.exportPersonalData(leadId);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
      a.download = `atlas-personal-data-${leadId}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const erase = async () => {
    const reason = window.prompt("Erase this lead's personal data? Names, emails, phones, notes and email bodies are removed for good; the identifiers go on the opt-out list. Record the request (date and channel):");
    if (!reason?.trim()) return;
    try {
      await data.erasePersonalData(leadId, reason);
      toast("Personal data erased", "good");
      onDone();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  return (
    <div className="flex flex-wrap gap-2 pt-1">
      <button type="button" className="btn-ghost text-[12.5px]" onClick={exportData}>
        Export personal data
      </button>
      {!erased ? (
        <button type="button" className="btn-ghost text-[12.5px] !text-peach-2 hover:!text-text" onClick={erase}>
          Erase personal data
        </button>
      ) : null}
    </div>
  );
};

/** Lead detail › Re-enrich: audits the website now (M8) and rescores. */
const ReEnrich = ({ detail, onChanged }: { detail: Detail; onChanged: () => void }) => {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!detail.company.domain) return <span className="text-[12px] text-text-3">No website on file, so there's nothing to audit.</span>;
  return (
    <button
      type="button"
      className="btn-outline btn-sm self-start"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          const r = await data.enrichLead(detail.lead.id);
          toast(`Website audited · ${r.summary}`, "good");
          onChanged();
        } catch (e) {
          toast((e as Error).message, "error");
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy ? "Auditing…" : `Re-enrich · audit ${detail.company.domain}`}
    </button>
  );
};

const Signals = ({ detail, onChanged }: { detail: Detail; onChanged: () => void }) => (
  <div className="flex flex-col gap-3">
    <ReEnrich detail={detail} onChanged={onChanged} />
    <SignalsTable detail={detail} />
  </div>
);

const SignalsTable = ({ detail }: { detail: Detail }) => {
  if (!detail.signals.length) return <EmptyState title="No signals yet. Re-enrich audits the website and adds them." />;
  const rules = SCORING.models[detail.lead.listType];
  const fired = new Set(detail.lead.scoreBreakdown.map((l) => l.ruleId));
  const cols = "grid-cols-[1.8fr_80px_1fr_100px_100px_60px]";
  return (
    <div className="card overflow-x-auto">
      <div className={`grid ${cols} min-w-[680px] gap-3 border-b border-line px-4 py-3 text-[12px] font-medium text-text-3`}>
        <span>Signal</span>
        <span>Value</span>
        <span>Source</span>
        <span>Observed</span>
        <span>Expires</span>
        <span>Points</span>
      </div>
      {detail.signals.map((g) => {
        const rule = rules.find((r) => "signal" in r.when && r.when.signal === g.key);
        const expiresAt = g.expiresAt ?? (rule?.expiresDays ? new Date(new Date(g.observedAt).getTime() + rule.expiresDays * 86_400_000).toISOString() : null);
        const expired = expiresAt ? new Date(expiresAt) < new Date() : false;
        const counts = rule && fired.has(rule.id);
        return (
          <div key={g.id} className={`grid ${cols} min-w-[680px] items-center gap-3 border-b border-line-soft px-4 py-3 text-[13px] transition-colors duration-200 last:border-b-0 hover:bg-glass ${expired ? "opacity-50" : ""}`}>
            <span>{SIGNAL_LABEL[g.key] ?? g.key}</span>
            <span className="font-mono text-[12px]">{typeof g.value === "boolean" ? (g.value ? "Yes" : "No") : String(g.value)}</span>
            <span className="text-text-2">{g.source}</span>
            <span className="num text-[12px] text-text-2">{tableDate(g.observedAt)}</span>
            <span className="num text-[12px] text-text-2">{expiresAt ? tableDate(expiresAt) : "—"}</span>
            <span className={`num ${counts ? ((rule?.points ?? 0) < 0 ? "text-coral" : "text-mint") : "text-text-3"}`}>
              {counts && rule?.points ? `${rule.points > 0 ? "+" : ""}${rule.points}` : "—"}
            </span>
          </div>
        );
      })}
    </div>
  );
};

const LeadDetailPage = () => {
  const { id = "" } = useParams();
  const user = useUser();
  const toast = useToast();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<AccessError | Error | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [composing, setComposing] = useState(false);
  const [editingCompany, setEditingCompany] = useState(false);
  const remove = useDeleteWithUndo();
  const navigate = useNavigate();

  const [dealCount, setDealCount] = useState<number | undefined>(undefined);
  const load = useCallback(() => {
    data
      .getLead(id)
      .then((d) => {
        setDetail(d);
        setError(null);
      })
      .catch(setError);
    data
      .listDeals()
      .then((all) => setDealCount(all.filter((r) => r.lead.id === id).length))
      .catch(() => setDealCount(undefined));
  }, [id]);

  useEffect(load, [load]);
  useEffect(() => {
    data.listUsers().then(setUsers);
  }, []);

  usePageChrome(detail ? { context: `Leads / ${detail.company.name}`, action: { label: "Create deal", to: `/deals/new?lead=${detail.lead.id}` } } : null);

  if (error instanceof AccessError && error.status === 403) return <Forbidden />;
  if (error instanceof AccessError && error.status === 404)
    return <EmptyState title="This lead doesn't exist, or it was removed by an undone import." action={<Link className="btn-outline" to="/leads">Back to leads →</Link>} />;
  if (error)
    return (
      <div className="flex items-center gap-4 text-[14px] text-coral">
        {error.message}
        <button type="button" className="btn-outline btn-sm" onClick={load}>
          Retry
        </button>
      </div>
    );
  if (!detail) return <SkeletonRows rows={6} />;

  const { lead, company } = detail;
  const isAdmin = user.role === "admin";
  const canEditLead = ["admin", "bdr", "closer"].includes(user.role) && !lead.erasedAt;
  const rule = company.country ? COUNTRY_RULES[company.country] : undefined;
  const owners = users.filter((u) => ["admin", "bdr", "closer"].includes(u.role) && u.active);

  const update = async (patch: { stage?: Stage; ownerId?: string | null }, msg: string) => {
    try {
      await data.updateLead(lead.id, patch);
      toast(msg, "good");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const next = nextActionText(lead.nextActionType, lead.nextActionAt, user.timezone);

  const score = (
    <section aria-label="Score" className="card flex flex-col gap-2.5 p-[22px]">
      <div className="flex items-end justify-between gap-3">
        <span className="text-[12.5px] text-text-3">Score · {lead.listType === "trades" ? "trades" : "developer"} model</span>
        <span className={`font-display text-[38px] font-medium leading-none tracking-[-0.03em] tabular-nums ${lead.tier === "A" ? "text-lime" : lead.tier === "B" ? "text-blue" : lead.tier === "C" ? "text-lavender" : "text-text-3"}`}>
          {lead.tier} {lead.score}
        </span>
      </div>
      {lead.scoreBreakdown.length ? (
        lead.scoreBreakdown.map((l, i) => (
          <div key={l.ruleId} className="rv flex justify-between border-b border-line-soft py-1.5 text-[13px]" style={rv(i * 0.5)}>
            <span className="text-text-2">{l.label}</span>
            <span className={`num ${l.points < 0 ? "text-coral" : "text-mint"}`}>
              {l.points > 0 ? "+" : ""}
              {l.points}
            </span>
          </div>
        ))
      ) : (
        <span className="text-[13px] text-text-2">No scoring rule fired yet.</span>
      )}
      {lead.excluded ? <span className="text-[12px] text-coral">Excluded from every queue: on the opt-out list.</span> : null}
      <span className="text-[11px] text-text-3">
        Model {lead.scoreModelVersion} · rescored {timelineDate(lead.scoredAt, user.timezone).toLowerCase()}
      </span>
      {detail.scoreHistory?.length ? (
        <div className="flex flex-col gap-1 border-t border-line-soft pt-2.5">
          <span className="text-[12px] font-medium text-text-3">History</span>
          {detail.scoreHistory.slice(0, 5).map((h) => (
            <div key={h.id} className="flex justify-between text-[12px]">
              <span className="text-text-2">
                {h.prevTier ? `${h.prevTier} ${h.prevScore} → ` : ""}
                {h.tier} {h.score}
                <span className="text-text-3"> · {h.reason}</span>
              </span>
              <span className="text-text-3">{timelineDate(h.at, user.timezone).toLowerCase()}</span>
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );

  return (
    <>
      <RecordPage
        breadcrumb={[{ label: "Leads", to: "/leads" }, { label: company.name }]}
        status={
          <>
            {company.brandInterest.map((b) => (
              <BrandChip key={b} brand={b} />
            ))}
            <span className="chip bg-glass-2 text-text-2">List · {LIST_LABEL[lead.listType]}</span>
            {lead.suppressed ? <span className="chip bg-peach/20 text-peach-2">Opt-out · never queued</span> : null}
          </>
        }
        title={company.name}
        actions={
          <>
            <Link to={`/call/${lead.id}`} className="btn-primary btn-sm">
              Call
            </Link>
            <button type="button" className="btn-outline btn-sm" onClick={() => setComposing(true)}>
              Email
            </button>
            <Link to={`/call/${lead.id}?book=1`} className="btn-outline btn-sm">
              Book meeting
            </Link>
            <RowMenu
              label="More lead actions"
              items={[
                { label: "Create deal", hidden: !canEditLead, onSelect: () => navigate(`/deals/new?lead=${lead.id}`) },
                { label: "Edit company", hidden: !canEditLead, onSelect: () => setEditingCompany(true) },
                { label: "Ask the AI co-founder about this lead", hidden: !canAccess(user.role, "advisor"), onSelect: () => navigate(askAboutHref(`What's the best next step with ${company.name}? Look at the lead's history, score and open deals.`)) },
                { label: "Archive lead", danger: true, hidden: !isAdmin, onSelect: () => remove(company.name, () => data.archiveLead(lead.id), () => navigate("/leads")) },
              ]}
            />
          </>
        }
        properties={
          <div className="flex flex-col gap-3">
            <LeadTags detail={detail} canEdit={canEditLead} onChanged={load} />
            <PropertyRow
              items={[
                {
                  label: "Stage",
                  value: canEditLead ? (
                    <InlineSelect<Stage> label="Stage" value={lead.stage} options={STAGES.map((st) => ({ value: st, label: STAGE_LABEL[st] }))} onChange={(v) => update({ stage: v }, "Stage changed")} />
                  ) : (
                    STAGE_LABEL[lead.stage]
                  ),
                },
                {
                  label: "Owner",
                  value: isAdmin ? (
                    <InlineSelect
                      label="Owner"
                      value={lead.ownerId ?? "none"}
                      options={[...owners.map((u) => ({ value: u.id, label: u.name })), { value: "none", label: "Unassigned" }]}
                      onChange={(v) => update({ ownerId: v === "none" ? null : v }, "Owner changed")}
                    />
                  ) : (
                    (detail.ownerName ?? "Unassigned")
                  ),
                },
                { label: "Score", value: <span className="font-mono">{lead.tier} {lead.score}</span> },
                { label: "Next", value: <span className={/overdue/.test(next) ? "text-coral" : ""}>{next}</span> },
                { label: "Industry", value: industryLabel(company.industry) },
                { label: "Location", value: `${[company.city, company.region].filter(Boolean).join(", ")}${company.city || company.region ? ", " : ""}${countryLabel(company.country)}` },
                { label: "Local time", value: <span className="num">{localTime(company.timezone)}</span> },
              ]}
            />
          </div>
        }
        tabs={[
          {
            id: "timeline",
            label: "Activity",
            content: (
              <Timeline
                detail={detail}
                users={users}
                tz={user.timezone}
                me={user}
                onChanged={load}
                onNote={async (text) => {
                  await data.addNote(lead.id, text);
                  load();
                }}
              />
            ),
          },
          { id: "contacts", label: "Contacts", count: detail.contacts.length, content: <Contacts detail={detail} onChanged={load} canEdit={canEditLead} /> },
          { id: "signals", label: "Signals", count: detail.signals.length, content: <Signals detail={detail} onChanged={load} /> },
          { id: "deals", label: "Deals", count: dealCount, content: <LeadDeals leadId={id} /> },
          { id: "tasks", label: "Tasks", content: <LinkedTasks type="lead" id={id} spaceHint="Sales" /> },
          { id: "files", label: "Files", content: <RecordFiles entity="lead" id={lead.id} /> },
          { id: "changes", label: "Changes", content: <ActivityTimeline entity="lead" id={lead.id} reloadKey={detail} /> },
        ]}
        side={
          <>
            {next !== "—" ? (
              <NextStepCard
                text={next.charAt(0).toUpperCase() + next.slice(1)}
                action={
                  <Link to={`/call/${lead.id}`} className="btn-outline btn-sm self-start">
                    Open in the call workspace
                  </Link>
                }
              />
            ) : null}
            {score}
            <CustomFieldsPanel entity="lead" id={lead.id} canEdit={canEditLead} />
            <SideCard title={`Compliance now · ${countryLabel(company.country)}`}>
              {detail.compliance
                ? (["call", "email", "sms"] as const).map((ch) => {
                    const r = detail.compliance![ch];
                    return (
                      <div key={ch} className="flex flex-col gap-0.5">
                        <span className={`text-[12px] ${r.allowed ? "text-mint" : "text-coral"}`}>
                          {r.allowed ? "✓" : "✗"} {ch === "sms" ? "Text" : ch === "call" ? "Call" : "Email"} {r.allowed ? "allowed" : "blocked"}
                        </span>
                        <span className="text-[11px] text-text-3">{r.reasons.join(" · ")}</span>
                      </div>
                    );
                  })
                : null}
              {rule ? <span className="text-[12px] text-text-2">{rule.notes}</span> : <span className="text-[12px] text-text-2">No rule for this market yet.</span>}
              {rule && !rule.verified ? <span className="text-[12px] text-amber">Rules for this market aren't confirmed by counsel yet.</span> : null}
              <span className="text-[12px] text-text-2">Lawful basis: {lead.lawfulBasis}</span>
              <span className="text-[12px] text-text-2">Source: {detail.source?.name ?? "—"}</span>
              {lead.erasedAt ? <span className="text-[12px] text-coral">Personal data erased {timelineDate(lead.erasedAt, user.timezone).toLowerCase()}.</span> : null}
              {user.role === "admin" ? <GdprActions leadId={lead.id} erased={!!lead.erasedAt} onDone={load} /> : null}
            </SideCard>
            <SideCard title="Suggested offer" surface>
              <OfferPrices listType={lead.listType} country={company.country} />
              <Link to={`/deals/new?lead=${lead.id}`} className="btn-outline btn-sm justify-between">
                <span>Create quote</span>
                <span aria-hidden="true">→</span>
              </Link>
            </SideCard>
          </>
        }
      />
      {editingCompany ? <CompanyEditModal leadId={lead.id} company={company} onClose={() => setEditingCompany(false)} onSaved={load} /> : null}
      <EmailCompose open={composing} leadId={lead.id} listType={lead.listType} companyName={company.name} onClose={() => setComposing(false)} onQueued={load} />
    </>
  );
};

export default LeadDetailPage;
