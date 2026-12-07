/**
 * Prompts an agent or owner can paste into their own AI (ChatGPT, Claude, Gemini…) with photos or files of a
 * store's menu, and paste the answer back into the import wizard. The formats are what the wizard reads exactly:
 * the menu list (parseMenuText in src/lib/menu-read.ts) and the HTML design (importHtml in src/lib/html-import.ts).
 */

export const MENU_LIST_PROMPT = `I'm moving a restaurant's menu to a digital menu board. Read the menu in the pictures/files I attach and write it out as plain text in EXACTLY this format, and nothing else (no commentary, no markdown code fences):

! Store name (as written on the menu)
!! A slogan or banner line, if there is one
# SECTION TITLE | Size 1 | Size 2 | Size 3
> A note for the whole section, if there is one
Item name | price | price | price
- A description line under the item, if there is one
~ Small print: phone number, hours, address

Rules:
- One "#" line per section, in the order they appear. After "|" list the size or option columns the prices sit under (e.g. Small | Medium | Large, or 10" | 14" | 18", or Slice | Whole). If items have just one price, write only "# SECTION TITLE".
- One line per item: its name, then one price per column separated by "|", written exactly as on the menu (keep the $ if it is there). Leave a column empty ("| |") where the item has no price for that size.
- Copy names and prices exactly. Never guess: if you can't read something, write "?" in its place.
- Toppings or add-ons with one price are an item too (e.g. "Extra toppings | $2.00").

Example:
! Tony's Pizzeria
# PIZZAS | Small | Medium | Large
> All pizzas are hand-tossed
Cheese | 11.99 | 14.99 | 17.99
Pepperoni | 12.99 | 15.99 | 18.99
- Cup-and-char pepperoni
# SIDES
Garlic Knots | 6.50
~ (718) 555-0100 · Open 11am–11pm`;

export const HTML_PROMPT = `Design a digital menu board for a TV as ONE self-contained HTML file, using the menu in the pictures/files I attach. Copy every section, item, size and price exactly; never invent or drop anything (write "?" for anything you can't read).

Technical rules (the board runs in a locked-down player, so these are required):
- Exactly 1920 × 1080 pixels: the outermost element is width:1920px; height:1080px; overflow:hidden. Everything must fit inside, readable from across a room (item names and prices at least 28px).
- HTML and CSS only: NO JavaScript, no <script>, no event handlers, no forms, no iframes.
- Nothing loaded from other websites, except fonts from Google Fonts (via <link> or @import). No external images or CDNs.
- Pictures: use <img src="name.jpg"> with a plain file name for each photo I'll add (pizza.jpg, logo.png…), or leave pictures out. You may use inline SVG, gradients and CSS animation.
- Mark EVERY price like this, so the board's prices can follow the store's point of sale:
  <span data-price data-section="Pizzas" data-item="Margherita" data-size="Large">$18.99</span>
  data-section is the section title, data-item the item name, data-size the size or column ("" if the item has one price).
- Answer with the HTML file only.`;
