import { useCallback, useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { data, type CheckoutSession } from "@/data";

/**
 * Stand-in for Stripe Checkout in TEST mode. It never asks for card details: a single button simulates a successful
 * test payment and fires the same checkout.session.completed webhook Stripe would send. Real Stripe Checkout replaces it
 * once the Stripe test keys are connected server-side.
 */
const FakeCheckout = () => {
  const { id = "" } = useParams();
  const [state, setState] = useState<{ session: CheckoutSession; companyName: string } | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => data.checkoutSession(id).then(setState), [id]);
  useEffect(() => {
    load();
  }, [load]);

  if (state === undefined) return <div className="min-h-screen" />;
  if (state === null)
    return (
      <div className="flex min-h-screen items-center justify-center px-4 text-text">
        <p className="card fade-up m-0 p-7 text-[15px] text-text-2">This checkout link isn't valid.</p>
      </div>
    );
  const { session, companyName } = state;
  const amount = `${session.currency === "USD" ? "$" : "€"}${(session.amountMinor / 100).toLocaleString("en-US")}`;

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-10 text-text">
      <div className="card fade-up flex w-full max-w-[460px] flex-col gap-5 p-7 sm:p-8">
        <span className="chip self-start bg-gold/15 text-gold">Test mode · no real payment</span>
        <span className="text-[13px] font-medium text-text-3">{companyName}</span>
        <span className="num -mt-2 font-display text-[48px] font-medium leading-none tracking-[-0.035em]">{amount}</span>
        <span className="text-[14px] leading-[1.55] text-text-2">{session.description}</span>
        {session.status === "complete" ? (
          <>
            <span className="pop-in flex items-center gap-2.5 text-[15px] font-medium text-mint">
              <span className="grid h-7 w-7 place-items-center rounded-full bg-mint text-[13px] font-bold text-[#141311]" aria-hidden="true">
                ✓
              </span>
              Payment complete.
            </span>
            <a className="btn-outline self-start" href={document.referrer || "/"}>
              Back to the quote
            </a>
          </>
        ) : (
          <button
            type="button"
            className="btn-primary h-12 justify-between px-6"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await data.completeTestCheckout(id);
              await load();
              setBusy(false);
            }}
          >
            <span>Simulate successful test payment</span>
            <span aria-hidden="true">→</span>
          </button>
        )}
        <span className="break-all text-[12px] text-text-3">Session {session.id}</span>
      </div>
    </div>
  );
};

export default FakeCheckout;
