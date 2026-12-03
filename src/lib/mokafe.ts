import { tableMetrics, uid, type Design, type El, type SlideEffect, type ImageEl, type ShapeEl, type TableColumn, type TableEl, type TableRow } from "./design.ts";

/**
 * Mokafé Coffee House — TV 1 (drinks board). Layout and prices transcribed from
 * assets/mokafe/reference/MOKAFE-Menu-TV1-as-installed.pdf and the photo of the installed board.
 * All coordinates are on the 1920x1080 canvas, measured from the PDF rendered at 1920x1080.
 */
const FONT = "Helvetica, Arial, sans-serif";
// The board is Mokafé's store sign: the forest green of the sign as the whole background, white lettering on it.
// (A green that dark can't be read as text on a dark board, which is why earlier looks with green accents on navy
// never looked like Mokafé.) No glows anywhere: a glow is a blur, and it made the board look soft on TVs.
export const MOKAFE_GREEN = "#1f5a33";
export const BG = `linear-gradient(160deg, ${MOKAFE_GREEN} 0%, #123820 100%)`;
export const TITLE = "#ffffff";
export const TEXT = "#f4f1e6";
export const HEADER = "#d5e3d6";
export const RULE = "#6f9a7c";
/** Logo sheen (ThobeWear-style): a band of white takes 4 s to cross the wordmark, then waits 5 s. */
export const LOGO_SHINE = { color: "#ffffff", sweep: 4, pause: 5, seconds: 9 };
/** Slow green dust drifting behind the board, after the gold sparkles on thobewear.com. Gentle, so prices stay easy to read. */
export const SPARKLES: SlideEffect = { type: "sparkles", color: "#6fc48a", highlight: "#f2fff5", strength: 0.7 };

interface Spec {
  x: number;
  w: number;
  title: string;
  columns: TableColumn[];
  rows: TableRow[];
  colWidth: number;
  /** y of the vertical centre of the title / column-label line (omit when the table has none) */
  headerY?: number;
  /** y of the vertical centre of the first row */
  firstRowY: number;
  itemSize?: number;
}

/** Build a table and position it so its header and first row land exactly on the measured y values. */
function table(s: Spec): TableEl {
  const base = { title: s.title, columns: s.columns, rows: s.rows, titleSize: 28, itemSize: s.itemSize ?? 24 };
  const m = tableMetrics({ ...base, gap: 0 });
  let y: number;
  let gap: number | undefined;
  if (m.hasHeader && s.headerY !== undefined) {
    gap = Math.max(0, Math.round(s.firstRowY - s.headerY - m.headerH / 2 - m.rowH / 2));
    y = s.headerY - m.groupH - m.headerH / 2;
  } else {
    y = s.firstRowY - m.rowH / 2;
  }
  return {
    id: uid(), type: "table", x: s.x, y: Math.round(y), w: s.w, h: tableMetrics({ ...base, gap }).total,
    ...base, gap, colWidth: s.colWidth, uppercase: true, fontFamily: FONT,
    titleColor: TITLE, titleGlow: "", titleBg: "", headerColor: HEADER, color: TEXT, priceColor: TITLE,
  };
}

const rows = (list: [string, ...string[]][]): TableRow[] => list.map(([name, ...prices]) => ({ name, prices }));
const rule = (x: number, y: number, h: number): ShapeEl => ({ id: uid(), type: "shape", x, y, w: 2, h, fill: RULE, radius: 0, opacity: 0.9 });
const image = (assetId: string, x: number, y: number, w: number, h: number, extra: Partial<ImageEl> = {}): ImageEl => ({ id: uid(), type: "image", x, y, w, h, assetId, fit: "contain", radius: 0, ...extra });

// price columns
const SIZE_2: TableColumn[] = [{ label: "12 oz" }, { label: "16 oz" }];
const HOT_ICED: TableColumn[] = [
  { label: "12 oz", group: "HOT" }, { label: "16 oz", group: "HOT" },
  { label: "16 oz", group: "ICED", dx: 14 }, { label: "24 oz", group: "ICED", dx: 14 },
];
const COLD_2: TableColumn[] = [{ label: "16 oz" }, { label: "24 oz" }];

// every specialty latte shares one price line
const L = (name: string): [string, ...string[]] => [name, "7.0", "8.0", "6.0", "7.0"];

export function mokafeDesign(assets: { logo: string; cups: string; refresher: string }): Design {
  const left = { x: 33, w: 457, colWidth: 75 };
  const mid = { x: 541, w: 647, colWidth: 75, columns: HOT_ICED };
  const right = { x: 1265, w: 582, colWidth: 70, columns: COLD_2 };

  const elements: El[] = [
    image(assets.logo, 80, 30, 380, 122, { shine: { ...LOGO_SHINE } }),

    // ---- left column
    table({ ...left, title: "Hot Beverages", columns: SIZE_2, headerY: 224, firstRowY: 264, rows: rows([
      ["Drip Coffee", "4", "5"], ["Americano", "4", "5"], ["Cappuccino", "5", ""], ["Hot Latte", "7", "8"],
      ["Hot Mocha", "7", "8"], ["Hot Chocolate", "6", "7"], ["Hot Chai", "7", "8"], ["Mufawar", "6", "7"],
    ]) }),
    table({ ...left, title: "", columns: [{ label: "6 oz", dx: -75 }], headerY: 516, firstRowY: 548, rows: rows([
      ["Turkish Coffee", "4.0"], ["Espresso", "4.0"], ["Flat White", "5.0"], ["Cortado", "4.0"],
    ]) }),
    table({ ...left, title: "Teas", columns: SIZE_2, headerY: 699, firstRowY: 739, rows: [
      { name: "Herbal Teas", note: "Chamomile, Green Tea,\nEarl Grey, Rooibos", prices: ["4", "5"] },
      { name: "Fresh Mint Tea Cup", prices: ["4", "5"] },
      { name: "Shai Adeni Cup", prices: ["6", "7"] },
    ] }),
    table({ ...left, title: "Tea Pots", columns: [{ label: "", dx: -75 }], headerY: 915, firstRowY: 955, rows: rows([
      ["Fresh Mint Tea", "12"], ["Shai Adeni", "16"],
    ]) }),

    rule(519, 69, 960),

    // ---- middle column
    table({ ...mid, title: "Specialty Drinks", headerY: 79, firstRowY: 128, rows: [
      ...["Maple Oat Latte", "French Toast Latte", "Pistachio Latte", "Nutella Latte", "Honey Cinnamon Latte", "Biscoff Latte",
        "Tiramisu Latte", "Brown Sugar Shaken", "Kinder Bueno Latte", "Spanish Latte", "Cardamom Latte"].map((n) => rows([L(n)])[0]),
      { name: "Chagachino", prices: ["8.0", "9.0", "7.0", "8.0"] },
    ] }),
    table({ ...mid, title: "Matcha", headerY: 544, firstRowY: 585, rows: [
      { name: "Matcha Latte", prices: ["7.0", "8.0", "6.0", "7.0"] },
      { name: "Honey Strawberry Matcha", prices: ["", "", "6.5", "7.5"] },
      { name: "Mango Matcha (Juice Base)", prices: ["", "", "6.5", "7.5"] },
      { name: "Iced Vanilla Blueberry Matcha", note: "With cold foam", prices: ["", "", "6.5", "7.5"] },
    ] }),
    table({ ...mid, title: "Seasonal Drinks", headerY: 760, firstRowY: 800, rows: rows([
      ["Pumpkin Spice Latte", "7.0", "8.0", "7.0", "8.0"], ["Pumpkin Spice Matcha", "7.5", "8.5", "7.5", "8.5"],
      ["Cinnamon Banana Bread Matcha", "7.5", "8.5", "7.5", "8.5"], ["Caramel Apple Pie Latte", "7.0", "8.0", "7.0", "8.0"],
    ]) }),
    image(assets.cups, 600, 935, 550, 145, { blend: "screen" }), // shot on black: let the green show through

    rule(1222, 60, 955),

    // ---- right column
    table({ ...right, title: "Cold Beverages", headerY: 91, firstRowY: 142, rows: rows([
      ["Iced Latte", "6.0", "7.0"], ["Iced Americano", "4.0", "5.0"], ["Iced Mocha", "6.5", "7.5"],
      ["Iced Chai", "6.0", "7.0"], ["Cold Brew", "4.0", "5.0"], ["Mofrap", "6.5", "7.5"],
    ]) }),
    table({ ...right, title: "Refreshers", headerY: 369, firstRowY: 418, rows: rows([
      ["Strawberry Cucumber Mint", "6", "7"], ["Pomegranate", "6", "7"], ["Dragonfruit", "6", "7"],
      ["Mango", "6", "7"], ["Pineapple Passion Fruit", "6", "7"], ["Lavender Lemonade", "6", "7"],
    ]) }),
    table({ ...right, title: "Draft Lattes (On Tap)", headerY: 647, firstRowY: 689, rows: rows([
      ["Salted Brown Butter Oat Latte", "7.0", "8.0"],
    ]) }),
    table({ ...right, title: "Customize Any Drink", columns: [], headerY: 769, firstRowY: 818, rows: [] }),
    table({ x: 1265, w: 420, colWidth: 70, title: "", columns: [{ label: "" }], firstRowY: 823, rows: [
      { name: "Alternative Milk", note: "Almond, Coconut, Oat, Banana, Pistachio,\nProtein (+1.5)", prices: ["0.5"] },
    ] }),
    table({ x: 1265, w: 500, colWidth: 70, title: "", columns: [], firstRowY: 909, rows: [
      { name: "Syrups", note: "Vanilla, Hazelnut, Chocolate, Brown Sugar,\nWhite Mocha, Caramel, Lavender, Strawberry,\nPistachio, Pumpkin Spice, Nutella, Sweet Cold\nFoam (.50)", prices: [] },
    ] }),
    image(assets.refresher, 1683, 756, 237, 324, { blend: "screen" }),
  ];

  return { slides: [{ id: uid(), duration: 30, background: BG, effect: { ...SPARKLES }, elements }] };
}
