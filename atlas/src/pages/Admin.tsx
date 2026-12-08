import { useEffect, useState } from "react";
import { NavLink, useParams } from "react-router-dom";
import { data, type AuditEntry, type User } from "@/data";
import { EmptyState, Icon, ICONS, SkeletonRows } from "@/components/ui/primitives";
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

/** Admin sections, grouped for the left rail. `d` is the rail icon's path. */
const GROUPS = [
  {
    label: "Team",
    items: [
      { id: "users", label: "Users and roles", milestone: "M0", d: "M9 11a4 4 0 1 0 0-8a4 4 0 0 0 0 8M2 21a7 7 0 0 1 14 0M16 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4-6.3" },
      { id: "commissions", label: "Commission rules", milestone: "Apps", d: "M19 5L5 19M7 9a2 2 0 1 0 0-4a2 2 0 0 0 0 4M17 19a2 2 0 1 0 0-4a2 2 0 0 0 0 4" },
      { id: "advisor", label: "AI co-founder", milestone: "M14", d: ICONS.sparkle },
    ],
  },
  {
    label: "Company",
    items: [
      { id: "company", label: "Company profile", milestone: "Apps", d: "M4 21V5l8-2v18M12 8h8v13M3 21h18M8 8h.01M8 12h.01M8 16h.01M16 12h.01M16 16h.01" },
      { id: "settings", label: "Settings", milestone: "M1", d: "M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1M15 4v4M9 10v4M17 16v4" },
      { id: "price-book", label: "Price book", milestone: "M6", d: ICONS.tag },
      { id: "country-rules", label: "Country rules", milestone: "M2", d: "M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" },
    ],
  },
  {
    label: "Selling",
    items: [
      { id: "scoring", label: "Scoring models", milestone: "M2", d: ICONS.workload },
      { id: "cadences", label: "Cadences", milestone: "M3", d: "M4 12a8 8 0 0 1 14-5.3M20 4v5h-5M20 12a8 8 0 0 1-14 5.3M4 20v-5h5" },
      { id: "fields", label: "Fields", milestone: "Apps", d: ICONS.list },
    ],
  },
  {
    label: "Data",
    items: [
      { id: "import", label: "Import Center", milestone: "Apps", d: "M12 4v11M7 10l5 5 5-5M5 20h14" },
      { id: "opt-out", label: "Opt-out list", milestone: "M1", d: "M12 21a9 9 0 1 0 0-18a9 9 0 0 0 0 18M5.6 5.6l12.8 12.8" },
      { id: "trash", label: "Trash", milestone: "Apps", d: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" },
    ],
  },
  {
    label: "System",
    items: [
      { id: "integrations", label: "Integrations", milestone: "M3", d: "M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4" },
      { id: "events", label: "Events and webhooks", milestone: "Apps", d: "M13 3L5 14h6l-1 7 8-11h-6z" },
      { id: "jobs", label: "Background jobs", milestone: "M1", d: ICONS.clock },
      { id: "audit", label: "Audit log", milestone: "M0", d: "M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5" },
    ],
  },
] as const;
type Section = (typeof GROUPS)[number]["items"][number];
type SectionId = Section["id"];
const SECTIONS: readonly Section[] = GROUPS.flatMap((g): readonly Section[] => g.items);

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
    <div className="grid items-start gap-[18px] lg:grid-cols-[228px_minmax(0,1fr)] xl:gap-7">
      {/* A grouped rail on wide screens; one scrolling row of pills on narrow ones. */}
      <nav aria-label="Admin sections" className="card flex min-w-0 gap-1 overflow-x-auto p-1.5 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)] lg:flex-col lg:gap-2 lg:overflow-y-auto lg:overflow-x-hidden lg:p-2">
        {GROUPS.map((g) => (
          <div key={g.label} className="contents lg:flex lg:flex-col lg:gap-0.5">
            <span className="hidden px-3 pb-0.5 pt-1 text-[11.5px] font-medium text-text-3 lg:block">{g.label}</span>
            {g.items.map((s) => (
              <NavLink
                key={s.id}
                to={`/admin/${s.id}`}
                className={({ isActive }) =>
                  `group flex h-9 shrink-0 lg:h-[34px] items-center gap-2.5 whitespace-nowrap rounded-full px-3 text-[13px] transition-colors duration-150 lg:rounded-[12px] ${
                    isActive ? "bg-glass-3 text-text" : "text-text-2 hover:bg-glass-2 hover:text-text"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon d={s.d} size={16} className={`hidden shrink-0 lg:block ${isActive ? "text-lime" : "text-text-3 group-hover:text-text-2"}`} />
                    <span className="min-w-0 flex-1 truncate">{s.label}</span>
                    {s.id === "opt-out" && optOut ? <span className="num text-[11.5px] text-text-3">{optOut}</span> : null}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        ))}
      </nav>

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
    </div>
  );
};

export default Admin;
