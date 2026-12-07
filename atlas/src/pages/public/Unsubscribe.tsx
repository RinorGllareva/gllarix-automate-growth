import { useState } from "react";
import { useParams } from "react-router-dom";
import { AtlasMark } from "@/components/ui/primitives";
import { data, type UnsubscribeResult } from "@/data";

/**
 * One-click unsubscribe from any Atlas email. The click (not the page load) unsubscribes,
 * so link scanners that prefetch URLs can't opt people out by accident.
 */
const Unsubscribe = () => {
  const { token = "" } = useParams();
  const [result, setResult] = useState<UnsubscribeResult | null>(null);
  const [busy, setBusy] = useState(false);

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10 text-text">
      <div className="flex w-full max-w-[520px] flex-col gap-6">
        <span className="fade-up grid h-[38px] w-[38px] place-items-center self-center rounded-[12px] bg-lime text-[#141311] transition-transform duration-500 ease-spring hover:-rotate-12 hover:scale-105">
          <AtlasMark size={22} />
        </span>
        <div className="card fade-up flex flex-col gap-5 p-7 text-center sm:p-9" style={{ animationDelay: "70ms" }}>
          {result ? (
            result.ok ? (
              <section aria-label="Unsubscribed" className="flex flex-col items-center gap-3">
                <span className="pop-in grid h-12 w-12 place-items-center rounded-full bg-lime text-[20px] font-bold text-[#141311]" aria-hidden="true">
                  ✓
                </span>
                <h1 className="m-0 font-display text-[clamp(30px,5vw,40px)] font-medium leading-[1.05] tracking-[-0.03em]">You're unsubscribed.</h1>
                <p className="m-0 text-[15px] leading-[1.55] text-text-2">
                  {result.email} won't get any more emails from Gllarix or Arcadian{result.alreadyUnsubscribed ? " (it was already on our opt-out list)" : ""}.
                </p>
              </section>
            ) : (
              <p className="fade-up m-0 text-[15px] leading-[1.55] text-text-2">This link isn't valid any more. Reply to the email with "unsubscribe" and we'll remove you by hand.</p>
            )
          ) : (
            <section aria-label="Unsubscribe" className="flex flex-col items-center gap-5">
              <h1 className="m-0 font-display text-[clamp(30px,5vw,40px)] font-medium leading-[1.05] tracking-[-0.03em]">Stop these emails?</h1>
              <p className="m-0 text-[15px] leading-[1.55] text-text-2">One click removes you from every Gllarix and Arcadian email list.</p>
              <button
                type="button"
                className="btn-primary h-12 px-7"
                disabled={busy}
                onClick={async () => {
                  setBusy(true);
                  setResult(await data.unsubscribe(token));
                }}
              >
                Unsubscribe
              </button>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};

export default Unsubscribe;
