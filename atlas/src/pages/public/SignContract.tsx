import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { AtlasMark } from "@/components/ui/primitives";
import { data, type PublicContract } from "@/data";
import { contractSections } from "@/services/contracts";

/**
 * Public signing page (/c/:token): the contract text, then sign by typing a full name and ticking "I agree".
 * No account, no password and no payment details are asked for here.
 */
const SignContract = () => {
  const { token = "" } = useParams();
  const [c, setC] = useState<PublicContract | null | undefined>(undefined);
  const [f, setF] = useState({ name: "", title: "", email: "", agree: false });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => data.publicContract(token).then(setC, () => setC(null)), [token]);
  useEffect(() => {
    load();
  }, [load]);

  if (c === undefined) return <div className="min-h-screen" />;
  if (c === null)
    return (
      <div className="flex min-h-screen items-center justify-center px-4 py-10 text-text">
        <p className="card fade-up m-0 max-w-[520px] p-7 text-[16px] text-text-2">This signing link isn't valid any more. Ask us for a fresh one.</p>
      </div>
    );

  const sign = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      setC(await data.signContract(token, { name: f.name, title: f.title || null, email: f.email, agree: f.agree }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen px-4 py-10 text-text sm:px-8 sm:py-14">
      <div className="mx-auto flex max-w-[760px] flex-col gap-6">
        <div className="fade-up flex items-center gap-3 px-1">
          <span className="grid h-[38px] w-[38px] place-items-center rounded-[12px] bg-lime text-[#141311] transition-transform duration-500 ease-spring hover:-rotate-12 hover:scale-105">
            <AtlasMark size={22} />
          </span>
          <span className="font-display text-[16px] font-semibold tracking-[0.04em]">{c.brandName}</span>
        </div>
        <div className="fade-up flex flex-col gap-3 px-1" style={{ animationDelay: "70ms" }}>
          <span className="text-[13px] text-text-3">Agreement for {c.companyName}</span>
          <h1 className="m-0 font-display text-[clamp(32px,5vw,48px)] font-medium leading-[1.02] tracking-[-0.03em]">{c.title}</h1>
          {c.draftTemplate ? (
            <p className="m-0 flex items-start gap-3 rounded-[16px] border border-gold/35 bg-gold/10 px-4 py-3 text-[13px] leading-[1.5] text-text-2">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="mt-0.5 shrink-0 text-gold">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 11v5M12 8h.01" />
              </svg>
              Draft wording: our lawyer still reviews this template. Parts in [brackets] are being confirmed. Reply to us with any question before you sign.
            </p>
          ) : null}
        </div>

        <article className="card fade-up flex flex-col gap-5 p-6 text-[14px] leading-relaxed sm:p-8" style={{ animationDelay: "140ms" }}>
          {contractSections(c.body).map((s, i) => (
            <section key={i} className="flex flex-col gap-1.5">
              {s.heading ? <h2 className="m-0 text-[16px]">{s.heading}</h2> : null}
              <p className="m-0 whitespace-pre-wrap text-text-2">{s.body}</p>
            </section>
          ))}
        </article>

        {c.status === "signed" && c.signature ? (
          <section
            aria-label="Signed"
            className="card pop-in flex flex-col gap-3 border-mint/40 p-6 sm:p-8"
            style={{ background: "linear-gradient(160deg,color-mix(in srgb,var(--mint) 14%,transparent),color-mix(in srgb,var(--mint) 3%,transparent))" }}
          >
            <span className="flex items-center gap-3 font-display text-[20px] font-medium text-mint">
              <span className="grid h-9 w-9 place-items-center rounded-full bg-mint text-[16px] font-bold text-[#141311]" aria-hidden="true">
                ✓
              </span>
              Signed. Thank you.
            </span>
            <span className="text-[14px] text-text-2">
              Signed by {c.signature.name}
              {c.signature.title ? `, ${c.signature.title}` : ""} on {new Date(c.signature.at).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" })}.
            </span>
            {c.signedPdfUrl ? (
              <a href={c.signedPdfUrl} download={`${c.title} - signed.pdf`} className="btn-primary self-start">
                Download the signed PDF
              </a>
            ) : null}
            <span className="break-all text-[11.5px] text-text-3">Fingerprint of the signed text (SHA-256): {c.signature.hash}</span>
          </section>
        ) : (
          <form onSubmit={sign} className="card fade-up flex flex-col gap-5 p-6 sm:p-8" style={{ animationDelay: "210ms" }} aria-label="Sign the agreement">
            <h2 className="m-0 text-[20px]">Sign</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="flex flex-col gap-2">
                <span className="field-label">Full name</span>
                <input className="input h-12 rounded-full px-5" required autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
              </label>
              <label className="flex flex-col gap-2">
                <span className="field-label">Your role (optional)</span>
                <input className="input h-12 rounded-full px-5" autoComplete="organization-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
              </label>
              <label className="flex flex-col gap-2 sm:col-span-2">
                <span className="field-label">Email (we send the signed copy here)</span>
                <input className="input h-12 rounded-full px-5" type="email" required autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
              </label>
            </div>
            {f.name.trim() ? (
              <div className="fade-up rounded-[18px] border border-dashed border-line-strong bg-glass px-5 py-4">
                <span className="block text-[11.5px] text-text-3">Your signature</span>
                <span className="font-serif text-[28px] italic">{f.name}</span>
              </div>
            ) : null}
            <label className="flex cursor-pointer items-start gap-3 text-[13.5px] leading-[1.5]">
              <input type="checkbox" className="mt-0.5 h-[18px] w-[18px] shrink-0 accent-[var(--accent)]" checked={f.agree} onChange={(e) => setF({ ...f, agree: e.target.checked })} />
              <span>I agree to this agreement on behalf of {c.companyName}, and that typing my name here is my electronic signature.</span>
            </label>
            {error ? (
              <p role="alert" className="m-0 text-[13px] text-coral">
                {error}
              </p>
            ) : null}
            <button type="submit" className="btn-primary h-12 self-start px-7" disabled={busy || !f.agree || !f.name.trim()}>
              {busy ? "Signing…" : "Sign the agreement"}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};

export default SignContract;
