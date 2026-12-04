/**
 * Boardly's privacy policy: the /privacy page and the TV's Home screen show this same text.
 * Plain language on purpose. Have it checked by a lawyer before relying on it commercially.
 */
export const PRIVACY_UPDATED = "December 4, 2026";

export function PrivacyText() {
  return (
    <>
      <p>Boardly runs digital menu boards for restaurants and cafés: a website where a franchise and its stores manage
        their menus, and an app on each store&apos;s TVs that shows them. This page explains what Boardly keeps and why.</p>

      <h3>What Boardly keeps</h3>
      <ul>
        <li><b>Logins</b> — the name and email of each person who can sign in, and their role (franchise owner or store
          manager). Passwords are stored only as a one-way hash; nobody, including Boardly, can read them.</li>
        <li><b>Stores</b> — each store&apos;s name, address, phone number and time zone, as entered by the franchise.</li>
        <li><b>Menus</b> — the menus, prices, pictures and videos the franchise and its stores upload.</li>
        <li><b>TVs</b> — each TV&apos;s name, its model and Android version, the Boardly app version, when it last
          connected and when it was offline. TVs do not have cameras or microphones in use by Boardly, and Boardly
          records nothing about the customers who look at them.</li>
        <li><b>History</b> — who changed which menu, price, store or screen, and when, so changes can be checked and undone.</li>
        <li><b>AI assistant</b> — if a franchise turns it on with its own Claude, OpenAI or Gemini key: how many requests
          and tokens each store used. Keys are stored encrypted and only the last four characters are ever shown.</li>
      </ul>

      <h3>What Boardly does not do</h3>
      <ul>
        <li>No advertising, no selling or renting of data, no tracking across other websites.</li>
        <li>Only two cookies: one that keeps you signed in and one that remembers light or dark mode.</li>
      </ul>

      <h3>Who else handles it</h3>
      <ul>
        <li><b>Hosting</b> — the website runs on Render and the database on Supabase, both in the United States.</li>
        <li><b>AI providers</b> — when someone asks the assistant for help, the request and the menu it is about are sent
          to the AI provider the franchise chose (Anthropic, OpenAI or Google), under that franchise&apos;s own account
          and that provider&apos;s terms.</li>
      </ul>

      <h3>How long it is kept</h3>
      <p>Everything is kept while the franchise uses Boardly. When a store, screen, menu or login is removed, it is deleted
        (History keeps the names that appeared in past changes). When a franchise leaves Boardly, its data is deleted
        on request.</p>

      <h3>Your choices</h3>
      <p>Anyone with a login can see and change their own name, email and password under Settings. To get a copy of a
        franchise&apos;s data or have it deleted, ask the franchise owner or Boardly&apos;s administrator.</p>

      <p className="muted">Last updated {PRIVACY_UPDATED}.</p>
    </>
  );
}
