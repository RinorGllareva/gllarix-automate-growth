import { useCallback, useEffect, useState } from "react";
import { usePageChrome } from "@/components/shell/PageChrome";
import { useToast } from "@/components/ui/overlay";
import { EmptyState, Icon, SkeletonRows } from "@/components/ui/primitives";
import { data, type AgentHome, type AgentMode, type AgentSettings } from "@/data";
import { tableDate } from "@/lib/format";
import { CountUp, Ring, rv } from "@/lib/motion";

const MODES: { key: AgentMode; label: string; help: string }[] = [
  { key: "off", label: "Off", help: "Humans call back every inbound request." },
  { key: "shadow", label: "Shadow", help: "Shows who it would call and what it would say. Nobody is called." },
  { key: "live", label: "Live", help: "Calls and books meetings. Needs Twilio and an AI voice." },
];

const SHIELD = "M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6z";
const RULES = [
  "Only people who asked to be contacted, in countries where we call, inside their local hours.",
  "Hands over to a human the moment someone asks for one, or is upset.",
  "Never quotes prices or promises results; it books the meeting.",
  "The prompt and keys live on the server, never in the browser.",
];

/**
 * AI › AI BDR agent: calls back inbound requests within minutes, asks the qualifying questions and books a meeting
 * with a human. Never cold-calls: an AI voice needs the person's prior consent (US TCPA, FCC Feb 2024).
 */
const Agent = () => {
  const toast = useToast();
  const [home, setHome] = useState<AgentHome | null>(null);
  const [draft, setDraft] = useState<AgentSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  usePageChrome({ context: "AI · BDR agent" });
  const load = useCallback(
    () =>
      data.agentHome().then((h) => {
        setHome(h);
        setDraft(h.settings);
      }, (e: Error) => setError(e.message)),
    [],
  );
  useEffect(() => {
    load();
  }, [load]);

  if (error) return <EmptyState title={error} />;
  if (!home || !draft) return <SkeletonRows rows={6} />;
  const dirty = JSON.stringify(draft) !== JSON.stringify(home.settings);
  const save = async (patch: Partial<AgentSettings> = draft) => {
    try {
      await data.saveAgent(patch);
      toast("Agent settings saved", "good");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };
  const allowed = home.plan.filter((p) => p.allowed);
  const share = home.plan.length ? allowed.length / home.plan.length : 0;

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0 flex-[1_1_480px]">
          <h1 className="page-title m-0">AI BDR agent</h1>
          <p className="mb-0 mt-2 max-w-[660px] text-[14px] text-text-3">
            Calls back people who asked us to, within minutes, asks the qualifying questions and books 15 minutes with a human. It never cold-calls: an AI voice needs the person's prior consent (US TCPA,
            FCC ruling of February 2024), and Europe is stricter.
          </p>
        </div>
      </header>

      <section aria-label="Mode" className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3.5">
        {MODES.map((m, i) => {
          const on = home.settings.mode === m.key;
          const blocked = m.key === "live" && !home.liveAvailable;
          return (
            <button
              key={m.key}
              type="button"
              aria-pressed={on}
              disabled={blocked}
              onClick={() => save({ mode: m.key })}
              style={rv(i)}
              className={`rv flex flex-col gap-2 rounded-[18px] border p-4 text-left transition-[transform,border-color,background-color,box-shadow] duration-300 ease-out disabled:cursor-not-allowed disabled:opacity-60 ${
                on
                  ? "border-lime/50 bg-lime/10 shadow-[0_0_0_3px_color-mix(in_srgb,var(--lime)_12%,transparent)]"
                  : "border-line bg-glass enabled:hover:-translate-y-0.5 enabled:hover:border-line-strong"
              }`}
            >
              <span className="flex items-center gap-2">
                <span className="font-display text-[17px] font-medium">{m.label}</span>
                {on ? <span className="chip bg-lime/15 text-lime">Current</span> : null}
                {blocked ? <span className="chip bg-peach/20 text-peach-2">Needs Twilio</span> : null}
              </span>
              <span className="text-[13px] text-text-3">{m.help}</span>
            </button>
          );
        })}
      </section>

      <div className="flex flex-wrap items-start gap-[18px]">
        <section aria-label="Who it would call now" className="card flex min-w-0 flex-[1_1_360px] flex-col gap-3 p-[22px]">
          <div className="flex flex-wrap items-center gap-3">
            {home.plan.length ? (
              <Ring pct={share} size={52} color="var(--lime)" label={`${allowed.length} of ${home.plan.length} it may call`}>
                <text x="50" y="57" textAnchor="middle" fontSize="24" fontWeight="600" fill="var(--text)">
                  {allowed.length}
                </text>
              </Ring>
            ) : null}
            <h2 className="m-0 min-w-0 flex-1 text-[16px]">
              Right now · <CountUp value={allowed.length} /> to call, <CountUp value={home.plan.length - allowed.length} /> for a human
            </h2>
            <button
              type="button"
              className="btn-outline btn-sm"
              disabled={home.settings.mode === "off"}
              onClick={async () => {
                try {
                  const r = await data.runAgentShadow();
                  toast(`Shadow run: would call ${r.wouldCall} of ${r.considered}`, "good");
                  load();
                } catch (e) {
                  toast((e as Error).message, "error");
                }
              }}
            >
              Run in shadow
            </button>
          </div>
          {home.plan.length ? (
            home.plan.map((p, i) => (
              <article key={p.requestId} className="mini hov rv flex flex-wrap items-center gap-2.5 text-[13px]" style={rv(i + 1)}>
                <div className="min-w-0 flex-[1_1_200px]">
                  <span className="block font-medium">
                    {p.name} · {p.company}
                  </span>
                  <span className="num block text-[12.5px] text-text-3">{p.phone}</span>
                </div>
                {p.allowed ? (
                  <span className="chip bg-lime/15 text-lime">{home.settings.mode === "off" ? "Eligible" : "Would call"}</span>
                ) : (
                  <span className="chip bg-blue/20 text-blue">Human</span>
                )}
                <span className={`basis-full text-[12px] ${p.allowed ? "text-text-2" : "text-text-3"}`}>{p.reason}</span>
                {p.allowed ? <p className="m-0 basis-full rounded-[12px] bg-inset px-3 py-2 text-[13px] italic text-text-2">"{p.opener}"</p> : null}
              </article>
            ))
          ) : (
            <EmptyState title="No open inbound request with a phone number. When one arrives, it shows here." />
          )}
          <ul className="m-0 mt-1.5 flex list-none flex-col gap-2 p-0 text-[13px] text-text-2">
            {RULES.map((r) => (
              <li key={r} className="flex gap-2.5">
                <span className="mt-0.5 shrink-0 text-lime">
                  <Icon d={SHIELD} size={16} />
                </span>
                <span>{r}</span>
              </li>
            ))}
          </ul>
          {home.runs.length ? (
            <div className="flex flex-col gap-1.5">
              <span className="text-[12.5px] font-medium text-text-2">Shadow runs</span>
              {home.runs.map((r, i) => (
                <span key={r.id} className="fade-up flex items-center gap-2.5 rounded-[12px] bg-glass px-3 py-2 text-[12px] text-text-3" style={{ animationDelay: `${200 + i * 40}ms` }}>
                  <span className="h-2 w-2 shrink-0 rounded-full bg-blue" />
                  {tableDate(r.at)} · considered {r.considered} · would call {r.wouldCall} · left for a human {r.blocked}
                </span>
              ))}
            </div>
          ) : null}
        </section>

        <form
          aria-label="Agent settings"
          className="card flex min-w-0 flex-[1.3_1_460px] flex-col gap-3.5 p-[22px] text-[13px]"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <h2 className="m-0 text-[16px]">How it calls</h2>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">Opening line (said word for word)</span>
            <textarea className="input h-auto min-h-[96px] rounded-[16px] p-3.5 text-[15px]" value={draft.disclosure} onChange={(e) => setDraft({ ...draft, disclosure: e.target.value })} />
            <span className="text-[12px] text-text-3">Must say it's an AI and that the call is recorded. {"{{name}}"} and {"{{brand}}"} are filled in.</span>
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">Qualifying questions, one per line</span>
            <textarea className="input h-auto min-h-[88px] rounded-[16px] p-3.5 text-[15px]" value={draft.questions.join("\n")} onChange={(e) => setDraft({ ...draft, questions: e.target.value.split("\n") })} />
          </label>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-2.5">
            <label className="flex flex-col gap-1.5">
              <span className="field-label">Call from (their time)</span>
              <input className="input" type="time" value={draft.hoursFrom} onChange={(e) => setDraft({ ...draft, hoursFrom: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="field-label">Until</span>
              <input className="input" type="time" value={draft.hoursTo} onChange={(e) => setDraft({ ...draft, hoursTo: e.target.value })} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="field-label">Call back within (min)</span>
              <input className="input" type="number" min={1} max={60} value={draft.withinMinutes} onChange={(e) => setDraft({ ...draft, withinMinutes: Number(e.target.value) })} />
            </label>
            <label className="flex flex-col gap-1.5">
              <span className="field-label">Attempts</span>
              <input className="input" type="number" min={1} max={3} value={draft.maxAttempts} onChange={(e) => setDraft({ ...draft, maxAttempts: Number(e.target.value) })} />
            </label>
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">Books the meeting with</span>
            <select className="input" value={draft.handoffTo ?? ""} onChange={(e) => setDraft({ ...draft, handoffTo: e.target.value || null })}>
              <option value="">Whoever owns the request</option>
              {home.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn-light self-start" disabled={!dirty}>
            Save
          </button>
        </form>
      </div>
    </div>
  );
};

export default Agent;
