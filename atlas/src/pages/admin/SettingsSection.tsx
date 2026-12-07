import { useEffect, useState } from "react";
import { useToast } from "@/components/ui/overlay";
import { EmptyState } from "@/components/ui/primitives";
import { EMAIL_SEND_WINDOW } from "@/config/emailTemplates";
import { QUEUE } from "@/config/queue";
import { MEETING_BONUS_MINOR, USD_PER_EUR } from "@/config/targets";
import { data, type Branding } from "@/data";
import { rv } from "@/lib/motion";

/** Admin › Settings (admin/02_SETTINGS.md). M5 makes Branding editable; the other groups are shown read-only from config. */
const SettingsSection = () => {
  const toast = useToast();
  const [branding, setBranding] = useState<Branding | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    data.getBranding().then(setBranding);
  }, []);
  if (!branding) return <EmptyState title="Loading settings…" />;

  const readOnly: [string, [string, string][]][] = [
    [
      "Queue",
      [
        ["Reserve for follow-ups", `${QUEUE.reserveFollowupsPct}%`],
        ["Minimum new A-tier", `${QUEUE.minNewATierPct}%`],
        ["Max call attempts per 10 business days", String(QUEUE.limits.maxCallAttemptsPer10BusinessDays)],
        ["Days between emails", String(QUEUE.limits.minDaysBetweenEmails)],
        ["Cold email send window (lead-local)", EMAIL_SEND_WINDOW],
      ],
    ],
    [
      "Commissions and pricing",
      [
        ["Meeting bonus", `$${MEETING_BONUS_MINOR / 100}`],
        ["Planning FX rate", `€1 = $${USD_PER_EUR}`],
      ],
    ],
  ];

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0 flex-[1_1_480px]">
          <h1 className="page-title m-0">Settings</h1>
          <p className="mb-0 mt-2 max-w-[660px] text-[14px] text-text-3">Queue, KPI and commission settings become editable here later; today they live in src/config.</p>
        </div>
      </header>

      <div className="flex flex-wrap items-start gap-[18px]">
        <form
          className="card flex min-w-0 flex-[1.3_1_420px] flex-col gap-3.5 p-[22px]"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            try {
              await data.saveBranding(branding);
              toast("Branding saved · queued emails updated", "good");
            } catch (err) {
              toast((err as Error).message, "error");
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2 className="m-0 text-[16px]">Branding · used in every email</h2>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">Footer postal address (required by CAN-SPAM; no email sends until it's set)</span>
            <textarea
              className="input h-auto min-h-20 py-2.5"
              value={branding.footerAddress}
              onChange={(e) => setBranding({ ...branding, footerAddress: e.target.value })}
              placeholder="Company name, street, city, postcode, country"
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">Live demo line (trades intro email)</span>
            <input className="input" value={branding.demoNumber} onChange={(e) => setBranding({ ...branding, demoNumber: e.target.value })} placeholder="+1 …" />
          </label>
          <button type="submit" className="btn-light self-start" disabled={busy}>
            Save branding
          </button>
        </form>

        <div className="flex min-w-0 flex-[1_1_340px] flex-col gap-[18px]">
          {readOnly.map(([title, rows]) => (
            <section key={title} aria-label={title} className="card flex flex-col gap-2 p-[22px]">
              <h2 className="m-0 pb-1 text-[16px]">{title}</h2>
              {rows.map(([k, v], i) => (
                <div key={k} className="rv flex items-center justify-between gap-4 rounded-[14px] bg-glass px-3 py-2.5 text-[13px] transition hover:translate-x-1 hover:bg-glass-2" style={rv(i)}>
                  <span className="text-text-2">{k}</span>
                  <span className="num font-medium">{v}</span>
                </div>
              ))}
            </section>
          ))}
        </div>
      </div>
    </div>
  );
};

export default SettingsSection;
