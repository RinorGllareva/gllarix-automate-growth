import type { ListType } from "@/config/leads";
import { suggestedOffer } from "@/services/offers";

/** The lead offer with list and pilot prices from the price book, in the lead's market. */
const OfferPrices = ({ listType, country }: { listType: ListType; country: string | null }) => {
  const o = suggestedOffer(listType, country);
  return (
    <div className="flex flex-col gap-2.5 text-[13px]">
      <span className="font-medium text-text">{o.itemNames.join(" + ")}</span>
      <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 overflow-hidden rounded-[14px] border border-line-soft">
        <span className="bg-glass py-2 pl-3 text-text-3" />
        <span className="bg-glass py-2 text-right text-[12px] font-medium text-text-3">Setup</span>
        <span className="bg-glass py-2 pr-3 text-right text-[12px] font-medium text-text-3">Monthly</span>
        <span className="border-t border-line-soft py-2 pl-3 text-text-2">List</span>
        <span className="num border-t border-line-soft py-2 text-right font-medium">{o.list.setup}</span>
        <span className="num border-t border-line-soft py-2 pr-3 text-right font-medium">{o.list.monthly}</span>
        <span className="border-t border-line-soft py-2 pl-3 text-text-2">Pilot</span>
        <span className="num border-t border-line-soft py-2 text-right font-medium text-lime">{o.pilot.setup}</span>
        <span className="num border-t border-line-soft py-2 pr-3 text-right font-medium text-lime">{o.pilot.monthly}</span>
      </div>
      <span className="text-[11.5px] leading-[1.45] text-text-3">{o.marketLabel} · price book v2 · pilot: first month free, 12 months at the pilot rate</span>
    </div>
  );
};

export default OfferPrices;
