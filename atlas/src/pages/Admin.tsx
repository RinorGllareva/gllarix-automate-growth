import { useEffect, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { data, type AuditEntry, type User } from "@/data";
import { EmptyState, SkeletonRows } from "@/components/ui/primitives";
import { Drawer } from "@/components/ui/overlay";
import CadencesSection from "./admin/CadencesSection";
import IntegrationsSection from "./admin/IntegrationsSection";
import JobsSection from "./admin/JobsSection";
import ScoringSection from "./admin/ScoringSection";
import OptOutSection from "./admin/OptOutSection";
import PriceBookSection from "./admin/PriceBookSection";
import SettingsSection from "./admin/SettingsSection";
import AdvisorSection from "./admin/AdvisorSection";
import CountryRulesSection from "./admin/CountryRulesSection";
import TrashSection from "./admin/TrashSection";
import UsersSection from "./admin/UsersSection";
import FieldsSection from "./admin/FieldsSection";
import EventsSection from "./admin/EventsSection";
import ImportCenter from "./admin/ImportCenter";
import { CommissionsSection, CompanySection } from "./admin/CompanySection";

const SECTIONS = [
  { id: "users", label: "Users and roles", milestone: "M0" },
  { id: "settings", label: "Settings", milestone: "M1" },
  { id: "company", label: "Company profile", milestone: "Apps" },
  { id: "commissions", label: "Commission rules", milestone: "Apps" },
  { id: "fields", label: "Fields", milestone: "Apps" },
  { id: "import", label: "Import Center", milestone: "Apps" },
  { id: "events", label: "Events and webhooks", milestone: "Apps" },
  { id: "country-rules", label: "Country rules", milestone: "M2" },
  { id: "scoring", label: "Scoring models", milestone: "M2" },
  { id: "cadences", label: "Cadences", milestone: "M3" },
  { id: "price-book", label: "Price book", milestone: "M6" },
  { id: "opt-out", label: "Opt-out list", milestone: "M1" },
  { id: "jobs", label: "Background jobs", milestone: "M1" },
  { id: "advisor", label: "AI co-founder", milestone: "M14" },
  { id: "integrations", label: "Integrations", milestone: "M3" },
  { id: "audit", label: "Audit log", milestone: "M0" },
  { id: "trash", label: "Trash", milestone: "Apps" },
] as const;

type SectionId = (typeof SECTIONS)[number]["id"];

const formatTime = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).format(
    new Date(iso),
  );

const AuditSection = () => {
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [open, setOpen] = useState<AuditEntry | null>(null);
  useEffect(() => {
    data.listAudit(100).then(setEntries);
    data.listUsers().then(setUsers);
  }, []);
  const who = (id: string | null) => users.find((u) => u.id === id)?.name ?? "—";
  const cols = "grid-cols-[150px_140px_1fr_120px]";

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0 flex-[1_1_480px]">
          <h1 className="page-title m-0">Audit log</h1>
        </div>
      </header>
      {entries && !entries.length ? (
        <EmptyState title="Nothing logged yet. Sign-ins, sign-outs and every change to a record will appear here." />
      ) : (
        <div className="card overflow-x-auto px-3.5 pb-2.5 pt-2">
          <div className={`grid min-w-[620px] ${cols} gap-2.5 px-2 py-3 text-[12px] font-medium text-text-3`}>
            <span>Time</span>
            <span>User</span>
            <span>Action</span>
            <span>Entity</span>
          </div>
          {entries ? (
            entries.map((a, i) => (
              <button
                key={a.id}
                type="button"
                onClick={() => setOpen(a)}
                className={`fade-up grid w-full min-w-[620px] ${cols} h-[48px] items-center gap-2.5 border-t border-line-soft px-2 text-left text-[13.5px] transition-colors hover:bg-glass`}
                style={{ animationDelay: `${150 + Math.min(i, 20) * 25}ms` }}
              >
                <span className="num text-[12px] text-text-2">{formatTime(a.at)}</span>
                <span>{who(a.userId)}</span>
                <span className="font-mono text-[12px]">{a.action}</span>
                <span className="text-text-2">{a.entity}</span>
              </button>
            ))
          ) : (
            <SkeletonRows rows={5} />
          )}
        </div>
      )}
      <Drawer open={Boolean(open)} onClose={() => setOpen(null)} title="Audit entry" width={480}>
        {open ? (
          <div className="flex flex-col gap-4 p-[22px] text-[13px]">
            <span className="chip self-start bg-glass-2 font-mono font-medium text-text">{open.action}</span>
            <span className="text-text-2">
              {who(open.userId)} · {formatTime(open.at)}
            </span>
            <div className="grid grid-cols-2 gap-3">
              {(["before", "after"] as const).map((k) => (
                <div key={k} className="flex flex-col gap-2">
                  <span className="label-caps capitalize">{k}</span>
                  <pre className="m-0 overflow-x-auto rounded-[14px] border border-line-soft bg-inset p-3 font-mono text-[12px] text-text-2">
                    {JSON.stringify(open[k], null, 2) ?? "null"}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </Drawer>
    </div>
  );
};

const Admin = () => {
  const { section = "users" } = useParams<{ section: SectionId }>();
  const current = SECTIONS.find((s) => s.id === section);
  const [optOut, setOptOut] = useState<number | null>(null);
  useEffect(() => {
    data.listSuppression().then((l) => setOptOut(l.length)).catch(() => undefined);
  }, [section]);

  return (
    <div className="flex flex-col gap-[18px]">
      <nav aria-label="Admin sections" className="seg self-start">
        {SECTIONS.map((s) => (
          <NavLink key={s.id} to={`/admin/${s.id}`} className={({ isActive }) => `inline-flex items-center ${isActive ? "on" : ""}`}>
            {s.label}
          </NavLink>
        ))}
      </nav>

      <div className="grid items-start gap-[18px] 2xl:grid-cols-[minmax(0,1fr)_300px]">
        <section className="min-w-0">
          {section === "users" ? (
            <UsersSection />
          ) : section === "audit" ? (
            <AuditSection />
          ) : section === "opt-out" ? (
            <OptOutSection />
          ) : section === "settings" ? (
            <SettingsSection />
          ) : section === "cadences" ? (
            <CadencesSection />
          ) : section === "price-book" ? (
            <PriceBookSection />
          ) : section === "jobs" ? (
            <JobsSection />
          ) : section === "scoring" ? (
            <ScoringSection />
          ) : section === "country-rules" ? (
            <CountryRulesSection />
          ) : section === "advisor" ? (
            <AdvisorSection />
          ) : section === "integrations" ? (
            <IntegrationsSection />
          ) : section === "company" ? (
            <CompanySection />
          ) : section === "commissions" ? (
            <CommissionsSection />
          ) : section === "fields" ? (
            <FieldsSection />
          ) : section === "import" ? (
            <ImportCenter />
          ) : section === "events" ? (
            <EventsSection />
          ) : section === "trash" ? (
            <TrashSection />
          ) : current ? (
            <div className="flex flex-col gap-4">
              <h1 className="page-title m-0">{current.label}</h1>
              <EmptyState title={`This section is built in milestone ${current.milestone}.`} />
            </div>
          ) : (
            <EmptyState title="There's no admin section with that name." />
          )}
        </section>

        <aside className="grid content-start gap-3.5 md:grid-cols-3 2xl:flex 2xl:flex-col">
          <section aria-label="Background jobs" className="card flex flex-col gap-2 p-[18px]">
            <h2 className="m-0 text-[15px]">Background jobs</h2>
            <p className="m-0 text-[13px] text-text-3">
              List build and enrichment runs, logs and retries are in{" "}
              <NavLink to="/admin/jobs" className="text-lime hover:underline">
                Background jobs
              </NavLink>
              .
            </p>
          </section>
          <section aria-label="Paid API caps" className="card flex flex-col gap-2 p-[18px]">
            <h2 className="m-0 text-[15px]">Paid API caps</h2>
            <p className="m-0 text-[13px] text-text-3">
              Places and registry caps are in{" "}
              <NavLink to="/admin/integrations" className="text-lime hover:underline">
                Integrations
              </NavLink>
              ; hitting one pauses the list build and alerts admins.
            </p>
          </section>
          <section
            aria-label="Opt-out list"
            className="card flex flex-col gap-1.5 border-lime/[0.22] p-[18px] text-[13px]"
            style={{ background: "color-mix(in srgb, var(--lime) 8%, transparent)" }}
          >
            <h2 className="m-0 text-[15px]">Opt-out list</h2>
            <span className="text-text-2">
              <span className="num font-display text-[22px] font-medium text-text">{optOut ?? "—"}</span> entries · checked before every queue and send
            </span>
          </section>
        </aside>
      </div>
    </div>
  );
};

export default Admin;
