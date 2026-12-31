import type { Design } from "./design";
import { extractPrices } from "./prices";

/**
 * Visual Version Diff (#15) between a live Design and a Draft Design before publishing.
 * Summarizes every price change, added/removed item, slide count delta, and layout/style change.
 */
export interface PriceDiff {
  key: string;
  label: string;
  from: string | null;
  to: string | null;
}

export interface DesignDiff {
  pricesChanged: PriceDiff[];
  itemsAdded: PriceDiff[];
  itemsRemoved: PriceDiff[];
  slidesBefore: number;
  slidesAfter: number;
  layoutChanges: number;
  totalChanges: number;
}

export function diffDesigns(live: Design, draft: Design): DesignDiff {
  const livePrices = new Map(extractPrices(live).map((p) => [p.key, p]));
  const draftPrices = new Map(extractPrices(draft).map((p) => [p.key, p]));

  const pricesChanged: PriceDiff[] = [];
  const itemsAdded: PriceDiff[] = [];
  const itemsRemoved: PriceDiff[] = [];

  for (const [key, dp] of draftPrices) {
    const lp = livePrices.get(key);
    const label = [dp.category, dp.name, dp.size].filter(Boolean).join(" · ");
    if (!lp) itemsAdded.push({ key, label, from: null, to: dp.price });
    else if (lp.price !== dp.price) pricesChanged.push({ key, label, from: lp.price, to: dp.price });
  }
  for (const [key, lp] of livePrices) {
    if (!draftPrices.has(key)) {
      const label = [lp.category, lp.name, lp.size].filter(Boolean).join(" · ");
      itemsRemoved.push({ key, label, from: lp.price, to: null });
    }
  }

  let layoutChanges = 0;
  const maxSlides = Math.max(live.slides.length, draft.slides.length);
  for (let i = 0; i < maxSlides; i++) {
    const ls = live.slides[i], ds = draft.slides[i];
    if (!ls || !ds) { layoutChanges++; continue; }
    if (ls.background !== ds.background || ls.duration !== ds.duration || JSON.stringify(ls.effect) !== JSON.stringify(ds.effect)) layoutChanges++;
    const lMap = new Map(ls.elements.map((e) => [e.id, e]));
    const dMap = new Map(ds.elements.map((e) => [e.id, e]));
    for (const [id, de] of dMap) {
      const le = lMap.get(id);
      if (!le || le.x !== de.x || le.y !== de.y || le.w !== de.w || le.h !== de.h || le.type !== de.type) layoutChanges++;
    }
    for (const id of lMap.keys()) if (!dMap.has(id)) layoutChanges++;
  }

  return {
    pricesChanged,
    itemsAdded,
    itemsRemoved,
    slidesBefore: live.slides.length,
    slidesAfter: draft.slides.length,
    layoutChanges,
    totalChanges: pricesChanged.length + itemsAdded.length + itemsRemoved.length + layoutChanges,
  };
}
