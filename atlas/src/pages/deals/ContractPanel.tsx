import { useCallback, useEffect, useState } from "react";
import { useToast } from "@/components/ui/overlay";
import { Pill } from "@/components/ui/primitives";
import { data, type Contract, type ContractStatus } from "@/data";
import { tableDate } from "@/lib/format";
import { contractSections } from "@/services/contracts";

const STATUS: Record<ContractStatus, { label: string; hue: "text-3" | "blue" | "cyan" | "mint" | "coral" }> = {
  draft: { label: "Draft", hue: "text-3" },
  sent: { label: "Sent", hue: "blue" },
  viewed: { label: "Opened", hue: "cyan" },
  signed: { label: "Signed", hue: "mint" },
  void: { label: "Void", hue: "coral" },
};

/**
 * Deal › Contract: fill the agreement from the latest quote, check or edit the draft, send the signing link,
 * and find the signed PDF (also on the client's files).
 */
const ContractPanel = ({ dealId, canEdit, contactEmail, hasQuote }: { dealId: string; canEdit: boolean; contactEmail: string | null; hasQuote: boolean }) => {
  const toast = useToast();
  const [list, setList] = useState<Contract[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [to, setTo] = useState(contactEmail ?? "");
  const load = useCallback(() => data.listContracts(dealId).then(setList, () => setList([])), [dealId]);
  useEffect(() => {
    load();
  }, [load]);
  if (!list) return null;
  const current = list.find((c) => c.status !== "void") ?? null;
  const run = async (fn: () => Promise<unknown>, msg: string) => {
    try {
      await fn();
      toast(msg, "good");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const link = current ? `${location.origin}/c/${current.token}` : "";

  if (!current)
    return (
      <div className="card flex flex-col items-start gap-3.5 p-[22px] text-[13.5px]">
        <h2 className="m-0 text-[16px]">Contract</h2>
        <span className="max-w-[560px] leading-[1.5] text-text-2">
          {hasQuote ? "Fill the agreement from the latest quote: package, prices, pilot terms and service levels." : "Save a quote first. The contract takes its package and prices from it."}
        </span>
        {canEdit ? (
          <button type="button" className="btn-primary" disabled={!hasQuote} onClick={() => run(() => data.createContract(dealId), "Contract drafted from the quote")}>
            Create contract
          </button>
        ) : null}
        {list.length ? <span className="text-[12px] text-text-3">{list.length} earlier version{list.length > 1 ? "s" : ""} voided.</span> : null}
      </div>
    );

  return (
    <div className="card flex flex-col gap-4 p-[22px] text-[13px]">
      <div className="flex flex-wrap items-center gap-2.5">
        <h2 className="m-0 text-[16px]">
          {current.title} v{current.version}
        </h2>
        <Pill hue={STATUS[current.status].hue} dot>
          {STATUS[current.status].label}
        </Pill>
        <span className="text-text-3">
          {current.signature
            ? `Signed by ${current.signature.name} · ${tableDate(current.signature.at)}`
            : current.viewedAt
              ? `Opened ${tableDate(current.viewedAt)}`
              : current.sentAt
                ? `Sent to ${current.sentTo} · ${tableDate(current.sentAt)}`
                : `From quote v${current.quoteVersion}`}
        </span>
      </div>

      {editing !== null ? (
        <div className="fade-up flex flex-col gap-2.5">
          <textarea aria-label="Contract text" className="input h-auto min-h-[320px] rounded-[16px] p-3.5 font-mono text-[12px] leading-relaxed" value={editing} onChange={(e) => setEditing(e.target.value)} />
          <span className="text-[12px] text-text-3">Each section starts with "## Heading". Keep [brackets] until the detail is confirmed.</span>
          <div className="flex gap-2">
            <button type="button" className="btn-primary" onClick={() => run(() => data.saveContractDraft(current.id, editing), "Draft saved").then(() => setEditing(null))}>
              Save draft
            </button>
            <button type="button" className="btn-outline" onClick={() => setEditing(null)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <details className="group rounded-[18px] border border-line bg-glass transition-colors open:bg-glass-2">
          <summary className="flex cursor-pointer list-none items-center gap-2.5 px-4 py-3 text-text-2 transition-colors hover:text-text [&::-webkit-details-marker]:hidden">
            <span aria-hidden="true" className="inline-block text-[16px] text-text-3 transition-transform duration-300 ease-spring group-open:rotate-90">
              ›
            </span>
            Read the contract
          </summary>
          <div className="flex max-h-[360px] flex-col gap-3.5 overflow-y-auto px-4 pb-4">
            {contractSections(current.body).map((s, i) => (
              <div key={i}>
                <span className="block font-display text-[14px] font-medium">{s.heading}</span>
                <span className="mt-1 block whitespace-pre-wrap leading-[1.55] text-text-2">{s.body}</span>
              </div>
            ))}
          </div>
        </details>
      )}

      {canEdit && current.status !== "signed" && editing === null ? (
        <div className="flex flex-col gap-3">
          {current.status === "draft" ? (
            <button type="button" className="btn-outline btn-sm self-start" onClick={() => setEditing(current.body)}>
              Edit the text
            </button>
          ) : null}
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex min-w-[240px] flex-1 flex-col gap-1.5">
              <span className="field-label">Signer's email</span>
              <input className="input rounded-full px-4" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="owner@client.example" />
            </label>
            <button type="button" className="btn-primary" onClick={() => run(() => data.sendContract(current.id, to), current.status === "draft" ? "Signing link ready" : "Signing link sent again")}>
              {current.status === "draft" ? "Send for signature" : "Send again"}
            </button>
          </div>
          {current.status !== "draft" ? (
            <div className="flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-full border border-line bg-inset px-3.5 py-2 text-[12px] text-text-2">{link}</code>
              <button
                type="button"
                className="btn-outline btn-sm"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(link);
                    toast("Signing link copied", "good");
                  } catch {
                    toast(link, "info");
                  }
                }}
              >
                Copy link
              </button>
              <a href={link} target="_blank" rel="noreferrer" className="btn-ghost h-9 px-2 text-[12.5px]">
                Open ↗
              </a>
            </div>
          ) : null}
          <div className="flex gap-4 border-t border-line-soft pt-3">
            <button type="button" className="btn-ghost text-[12.5px]" onClick={() => run(() => data.createContract(dealId), "New version drafted from the latest quote")}>
              Redo from the latest quote
            </button>
            <button type="button" className="btn-ghost text-[12.5px] !text-coral hover:!text-text" onClick={() => run(() => data.voidContract(current.id), "Contract voided")}>
              Void
            </button>
          </div>
        </div>
      ) : null}
      {current.status === "signed" ? <span className="text-[12.5px] text-text-3">The signed PDF with its audit trail is in the deal's and the client's files.</span> : null}
    </div>
  );
};

export default ContractPanel;
