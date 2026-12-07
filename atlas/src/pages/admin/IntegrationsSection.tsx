import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useToast } from "@/components/ui/overlay";
import { SkeletonRows } from "@/components/ui/primitives";
import { data, type EmailMessage, type InboxUsage, type SenderRun } from "@/data";
import { tableDate } from "@/lib/format";
import { rv } from "@/lib/motion";
import { localHHMM } from "@/services/time";
import LeadSourcesCard from "./LeadSourcesCard";

const STATUS_TONE: Record<EmailMessage["status"], string> = {
  queued: "bg-blue/20 text-blue",
  sent: "bg-lime/15 text-lime",
  blocked: "bg-peach/20 text-peach-2",
  cancelled: "bg-glass-2 text-text-3",
};

/** Admin › Integrations (admin/09_INTEGRATIONS.md): M5 adds the email sender — inboxes, caps, outbox. */
const IntegrationsSection = () => {
  const toast = useToast();
  const [inboxes, setInboxes] = useState<InboxUsage[] | null>(null);
  const [outbox, setOutbox] = useState<EmailMessage[]>([]);
  const [run, setRun] = useState<SenderRun | null>(null);
  const [busy, setBusy] = useState(false);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const load = useCallback(() => {
    data.inboxes().then(setInboxes);
    data.outbox().then(setOutbox);
    data.lastSenderRun().then(setRun);
  }, []);
  useEffect(load, [load]);

  const runNow = async () => {
    setBusy(true);
    try {
      const r = await data.runSender();
      toast(`Sender ran · ${r.sent} sent · ${r.deferred.length} waiting · ${r.blocked.length} blocked · ${r.replies} replies`, "good");
      load();
    } finally {
      setBusy(false);
    }
  };

  const cols = "grid-cols-[90px_minmax(0,1.4fr)_minmax(0,1.6fr)_90px_minmax(0,1.6fr)_110px]";

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0 flex-[1_1_480px]">
          <h1 className="page-title m-0">Integrations</h1>
        </div>
      </header>

      <section aria-label="Email sending" className="card flex flex-col gap-3.5 p-[22px]">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="m-0 text-[16px]">Google Workspace · sending inboxes</h2>
          <span className="flex flex-wrap items-center gap-2.5">
            <span className="chip bg-gold/[0.18] text-gold">Fake mailbox · nothing is really sent</span>
            <button type="button" className="btn-light btn-sm" disabled={busy} onClick={runNow}>
              Run sender now
            </button>
          </span>
        </div>
        {inboxes ? (
          inboxes.map((i, n) => (
            <div key={i.id} className="mini rv flex flex-col gap-2 py-3" style={rv(n)}>
              <div className="flex justify-between gap-3 text-[13px]">
                <span>
                  {i.address} <span className="text-text-3">· {i.brand}</span>
                </span>
                <span className="num text-text-2">
                  {i.sentToday} / {i.capToday} today{i.capToday < i.dailyCap ? ` · warming up to ${i.dailyCap}` : ""}
                </span>
              </div>
              <div className="track h-1.5">
                <div className={`fill ${i.sentToday >= i.capToday ? "bg-gold" : "bg-lime"}`} style={{ width: `${Math.min(100, (i.sentToday / i.capToday) * 100)}%` }} />
              </div>
            </div>
          ))
        ) : (
          <SkeletonRows rows={3} />
        )}
        <span className="text-[12px] text-text-3">
          {run ? `Last run ${localHHMM(new Date(run.at), tz)} · ${run.sent} sent · ${run.deferred.length} waiting · ${run.blocked.length} blocked · ${run.replies} replies · ${run.ms} ms. ` : ""}
          Runs every minute while Atlas is open; in production a scheduled server job sends through the Gmail API.
        </span>
        {run?.deferred.length ? (
          <span className="text-[12px] text-gold">
            Waiting: {[...new Set(run.deferred.map((d) => d.reason))].slice(0, 3).join(" · ")}
          </span>
        ) : null}
      </section>

      <section aria-label="Outbox" className="card min-w-0 overflow-x-auto px-3.5 pb-2.5 pt-[18px]">
        <h2 className="m-0 px-1.5 pb-1 text-[16px]">Outbox</h2>
        <div className={`grid ${cols} min-w-[900px] gap-3 px-2 py-3 text-[12px] font-medium text-text-3`}>
          <span>Status</span>
          <span>To</span>
          <span>Subject</span>
          <span>When</span>
          <span>Why / reply</span>
          <span />
        </div>
        {outbox.slice(0, 60).map((m, i) => (
          <div
            key={m.id}
            className={`fade-up grid ${cols} min-w-[900px] items-center gap-3 border-t border-line-soft px-2 py-[11px] text-[13.5px] transition-colors hover:bg-glass`}
            style={{ animationDelay: `${150 + Math.min(i, 20) * 30}ms` }}
          >
            <span>
              <span className={`chip capitalize ${m.repliedAt ? "bg-lilac/20 text-lilac" : m.unsubscribedAt ? "bg-peach/20 text-peach-2" : STATUS_TONE[m.status]}`}>
                {m.repliedAt ? "Replied" : m.unsubscribedAt ? "Unsubscribed" : m.status}
              </span>
            </span>
            <Link to={`/leads/${m.leadId}`} className="truncate font-medium hover:text-lime">
              {m.to ?? "—"}
            </Link>
            <span className="truncate text-text-2">{m.subject}</span>
            <span className="num text-[12px] text-text-3">{tableDate(m.sentAt ?? m.queuedAt)}</span>
            <span className="truncate text-[12px] text-text-2">{m.replySnippet ? `"${m.replySnippet}"` : (m.reason ?? "")}</span>
            <span>
              {m.status === "sent" && !m.repliedAt ? (
                <button
                  type="button"
                  className="btn-ghost"
                  onClick={async () => {
                    await data.simulateReply(m.id, "Sounds interesting, can we talk Thursday?");
                    await data.runSender();
                    toast("Reply simulated · cadence stopped", "good");
                    load();
                  }}
                >
                  Simulate reply
                </button>
              ) : null}
            </span>
          </div>
        ))}
        {!outbox.length ? <p className="m-0 px-2 py-6 text-[13px] text-text-2">No emails yet. Cadence emails appear here as queues are built.</p> : null}
      </section>

      <LeadSourcesCard />

      <section aria-label="Other integrations" className="card flex flex-col gap-2 p-[22px] text-[13px] text-text-2">
        <h2 className="m-0 text-[16px] text-text">Other integrations</h2>
        <span>Twilio (calls), Stripe (deposits), the voice platform, transcription and the Anthropic API connect in their milestones. Secrets are stored server-side only.</span>
      </section>
    </div>
  );
};

export default IntegrationsSection;
