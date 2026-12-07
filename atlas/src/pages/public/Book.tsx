import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { useParams } from "react-router-dom";
import { AtlasMark } from "@/components/ui/primitives";
import { data, type BookingPage, type BookingSlot } from "@/data";
import { rv } from "@/lib/motion";
import { localDateKey, localHHMM, zoneAbbr } from "@/services/time";

const visitorTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
const dayTitle = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: visitorTz }).format(new Date(iso));

/** Public booking page (O6): pick a 30-minute slot, leave contact details, get a confirmation and reminders. */
const Book = () => {
  const { slug = "" } = useParams();
  const [page, setPage] = useState<BookingPage | null | undefined>(undefined);
  const [slot, setSlot] = useState<BookingSlot | null>(null);
  const [form, setForm] = useState({ name: "", email: "", company: "", phone: "", country: "", notes: "" });
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ meetingAt: string; ownerName: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => data.bookingPage(slug).then(setPage), [slug]);
  useEffect(() => {
    load();
  }, [load]);

  const days = useMemo(() => {
    const by = new Map<string, BookingSlot[]>();
    for (const s of page?.slots ?? []) {
      const k = localDateKey(new Date(s.start), visitorTz);
      by.set(k, [...(by.get(k) ?? []), s]);
    }
    return [...by.entries()];
  }, [page]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!slot) return;
    setBusy(true);
    setError(null);
    try {
      setDone(await data.book({ slug, start: slot.start, ...form }));
    } catch (err) {
      setError((err as Error).message);
      load();
      setSlot(null);
    } finally {
      setBusy(false);
    }
  };

  const brandName = page?.brand === "arcadian" ? "Arcadian" : "Gllarix";

  return (
    <div className="min-h-screen px-4 py-10 text-text sm:px-8 sm:py-14">
      <div className="mx-auto flex max-w-[720px] flex-col gap-6">
        <div className="fade-up flex items-center gap-3 px-1">
          <span className="grid h-[38px] w-[38px] place-items-center rounded-[12px] bg-lime text-[#141311] transition-transform duration-500 ease-spring hover:-rotate-12 hover:scale-105">
            <AtlasMark size={22} />
          </span>
          <span className="font-display text-[16px] font-semibold tracking-[0.12em]">{page ? brandName.toUpperCase() : "ATLAS"}</span>
        </div>

        <main className="card fade-up flex flex-col gap-7 p-6 sm:p-9" style={{ animationDelay: "70ms" }}>
          {page === undefined ? (
            <div className="skeleton h-40 rounded-[18px]" />
          ) : page === null ? (
            <p className="m-0 text-[16px] text-text-2">This booking page doesn't exist. Check the link you were sent.</p>
          ) : done ? (
            <section aria-label="Booked" className="flex flex-col items-start gap-4">
              <span className="pop-in grid h-12 w-12 place-items-center rounded-full bg-lime text-[20px] font-bold text-[#141311]" aria-hidden="true">
                ✓
              </span>
              <span className="chip bg-lime/15 text-lime">You're booked</span>
              <h1 className="m-0 font-display text-[clamp(30px,5vw,44px)] font-medium leading-[1.05] tracking-[-0.03em]">
                {dayTitle(done.meetingAt)}, {localHHMM(new Date(done.meetingAt), visitorTz)}
              </h1>
              <p className="m-0 max-w-[560px] text-[15px] leading-[1.55] text-text-2">
                {done.ownerName} will meet you by video. A confirmation is on its way to {form.email}, with{" "}
                {new Date(done.meetingAt).getTime() - Date.now() > 24 * 3_600_000 ? "reminders a day and an hour before" : "a reminder an hour before"}.
              </p>
            </section>
          ) : (
            <>
              <div className="flex flex-col gap-3">
                <span className="chip self-start bg-blue/20 text-blue">Book 30 minutes with {page.ownerName}</span>
                <h1 className="m-0 font-display text-[clamp(32px,5vw,48px)] font-medium leading-[1.02] tracking-[-0.03em]">{slot ? "Your details" : "Pick a time"}</h1>
                <p className="m-0 max-w-[560px] text-[14px] leading-[1.55] text-text-3">
                  Times are in your timezone ({visitorTz.replace(/_/g, " ")}). {page.ownerName} works in {zoneAbbr(page.timezone)}.
                </p>
              </div>

              {error ? (
                <p role="alert" className="m-0 rounded-[14px] border border-coral/35 bg-coral/10 px-4 py-3 text-[14px] text-coral">
                  {error}
                </p>
              ) : null}

              {!slot ? (
                days.length ? (
                  <div className="flex flex-col gap-3">
                    {days.map(([k, slots], di) => (
                      <section key={k} aria-label={dayTitle(slots[0].start)} className="mini rv flex flex-col gap-3" style={rv(di)}>
                        <h2 className="m-0 text-[15px] font-medium">{dayTitle(slots[0].start)}</h2>
                        <div className="flex flex-wrap gap-2">
                          {slots.map((s, si) => (
                            <button
                              key={s.start}
                              type="button"
                              onClick={() => setSlot(s)}
                              className="pop-in num h-11 min-w-20 rounded-full border border-blue/35 px-4 text-[13.5px] font-medium text-blue transition duration-200 hover:-translate-y-0.5 hover:border-transparent hover:bg-blue hover:text-[#141311] active:scale-95"
                              style={{ animationDelay: `${120 + si * 30}ms` }}
                            >
                              {localHHMM(new Date(s.start), visitorTz)}
                            </button>
                          ))}
                        </div>
                      </section>
                    ))}
                  </div>
                ) : (
                  <p className="m-0 text-[15px] text-text-2">No free times in the next five business days. Please check back tomorrow.</p>
                )
              ) : (
                <form onSubmit={submit} className="fade-up flex max-w-[520px] flex-col gap-4">
                  <div className="flex items-center justify-between gap-3 rounded-full border border-blue/35 bg-blue/10 py-2 pl-5 pr-2 text-[14px]">
                    <span>
                      {dayTitle(slot.start)}, <span className="num font-semibold">{localHHMM(new Date(slot.start), visitorTz)}</span>
                    </span>
                    <button type="button" className="btn-outline btn-sm" onClick={() => setSlot(null)}>
                      Change
                    </button>
                  </div>
                  {(
                    [
                      ["name", "Your name", "text", true],
                      ["email", "Work email", "email", true],
                      ["company", "Company", "text", true],
                      ["phone", "Phone (optional)", "tel", false],
                      ["country", "Country code (optional, e.g. US, GB)", "text", false],
                    ] as const
                  ).map(([k, label, type, required]) => (
                    <label key={k} className="flex flex-col gap-2">
                      <span className="field-label">{label}</span>
                      <input className="input h-12 rounded-full px-5" type={type} required={required} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
                    </label>
                  ))}
                  <label className="flex flex-col gap-2">
                    <span className="field-label">Anything we should know? (optional)</span>
                    <textarea className="input h-auto min-h-24 rounded-[18px] px-4 py-3" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                  </label>
                  <span className="text-[12.5px] text-text-3">By booking you agree to get a confirmation and two reminders about this meeting by email.</span>
                  <button type="submit" className="btn-primary h-12 justify-between px-6" disabled={busy}>
                    <span>{busy ? "Booking…" : "Book this time"}</span>
                    <span aria-hidden="true">→</span>
                  </button>
                </form>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
};

export default Book;
