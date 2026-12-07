import { useEffect, useState } from "react";
import {
  BrandChip,
  EmptyState,
  KpiCard,
  SkeletonRows,
  StageChip,
  StatusChip,
  TierBadge,
  Toggle,
} from "@/components/ui/primitives";
import { Drawer, Modal, Toast, useToast } from "@/components/ui/overlay";
import FilterChip from "@/components/ui/FilterChip";
import { CountUp, Ring, rv } from "@/lib/motion";

/** Swatches read their hex from the live CSS variables, so drift from tokens.css is visible. */
const SWATCHES = [
  ["Ground", "--bg"],
  ["Glass", "--glass"],
  ["Hairline", "--line"],
  ["Text", "--text"],
  ["Secondary", "--text-2"],
  ["Muted", "--text-3"],
  ["Lime · accent", "--lime"],
  ["Blue", "--blue"],
  ["Peach", "--peach"],
  ["Lilac", "--lilac"],
  ["Gold", "--gold"],
  ["Mint · good", "--mint"],
  ["Coral · stop", "--coral"],
  ["Cream", "--cream"],
  ["Sky", "--sky"],
] as const;

const Swatch = ({ name, variable, i }: { name: string; variable: string; i: number }) => {
  const [hex, setHex] = useState("");
  useEffect(() => {
    setHex(getComputedStyle(document.documentElement).getPropertyValue(variable).trim().toUpperCase());
  }, [variable]);
  return (
    <div className="rv flex flex-col gap-1.5" style={rv(i)}>
      <div className="h-14 rounded-[14px] border border-line" style={{ background: `var(${variable})` }} />
      <span className="text-[12px]">{name}</span>
      <span className="truncate font-mono text-[11px] text-text-3">{hex || variable}</span>
    </div>
  );
};

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section aria-label={title} className="card flex min-w-0 flex-col gap-4 p-[22px]">
    <h2 className="m-0 text-[16px]">{title}</h2>
    {children}
  </section>
);

const StyleGuide = () => {
  const toast = useToast();
  const [modal, setModal] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [toggle, setToggle] = useState(true);
  const [chips, setChips] = useState<string[]>(["A", "B"]);
  const [seg, setSeg] = useState("Today");

  return (
    <div className="flex flex-col gap-[18px]">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3.5 px-1">
        <div className="min-w-0 flex-[1_1_480px]">
          <h1 className="page-title m-0">Style guide</h1>
          <p className="mb-0 mt-2 max-w-[660px] text-[14px] text-text-3">Warm night glass · Inter Tight titles, Inter body · lime accent · rounded glass cards and pills · light and dark.</p>
        </div>
      </header>

      <div className="grid items-start gap-[18px] xl:grid-cols-[1.1fr_1fr_1fr]">
        <Section title="Color">
          <div className="grid grid-cols-3 gap-2.5">
            {SWATCHES.map(([name, v], i) => (
              <Swatch key={v} name={name} variable={v} i={i} />
            ))}
          </div>
        </Section>

        <Section title="Type">
          <span className="font-display text-[clamp(64px,8vw,96px)] font-medium leading-[0.9] tracking-[-0.045em]">96</span>
          <span className="page-title">Page title 52</span>
          <span className="font-display text-[24px] font-medium tracking-[-0.025em]">Section 24</span>
          <span className="text-[15px] leading-relaxed text-text-2">Body 15 regular. Plain, short sentences. Secondary text uses the secondary token.</span>
          <span className="label-caps">Label 12.5 · muted</span>
          <span className="num text-[14px]">$1,780 · 07:42 · A 80 · tabular numbers</span>
        </Section>

        <Section title="Components">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary">
              Primary →
            </button>
            <button type="button" className="btn-light">
              Light
            </button>
            <button type="button" className="btn-outline">
              Outline →
            </button>
            <button type="button" className="btn-danger">
              Danger
            </button>
            <button type="button" className="btn-ghost">
              Text link
            </button>
          </div>
          <div className="seg self-start">
            {["Today", "Week", "Month"].map((s) => (
              <button key={s} type="button" aria-pressed={seg === s} onClick={() => setSeg(s)}>
                {s}
              </button>
            ))}
          </div>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">Input</span>
            <input className="input" defaultValue="Ridgeway Heating & Air" />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="field-label">Select</span>
            <select className="input" defaultValue="trades">
              <option value="trades">Trades</option>
              <option value="developers">Developers</option>
            </select>
          </label>
          <div className="flex flex-wrap items-center gap-6">
            <label className="inline-flex items-center gap-2.5 text-[13px] text-text-2">
              <input type="checkbox" defaultChecked className="h-4 w-4 accent-lime" />
              Checkbox
            </label>
            <Toggle checked={toggle} onChange={setToggle} label="Toggle" />
          </div>
          <div className="flex items-center gap-2">
            <TierBadge tier="A" score={80} />
            <TierBadge tier="B" score={55} />
            <TierBadge tier="C" score={38} />
            <TierBadge tier="D" score={12} />
            <span className="text-[12px] text-text-3">Tiers A–D</span>
          </div>
          <div className="flex flex-wrap gap-2">
            <BrandChip brand="gllarix" />
            <BrandChip brand="arcadian" />
            <StageChip>Meeting booked</StageChip>
            <StatusChip status="on_track" />
            <StatusChip status="watch" />
            <StatusChip status="off_track" />
            <span className="chip bg-lime/15 text-lime">Chip</span>
            <span className="chip bg-peach/20 text-peach-2">Chip</span>
          </div>
        </Section>
      </div>

      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3.5">
        <KpiCard index="01" title="Connect rate" value="30–40%" caption="Label under the number" tone="mint" />
        <KpiCard title="Meetings this week" value="12" caption="Counts up on load" tone="cyan" />
        <div className="card hov flex items-center gap-4 p-[22px]">
          <Ring pct={0.72} size={72} color="var(--lime)" label="72% of target">
            <text x="50" y="57" textAnchor="middle" fontSize="22" fontWeight="600" fill="var(--text)">
              72%
            </text>
          </Ring>
          <span className="flex flex-col gap-1">
            <span className="text-[12.5px] text-text-3">Ring</span>
            <span className="font-display text-[28px] font-medium leading-none">
              <CountUp value="€1,240" />
            </span>
          </span>
        </div>
        <div className="card hov flex flex-col justify-center gap-2.5 p-[22px]">
          <span className="text-[12.5px] text-text-3">Progress track</span>
          <span className="track">
            <span className="fill block bg-lime" style={{ width: "64%" }} />
          </span>
          <span className="track">
            <span className="fill block bg-blue" style={{ width: "38%" }} />
          </span>
        </div>
      </div>

      <div className="grid items-start gap-[18px] lg:grid-cols-2 2xl:grid-cols-3">
        <Section title="Table row">
          <div className="overflow-x-auto">
            <table className="glass-table w-full min-w-[360px] border-collapse text-[13.5px]">
              <thead>
                <tr>
                  <th>Tier</th>
                  <th>Company</th>
                  <th className="!text-right">Local time</th>
                </tr>
              </thead>
              <tbody>
                <tr className="fade-up">
                  <td>
                    <TierBadge tier="A" score={78} />
                  </td>
                  <td>
                    Summit Roofing Co. <span className="text-text-3">· Atlanta, GA</span>
                  </td>
                  <td className="num text-right text-text-2">07:42 local</td>
                </tr>
                <tr className="fade-up" style={{ animationDelay: "35ms" }}>
                  <td>
                    <TierBadge tier="B" score={55} />
                  </td>
                  <td>
                    Summerfield Plumbing <span className="text-text-3">· Tulsa, OK</span>
                  </td>
                  <td className="num text-right text-text-2">06:42 local</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Section>

        <Section title="Navigation">
          <span className="flex h-11 items-center gap-3 rounded-[14px] bg-glass-3 px-3.5 text-[14px] font-medium text-text">
            Active menu item<span className="ml-auto">→</span>
          </span>
          <span className="flex h-11 items-center gap-3 rounded-[14px] px-3.5 text-[14px] text-text-2 transition hover:translate-x-1 hover:text-text">Inactive menu item</span>
          <div className="flex flex-wrap gap-2">
            <FilterChip label="Tier" summary={chips.length ? chips.join(", ") : "All"} options={["A", "B", "C", "D"].map((t) => ({ value: t, label: `Tier ${t}` }))} selected={chips} onChange={setChips} active={chips.length > 0} />
            <FilterChip label="List" summary="All lists" options={[{ value: "trades", label: "Trades" }]} selected={[]} onChange={() => undefined} active={false} />
          </div>
        </Section>

        <Section title="Feedback">
          <Toast tone="good">Meeting booked · Harbor Air Services</Toast>
          <button type="button" className="btn-outline self-start" onClick={() => toast("Saved · changes are live", "good")}>
            Show a toast
          </button>
          <span className="text-[14px] text-text-2">
            Typing caret<span className="typing" aria-hidden="true" />
          </span>
        </Section>

        <Section title="Empty and loading">
          <EmptyState
            title="No leads match these filters. Clear a filter or import a CSV."
            action={
              <button type="button" className="btn-outline">
                Import CSV →
              </button>
            }
          />
          <div className="mini p-0">
            <SkeletonRows rows={2} />
          </div>
        </Section>

        <Section title="Overlays">
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-outline" onClick={() => setModal(true)}>
              Open modal
            </button>
            <button type="button" className="btn-outline" onClick={() => setDrawer(true)}>
              Open side drawer
            </button>
          </div>
        </Section>
      </div>

      <Modal open={modal} onClose={() => setModal(false)} title="Modal">
        <p className="m-0 mb-5 text-[14px] text-text-2">Modals hold one decision. Esc or the close button dismisses them.</p>
        <div className="flex gap-2">
          <button type="button" className="btn-primary" onClick={() => setModal(false)}>
            Confirm →
          </button>
          <button type="button" className="btn-outline" onClick={() => setModal(false)}>
            Cancel
          </button>
        </div>
      </Modal>
      <Drawer open={drawer} onClose={() => setDrawer(false)} title="Side drawer">
        <p className="m-0 p-[22px] text-[14px] text-text-2">Drawers show detail without leaving the page, like the audit diff.</p>
      </Drawer>
    </div>
  );
};

export default StyleGuide;
