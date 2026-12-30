"use client";
import { BOARDLY_SLIDE } from "@/lib/boardly-screen";
import type { ScreenFormat, Slide } from "@/lib/design";
import { MenuThumb } from "./MenuThumb";

export interface PickerMenu { id: string; name: string; location_id?: string | null; slide?: Slide | null; screen?: ScreenFormat | null }

const W = 212;

/**
 * Pick the menu a TV shows from cards with a picture of each menu's first slide, like the TV's own
 * "Choose the menu". "" is the store's default menu. Radio buttons underneath, so arrow keys move between cards.
 */
export function MenuPicker({ menus, value, onChange, defaultMenuId, name = "menu" }: {
  menus: PickerMenu[]; value: string; onChange: (id: string) => void; defaultMenuId?: string | null; name?: string;
}) {
  const def = defaultMenuId ? menus.find((m) => m.id === defaultMenuId) : undefined;
  const cards = [
    { id: "", name: "Store default", sub: def ? `Now: ${def.name}` : "The Boardly logo, until you choose a menu", slide: def ? def.slide : BOARDLY_SLIDE, screen: def?.screen },
    ...menus.map((m) => ({ id: m.id, name: m.name, sub: m.location_id === undefined ? "" : m.location_id ? "This store's own" : "Shared with every store", slide: m.slide, screen: m.screen })),
  ];
  return (
    <div className="mpick" role="radiogroup" aria-label="Menu this TV shows">
      {cards.map((c) => (
        <label key={c.id || "default"} className={`mpick-card${value === c.id ? " on" : ""}`}>
          <input type="radio" name={name} value={c.id} checked={value === c.id} onChange={() => onChange(c.id)} />
          <span className="mpick-pic">
            {c.slide ? <MenuThumb slide={c.slide} screen={c.screen} w={W} /> : <span className="mpick-none">{c.id ? "No slides yet" : "This menu is empty"}</span>}
            {value === c.id && <span className="mpick-check" aria-hidden>✓</span>}
          </span>
          <span className="mpick-name">{c.name}</span>
          {c.sub && <span className="mpick-sub">{c.sub}</span>}
        </label>
      ))}
    </div>
  );
}
