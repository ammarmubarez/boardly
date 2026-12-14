"use client";
import { useEffect } from "react";

/**
 * Phones show each table row as a card (see `.tbl[data-cards]` in globals.css). Each cell needs its
 * column's name beside it, so this copies the header text onto the cells as `data-label`, and keeps
 * doing so as rows come and go. Tables without a header row, and the price grid, stay tables.
 */
export function TableCards() {
  useEffect(() => {
    let queued = 0;
    const label = () => {
      queued = 0;
      document.querySelectorAll<HTMLTableElement>("table.tbl:not(.prices)").forEach((t) => {
        const head = t.tHead?.rows[0];
        if (!head) return;
        const names: string[] = [];
        for (const th of Array.from(head.cells)) for (let i = 0; i < th.colSpan; i++) names.push(th.textContent?.trim() ?? "");
        if (!t.hasAttribute("data-cards")) t.setAttribute("data-cards", "");
        for (const body of Array.from(t.tBodies)) for (const row of Array.from(body.rows)) {
          let col = 0;
          for (const td of Array.from(row.cells)) {
            const name = td.colSpan > 1 ? "" : names[col] ?? "";
            if (name) { if (td.getAttribute("data-label") !== name) td.setAttribute("data-label", name); }
            else if (td.hasAttribute("data-label")) td.removeAttribute("data-label");
            col += td.colSpan;
          }
        }
      });
    };
    label();
    const mo = new MutationObserver(() => { if (!queued) queued = requestAnimationFrame(label); });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); if (queued) cancelAnimationFrame(queued); };
  }, []);
  return null;
}
