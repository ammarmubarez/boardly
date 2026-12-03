import { tableMetrics, uid, type Design, type El, type SlideEffect, type ImageEl, type ShapeEl, type TableColumn, type TableEl, type TableRow } from "./design.ts";

/**
 * Mokafé Coffee House boards.
 *  - Screen 1 (drinks): layout and prices transcribed from assets/mokafe/reference/Astoria-TV1-Drinks-original.pdf
 *    (also MOKAFE-Menu-TV1-as-installed.pdf and the photo of the installed board).
 *  - Screen 2 (food): from assets/mokafe/reference/Astoria-TV2-Food-original.pdf.
 * Each comes in Mokafé's original look (black, engraved titles, Glacial Indifference type, the original photos) and
 * the drinks board also in the store-sign green look. All coordinates are on the 1920x1080 canvas, measured from the
 * PDFs rendered at 1920x1080. Every price is a table cell, so all of them show on the Prices pages.
 */
const FONT = "Helvetica, Arial, sans-serif";
const GLACIAL = "'Glacial Indifference', Helvetica, Arial, sans-serif";
const SPARTAN = "'League Spartan', Helvetica, Arial, sans-serif";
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

/** How a board is dressed: colours, type and title letters. */
interface Style {
  font: string;
  title: string;
  header: string;
  text: string;
  price: string;
  rule: string;
  titleLetters?: TableEl["titleLetters"];
  /** seasonal drinks stand out in their own colour and type on the original board */
  seasonal?: { color: string; font: string };
  /** title size on the drinks board (its titles are smaller than the food board's) */
  titleSize: number;
}
const GREEN_STYLE: Style = { font: FONT, title: TITLE, header: HEADER, text: TEXT, price: TITLE, rule: RULE, titleSize: 28 };
/** Colours sampled from the original PDFs. */
export const ORIGINAL = { bg: "#010101", ivory: "#fffff0", white: "#ffffff", rule: "#957152", peach: "#ffe1c6" };
const ORIGINAL_STYLE: Style = {
  font: GLACIAL, title: ORIGINAL.ivory, header: ORIGINAL.white, text: ORIGINAL.ivory, price: ORIGINAL.ivory, rule: ORIGINAL.rule,
  titleLetters: "engraved", seasonal: { color: ORIGINAL.peach, font: SPARTAN }, titleSize: 30,
};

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
  titleSize?: number;
  /** row pitch in px (default 1.3 x itemSize) */
  rowHeight?: number;
  noteSize?: number;
  color?: string;
  font?: string;
}

/** Build a table and position it so its header and first row land exactly on the measured y values. */
function table(s: Spec, st: Style = GREEN_STYLE): TableEl {
  const base = { title: s.title, columns: s.columns, rows: s.rows, titleSize: s.titleSize ?? st.titleSize, itemSize: s.itemSize ?? 24,
    ...(s.rowHeight ? { rowHeight: s.rowHeight } : {}), ...(s.noteSize ? { noteSize: s.noteSize } : {}) };
  const m = tableMetrics({ ...base, gap: 0 });
  let y: number;
  let gap: number | undefined;
  if (m.hasHeader && s.headerY !== undefined) {
    gap = Math.round(s.firstRowY - s.headerY - m.headerH / 2 - m.rowH / 2); // may be negative: rows tucked under a tall title
    y = s.headerY - m.groupH - m.headerH / 2;
  } else {
    y = s.firstRowY - m.rowH / 2;
  }
  return {
    id: uid(), type: "table", x: s.x, y: Math.round(y), w: s.w, h: tableMetrics({ ...base, gap }).total,
    ...base, gap, colWidth: s.colWidth, uppercase: true, fontFamily: s.font ?? st.font,
    titleColor: st.title, titleGlow: "", titleBg: "", ...(st.titleLetters ? { titleLetters: st.titleLetters } : {}),
    headerColor: st.header, color: s.color ?? st.text, priceColor: st.price,
  };
}

/** A table placed from measurements of a printed menu: where names start, where each price column is centred. */
interface At extends Omit<Spec, "w" | "columns" | "colWidth"> {
  /** x of the centre of each price column */
  centres: number[];
  /** column labels/groups (default: unlabelled) */
  labels?: TableColumn[];
  colWidth?: number;
  /** width when the table has no price columns */
  w?: number;
}
function at(s: At, st: Style): TableEl {
  const { centres, labels, w, ...rest } = s;
  const n = centres.length;
  const gaps = centres.slice(1).map((c, i) => c - centres[i]);
  const colWidth = s.colWidth ?? (gaps.length ? Math.floor(Math.min(...gaps)) : 80);
  const right = n ? Math.round(centres[n - 1] + colWidth / 2) : s.x + (w ?? 500);
  // columns are laid out right-aligned, colWidth apart; dx nudges each onto its measured centre
  const columns = (labels ?? centres.map(() => ({ label: "" }))).map((c, i) => {
    const dx = Math.round(centres[i] - (right - (n - i - 0.5) * colWidth));
    return dx ? { ...c, dx } : { ...c, dx: undefined };
  });
  // the PDF's text boxes sit a little higher than the same text drawn in the browser
  const headerY = rest.headerY === undefined ? undefined : rest.headerY - 6;
  return table({ ...rest, headerY, firstRowY: rest.firstRowY - 2, w: right - s.x, columns, colWidth }, st);
}

const rows = (list: [string, ...string[]][]): TableRow[] => list.map(([name, ...prices]) => ({ name, prices }));
const rule = (x: number, y: number, h: number, fill = RULE): ShapeEl => ({ id: uid(), type: "shape", x, y, w: 2, h, fill, radius: 0, opacity: 0.9 });
const image = (assetId: string, x: number, y: number, w: number, h: number, extra: Partial<ImageEl> = {}): ImageEl => ({ id: uid(), type: "image", x, y, w, h, assetId, fit: "contain", radius: 0, ...extra });

// price columns
const SIZE_2: TableColumn[] = [{ label: "12 oz" }, { label: "16 oz" }];
const HOT_ICED: TableColumn[] = [
  { label: "12 oz", group: "HOT" }, { label: "16 oz", group: "HOT" },
  { label: "16 oz", group: "ICED", dx: 14 }, { label: "24 oz", group: "ICED", dx: 14 },
];
const COLD_2: TableColumn[] = [{ label: "16 oz" }, { label: "24 oz" }];
/** one price, no column label */
const ONE: TableColumn[] = [{ label: "" }];

// every specialty latte shares one price line
const L = (name: string): [string, ...string[]] => [name, "7.0", "8.0", "6.0", "7.0"];

/** The drinks board's price tables and divider lines (everything but the logo and photos). */
function drinkTables(st: Style): El[] {
  const left = { x: 33, w: 457, colWidth: 75 };
  const mid = { x: 541, w: 647, colWidth: 75, columns: HOT_ICED };
  const right = { x: 1265, w: 582, colWidth: 70, columns: COLD_2 };
  const t = (s: Spec) => table(s, st);
  return [
    // ---- left column
    t({ ...left, title: "Hot Beverages", columns: SIZE_2, headerY: 224, firstRowY: 264, rows: rows([
      ["Drip Coffee", "4", "5"], ["Americano", "4", "5"], ["Cappuccino", "5", ""], ["Hot Latte", "7", "8"],
      ["Hot Mocha", "7", "8"], ["Hot Chocolate", "6", "7"], ["Hot Chai", "7", "8"], ["Mufawar", "6", "7"],
    ]) }),
    t({ ...left, title: "", columns: [{ label: "6 oz", dx: -75 }], headerY: 516, firstRowY: 548, rows: rows([
      ["Turkish Coffee", "4.0"], ["Espresso", "4.0"], ["Flat White", "5.0"], ["Cortado", "4.0"],
    ]) }),
    t({ ...left, title: "Teas", columns: SIZE_2, headerY: 699, firstRowY: 739, rows: [
      { name: "Herbal Teas", note: "Chamomile, Green Tea,\nEarl Grey, Rooibos", prices: ["4", "5"] },
      { name: "Fresh Mint Tea Cup", prices: ["4", "5"] },
      { name: "Shai Adeni Cup", prices: ["6", "7"] },
    ] }),
    t({ ...left, title: "Tea Pots", columns: [{ label: "", dx: -75 }], headerY: 915, firstRowY: 955, rows: rows([
      ["Fresh Mint Tea", "12"], ["Shai Adeni", "16"],
    ]) }),

    rule(519, 69, 960, st.rule),

    // ---- middle column
    t({ ...mid, title: "Specialty Drinks", headerY: 79, firstRowY: 128, rows: [
      ...["Maple Oat Latte", "French Toast Latte", "Pistachio Latte", "Nutella Latte", "Honey Cinnamon Latte", "Biscoff Latte",
        "Tiramisu Latte", "Brown Sugar Shaken", "Kinder Bueno Latte", "Spanish Latte", "Cardamom Latte"].map((n) => rows([L(n)])[0]),
      { name: "Chagachino", prices: ["8.0", "9.0", "7.0", "8.0"] },
    ] }),
    t({ ...mid, title: "Matcha", headerY: 544, firstRowY: 585, rows: [
      { name: "Matcha Latte", prices: ["7.0", "8.0", "6.0", "7.0"] },
      { name: "Honey Strawberry Matcha", prices: ["", "", "6.5", "7.5"] },
      { name: "Mango Matcha (Juice Base)", prices: ["", "", "6.5", "7.5"] },
      { name: "Iced Vanilla Blueberry Matcha", note: "With cold foam", prices: ["", "", "6.5", "7.5"] },
    ] }),
    t({ ...mid, title: "Seasonal Drinks", headerY: 760, firstRowY: 800, color: st.seasonal?.color, font: st.seasonal?.font, rows: rows([
      ["Pumpkin Spice Latte", "7.0", "8.0", "7.0", "8.0"], ["Pumpkin Spice Matcha", "7.5", "8.5", "7.5", "8.5"],
      ["Cinnamon Banana Bread Matcha", "7.5", "8.5", "7.5", "8.5"], ["Caramel Apple Pie Latte", "7.0", "8.0", "7.0", "8.0"],
    ]) }),

    rule(1222, 60, 955, st.rule),

    // ---- right column
    t({ ...right, title: "Cold Beverages", headerY: 91, firstRowY: 142, rows: rows([
      ["Iced Latte", "6.0", "7.0"], ["Iced Americano", "4.0", "5.0"], ["Iced Mocha", "6.5", "7.5"],
      ["Iced Chai", "6.0", "7.0"], ["Cold Brew", "4.0", "5.0"], ["Mofrap", "6.5", "7.5"],
    ]) }),
    t({ ...right, title: "Refreshers", headerY: 369, firstRowY: 418, rows: rows([
      ["Strawberry Cucumber Mint", "6", "7"], ["Pomegranate", "6", "7"], ["Dragonfruit", "6", "7"],
      ["Mango", "6", "7"], ["Pineapple Passion Fruit", "6", "7"], ["Lavender Lemonade", "6", "7"],
    ]) }),
    t({ ...right, title: "Draft Lattes (On Tap)", headerY: 647, firstRowY: 689, rows: rows([
      ["Salted Brown Butter Oat Latte", "7.0", "8.0"],
    ]) }),
    t({ ...right, title: "Customize Any Drink", columns: [], headerY: 769, firstRowY: 818, rows: [] }),
    t({ x: 1265, w: 420, colWidth: 70, title: "", columns: [{ label: "" }], firstRowY: 823, rows: [
      { name: "Alternative Milk", note: "Almond, Coconut, Oat, Banana, Pistachio,\nProtein (+1.5)", prices: ["0.5"] },
    ] }),
    t({ x: 1265, w: 500, colWidth: 70, title: "", columns: [], firstRowY: 909, rows: [
      { name: "Syrups", note: "Vanilla, Hazelnut, Chocolate, Brown Sugar,\nWhite Mocha, Caramel, Lavender, Strawberry,\nPistachio, Pumpkin Spice, Nutella, Sweet Cold\nFoam (.50)", prices: [] },
    ] }),
  ];
}

/** Screen 1 in the store-sign green look, with sparkles and a shining logo. */
export function mokafeDesign(assets: { logo: string; cups: string; refresher: string }): Design {
  const elements: El[] = [
    image(assets.logo, 80, 30, 380, 122, { shine: { ...LOGO_SHINE } }),
    ...drinkTables(GREEN_STYLE),
    image(assets.cups, 600, 935, 550, 145, { blend: "screen" }), // shot on black: let the green show through
    image(assets.refresher, 1683, 756, 237, 324, { blend: "screen" }),
  ];
  return { slides: [{ id: uid(), duration: 30, background: BG, effect: { ...SPARKLES }, elements }] };
}

/** The original photos (cut out, transparent), as uploaded from assets/mokafe/original. */
export interface OriginalAssets {
  logo: string; cupFoam: string; cupLatteArt: string; icedLatte: string; refresher: string;
  dessertVanilla: string; dessertChocolate: string; dessertCaramel: string; croissant: string; sandwich: string;
}
/** file in assets/mokafe/original for each photo */
export const ORIGINAL_FILES: Record<keyof OriginalAssets, string> = {
  logo: "logo.webp", cupFoam: "cup-foam.webp", cupLatteArt: "cup-latte-art.webp", icedLatte: "iced-latte-and-cup.webp",
  refresher: "refresher.webp", dessertVanilla: "dessert-vanilla.webp", dessertChocolate: "dessert-chocolate.webp",
  dessertCaramel: "dessert-caramel.webp", croissant: "croissant.webp", sandwich: "sandwich.webp",
};

/** Screen 1 (drinks) as Mokafé designed it: black board, engraved titles, cups along the bottom. */
export function mokafeOriginalDrinks(a: OriginalAssets): Design {
  const st = ORIGINAL_STYLE;
  // measured from the PDF: 23px items on a 31.5px pitch, 32px titles
  const m = { itemSize: 23, rowHeight: 31.5, titleSize: 32, noteSize: 16 };
  const t = (s: Omit<At, "itemSize" | "rowHeight" | "titleSize"> & { itemSize?: number }) => at({ ...m, ...s }, st);
  const S2 = SIZE_2;
  const HI: TableColumn[] = HOT_ICED.map(({ dx: _dx, ...c }) => c);
  const C2 = COLD_2;
  const elements: El[] = [
    image(a.logo, 78, 27, 360, 116),
    // ---- left column
    t({ x: 30, title: "Hot Beverages", labels: S2, centres: [371, 446.7], headerY: 227.3, firstRowY: 264.9, rows: rows([
      ["Drip Coffee", "4", "5"], ["Americano", "4", "5"], ["Cappuccino", "5", ""], ["Hot Latte", "7", "8"],
      ["Hot Mocha", "7", "8"], ["Hot Chocolate", "6", "7"], ["Hot Chai", "7", "8"], ["Mufawar", "6", "7"],
    ]) }),
    t({ x: 30, title: "", labels: [{ label: "6 oz" }], centres: [371.2], headerY: 516, firstRowY: 548.4, rows: rows([
      ["Turkish Coffee", "4.0"], ["Espresso", "4.0"], ["Flat White", "5.0"], ["Cortado", "4.0"],
    ]) }),
    t({ x: 30, title: "Teas", labels: S2, centres: [379.5, 454], headerY: 700.8, firstRowY: 736.4, rows: [
      { name: "Herbal Teas", note: "Chamomile, Green Tea,\nEarl Grey, Rooibos", prices: ["4", "5"] },
      { name: "Fresh Mint Tea Cup", prices: ["4", "5"] },
      { name: "Shai Adeni Cup", prices: ["6", "7"] },
    ] }),
    t({ x: 30, title: "Tea Pots", centres: [376.7], colWidth: 75, headerY: 917, firstRowY: 943, rows: rows([
      ["Fresh Mint Tea", "12"], ["Shai Adeni", "16"],
    ]) }),

    rule(519, 69, 960, st.rule),

    // ---- middle column
    t({ x: 537, title: "Specialty Drinks", labels: HI, centres: [925.7, 1001, 1090.4, 1165.9], headerY: 78.1, firstRowY: 124.8, rows: [
      ...["Maple Oat Latte", "French Toast Latte", "Pistachio Latte", "Nutella Latte", "Honey Cinnamon Latte", "Biscoff Latte",
        "Tiramisu Latte", "Brown Sugar Shaken", "Kinder Bueno Latte", "Spanish Latte", "Cardamom Latte"].map((n) => rows([L(n)])[0]),
      { name: "Chagachino", prices: ["8.0", "9.0", "7.0", "8.0"] },
    ] }),
    t({ x: 533, title: "Matcha", labels: HI, centres: [917.7, 997, 1088, 1160.5], headerY: 536.7, firstRowY: 585, rows: [
      { name: "Matcha Latte", prices: ["7.0", "8.0", "6.0", "7.0"] },
      { name: "Honey Strawberry Matcha", prices: ["", "", "6.5", "7.5"] },
      { name: "Mango Matcha (Juice Base)", prices: ["", "", "6.5", "7.5"] },
      { name: "Iced Vanilla Blueberry Matcha", note: "With cold foam", prices: ["", "", "6.5", "7.5"] },
    ] }),
    t({ x: 530, title: "Seasonal Drinks", labels: HI, centres: [909.5, 990.8, 1081.8, 1153.2],
      headerY: 764.9, firstRowY: 815.7, itemSize: 20.5, color: st.seasonal?.color, font: st.seasonal?.font, rows: rows([
        ["Pumpkin Spice Latte", "7.0", "8.0", "7.0", "8.0"], ["Pumpkin Spice Matcha", "7.5", "8.5", "7.5", "8.5"],
        ["Cinnamon Banana Bread Matcha", "7.5", "8.5", "7.5", "8.5"], ["Caramel Apple Pie Latte", "7.0", "8.0", "7.0", "8.0"],
      ]) }),

    rule(1222, 60, 955, st.rule),

    // ---- right column
    t({ x: 1272, title: "Cold Beverages", labels: C2, centres: [1752, 1822.8], headerY: 92.1, firstRowY: 138.1, rows: rows([
      ["Iced Latte", "6.0", "7.0"], ["Iced Americano", "4.0", "5.0"], ["Iced Mocha", "6.5", "7.5"],
      ["Iced Chai", "6.0", "7.0"], ["Cold Brew", "4.0", "5.0"], ["Mofrap", "6.5", "7.5"],
    ]) }),
    t({ x: 1266, title: "Refreshers", labels: C2, centres: [1743.2, 1818.9], headerY: 370.7, firstRowY: 417.1, rows: rows([
      ["Strawberry Cucumber Mint", "6", "7"], ["Pomegranate", "6", "7"], ["Dragonfruit", "6", "7"],
      ["Mango", "6", "7"], ["Pineapple Passion Fruit", "6", "7"], ["Lavender Lemonade", "6", "7"],
    ]) }),
    t({ x: 1266, title: "Draft Lattes (On Tap)", labels: C2, centres: [1743.2, 1812], headerY: 649.9, firstRowY: 688.8, rows: rows([
      ["Salted Brown Butter Oat Latte", "7.0", "8.0"],
    ]) }),
    t({ x: 1264, title: "Customize Any Drink", centres: [], w: 580, headerY: 773.4, firstRowY: 823.5, rows: [] }),
    t({ x: 1264, title: "", centres: [1650.5], colWidth: 70, firstRowY: 823.5, rows: [
      { name: "Alternative Milk", note: "Almond, Coconut, Oat, Banana, Pistachio,\nProtein (+1.5)", prices: ["0.5"] },
    ] }),
    t({ x: 1264, title: "", centres: [], w: 500, firstRowY: 913, rows: [
      { name: "Syrups", note: "Vanilla, Hazelnut, Chocolate, Brown Sugar,\nWhite Mocha, Caramel, Lavender, Strawberry,\nPistachio, Pumpkin Spice, Nutella, Sweet Cold\nFoam (.50)", prices: [] },
    ] }),

    // four cups standing on the bottom edge: the latte-art cups behind, the foam cups in front
    image(a.cupLatteArt, 708, 945, 178, 253),
    image(a.cupLatteArt, 960, 945, 178, 253),
    image(a.cupFoam, 598, 975, 172, 247),
    image(a.cupFoam, 875, 975, 172, 247),
    image(a.icedLatte, 1692, 761, 327, 358),
    image(a.refresher, 1798, 811, 150, 323),
  ];
  return { slides: [{ id: uid(), duration: 30, background: ORIGINAL.bg, elements }] };
}

/** Screen 2 (food) as Mokafé designed it. */
export function mokafeOriginalFood(a: OriginalAssets): Design {
  const st = ORIGINAL_STYLE;
  // measured from the PDF: 23.5px items on a 37.5px pitch (bagels 23 / 35.7), 43.5px titles
  const m = { itemSize: 23.5, rowHeight: 37.5, titleSize: 43.5, colWidth: 90 };
  const t = (s: Omit<At, "titleSize" | "itemSize" | "rowHeight"> & { itemSize?: number; rowHeight?: number }) => at({ ...m, ...s }, st);
  const elements: El[] = [
    // ---- left column
    t({ x: 48, title: "Knafa", centres: [587.8], headerY: 60.7, firstRowY: 101, rows: rows([["Soft Cheese Knafa", "10.0"]]) }),
    image(a.dessertVanilla, 58, 166, 150, 168),
    image(a.dessertChocolate, 265, 170, 145, 168),
    image(a.dessertCaramel, 478, 163, 140, 166),
    t({ x: 42, title: "Pastries", centres: [574.8], headerY: 381.5, firstRowY: 421.8, rows: rows([
      ["Spinach Turnover", "6.5"], ["Apple Tart", "6.5"], ["Blueberry Muffin", "5.0"],
      ["Almond Blueberry Muffin (V)", "5.0"], ["Banana Walnut Muffin (V)", "5.0"],
    ]) }),
    t({ x: 42, title: "Stuffed Bagels", centres: [581.7], headerY: 668.8, firstRowY: 707.4, itemSize: 23, rowHeight: 35.7, rows: rows([
      ["Simit w/ Thyme & Chives Cream Cheese", "6"], ["Turkish Cheese Bagel", "6"], ["Turkish Olive Bagel", "6"], ["Turkish Potato Bagel", "6"],
    ]) }),
    t({ x: 36, title: "Cakes", centres: [568.6], headerY: 911.2, firstRowY: 949, rows: rows([
      ["Tres Leches Pistachio", "8"], ["Tres Leches Biscoff", "8"], ["Tres Leches Caramel", "8"],
    ]) }),

    rule(643, 57, 965, ORIGINAL.rule),

    // ---- middle column
    image(a.logo, 742, 22, 420, 136),
    t({ x: 662, title: "Croissants", centres: [1181.6], headerY: 210.7, firstRowY: 262.9, rows: rows([
      ["Pistachio Cream Croissant", "6.0"], ["Hazelnut Croissant", "6.0"], ["Chocolate Croissant", "6.0"],
      ["Lotus Biscoff Croissant", "6.0"], ["Butter Croissant", "5.0"], ["Everything Cream Cheese Croissant", "6.5"],
      ["Hummus & Roasted Tomato Croissant", "6.5"],
    ]) }),
    image(a.croissant, 935, 503, 225, 125),
    t({ x: 662, title: "Dessert Cups", centres: [1191], headerY: 691.6, firstRowY: 743, rows: rows([
      ["Knafa Tiramisu Shooter", "7.5"], ["Tiramisu Shooter", "7.5"], ["Oreo Nutella Shooter", "7.5"], ["Mokafé Banana Pudding", "7.5"],
      ["Lotus Pudding Shooter", "7.5"], ["Pistachio Pudding", "7.5"], ["Oreo Cream Cup", "7.5"],
    ]) }),

    rule(1276, 68, 967, ORIGINAL.rule),

    // ---- right column
    t({ x: 1307, title: "Specialty Desserts", centres: [1846.3], headerY: 114.2, firstRowY: 165.8, rows: rows([
      ["Pistachio Knafa Brownie", "10.0"], ["Pistachio Knafa Chocolate Bar", "10.0"], ["Carrot Baklava", "6.0"],
      ["Regular Baklava (2pc)", "6.0"], ["Mini Honeycomb", "5.0"],
    ]) }),
    t({ x: 1307, title: "Sandwiches", centres: [1833.8], headerY: 443.9, firstRowY: 500.8, rows: rows([
      ["Smoked Salmon & Cream Cheese", "13.50"], ["Buffalo Chicken & Cheddar", "10.00"], ["Turkey & Cheddar", "10.00"],
      ["Fresh Mozz, Tomato & Pesto", "10.00"], ["Pastrami & Cheddar", "10.00"], ["Avocado Toast", "10.00"],
      ["Thyme & Cream Cheese Toast", "5.00"],
    ]) }),
    image(a.sandwich, 1420, 852, 361, 180), // the cutout is turned 15.5° as on the original
  ];
  return { slides: [{ id: uid(), duration: 30, background: ORIGINAL.bg, elements }] };
}

/** The sketched cup (assets/mokafe/sketch/cup-sketch.webp, drawn from cup-sketch.svg). */
export const SKETCH_FILES = { cupSketch: "cup-sketch.webp" } as const;

/**
 * A suggested extra screen: Mokafé's hot drinks on the original black board, with a neat line sketch of their green
 * cup, emblem and steam, standing on the right. Same type and engraved titles as the original boards.
 */
export function mokafeSuggestedHot(a: Pick<OriginalAssets, "logo"> & { cupSketch: string }): Design {
  const st = ORIGINAL_STYLE;
  const m = { itemSize: 28, rowHeight: 46, titleSize: 42, noteSize: 18 };
  const t = (s: Omit<At, "itemSize" | "rowHeight" | "titleSize">) => at({ ...m, ...s }, st);
  const elements: El[] = [
    image(a.cupSketch, 1230, 22, 640, 1040),
    image(a.logo, 90, 48, 360, 116),
    { id: uid(), type: "text", x: 92, y: 172, w: 600, h: 34, text: "ROOTED IN ORIGIN. SERVED LOCALLY.", fontSize: 20, fontWeight: 400,
      fontFamily: GLACIAL, color: ORIGINAL.peach, align: "left" },

    // ---- left: hot coffee
    t({ x: 92, title: "Hot Beverages", labels: SIZE_2, centres: [492, 577], headerY: 285, firstRowY: 345, rows: rows([
      ["Drip Coffee", "4", "5"], ["Americano", "4", "5"], ["Cappuccino", "5", ""], ["Hot Latte", "7", "8"],
      ["Hot Mocha", "7", "8"], ["Hot Chocolate", "6", "7"], ["Hot Chai", "7", "8"], ["Mufawar", "6", "7"],
    ]) }),
    t({ x: 92, title: "Make It Yours", centres: [577], headerY: 772, firstRowY: 832, rows: [
      { name: "Alternative Milk", note: "Almond, Coconut, Oat, Banana, Pistachio", prices: ["0.5"] },
      { name: "Syrups", note: "Vanilla, Hazelnut, Caramel, Brown Sugar & more", prices: [""] }, // no syrup price on the original board
    ] }),

    rule(632, 240, 790, ORIGINAL.rule),

    // ---- middle: espresso and tea
    t({ x: 680, title: "Espresso", labels: [{ label: "6 oz" }], centres: [1120], headerY: 285, firstRowY: 345, rows: rows([
      ["Turkish Coffee", "4.0"], ["Espresso", "4.0"], ["Flat White", "5.0"], ["Cortado", "4.0"],
    ]) }),
    t({ x: 680, title: "Teas", labels: SIZE_2, centres: [1037, 1120], headerY: 575, firstRowY: 635, rows: [
      { name: "Herbal Teas", note: "Chamomile, Green Tea, Earl Grey, Rooibos", prices: ["4", "5"] },
      { name: "Fresh Mint Tea Cup", prices: ["4", "5"] },
      { name: "Shai Adeni Cup", prices: ["6", "7"] },
    ] }),
    t({ x: 680, title: "Tea Pots", centres: [1120], colWidth: 80, headerY: 872, firstRowY: 932, rows: rows([
      ["Fresh Mint Tea", "12"], ["Shai Adeni", "16"],
    ]) }),
  ];
  return { slides: [{ id: uid(), duration: 30, background: ORIGINAL.bg, elements }] };
}
