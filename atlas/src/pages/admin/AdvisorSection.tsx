import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useToast } from "@/components/ui/overlay";
import { EmptyState, SkeletonRows, Toggle } from "@/components/ui/primitives";
import { ADVISOR_TOOLS, data, type AdvisorSettings, type ToolName, type User } from "@/data";
import { rv } from "@/lib/motion";

/** Admin › AI co-founder (A19): who may use it, tools per person and the monthly cap. Finance data lives in Money › Finance. */
const AdvisorSection = () => {
  const toast = useToast();
  const [settings, setSettings] = useState<AdvisorSettings | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toolUser, setToolUser] = useState("u-bdr");
  const [users, setUsers] = useState<User[]>([]);

  const load = useCallback(async () => {
    try {
      setSettings(await data.advisorSettings());
      setUsers(await data.listUsers());
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const save = async (patch: Partial<AdvisorSettings>, msg = "Saved") => {
    try {
      await data.setAdvisorSettings(patch);
      toast(msg, "good");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  if (error) return <EmptyState title={error} />;
  if (!settings) return <SkeletonRows rows={6} />;
  const off = settings.disabledTools[toolUser] ?? [];

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0 flex-[1_1_480px]">
          <h1 className="page-title m-0">AI co-founder</h1>
        </div>
      </header>

      <div className="flex flex-wrap items-start gap-[18px]">
        <section aria-label="Access" className="card flex min-w-0 flex-[1_1_340px] flex-col gap-2.5 p-[22px]">
          <h2 className="m-0 pb-1 text-[16px]">Who can ask · admins always</h2>
          {(["bdr", "closer", "implementer", "viewer"] as const).map((r, i) => (
            <div key={r} className="rv flex items-center justify-between gap-3 rounded-[14px] bg-glass px-3 py-2 text-[14px]" style={rv(i)}>
              <span>{{ bdr: "BDR", closer: "Closer", implementer: "Implementer", viewer: "Viewer (off by default)" }[r]}</span>
              <Toggle checked={settings.roles[r]} onChange={(v) => save({ roles: { ...settings.roles, [r]: v } })} label={settings.roles[r] ? "On" : "Off"} ariaLabel={`${{ bdr: "BDRs", closer: "Closers", implementer: "Implementers", viewer: "Viewers" }[r]} can ask the AI co-founder`} />
            </div>
          ))}
          <span className="text-[12px] text-text-3">Tools still follow each role's access: a BDR never gets finance or other people's data.</span>
        </section>

        <section aria-label="Tools per person" className="card flex min-w-0 flex-[1.4_1_460px] flex-col gap-3 p-[22px]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="m-0 text-[16px]">Tools switched off for</h2>
            <select className="input h-10 w-auto rounded-full px-4" value={toolUser} onChange={(e) => setToolUser(e.target.value)} aria-label="Person">
              {users.filter((u) => u.active).map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} · {u.role}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(190px,1fr))] gap-1.5">
            {ADVISOR_TOOLS.map((t) => (
              <label
                key={t}
                className={`flex cursor-pointer items-center gap-2 rounded-[12px] border px-3 py-2 font-mono text-[12px] transition-colors ${off.includes(t) ? "border-peach/35 bg-peach/[0.1] text-peach-2" : "border-line-soft bg-glass hover:bg-glass-2"}`}
              >
                <input
                  type="checkbox"
                  className="accent-peach"
                  checked={off.includes(t)}
                  onChange={(e) => {
                    const next: ToolName[] = e.target.checked ? [...off, t] : off.filter((x) => x !== t);
                    save({ disabledTools: { ...settings.disabledTools, [toolUser]: next } }, e.target.checked ? `${t} off` : `${t} on`);
                  }}
                />
                {t}
              </label>
            ))}
          </div>
        </section>
      </div>

      <section aria-label="Monthly cap" className="card flex flex-wrap items-center justify-between gap-3 p-[22px] text-[13px]">
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-[16px]">Monthly AI cap · planner + advisor</h2>
          <span className="text-[12.5px] text-text-3">New questions are blocked once the month's AI cost reaches the cap.</span>
        </div>
        <form
          className="flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            const v = Number(new FormData(e.currentTarget).get("cap"));
            save({ monthlyCapMinor: Math.round(v * 100) }, "Cap saved");
          }}
        >
          <span>€</span>
          <input name="cap" className="input h-10 w-24 font-mono" type="number" min={0} step={1} defaultValue={settings.monthlyCapMinor / 100} aria-label="Monthly cap in EUR" />
          <button type="submit" className="btn-light btn-sm">
            Save
          </button>
        </form>
      </section>

      <section aria-label="Finance data" className="card flex flex-wrap items-center justify-between gap-3 p-[22px] text-[13px]">
        <div className="flex flex-col gap-1">
          <h2 className="m-0 text-[16px]">Finance data it reads</h2>
          <span className="text-[12.5px] text-text-3">Expenses and cash snapshots now live in Money › Finance.</span>
        </div>
        <Link to="/finance" className="btn-outline">
          Open Finance
        </Link>
      </section>
    </div>
  );
};

export default AdvisorSection;
