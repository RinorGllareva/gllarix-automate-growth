import { useEffect, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useUser } from "@/auth/AuthContext";
import { Icon } from "@/components/ui/primitives";
import { data, type CashSnapshot, type Expense } from "@/data";
import { navForRole } from "@/lib/nav";
import { rv } from "@/lib/motion";
import { monthClose, monthToClose, type CloseItem } from "@/services/money";

/**
 * Money › Finance: the month-end close as a checklist, for the accountant and the founders. Six lines, each linking
 * to where it's fixed; done when all six are green and everyone is paid by the 5th.
 */
const MonthClose = ({ fin }: { fin: { expenses: Expense[]; cash: CashSnapshot[] } }) => {
  const role = useUser().role;
  const [items, setItems] = useState<CloseItem[] | null>(null);
  const month = monthToClose(Date.now());
  useEffect(() => {
    let alive = true;
    (async () => {
      const [invoices, payments, meetings, commissions] = await Promise.allSettled([data.listInvoices(), data.listPayments(), data.listMeetings(), data.listCommissions()]);
      const ok = <T,>(r: PromiseSettledResult<T>) => (r.status === "fulfilled" ? r.value : null);
      const out = monthClose({
        month,
        now: Date.now(),
        expenses: fin.expenses,
        cash: fin.cash,
        invoices: ok(invoices),
        payments: ok(payments),
        closedMonths: ok(meetings)?.closedMonths ?? null,
        commissions: ok(commissions),
      });
      if (alive) setItems(out);
    })();
    return () => {
      alive = false;
    };
  }, [fin, month]);

  if (!items) return null;
  const paths = navForRole(role).map((n) => n.path);
  const done = items.filter((i) => i.done).length;
  const label = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`));
  const due = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 5)));
  const row = "group flex w-full items-start gap-3 rounded-[14px] border border-line bg-glass px-3 py-2.5 text-[13.5px] transition-[background-color,transform] duration-200";

  return (
    <section aria-label="Month-end close" className="card flex flex-[1_1_360px] flex-col gap-2.5 p-[22px]">
      <div className="flex flex-wrap items-center gap-2.5 text-[13px] text-text-3">
        <h2 className="m-0 text-[16px] text-text">Close {label}</h2>
        <span className={`num ${done === items.length ? "font-semibold text-lime" : ""}`}>
          {done} of {items.length}
        </span>
      </div>
      <div className="flex flex-col gap-1.5">
        {items.map((i, n) => {
          const body: ReactNode = (
            <>
              <span
                className={`mt-px grid h-5 w-5 shrink-0 place-items-center rounded-[6px] border-[1.5px] transition-colors duration-300 ${
                  i.done ? "border-accent bg-accent text-accent-ink" : i.done === null ? "border-dashed border-line-strong text-text-3" : "border-dim"
                }`}
                aria-label={i.done ? "Done" : i.done === null ? "Not visible to you" : "To do"}
              >
                {i.done ? (
                  <span className="pop-in grid place-items-center" style={{ animationDelay: `${0.3 + n * 0.06}s` }}>
                    <Icon d="M5 12.5l4.5 4.5L19 7.5" size={12} />
                  </span>
                ) : null}
              </span>
              <span className="flex min-w-0 flex-1 flex-col text-left">
                <span className={i.done ? "text-text-3 line-through" : "group-hover:text-text"}>{i.label}</span>
                <span className="mt-0.5 text-[12px] text-text-3">
                  {i.detail} · {i.owner}
                </span>
              </span>
            </>
          );
          // Founder lines can point to pages the accountant can't open: show them, don't link them.
          return paths.includes(i.to) ? (
            <Link key={i.key} to={i.to} className={`${row} rv hover:bg-glass-2 active:scale-[0.99]`} style={rv(n)}>
              {body}
            </Link>
          ) : (
            <div key={i.key} className={`${row} rv`} style={rv(n)}>
              {body}
            </div>
          );
        })}
      </div>
      <span className="text-[12px] text-dim">Statements paid by {due}</span>
    </section>
  );
};

export default MonthClose;
