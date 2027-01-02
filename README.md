# Boardly

Digital menu boards for cafés, pizzerias and other food businesses. Stores design a menu in a Canva-style
editor (or upload designs exported from Canva), pair their TVs with a code you give them, and the menu shows
on Fire TV Sticks / onn devices. You keep a central database of every franchise, store, screen and menu.

```
 ┌────────────── Boardly web app (Next.js + Postgres) ──────────────┐
 │  /admin    dashboard for you, franchise owners, store managers   │
 │  /editor   drag-and-drop menu designer                           │
 │  /player   what the TV shows (code entry → slideshow)            │
 │  /api      JSON API (admin + device endpoints)                   │
 └──────────────────────────────▲───────────────────────────────────┘
                                │ HTTPS, polls every 30s
                   ┌────────────┴────────────┐
                   │  Android TV app (WebView │   android/
                   │  kiosk) on Fire TV/onn   │
                   └──────────────────────────┘
```

## Who sees what

| Role | Sees | Can do |
|---|---|---|
| **Platform admin** (you / your team) | every franchise, store, screen, menu | everything, including editing any menu on a customer's behalf |
| **Franchise owner** | all stores in *their* franchise | add stores, make franchise-wide menus, assign menus, manage their franchise's logins |
| **Store manager** | their one store | edit their store's menus, manage their screens |

**One login per person.** The **Team** page lists everyone who can sign in. Use **Add login** to give a person
access to a whole franchise (owner) or to one store (manager). Boardly makes a temporary password and shows the details
to send them; the first time they sign in they choose their own. From each person's ··· menu you can change their
name or access, reset their password (they're signed out everywhere) or remove the login. Owners manage the owners
and managers of their own franchise; platform admins manage everyone's. Everyone has **Profile & settings** (the account
menu at the bottom-left of the sidebar): name and badge colour, sign-in email, password, signing out other devices,
and **Light / Dark / Match my device**. Under it are the display settings: an **accent colour** for buttons, the
selected tab and sidebar page and focus outlines (Classic black & white, Mokafé green, Ocean blue, Plum, Espresso, Rose,
Sunset; each with a light and a dark shade), **density** (Comfortable / Compact), **page width** (Standard / Full width)
and **text size** (Default / Large / Larger, which zooms the dashboard but not the menu editor or TVs). They apply at
once. The look is saved to the login (`users.theme`, `users.appearance`), so it follows the person to any browser, and is
kept in the `boardly_theme` / `boardly_look` cookies so the first frame is already drawn in it.

### Finding your way around

The sidebar is about the franchise named at the top; everything about a store is on that store's page. Boardly's team
switches franchise at the top (kept in the `boardly_org` cookie; `src/lib/current-org.ts` checks who may see it).

| Page | What it's for |
|---|---|
| **Home** | every TV as a picture of what it shows, store by store. Press a TV to edit its menu, show another one, see it live, or fix it. *List* shows the same TVs with serial numbers and app versions |
| **Stores** | an owner's stores (Boardly's team has **Franchises** here instead, see below). Open one for its tabs: **TVs**, **Menus**, **Prices**, **Files**, **History**, **Settings** (details, opening hours, store code, editor PIN, point of sale, AI, managers) |
| **Team**, **History**, **Settings** | logins; every change with Undo; the logo screen, owners, TV alerts & updates, AI assistant |

**Stores** has a search box (name, address, city, ZIP, phone, store code) and filters: *Location* (a city or a whole
state, from the stores' addresses), *TVs* (some offline, all online, waiting to connect, none) and *Default menu*. They're
kept in the page's address, so Back from a store returns to the same list.

On a store's page, pressing its name lists the other stores; picking one opens it on the same tab. There is no page
with every store's menus, prices or files: the old addresses (`/admin/menus`, `/admin/prices`, `/admin/orgs/{id}/files`)
go to the stores (`src/lib/to-store.ts`).

Boardly's team has **Franchises** in place of Stores: one row per company using Boardly, with its number of stores and
TVs. Pressing one opens it like a branch, with its stores under it; *Open all* opens every one. ··· adds a store, renames
the franchise, or opens its Team, History or Settings. The search and filters are the same as an owner's: they open the
branches with a match and show only the stores that match. (`src/components/FranchiseTree.tsx`; what it shares with an
owner's list is in `StoreRows.tsx`.)
They also have **Analytics** (stores and TVs, Render, Supabase, AI). A store manager's sidebar has only their store: TVs, Menus, Prices, Files (when
the owners let them manage files), History, Settings.

**Search** (first in the sidebar, or Ctrl K / ⌘K) goes straight to any page, store, TV, menu or menu item. Someone only
finds what they may open. An item several stores sell asks which store, then opens that store's Prices on it; a TV opens
in its window. `GET /api/search` (`src/lib/search.ts`, `src/components/SearchAll.tsx`).

A page inside a store starts with a **Back** button to the one above it. Every search box ignores accents,
capitals and punctuation ("mokafe" finds "Mokafé") and forgives a simple typo or a missing space ("stienway",
"bayridge"): `src/lib/match.ts`.

### Menus: a store's own, or shared

A menu is either **store-only** or **shared** (owner designs once, any store can show it). A store's **Menus** tab has
both; shared ones say so, and at how many other stores they're showing. A store has a *default menu*; any single screen
can override it.

- Saving a shared menu that other stores' TVs show asks **Where should this change show?** *Only at this store* gives the
  store its own copy, which takes the shared one's place on its TVs; *At all N stores* changes the shared menu.
- ··· on a menu: *Show on TVs…* (this store's TVs; for a shared menu, other stores' too), *Make a copy for this store
  only…*, *Copy to other stores…* (each gets its own copy; nothing changes on their TVs yet), *Delete*.
- A store manager can't change a shared menu: editing it makes their store's own copy.

**Drafts.** In the editor, *Save draft* keeps unfinished work without the TVs changing; the menu's card says **Draft**, and
opening it carries on from there. *Publish* puts it on the TVs, *Draft → Discard draft* drops it. There's one draft per menu,
for everyone who may edit it (`menu_drafts`, `src/lib/drafts.ts`); two people can't write over each other's. Prices that
change live meanwhile (the Prices tab, a point of sale) are brought into the draft; any other live change is warned about,
since publishing replaces it. A draft isn't in History until it's published, and the files it uses count as in use.

Copies are made by `POST /api/menus/{id}/copy` (`src/lib/menu-copy.ts`), which writes the store's own prices into them.

## How a store gets connected

1. You create the franchise (and owner login) with **Create franchise** (on Franchises, or the switcher at the top of the sidebar). Then open it and click **Add store**. One dialog takes the store's name, address, phone and time zone, and which menu its TVs show: a franchise-wide menu, a copy of another location's menu, a new menu from a template, or "later". **Save & add another** keeps the dialog open for brands with many locations. A new store page shows a setup checklist until it has details, a menu, a screen and a connected TV.
   **Opening a store like one you have:** *Copy this store* (··· on the list of stores), or *Set up: Like …* in Add store. The new
   store gets that store's own menus as its own copies, its own prices, opening hours, time zone, app update hours, default
   menu and list of TVs with what each shows, ready to connect. Never copied: the store code, connected TVs, editor PIN,
   point of sale, AI key and logins (`src/lib/copy-store.ts`).
2. Each store has an **8-digit code** (on the list of stores, and in the store's Settings). Give it to the store.
3. Optionally define the store's **screens** ahead of time (*Connect a TV* → *Add it now, connect it later*, e.g. "TV 1 – Drinks", "TV 2 – Food"), each with its own menu.
4. Connect each TV. Any way works, and the TV's setup screen offers all three:
   - **With a phone (nothing to type):** open the Boardly app on the TV and scan the square code with the phone's camera. Signed in, choose the store (skipped with just one) and which TV it is, and press **Connect**. The code leads to `/connect/{code}` on the public address (`BOARDLY_PUBLIC_URL`, else Render's); the QR code is drawn by `src/lib/qr.ts`.
   - **From a laptop (no remote needed):** open the Boardly app on the TV. It shows a 6-character code (e.g. `XUJ WMN`, valid 15 minutes, then a new one). On the store page click **Connect a TV**, type the code, and pick which screen it is (an existing one, which replaces any TV already on it, or a new screen with its name and menu). The TV switches over within ~3 seconds.
   - **On the TV with the remote:** type the store's 8-digit code. If the store has unpaired screens, the TV asks **"Which screen is this?"** (or *Add as a new screen*). With no screens defined, the TV just appears as "Screen N".

   The TV's setup screens are drawn on a 1920×1080 canvas scaled to the TV, so they fit the 960×540 viewport many 1080p Android TV boxes report.
5. Assign a menu per screen (screens without one show the store default). Edits go live on the TVs within ~30 seconds.

Everything after pairing is done from the dashboard, on Home or the store's page. Each card is a TV: press it for its window (rename it, edit or change its menu, see it live, serial number and MAC), or use its ⋯ menu. **Swap with another TV…** (⋯ menu) trades names and menus between two TVs if they got mixed up. TVs check in every 30 s, so changes show within ~30 s; a check-in reads the full menu only when it changed. The TV's window also shows its model (from its browser), e.g. *onn. 4K Streaming Box*. A store's **Menus** tab shows every menu that store can use, its own and the franchise-wide ones, as cards with a preview, the TVs showing each, and a **New menu** card that creates one and opens the editor.

Each TV has **Identify on TV** (a small banner with the TV's name in the top corner for 5 s, shown once per click), **Disconnect TV** (keeps the screen and its menu, so a replacement TV can claim it with the same code) and **Delete**. Deleting a screen disconnects its TV, which falls back to the code-entry screen.
*Generate new code* invalidates the old code for new screens; connected screens keep working.

## Run it locally

```bash
npm install
npm run dev        # http://localhost:3000
```

Dev uses an embedded Postgres (PGlite) stored in `.data/`, and a seeded admin: `admin@boardly.local` / `admin1234`
(only outside production). All data lives in that database, in these tables (see `db/schema.sql`):

| Table | Holds |
|---|---|
| `organizations` | franchises / brands |
| `locations` | stores: name, address, city, state, ZIP, phone, time zone, 8-digit code, default menu |
| `screens` | each TV: name, its menu, the device's login token (stored hashed), device info, last seen |
| `menus` | menu designs (franchise-wide or store-only) |
| `users`, `sessions` | dashboard logins and their sign-in sessions |
| `assets` | uploaded images and videos |
| `price_overrides` | a store's own price for an item on a franchise-wide menu |

Set `DATABASE_URL` to use a hosted Postgres instead (see Deploy). New columns are added automatically at startup, so restart the server after pulling. Open `/player` in another browser tab to act as a TV.

```bash
npm run typecheck
npm run e2e        # 222 API checks against the running server (BASE=http://localhost:3000)
```

## Deploy

Any Node host (Fly, Render, Railway, a VPS) plus a Postgres database.

| Env var | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string. The schema in `db/schema.sql` is applied automatically at startup. |
| `PG_POOL_MAX` | Most database connections Boardly opens at once (default 5, which suits Supabase's free plan). |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` | Creates the first platform admin when the users table is empty. Remove afterwards. |
| `STORAGE_DIR` | Only for pictures uploaded before they moved into the database (default `./storage`); they are moved over the first time they're shown. |
| `APP_SECRET` | Encrypts the AI keys franchises save. **Set it in production** to a long random string and keep it: if it changes, saved keys can't be read and have to be pasted again. Locally a random one is kept in `.data/app-secret`. |
| `ANTHROPIC_API_KEY` | Optional server-wide default AI for franchises that haven't added their own key (with `AI_MODEL`, default Claude Opus 5.5, and `AI_EFFORT`: `low`, `medium` (default), `high`, `xhigh`, `max`). |
| `OPENAI_API_KEY` + `OPENAI_MODEL`, `GEMINI_API_KEY` + `GEMINI_MODEL` | The same server-wide default with OpenAI or Gemini instead (used only if `ANTHROPIC_API_KEY` isn't set). |
| `RESEND_API_KEY`, `EMAIL_FROM` | Emails for offline alerts, through [Resend](https://resend.com). `EMAIL_FROM` is the sender, e.g. `Boardly <alerts@yourdomain.com>`, on a domain verified in Resend. Without a key, alerts show on the dashboard only. |
| `BOARDLY_PUBLIC_URL` | The dashboard's address, for links in emails. On Render it isn't needed (Render's own `RENDER_EXTERNAL_URL` is used). |
| `CRON_SECRET` | Optional: lets an outside scheduler run the offline check with `POST /api/alerts/check` and header `x-cron-secret`. The server already runs it every minute by itself. |
| `BOARDLY_NO_JOBS` | `1` turns off the server's background work (the once-a-minute offline check and the 10-minute Square and Clover sync). |
| `SQUARE_APPLICATION_ID`, `SQUARE_APPLICATION_SECRET` | Boardly's Square app (Square Developer dashboard → your app → OAuth), so franchises can *Connect Square* by signing in. Without them, a franchise can still connect with an access token from its own Square app. |
| `SQUARE_ENVIRONMENT` | `sandbox` while testing with Square's test accounts; `production` (default) for real sellers. |
| `SQUARE_WEBHOOK_SIGNATURE_KEY` | Optional: the signature key of a Square webhook subscription to `catalog.version.updated` at `<site>/api/pos/square/webhook`, so a price changed in Square syncs at once instead of at the next check (every 10 minutes for Square unless the store changes it). `SQUARE_WEBHOOK_URL` if the subscription's URL differs. |

`npm run build && npm start`. Serve it over **HTTPS** (session cookies are `Secure` in production, so the dashboard
needs it; the TV app also accepts plain `http://` so it can reach a computer on the store's own network).

## Run it online (change a store's menus from anywhere)

While Boardly runs on a laptop at the store, the TVs only work when that laptop is on, and menus can only be changed
there. Running it online fixes both: the TVs load Boardly from the internet, and you sign in from anywhere.

Two services, both with free plans to start:

- **[Supabase](https://supabase.com)** holds the database: every franchise, store, TV, menu, picture, price and login.
- **[Render](https://render.com)** runs the Boardly website and TV player (`render.yaml` in this repository sets it up).

One online Boardly serves every franchise; each login still sees only its own franchise or store. Any Postgres
host and any Node host work the same way (e.g. Railway for both).

**1. Create the database (Supabase)**

1. On supabase.com: **New project**. Name it `boardly`, click **Generate a password** and save that password
   somewhere safe, and choose a region near your stores; put the Render server (below) in the same area
   (Supabase West US (Oregon) ↔ Render Oregon, East US (Ohio) ↔ Ohio).
2. When the project is ready, click **Connect** at the top, choose **Session pooler** and copy the connection string.
   It looks like `postgresql://postgres.abcdefgh:[YOUR-PASSWORD]@aws-1-us-west-2.pooler.supabase.com:5432/postgres`.
   Replace `[YOUR-PASSWORD]` (with the brackets) by the database password. Use the session pooler: the "direct"
   address only works on IPv6 networks.

Boardly locks its tables against Supabase's built-in Data API (row level security), so the database is only reachable
through Boardly. You can also turn the Data API off in the project's settings; Boardly doesn't use it.

**2. Copy everything over** (franchises, stores, menus, pictures, prices, logins, paired TVs)

1. Stop Boardly on the laptop (Ctrl+C in its window).
2. In the Boardly folder (Node.js 22.18 or newer):

   ```bash
   npm run cloud:copy -- "postgresql://postgres.abcdefgh:PASSWORD@aws-1-us-west-2.pooler.supabase.com:5432/postgres"
   ```

   If you still use the default admin password, it asks for a new one: the online Boardly is on the internet.
   It refuses to copy into a database that already has franchises; add `--replace` to wipe it and copy again.

**3. Put the website online (Render)**

1. On render.com, sign in with GitHub, then **New → Blueprint** and pick this repository. Render reads `render.yaml`.
2. It asks for two values:
   - `DATABASE_URL`: the same Supabase address as in step 2 (with the password filled in)
   - `APP_SECRET`: the text in the file `.data/app-secret` in the Boardly folder on the laptop (so AI keys saved in
     Boardly keep working)
3. **Apply**. The first build takes a few minutes. The service's page then shows its address, e.g.
   `https://boardly-x1y2.onrender.com`: that is your online Boardly. Open it and sign in.

On Render's free plan the server sleeps after about 15 minutes with no visitors and takes up to a minute to wake;
TVs that are switched on keep it awake. For a server that never sleeps, change the service to the Starter plan.

**4. Move the TVs** (once, at the store; the TVs stay paired and keep their menus)

1. In the Boardly folder on the laptop, create a file named `.env.local` containing your online address:

   ```
   BOARDLY_CLOUD_URL=https://boardly-x1y2.onrender.com
   ```

2. Start Boardly on the laptop (`npm run dev`) on the store's Wi-Fi. Within about 30 seconds each TV switches to the
   online Boardly by itself.
3. On the online Boardly, check the store's screens show **Online**.

From then on the laptop isn't needed at the store: change menus on the online Boardly from anywhere and the TVs pick
it up within 30 seconds. With `BOARDLY_CLOUD_URL` set, the laptop's own dashboard shows a reminder to use the online one.
New TVs need no laptop: they install the app from the online Boardly with the free Downloader app (see below).

Updates: every push to this repository's branch makes Render build and restart the online Boardly by itself.

## The Android TV app (`android/`)

A small Kotlin kiosk that loads `/player` in a full-screen WebView, keeps the screen awake, retries every 10 s when the
network drops (showing the last menu it had meanwhile), loads a fresh page once a night (4 AM on the TV's clock), and
relaunches after a power cut.

**When the internet or Boardly is down.** A TV that loses its connection keeps showing its menu. A TV that is
*switched on* while the store's internet (or Boardly) is down also shows its last menu: the player page keeps a copy of
itself, its code, its fonts and every picture and video of the current menu on the TV (a service worker,
`public/player-sw.js`). Nothing appears on the screen; changes made meanwhile arrive within 30 seconds of the connection
coming back. The TV tells Boardly how long it was cut off, and **Analytics** lists it (*No internet* if it was on but
couldn't connect, *Switched off* if it went quiet). Gaps under 2 minutes aren't recorded. This is part of the player
page, so TVs get it without an app update. It needs the online (https) Boardly; a laptop on the store's Wi-Fi (plain
http) can't use it.

**Home screen on the TV.** Press **Back** (or **OK** / **Menu**) on the remote while the menu is showing to open Home;
Back again or *Show the menu* returns to it, and Home closes by itself after 2 minutes untouched. Home has:

- **Show the menu** (the big button).
- **Choose the menu**: every menu the store can use as a card in a carousel (→ and ← move, OK picks) with a picture of its first slide (with the store's prices), its own first; picking one puts it on this TV straight away, the
  same as the *Showing* dropdown on the website, and it's recorded in History as made by that TV, with Undo. So after
  changing or creating a menu on the website, either choose it for the TV on the website, or pick it on the TV.
  *Use the store's menu* goes back to the store's default.
- **Store** (name, franchise, address, phone, time zone), **Settings** (server address, power-cut setting, restart),
  **Update the app**, **About** (app and player version, screen ID) and **Privacy** (the policy, also at `/privacy`).

The Home screen is part of the player page, so every TV gets it. Back opens it on TV app 0.4 and newer; the 0.3 app
uses Back for its own server dialog, so install 0.4 once on older TVs (below).

**Editor on the TV.** Home → **Editor** changes the menu this TV shows, right on the TV, with a live preview:

- **Protected by a store PIN** (4–6 digits), set on the store page under *Editor on the TVs* by the owner or a manager.
  Until then the Editor stays locked. It locks again after 10 minutes without a change, when the PIN changes, and
  for 5 minutes after 5 wrong PINs. The PIN is stored hashed and never shown.
- **Or no PIN at all:** *Remove the PIN* (or *Turn on without a PIN*) opens the Editor on every TV at the store for
  anyone with the remote. Changes still show up in History, named by the TV, and can be undone. *Set a PIN* or
  *Turn off* closes it again.
- **AI assistant:** type, or speak. *Speak* uses Android's speech recogniser through the remote's mic (TV app 0.5+,
  Google TV / onn); where there is none (some Fire TVs), the on-screen keyboard's mic dictates into the box. It uses
  the store's own AI key, like the website's assistant, and its answer is only a preview.
- **Suggested Looks:** colour schemes and seasonal looks, this season's first (by month: December starts winter),
  then Ramadan & Eid looks: Ramadan nights and Lantern glow (glowing lanterns swaying along the top under twinkling
  stars, backdrop `lanterns`), Ramadan Kareem, Eid green & gold and Eid morning (a crescent moon in a starry sky,
  backdrop `crescent`). Looks are built into Boardly, so every franchise and store, including new ones, has all of them.
  They're a carousel of cards (→ ← move, like Home's Choose the menu); resting on a card tries the look on the
  preview, OK puts it on the draft. The assistant on the TV answers with a quicker, lighter pass (low effort) than
  the website's. Seasonal looks bring a moving
  backdrop: snow (winter), falling leaves (fall), blossom petals (spring), warm glints of light (summer).
- **Nothing changes on the TV until Save.** Undo steps back; Back or Discard asks before throwing changes away.
  Saving the store's own menu changes it on every TV at the store that shows it. A franchise-wide menu is never
  changed from a TV: Save makes the store's own copy (“Drinks – Steinway”) and switches this TV to it, so other
  stores are untouched (the copy no longer follows later franchise-wide edits). Every save is in History as made by
  that TV, with Undo.
- The same seasonal looks and backdrops are in the website editor (Looks tab, and *Moving backdrop* on a slide), and
  the AI assistant knows them (“make it feel like fall”).
- Code: `src/app/player/Editor.tsx`, `src/app/api/device/editor/*`, `src/lib/tv-editor.ts`, `src/lib/looks.ts`,
  `src/components/Seasonal.tsx`.

**Update the app from the TV.** From 0.4 on, *Update the app* on Home downloads the newest app from `/tv`, checks it
is Boardly and newer (`android/.../Updater.kt`), and hands it to Android, which asks once to confirm (**Install**,
OK on the remote). The first time, Android also asks to allow Boardly to install apps (*Allow from this source*).
The app restarts by itself afterwards, still paired.
**From the website:** the screen's ⋯ menu on the store page → **Update the TV app**; within 30 seconds the TV opens
Home on *Update the app* and starts by itself, and someone at the store presses OK on Android's Install screen. The
store page shows each TV's app version under its status. TVs on 0.3 are told to install 0.4 once with Downloader. Menus and the player page never need this; only changes to the
app itself (`android/`) do. After building a new app, copy the APK to `android/dist/boardly-player.apk` and update
`android/dist/version.json` (`versionCode`, `versionName`) so TVs see it. The app sends its version with each check-in
(`x-boardly-app` header), and Analytics shows which TVs run which version.

**Automatic updates overnight (app 0.6+).** Settings → **TV alerts & updates**: the owner turns automatic updates on and
picks quiet hours (default 3:00–5:00 AM, in each store's own time zone; a store that closes at a different time can
have its own). When `android/dist/version.json` is newer than a TV's app and the TV checks in during those hours,
Boardly tells it to update quietly (`autoUpdate` in `/api/device/config`, `src/lib/tv-updates.ts`): the app
downloads and installs itself with nothing on screen and restarts on its menu. At most one try every 30 minutes;
a failure is reported to `/api/device/update-status` and shown on the tab.
Android only installs without someone pressing OK on **Android 12+**, when the app updates itself, declares
`UPDATE_PACKAGES_WITHOUT_USER_ACTION` and is allowed to install apps; app 0.6 reports this (`x-boardly-app: 6 0.6.0 quiet`).
So: getting 0.6 onto a TV with an older app needs one OK (*Update now* on the tab, or *Update the TV app*), and Fire
TV / Android 9–11 ask for an OK every time; those TVs are never updated at night, so no Install screen is left over a
menu board. If Android asks for an OK during a quiet update anyway, the app calls it off and the tab says *Needs one OK*.
TVs must be switched on during the hours.
"Allowed to install apps" is Android's *Install unknown apps* switch for Boardly. The Boardly Helper (1.2+) turns it on
when it installs the app; a TV set up before that needs it turned on once (*Update now* opens the setting on the TV), or
the app installed again from the Helper.
To send a new app out right away instead of waiting for the night, add `"rushUntil"` (an ISO time a few hours ahead) to
`android/dist/version.json`: TVs that can update by themselves do so at their next check-in, one TV of a store at a time,
the next once the one before is back on the new app.

**See the screen and Restart the TV (app 0.7 for the picture).** In a screen's ··· menu on the store page.
*See the screen* asks the TV what it shows (`snapshot_requested_at`, sent as `snapshotId` at its next check-in, so
within 30 seconds): app 0.7 copies its window (Android `PixelCopy`, at most 960 pixels wide, JPEG) and the player posts
it to `/api/device/snapshot`; a browser or an older app posts which slide of which menu it shows, and the dashboard
draws that slide from the menu (with the store's prices). Only the latest one is kept per screen (`screen_snapshots`).
A playing video can come out black in the picture. *Restart the TV* (`restartId`, asked within the last 2 minutes)
makes app 0.9 end its whole process and open again (`Restarter.kt`: a small screen in its own process, `:restart`,
opens the player once the old process is gone), which gives back everything Android lent the app, video decoders
included; the TV shows a moment of black, not Android's home screen. Apps 0.7 and 0.8 only throw away their WebView,
which can leave decoders held; a browser reloads the page. Each request is answered once (`boardly.restartRequest` /
`boardly.snapshotRequest`). **The TV restarts itself** (app 0.9) when a video fails with *kTooManyDecoders*
(`src/app/player/diag.ts` → `BoardlyNative.restartFor()`), at most once in 10 minutes, which the app keeps count of;
the TV log shows *App restarting* and the page's start says why, or *Didn't restart again*.

**The screen never goes black for a refresh.** Loading the page again (nightly, or for a newer player version) used to
show black for up to a second, and apps before 0.9.1 did it every 6 hours, also while the store was open. App 0.9.1
puts a picture of the screen on top first (`refreshPage()` in `MainActivity.kt`, Android `PixelCopy`) and takes it away
once the new page says its menu is drawn (`BoardlyNative.painted()`), or after 20 s. When a TV corrects its clock the
player keeps the menu as it is and only moves slides and shines to the right time (`ClockEpoch`); the `Slideshow` must
never be given a `key` that changes with the clock, which draws the whole menu again.
How often a clock correction happens depends on how long check-ins take (rarely at 0.2 s, every few minutes at 0.5 s).
To check a TV that flickers, its readings (`screens.vitals`) count, since its page opened: `clockFixes`, `menuDraws`
(1 is normal; more is a redraw, seen as black), `freezes` / `longestFreezeMs`, `graphicsLost`, and `checkinMs`.
If all of those are quiet, the flicker is not drawn by the page: look at the box, its HDMI cable or the TV.

**Offline alerts during opening hours.** Each store has opening hours (store page → *Opening hours*; 7 AM – 9 PM
every day until someone sets them; a closing time before the opening time runs past midnight, the same time for both is
open 24 hours). Settings → **TV alerts & updates** turns alerts on or off and sets how long a TV must be offline first (5, 10
(default), 15, 30 or 60 minutes). Every minute the server (`src/instrumentation.ts` → `src/lib/alerts.ts`) looks for
TVs that haven't checked in for that long, counting only time the store was open, so a TV switched on a few minutes
after opening isn't news. Each outage is alerted once: the franchise's owners and that store's managers get one email
per store (unless they turned *TV offline emails* off in Profile & settings), the dashboard shows a red banner on the
home, franchise and store pages, and when the TV checks in again a second email says it's back. Simulated TVs and
platform admins are left out. Emails need `RESEND_API_KEY` (see the table above); every try is kept in `email_log`.

**Diagnostic log (app 0.8 for power, Wi-Fi and standby).** A screen's ··· menu on the store page → *Diagnostic log*
(`src/components/TvLog.tsx`, `GET /api/screens/[id]/diag`). It shows whether the TV is online, the **likely reason**
for its current or latest outage, its latest readings (network and Wi-Fi signal, how long the box has been on, free
memory and storage, screen on or in standby, software versions) and everything logged in the last 1, 7 or 30 days, in
the store's time, with a *Download* as text. Three sources write to `tv_events` (`src/lib/diagnostics.ts`, kept 30 days):

- **the TV app (0.8+)**, in a file on the TV that outlives power cuts (`android/.../Diag.kt`): the box starting up and
  whether it shut down cleanly first (if not: a power cut or the plug, with about how long it was off), shutting down,
  Wi-Fi lost / back and weak signal (below −75 dBm), standby (screen off / on), Boardly leaving the screen (Home
  button, another app), the page crashing, low memory, and how Android last closed the app (crash, out of memory,
  force stop, update);
- **the menu page** (any TV or browser, `src/app/player/diag.ts`): why it started, each failed check-in and why (no
  Wi-Fi; Wi-Fi but no internet, found by trying Google's always-on address; or internet fine and Boardly not answering
  or erroring), reaching Boardly again, errors, going to the background;
- **Boardly**: each gap in check-ins and what it means, alerts, *Restart* / *See the screen* / *Update* requests and
  who asked, the app version changing, the TV connecting.

The TV keeps what happens while it's offline and sends it (`POST /api/device/diag`) right after it's back, else every
5 minutes. How a cause is read: a gap the menu page didn't note means the page wasn't running at all, so the TV was
**switched off, in standby or unplugged** (or the app was closed), not the internet; a gap it noted is **the TV on but
unable to reach Boardly**, split into the store's internet and Boardly. While a TV is still offline and said nothing,
the store's other TVs help: if they're online the store's internet works, so this TV is off or lost its own Wi-Fi; if
they all went quiet together it was the store's internet or power. Older apps (0.3–0.7) get the menu page's and
Boardly's entries but can't tell a power cut from standby; app 0.8 reaches them in the quiet hours, or now with
*Update the TV app*.

**Which TVs are down, and each box's serial number and MAC.** Home's title says how many TVs are offline, and
its **List** view (`/admin/tvs`, `src/lib/tvs.ts`) has the details: every TV in the
stores you can see, offline ones first, with its store and address, since when it's been offline (in the store's time,
and whether that was during opening hours), its model and app, its serial number and MAC address, and its diagnostic
log. Search finds a store, TV, serial or MAC. The red offline banner links there too.
Android doesn't let apps read a box's serial number or real MAC (Android 10+), so Boardly gets them three ways
(`screens.serial`, `screens.mac`, `screens.hw_source`; `src/lib/hardware.ts`):

- **Boardly Helper (1.1+) installing a TV** reads them over adb (`getprop ro.serialno`, and the MAC of the network in
  use, `/sys/class/net/eth0|wlan0/address`) and saves them with the screen;
- **Find TVs** at a store whose TVs already run Boardly: the TV app (0.8.1+) reports its address on the store's network,
  so each TV the helper finds there gets its details noted on its screen;
- **typed in**: a screen's ··· menu → *Serial number and MAC…* (the serial is on the label under the box; the MAC is in
  the TV's network settings or the router's device list). MACs are stored as `AA:BB:CC:DD:EE:FF`.

They're cleared when the TV is disconnected or another TV takes the screen. A Wi-Fi MAC marked *(private)* is the
random one Android makes up per network by default: stable on that Wi-Fi, but it changes if the TV joins another
network or is reset; a cable's MAC is the box's own.

**Portrait TVs and menus across several TVs.** Each menu is made for one shape (*Made for* when creating it, and in
the editor's slide panel): one landscape TV (1920×1080), one portrait TV (1080×1920), or 2–3 TVs side by side, landscape
or portrait (`design.screen = { orientation, across }`; `canvasOf()` in `src/lib/design.ts` gives the canvas, e.g.
5760×1080 for three landscape TVs). The editor shows dashed lines where one TV ends and the next begins. On the store
page, a screen's ··· menu → *Portrait or several TVs…* sets how that TV is mounted (`screens.rotation`: 0, or 270 /
90 for a TV turned clockwise / counter-clockwise; the player turns the menu to stand upright) and which part of a wide
menu it shows (`screens.span_part`, 0 = leftmost as customers see them). Every TV now changes slides by the server's
clock (`slideAt()` in `Slideshow.tsx`), so the TVs of a wall, and any TVs showing the same menu, change together.
Only the menu turns on a sideways TV; the TV's Home and setup screens stay landscape.

**Prices from Square or Clover (point of sale).** Each store → **Point of sale** (a store is a location, e.g. "Mokafé - Steinway";
the franchise is only the name above them). Owners and platform admins connect; the store's managers see the status
and the item counts. *Connect Square*
signs in to Square (OAuth, read-only scopes `MERCHANT_PROFILE_READ ITEMS_READ`; the app's redirect URL in Square
must be `<site>/api/pos/square/callback`), or *Use an access token* pastes one. Tokens are kept encrypted
(`pos_connections`) and renewed before they run out. A Square account with several locations can serve several
stores: another store's tab offers *Use {franchise}'s Square account* and a location select. Each store is linked to
a Square location (`locations.pos_connection_id`, `pos_location_id`; matched by name when connecting, changed on the
store's tab). *Disconnect* on a store unlinks only that store; the account is removed once no store uses it, and each price on the boards (`category|item|size`) follows a Square item
variation: matched by name (and size, e.g. "HOT 12 oz" ↔ "12 oz"), or picked by hand, or *Don't sync*
(`pos_links`). When no name matches exactly, Boardly **suggests** the register item it probably is ("Iced Latte" ↔
"Latte - Iced", "Wings (10)" ↔ "Wings - 10 pc", "White Pie" ↔ "White Pizza", "Fountain" ↔ "Fountain Soda";
`suggestMatch` in `src/lib/pos.ts`). Only a clear best is suggested, and a suggestion is never followed until someone
confirms it: *On the menus* on the Point of sale page opens on *Suggested*, with *Confirm* per row and *Confirm all*
(`POST /api/pos/{id}/links {confirm:"suggested"}`). `GET /api/pos/{id}/links` gives the "X of Y prices linked" count. A sync (every few minutes, set per account on the Point of sale page: Clover every 2 and Square every 10 by default, choices 1–30; *Sync now*; or a Square webhook) reads Square's catalog and writes each
store's price where it differs, in the board's own style ("$4.50" stays "$X.XX"): a store's own price on a
franchise-wide menu, or the price in the store's own menu. Square's location price wins over its default. TVs get it
at their next check-in. The changes are listed under *Recent price changes* (`pos_syncs`), and a store's Prices
page marks the prices that come from Square. Boardly never changes anything in Square.

**When items change at the register.** The boards aren't a copy of the register: a store sells things customers never
see on a menu, so Boardly compares the two at every sync and either does the obvious thing or asks. Nothing here depends
on what kind of menu it is (`src/lib/register.ts` reads names, sizes and hot/iced the way registers write them:
"Sm Iced Latte", "Cheese Pizza Large", `Small 12"`, or one item with variations).

| At the register | On the TVs |
|---|---|
| **New item** | Listed under *Not on the menus* with a *New* mark, and the store's pages say so. *Add to a menu* offers the section it belongs in, puts each size under its column, makes room, and shows the board before saving (`src/lib/placing.ts`, `src/lib/add-items.ts`). A menu other stores show can be changed for all of them or copied for this one. It's an entry in History (*Undo*). |
| **Removed or sold out** | Comes off the store's TVs until it's back; it stays in the menu itself (`pos_off`, `asStore()` in `src/lib/prices.ts`). Only items Boardly has seen on sale go by themselves, and when more than 8 are *removed* at once it asks first. *Show it anyway* keeps one. |
| **Deleted and made again** | The new one takes over, with its price. |
| **Renamed** | The price keeps following. If the new name looks like something else, it's listed under *Needs a look*. |
| **An empty list, or no answer** | Counts as an error: the boards stay as they are. |

*Settings and history* on the page changes two of these per account: new items can **add themselves** where they clearly
belong (`pos_connections.when_new`; one taken off by hand stays off), and removed ones can **wait for an OK**
(`when_gone`). *Leave off* hides things like gift cards from the list (`pos_items.left_off`). The first sync of an
account is the starting point: what's already there is listed, not marked New. Square's "sold out" (with its end time)
and Clover's *Available* and *Show on register* switches are read; Clover sizes kept as a "Size" modifier group count as sizes.

**Prices from Clover.** The store's Point of sale tab → *Connect Clover*. A Clover account (merchant) is one store, so
each store connects its own: in the Clover web dashboard, *Account & Setup → API Tokens → Create new token* with **Read** for *Merchant*
and *Inventory*, then paste the token and the merchant ID (13 letters and digits, from *Account & Setup → Merchants*
or the dashboard address after `/m/`; the whole address can be pasted), choose the region (US and Canada, Europe,
Latin America, or Sandbox). `src/lib/clover.ts` reads
`/v3/merchants/{id}` and `/v3/merchants/{id}/items?expand=categories,itemGroup,options` (and `item_groups`): an item
group ("Latte") with its variants becomes one item with a variation per variant, named by its options ("12 oz");
a single item has one; a price set at the register (`VARIABLE`) is never synced. From there it's the same as Square:
the same name matching, picks, syncs every 2 minutes by default (Clover sends no webhook to a store connected with an API token; the store can choose 1–30 minutes) and price marks
(`pos_connections.provider = 'clover'`, its region in `environment`). `CLOVER_BASE_URL` replaces Clover's address,
for tests only. Toast isn't supported yet: it only opens its API to approved partners.

**Cash prices.** With a cash discount program, Clover keeps the *card* price in its inventory (Mokafé's Fresh Mozz is
$8.50 cash, stored as 884 cents at a 4% surcharge); the cash price isn't anywhere in Clover's API. The Point of sale
tab → *Cash or card prices* → *Cash prices* with the surcharge percent (`pos_connections.card_fee`, 0 to 10) makes
every sync write `round(cents × 100 / (100 + fee))` instead (`cashCents()` in `src/lib/prices.ts`), so 884 → 850.
Saving applies it at once (`PATCH /api/pos/{id}` `{ cardFee }`). The tab shows an example and lists prices that
don't come out to a round cash price, which usually means that item's Clover price doesn't include the surcharge.

**Video menus.** *Create menu* → Start from *Your photos and videos (a slideshow)*, at any store or for the whole
franchise: pick the files (PNG, JPG, WebP, GIF, MP4, MOV or WebM) and each becomes a full-screen slide in that order
(`mediaSlide()` in `src/lib/design.ts`). A video's slide lasts exactly as long as the video, which plays once and
holds its last frame (`VideoEl.once`, `seconds`); on a TV a video starts from where the slide is on the shared
clock, so TVs side by side show the same moment (`SlideClock` in `SlideView.tsx`). In the editor, *Import Canva files
as slides* and Uploads take the same files. A .mov (iPhone, Mac) is the same kind of file as an .mp4 inside, so it is
kept and served as `video/mp4` (`src/lib/media.ts`); before adding a video the dashboard checks it plays, and refuses
one that doesn't (ProRes, say) with a note to export it as MP4. A suggested look on a slide that is one full-screen
video or picture frames it: set in from the edges with rounded corners and a shadow, on the look's background and
moving backdrop (`frame()` in `src/lib/looks.ts`).

**Lining things up.** Under the slide: *Snap to grid* (small, medium or large; kept on the device), *Align guides* (on by
default: pink lines show when something lines up with the slide's edges and middle, with another item's edges or middle, or
leaves the same space as its neighbours; hold Ctrl or ⌘ to move freely) and *Select several*. Several are also picked by
dragging a box around them or with Shift-click; they then move together, and the align and space-evenly buttons line them
up with each other. One item lines up with the slide, and has arrows to move it a little (to the next line with the grid
on). A Clover section with several parts counts as one. The rules are in `src/lib/snap.ts`, the buttons and lines in
`src/app/editor/[id]/Arrange.tsx`.

**Video editor.** Select a video and choose *✂ Edit video* (right panel or the floating bar). *Trim* sets a start
and end on a filmstrip (drag the handles, or *Start here* / *End here* at the playhead), plays the part once or on a
loop, and sets the speed (0.5× to 2×); a once-video's slide is resized to the trimmed length. *Look* sets brightness,
contrast, colour, opacity and corners. *Cover* picks the frame shown before the video starts and in thumbnails (saved
as a small JPEG, `VideoEl.poster`). These are settings on the element, not a new file, so they can be changed or reset
at any time (`videoPlan()` / `videoLook()` in `src/lib/design.ts`, played by `Video` in `SlideView.tsx`). *Crop &
export* makes a new MP4 in the browser (Mediabunny, WebCodecs): the trimmed part, cropped to Free / Slide / 16:9 / 9:16
/ Square, colour baked in, at most 1920×1080, H.264 with its index at the front and no sound; it is saved to Uploads
as *name (edited)* and the element switches to it, the original stays in Uploads.

**Videos play on every TV.** An iPhone records HEVC by default, and many TV browsers never show a frame of it (the
onn 4K logs `video_no_picture`: header read, `readyState 1`). So before an upload, `uploadFile` checks the video's
codec (`needsH264` in `src/lib/to-h264.ts`) and, for HEVC, AV1, ProRes or H.264 High 10 / 4:2:2, converts it in the
browser to H.264 MP4 with mediabunny: at most 1920 × 1080 (1080 × 1920 standing), about 6 Mbit/s at full HD, rotation
baked in, HDR drawn through a canvas to normal colours, no sound (TVs play videos muted). It's stored as *name*.mp4;
the progress reads "Converting … for TVs". H.264 and WebM (VP8/VP9) are uploaded as they are. A browser that can't
open HEVC at all (Firefox) refuses it as before, with a note to export it as MP4 (H.264). Originals up to 1 GB are
converted; the result still has to fit the 150 MB limit.

**TVs give video decoders back.** A TV has only a few video decoders, and a `<video>` taken off the page keeps
its decoder until the browser clears it away; after a slideshow of video slides had gone round for a while the onn 4K
logged `kTooManyDecoders` and showed black. So every video the player removes is emptied at once (`useFreeDecoder`
in `src/components/SlideView.tsx`: pause, drop `src`, `load()`). A video with no picture after 12 s, or one that
errors, is loaded again (sooner at first, then every 30 s) for as long as its slide is on, and the TV log says what it
was doing (`video_no_picture`: ready and network state, paused or playing, seconds buffered, videos on the page).

**A video menu is one video.** A menu whose slides are each a video filling one TV (two or more of them) is saved as
one video: on *Save* the editor joins its scenes into one H.264 MP4 in the browser (`makeMovie()` in
`src/lib/movie.ts`: each scene's trim, speed, fit and look, for exactly as long as its slide lasts, fading through
black between scenes unless the transition is *Cut*), uploads it as *menu name – whole video.mp4* and keeps it on the
design (`Design.movie`: the file, its length and `movieKey()`, a fingerprint of the scenes). TVs and *Preview* then
play that one file, round and round in step with the other TVs, with the slides' text and prices drawn live on top;
a TV keeps only that file, not the scenes' own files. The video it replaces is deleted. When the scenes change and
the menu isn't saved from the website (the TV's editor, the assistant), or the browser can't make videos, the key no
longer matches and TVs play the scenes one by one in one `<video>` instead (`SceneVideo` in `SlideView.tsx`), never
more than two videos at once. Videos stacked under a full-screen one are dropped when a menu is opened or saved
(`dropCoveredVideos()`), and a video added to a full slide becomes the next slide.

**In sync or out of sync.** A one-TV menu's panel has *TVs showing this menu*: **In sync** (the default) plays every TV
showing it at the same moment of the menu; **Out of sync** (`Design.playback = "staggered"`) spreads the TVs of one store
showing it through the menu, so at any moment each shows a different item. The
panel then lists every TV showing the menu, by store, each with **Starts with** a scene (`Design.starts`, screen id →
slide id); a TV left on *Automatic* is spread evenly over the scenes in the order of the store's TV names (2 TVs and 4
scenes: scenes 1 and 3). Two TVs of a store on the same scene are flagged. The check-in (`/api/device/config`) turns
the TV's scene into its `offset` (how far into the menu that scene starts, `staggerStart()` and `slideStartMs()` in
`src/lib/design.ts`, shared with the editor); the player moves its clock by that much, so every TV changes scene at
the same moment, each on its own scene.

**Videos start fast.** Uploaded videos are rewritten so their index (`moov`) comes first (`src/lib/faststart.ts`, in
the browser before upload and once on the server for older files), so a TV can show a frame after the first piece
instead of the whole file. Files are served in 4 MB pieces with a small in-memory cache (`ASSET_CACHE_MB`, default
48). On a TV the next slide is loaded, hidden, in the last six seconds of the one before, and the old slide stays up
until the new video has a frame (at most eight seconds), so there is no grey play icon between slides.

**Uploads.** Everything uploaded goes into the franchise's files, kept in the database: the editor's *Uploads* tab
lists them all (newest first) to put on a slide, or *+ New slide* to give one a full-screen slide of its own. A video
added to a slide that a full-screen picture or video already fills gets a slide of its own instead, and TVs skip any
video hidden under a full-screen one (`coveredVideos()` in `src/lib/design.ts`): a TV decodes only two or three videos
at once, and stacked full-screen videos left TVs showing just the slide's background. Files go
up a piece (4 MB) at a time with a progress %, a failed piece is retried, and a file is shown in the editor straight
from the computer as soon as it's up (`uploadFile()` in `src/lib/media.ts`; `POST /api/assets` with JSON starts one,
`PUT /api/assets/{id}?n=…` sends each piece). They're kept in those pieces (`asset_parts`), and a TV asking for part
of a video gets at most one piece per answer, so the server never holds a whole video in memory: a hosted Boardly
has 512 MB in all, and reading a whole 20 MB .mov at once used to restart it. Files from before move into pieces the
first time they're read. Up to 150 MB each. Pictures and videos can have a see-through background: *Transparent
background* → remove a black or a white background (`blend`); PNG, WebP and WebM files that are already see-through
stay so. Videos play on the editing canvas (looping), and picking a transition plays it there; *▶ Play from slide N*
watches the menu as TVs show it.

**Files.** A store's *Files* tab lists its pictures and videos: the ones on the menus it can show, and the ones not on a
menu yet that were uploaded for it (from the editor, a new slideshow menu, or this page: *Upload files*, or drop them on
the page) or for the whole franchise. Search, filter by type, click one to preview it, and per file or
for the ticked ones: *New menu from these* (a full-screen slide each, then pick a look), *Add to a menu…* (slides at
the end), *Download* or *Delete*. Deleting takes the file off every menu that shows it (a slide that was only that
file goes), so no TV is left with a blank space (`src/lib/files.ts`, `DELETE /api/assets/{id}`). Owners and
Boardly's team delete any file. A store manager deletes the files uploaded for their own store, from the bin on each
file in the editor's Uploads panel, unless another store's or a franchise-wide menu shows it. A file uploaded from a
store's own menu, or by its manager, is that store's (`assets.location_id`). An owner can let a store manager manage
files (Team → *Edit name and access* → *Can manage files*, `users.manage_files`): they then get a *Files* item in the
sidebar with their store's files (new menus and *Add to a menu…* are for their store only),
and delete any of the franchise's files, as an owner does (`managesFiles()` in `src/lib/auth.ts`).

**Storage (Analytics, Boardly's team).** How full the database is (`pg_database_size`, against the plan's 500 MB;
`DB_LIMIT_MB` or `BOARDLY_DB_LIMIT_MB` changes it), what fills it (pictures and videos, TV screenshots, history, the rest), and each
franchise's files with its stores' share: a file counts toward the store it was uploaded for, or the only store whose
menus show it, else it's shared by the franchise (`storageReport()`).

**Transitions.** Editor → *Between slides*: Crossfade (the default), Fade through black, Slide, Push up, Zoom, Soft
focus, Wipe or Cut, at Quick / Smooth / Slow / Very slow speed (`Design.transition`), and each slide can come in its
own way (`Slide.transition`). *Slow zoom on pictures* drifts still slides slowly closer (Ken Burns; `Design.motion`).
The TV draws the slide that's leaving under the new one until the transition ends (`Slideshow.tsx`); every style
only moves opacity, position, scale or blur (CSS in `globals.css`, `.tr-*`), which the TV's graphics chip handles.

**Point of sale items.** On a store's *Point of sale* tab, each price's item box is typed into: the list shortens to
the items with every word typed, with the closest names first. Filters for All / Linked / Not linked / Not synced,
a category search and an item search narrow the list. Picking an item applies its price to the store's TVs at once
(`applyNow()` in `src/lib/pos.ts`, from the items already read), and the Price column shows the store's own price.

**Several stores at once.** *Add several stores* in a franchise's "···" menu and under its stores (an owner's Stores
page: *Add several*), and the same rows in *Create franchise*. Type a row per store, or paste a list from an email, a
website or notes: names, addresses and phone numbers are read into rows (`src/lib/store-list.ts`). A name left out comes
from the address, the time zone from its state. Every store starts with a shared menu, like another store
(`copyStoreIn`), or with menus chosen later. All are made or none (`POST /api/orgs/:id/stores/bulk`,
`src/lib/add-stores.ts`), up to 100, and the last window lists each store's code to send out.

**Logo screen (the store default).** Settings → *Logo screen* chooses what a TV on "Store default" shows: the Boardly
logo (the default) or the franchise's own (`organizations.own_logo`). Stores with a default menu keep it. The own one is its
logo, with a picture beside it if it has one (Mokafé's sketched cup), on a dark board with a shine passing over both
every 9 seconds. Boardly offers one made from the pictures already uploaded (the newest named like a logo, and a
cup or sketch beside it); choosing it makes it the default menu of every store without one, and every new store starts
on it (`organizations.logo_menu_id`; `src/lib/logo-screen.ts`, laid out from the pictures' own sizes read by
`src/lib/image-size.ts`). It's an ordinary franchise-wide menu, so *Change its look* opens it in the editor's Looks
tab: a look changes the background, the moving backdrop and the shine, and paints the logo in the look's title
colour (`ImageEl.logo` / `ink`, drawn as the picture's shape filled with one colour). *Change your logo* remakes it
and keeps the look it was given. A franchise without one, and a TV with nothing chosen, shows Boardly's own logo
(`src/lib/boardly-screen.ts`), never another franchise's.

**Live TV status.** The store page, the Stores tree, the TVs page and Home read the TVs' status again every 10
seconds (20 on Home) while the tab is open, and when it comes back into view, so a TV that connects turns Online
without reloading the page; it waits while someone is typing or has a dialog open. Home's *List* view
also has a *Refresh* button (`src/components/LiveRefresh.tsx`).

**Boardly Helper: set up TVs from the dashboard (best for several TVs).** A website can't reach the TVs on a
store's Wi-Fi, so a small Windows program does it: *Boardly Helper* (`helper/boardly-helper.cjs`, built into
`Boardly Helper.exe` by `helper/build.mjs` after `next build`, downloadable at `/helper`).

1. Store page → **Connect a TV** → *With a computer at the store*. Download Boardly Helper on a computer on the TVs'
   Wi-Fi, open it, and type the code the dialog shows. It's linked to the franchise from then on (it keeps a token in
   `%APPDATA%\Boardly\helper.json`; remove it from the dialog's list to unlink it). Leave it open.
2. On each new TV, once, with its remote: Settings → System → About → select *Android TV OS build* 7 times, then
   System → Developer options → **USB debugging** on.
3. The dialog lists the TVs the helper finds on its Wi-Fi (adb, port 5555). Choose **Set up**, pick which screen it
   is, and **Install and connect**: the helper downloads the TV app from `/tv`, installs it, allows it to reopen
   after a power cut, and opens it with a fresh device token whose hash the screen already holds, so the TV starts
   connected with nothing typed on it. The first time, the TV asks to allow the computer: *Always allow*, OK.

How it talks: the helper asks `POST /api/helper/poll` every 2 s for work (`helper_jobs`: `scan` or `install`) and
reports steps to `POST /api/helper/jobs/:id`; the dashboard follows `GET /api/helper-jobs/:id`. Jobs fail by
themselves if the helper goes quiet for 30 s. Windows shows "Windows protected your PC" the first time (the .exe
isn't code-signed yet): *More info → Run anyway*. For development: `node helper/boardly-helper.cjs --server http://localhost:3000`.

**Install on the TV, no computer.** The online Boardly hands out the app at `/tv`. On the TV:

1. Install **Downloader** (by AFTVnews) from the Google Play Store (Fire TV: Appstore).
2. In Downloader type `boardly-4468.onrender.com/tv` and choose **Go**; allow Downloader to install apps if asked;
   **Install**, then **Open**. (Play Protect may warn about an app from outside the store: *Install anyway*.)
3. The app opens the online Boardly and shows a 6-character code; type it in **Connect a TV** on the store page.
4. On Android 10+ (Google TV / onn) the app asks once for *Display over other apps*, which lets it reopen by itself
   after a power cut: choose **Open setting** and turn it on. Missed it? Press Back three times → *Power-cut setting*.

The **Connect a TV** dialog shows these steps with the right address (*Install it on the TV*). The app is built pointed at
the online Boardly (`PLAYER_URL` in `android/gradle.properties`); if Boardly moves to its own domain, set
`BOARDLY_CLOUD_URL` on the old server and installed TVs follow, then rebuild the app with the new address.

**Install from a computer.** When Boardly runs on your own computer (`npm run dev`), the store page's
**Connect a TV** dialog has *Install it from this computer*: type the TV's IP address and Boardly runs adb for you
(connects, installs the APK below, lets it start after a power cut, and opens it pointed at this computer), then you type
the code the TV shows. It finds adb on PATH, from winget, or in the Android SDK, and otherwise downloads Google's
platform-tools into `.data/` once. Only franchise owners and admins see it, and it's off on a production server
(`BOARDLY_LOCAL_TOOLS=1` turns it on). The TV needs Developer options → USB debugging on, and asks once to allow this
computer.

**Ready-built APK:** `android/dist/boardly-player.apk` (Android 9+ / Fire OS 7+; onn 4K / 4K Pro, Fire TV Stick 4K,
4K Max, Lite). Install it on a TV with developer options and USB debugging on:

```bash
adb connect 192.168.1.50          # the TV's IP (Settings > Network); or plug in over USB
adb install -r android/dist/boardly-player.apk
adb shell am start -n com.boardly.player/.MainActivity --es url 192.168.1.23   # the computer running Boardly
adb shell appops set com.boardly.player SYSTEM_ALERT_WINDOW allow              # lets it start itself after a reboot
```

The TV then shows a 6-character code; type it into **Connect a TV** on the store page (or enter the store's 8-digit
code on the TV with the remote).

- **Server address — found automatically.** On first launch the app looks for Boardly on its Wi-Fi: it asks every
  address on the TV's network (port 3000) for `/api/device/hello` and uses the first that answers, then shows the
  pairing code. If the computer later gets a new address, the TV notices after ~30 s of failed retries, looks again and
  carries on — still paired, because the page keeps its device token in the app's storage (`BoardlyNative`), not only
  in the browser storage of one address. An address can still be set: built in (`-PPLAYER_URL=…`, e.g. for a hosted
  server), over adb (`--es url`), or typed after pressing **Back three times quickly**. A bare IP (`192.168.1.23`)
  means `http://192.168.1.23:3000/player`; a name means `https://…/player`.
- **Running the server on your own computer** for a store: `npm run dev` (or `npm run build && npm start`) listens on
  every network interface. Use the computer's IPv4 address (`ipconfig` on Windows) and allow Node.js through the
  firewall on private networks. Next's dev badge and error toasts are hidden on `/player`.
- **Updates:** on 0.4 and newer, *Update the app* on the TV's Home screen (above); otherwise rebuild, then `adb install -r` again. Builds are signed with the fixed key in `android/app/debug.keystore`
  (the standard public Android debug key), so an update installs in place and the TV stays paired. That key is fine for
  sideloading; use your own upload key if you publish to Google Play or the Amazon Appstore.
- **Building:** with the Android SDK installed (`sdk.dir` in `android/local.properties`, or `ANDROID_HOME`):

  ```bash
  cd android && gradle assembleRelease      # -> app/build/outputs/apk/release/app-release.apk
  ```

  `-PPLAYER_URL=https://menus.yourcompany.com/player` builds a server address in, so no setup is needed on the TV.
- Auto-start after boot needs *Display over other apps* (the `appops` line above, or Settings > Apps > Boardly) on
  Android 10+ devices (onn); Fire OS 7 doesn't.

> **Status:** the APK compiles and was checked with `aapt`/`apksigner`, and the player page was tested over a network
> address. It has **not yet been run on a real TV**; the first onn box is the real test.

## AI credits (Boardly AI)

A store without its own AI key uses **Boardly's key** (`ANTHROPIC_API_KEY`, or `GEMINI_API_KEY` + `GEMINI_MODEL`, or
`OPENAI_API_KEY` + `OPENAI_MODEL` in the server's environment) within a monthly allowance: `AI_CREDIT_PER_SCREEN`
dollars (default 5) for each of its screens. Franchise-wide work (franchise-wide menus and prices) has its own pool of
the same amount per store. The platform admin can add **Extra AI** for a store or a franchise (every month and/or this
month only) on the franchise's AI assistant tab.

Nothing is kept as a balance (`src/lib/ai-credits.ts`): before each request Boardly adds up what the store used on its
key since the 1st of the month in the store's time zone, priced with the model prices on the Analytics page (a model
with no price counts at a high $5/$25 per million tokens), and stops politely once the allowance is reached. So unused
AI never rolls over. Stores see a percentage (the editor's assistant and the AI tabs); only the platform admin sees
dollars, and Analytics shows what's included against what Boardly's key cost this month. A store with its own key has
no cap, and its provider bills it. Set a spending cap in the provider's console as a safety net.

## Menu design

Each menu is JSON (`src/lib/design.ts`): a list of 1920×1080 slides, each with text, shapes, images, videos and
**price lists**. The editor, preview and TV all render the same JSON.

**Price tables** (`+ Price table`) handle size columns such as *12 oz / 16 oz* and column groups such as *HOT / ICED*,
with optional small text under an item. Row heights are fixed and derived from the font sizes, so the editor, preview
and TV always agree.

**Everything fits on its own.** The TV squeezes a name, note or title that is wider than its space (past about 78%
it also gets a little smaller, so letters never look too thin), names stop short of price columns nudged to the left
(`dx`), notes may use the table's full width, and text that overflows its box is drawn smaller rather than cut off.
A note's line break can be a real line break or typed as `\n`. **Fit to screen** (editor toolbar, and on the TV
Editor) also fixes the data: typed `\n` becomes a real line break, table heights follow their content, and text,
price lists, tables and custom boards that run off a slide are moved back on (a table taller than the slide is scaled
down evenly). Pictures, videos and shapes are left as they are. The AI assistant has the same action
(`fit_to_slide`, `src/lib/fit.ts`) and is told how to make room when asked to "scale to fit".

**Custom boards (HTML)** (`+ Custom board`) are for anything the blocks above can't do: any layout, type, gradients,
SVG, CSS animation. The markup is drawn in a locked-down frame on the TV (no scripts, nothing loaded from other sites
except Google Fonts). Prices are never typed into the markup: each is a slot (`{{price:p1}}`) listed in the right
panel, so a custom board's prices still show on the Prices tab and can differ per store. `{{asset:ID}}` is the URL of
an uploaded image.

**TVs draw text sharp.** The player lays each slide out at the screen's real size (CSS `zoom`) rather than shrinking a
1920×1080 picture, and the editor offers a solid *title badge* instead of a glow (glows are blurs and look soft on a TV).

## Importing a store's current menu

So an agent can sign a store that already has a digital menu without anyone rebuilding it by hand: the store's
**Menus** tab → **Import their current menu** (`/admin/locations/{id}/import`, `src/components/ImportWizard.tsx`).
Two other ways in: **Create menu → Start from → A photo or file of their current menu** goes to the same page, and
in the editor a slide that is only one big picture shows a note with **Rebuild as an editable menu**, which opens
Import with `?asset={id}` (one of the franchise's own pictures) and starts reading it straight away.
Four steps:

1. **Bring in the menu**, one of four ways:
   - **Files or photos of their TV.** The files off the TV's USB stick (JPG, PNG, WebP, PDF — every page is a
     screen — or MP4/MOV), or a phone photo of each TV. Each screen is read by the store's AI
     (`POST /api/import/read`, one structured-JSON call with the picture; it counts against the store's AI credit as
     an *import* request). The read (`src/lib/menu-read.ts`) has the sections, size columns, items, notes and prices,
     where things sit, the colours and font, the food photos and any text it couldn't read for sure. A photo of a TV
     comes back with the screen's four corners: the browser straightens it to 1920×1080 and reads it again. Food photos
     are cut out of the picture in the browser and uploaded when the menu is saved. A video stays a video slide
     (or, unticked, a still frame of it is read). PDFs are drawn with pdfjs-dist (pinned exactly).
     Without AI for the store the tab says so and points to the other three.
   - **Paste a menu list.** Typed, or from the agent's own ChatGPT / Claude / Gemini: *Copy the prompt* gives a
     prompt that turns photos of their menu into the list format (`# SECTION | Small | Large`, `Item | 11.99 | 17.99`,
     `- note`, `! brand`, `!! slogan`, `~ small print`; `parseMenuText`). It becomes a native board with every feature.
   - **Paste a design (HTML).** For an agent who designs the board in their own AI: the prompt kit asks for one
     1920×1080 page with no scripts and each price marked `<span data-price data-section data-item data-size>`
     (on the price or the row/section around it). Scripts, frames and event handlers are taken out; each price becomes
     a slot that follows the prices page and the point of sale (`src/lib/html-import.ts`). Unmarked designs work too:
     amounts are found in the text and named from the row, the heading above and the size labels over the column.
     Pictures the page names (`<img src="pizza.jpg">`) are asked for and uploaded.
   - **From the point of sale.** Pick categories from the store's Square or Clover items; sizes shared by a category
     become columns (`fromDishes`). Every price is linked from the start, and new items in those categories can join by themselves.
     *Create menu → Your Clover items* opens the wizard at this step (`?from=pos`; `?from=html` for a design).
2. **Check it.** Theirs and the rebuilt board side by side for every screen, with the read as editable rows: anything
   the AI wasn't sure of is in red and has to be fixed before going on. *Laid out like theirs* or *Clean columns*.
   Screens are named from their sections ("Pizzas, Sides & Drinks").
3. **Pick a look.** *Their look* or any Suggested Look (seasonal and colour schemes), shown on their menu, and a
   lettering (cursive, elegant, handwritten…). One menu per screen, or one menu whose slides take turns; optionally the store's default menu.
4. **Put it on the TVs.** Links to each menu in the editor, the "X of Y prices linked" count with suggested matches to
   confirm, and which TV shows which menu.

## Prices across stores

A store's **Prices** tab lists what that store charges: each item once, however many menus it's on, with a column per
size. A price that differs from the other stores' is blue with "others 4" underneath; clearing it goes back to theirs.
Prices that follow the point of sale are locked. Items that aren't on the store's TVs are folded at the bottom.

- **Save for {store}** changes that store only.
- **Save at every store…** (owners and Boardly's team) charges the new prices everywhere: on the shared menus and on
  stores' own copies of them. Stores that charge something else keep theirs unless *Also change the N stores charging
  something different* is ticked; prices that follow a store's point of sale are left alone (`everywhere` in
  `PUT /api/prices`).

Search and the *Section* and *Differs from other stores* filters narrow the list. **Change many prices** raises or lowers
everything in it by an amount or a percentage, or asks the AI assistant ("raise every latte 25¢"). The new prices are
highlighted, and nothing is saved until one of the two save buttons is pressed. Leaving the page before that asks first.

Prices are found inside the designs themselves (price tables, price lists, custom-board slots) and keyed by
`category|item|size` (`src/lib/prices.ts`), so there is no second copy of the menu to keep in sync.

## TV simulator (no TV needed)

**TV simulator** in the sidebar (every login) is a pretend onn TV box running the real TV player, for trying a change
when no TV is nearby. The page plays the part of the Android TV app around the player (`src/app/player/sim.ts`,
`src/app/admin/simulator/`):

- **Pair it** like a real TV: choose a store and *Type code on the TV*, or use the code it shows on the store's page.
  Its screen appears on the store's page marked **Simulated**, and is left out of Analytics, outages and the Home page's
  TV counts. Each simulated TV keeps its pairing in this browser only; *+ Add a TV* makes more.
- **The remote** (drawn, or the keyboard: arrows, Enter = OK, Esc = Back, H = Home) works as on the TV: Back opens and
  closes Boardly's Home screen (three quick presses on the code screen open the server box, like the app), arrows move
  between controls the way Android's WebView does, Home leaves for a Google TV home screen and choosing Boardly there
  comes back, the mic opens a note about Google's assistant, and Power restarts the box.
- **Full screen** (button, or F) fills the monitor with the TV picture at its real shape, remote docked beside it;
  *Hide remote* gives the picture the whole width. In full screen, Backspace is Back and Esc leaves full screen. Where a
  browser can't go full screen (an iPhone), it fills the window instead.
- **Device settings:** the model (onn 4K box, 4K Pro, Full HD stick), the screen size the app sees (960×540 is what
  most boxes report), the installed app (0.3, 0.4, newest), and the internet on or off (the TV keeps showing its last
  menu, as a real one does).
- **Updates and voice:** *Update the app* on an older app downloads, shows Android's Install screen (OK installs) and
  restarts on the newest version, still paired; on 0.3 the Downloader tile on the home screen does the same. *Speak*
  in the Editor opens Android's speech screen: talk (your computer's microphone, where the browser allows it) or type.

It's a stand-in, not an emulator: Android itself (its WebView version, memory, the real remote's hardware keys)
still needs a real TV now and then.

## On an iPad (Home Screen app)

The dashboard installs on an iPad or iPhone without the App Store: open it in Safari, **Share → Add to Home Screen → Add**
(the account menu there has the steps under *Add to Home Screen*). It opens full screen from its own icon, on `/admin`, and
keeps its own sign-in. The pieces: `public/manifest.webmanifest`, `public/icons/`, the metadata in `src/app/layout.tsx`,
and `src/components/AppSetup.tsx`. The TV player page isn't part of it.

- **No internet:** `public/app-sw.js` shows `public/offline.html`, which carries on by itself when Boardly answers again.
  It keeps no store, menu or sign-in data.
- **By finger:** the rules under *iPad and iPhone* at the end of `globals.css` apply to touch screens only (`pointer: coarse`):
  buttons of 40px and up, 16px fields (iPads zoom into smaller ones), hover-only buttons always shown. In the editor, drag to
  move, the round handles resize, and a double tap edits text.
  The background picture moves only once it's selected, and a press just beside something small means that thing.
- **Upright**, the editor puts the slide on top with the tools and settings side by side under it; a wide table scrolls
  sideways with each row's ··· staying in view.
- Outside taps use pointer events, not `mousedown`: iPads send no mouse events for a tap on plain page area.
- **Files and logs:** a diagnostic log opens the share sheet; *Download* on a file opens it over the app.

Checked in Chromium with an iPad's sizes and touch, not yet on a real iPad.

## On a phone

The dashboard works on a phone. The pages sit behind a button at the top that shows the page you're on;
tap it to open the list. Tables turn into cards, one per row, with each value named; a row's buttons sit
at its top right (or along its bottom when one has a label, such as **Open editor**). On Prices each
item has its sizes under its name. Tabs scroll sideways in one row. The menu editor becomes one column you scroll:
the slide, the slide strip, the selected item's settings, then the tools (AI, Looks, Add, Uploads,
Canva). Tap an item on the slide to select it and drag it with a finger.

## History and undo

Every change to a franchise's menus, prices, stores, screens, logins and AI keys is recorded with who made it, when,
and exactly what changed (old → new, e.g. "Latte · 12 oz: 4.50 → 4.75"). See it under **History** in the sidebar,
and on each store's **History** tab; filter by store, person and type.

- **Who sees what:** the Boardly team sees everything; a franchise owner sees all of their stores; a store manager sees
  every change made at their own store — including ones the owner or the Boardly team made there.
- **Undo** puts a change back (menu edits, price changes, store details, screens added, renamed, swapped or deleted, menus
  created or deleted, franchise renames). Undoing an undo redoes it. A store manager can undo changes at their store,
  but not franchise-wide ones (the shared menu's design, its base prices, the franchise's name). If the same thing was
  changed again afterwards, Undo says so and puts the later changes back too.
- Saves by the same person to the same thing within 10 minutes become one entry, so a burst of editor saves reads as
  one change. Logins, store codes and AI keys are listed but not undoable (passwords and keys are never stored in history).
- Code: `src/lib/activity.ts` (recording, wording, undo), the `activity` table in `db/schema.sql`.

## Analytics

**Analytics** in the sidebar (the Boardly team only; others get a 404) is for running Boardly. It has four tabs.

**Stores & TVs**

- **Needs attention:** TVs offline now, TVs on an older app, stores with no default menu, screens never connected, AI
  models without a price.
- **Stores:** for each store, TVs online, internet outages and changes over 7 days, the oldest TV app, the last change,
  and AI cost this month.
- **TV outages** for the last 30 days, the TV app versions in use, and the **platform**: uploads, logins, the running version.

**AI** has this month's usage per store and model with estimated cost, and:
- **AI prices** (dollars per million tokens) are typed in on the page (`ai_prices` table), since providers change them;
  each store pays its provider with its own key, so these are estimates.

**Render** is the server Boardly runs on:

- **Processor, memory, requests, time to answer and errors**, measured by the server itself and kept one row an hour for
  40 days (`server_hours`; `src/lib/server-stats.ts`). Works with no setup.
- **Data out** this month against the plan, with where the month ends at the last week's pace, and by day: to TVs and
  browsers, and to the database and other services. Supabase is outside Render, so what Boardly sends it is billed too.
- **Render's own numbers** (the data out it bills, and the latest deploys with their status) show once `RENDER_API_KEY`
  is set on the Render service: Render → Account settings → API keys → Create API key, then the service → Environment.
  Boardly only reads with it (`src/lib/render-api.ts`), at most every 5 minutes, and keeps each day's figure in
  `db_reads.render_web` / `render_other`. The page has these steps until it's done. Without the key data out is counted
  by Boardly (`countSent()` in `src/lib/db.ts`, `db_reads.web_bytes` / `ask_bytes`), a little under Render's, and the
  page lists the server's starts (new versions and restarts, `server_starts`) in place of deploys.
- Render's Hobby workspace includes 5 GB sent a month and Pro 25 GB; set `RENDER_DATA_OUT_GB` to the workspace's allowance.

**Supabase** is the database, asked of Postgres itself:

- Space used, connections, the average query time and the share read from memory; data out and space by day; what fills
  it, by franchise and store, and the biggest tables.
- The limits default to Supabase's free plan: 500 MB (`DB_LIMIT_MB`, 8192 on Pro) and 5 GB a month of data out
  (`DB_EGRESS_LIMIT_GB`, 250 on Pro). Data out is counted from what Boardly reads (`db_reads.bytes`).

From 80% of any of the three limits a yellow banner shows on Home, red once one is used up; no email is sent. Each TV
checks in every 30 s and reads the full menu only when it changed. A point-of-sale sync reads only what changed since
the last one (designs are kept in memory by menu version, and the account row is read without its catalog).

Code: `src/lib/analytics.ts`, `src/lib/usage.ts`, `src/app/admin/analytics/`, and `src/components/Chart.tsx` for the charts.

## AI assistant

Every store brings its own AI key, so each store's usage is billed to that store and never mixes with another's.
A key is **Claude** (Anthropic), **OpenAI** or **Gemini** (Google): paste it, Boardly checks it with the provider,
lists the models it can use (best first) and saves it encrypted (`APP_SECRET`). Only its last 4 characters are ever
shown again.

A franchise or store can save **one key per provider** (table `ai_keys`, with the model last picked for each). Pasting a
key picks its provider by itself (`sk-ant-` Claude, `AIza` Gemini, `sk-` OpenAI). *Saved keys* lists them with
**Use this** and **Remove**; removing the key in use hands over to the most recently used other one. The one in use is
what the TV editor, the Prices tab and the menu editor use by default. In the menu editor's assistant, a picker above
the chat lists every saved key's models (asked of each provider, `GET /api/ai/choices?menuId=`) so anyone editing the
menu can pick a service and model for their requests. The pick is remembered per menu in that browser and only ever
uses that menu's own store or franchise keys.

- **Store → AI** (franchise owners and platform admins) sets that store's key. Work for one store, meaning the editor on
  the store's own menus and the store's Prices tab, uses only that key. A store without one has no assistant; it
  never borrows another store's, the franchise's or the server's key. Create each store's key in the provider account
  (or project, e.g. one OpenAI project per store) you bill that store from, and the provider's bill for that key is
  the store's bill.
- **Settings → AI assistant** lists every store with its key and this month's
  requests and tokens; *Add key* / *Manage* sets a store's key in place. It also holds the **franchise key** for
  franchise-wide work (franchise menus, Franchise prices). Without one, franchise-wide work uses the server's default
  key if set. A store's ··· menu in the Stores tree opens the same dialog.
- **Store managers** use the assistant at their store but can't see or change its key; the store's AI tab says whether
  it's on and shows the store's usage.

**Speed limits.** Providers cap how many tokens a key may send per minute (Gemini's paid tier, for example, 200,000
input tokens a minute on some models). Every step of the assistant re-sends the board, so it's told to make all the
edits a request needs together in one step rather than one edit per step. When a provider still says "slow down", the
assistant waits as long as it asks (showing a countdown) and carries on, for up to about 3 minutes in all; if it
had already made part of the change by then, that part is kept as one change the owner can undo. A theme or colour
scheme for the whole board ("make it Ramadan themed", "make it blue") is a single `restyle_board` step: it takes a
ready look by id or the assistant's own colours and recolours every slide's background, backdrop, tables, price lists,
text and dividers at once. A provider's own passing fault (Gemini's "Internal error encountered", 500/502/503/504) is
asked again: twice quietly, then up to three more times with a "had a hiccup" countdown.
Category titles (table and price-list headings) are restyled in one `style_titles` step: font, capitals, hollow or
engraved letters, size, colour, badge and glow. When Gemini answers with nothing usable (no words and no edits, e.g.
`MALFORMED_FUNCTION_CALL` when it writes its tool calls as code), it is asked again, twice at most, with a note saying
what went wrong; the reason is logged as "Gemini gave an empty answer". If it still says nothing, the owner is told
nothing changed rather than seeing a bare "Done."

Every request is logged in `ai_usage` against the key that paid for it (store, provider, model, provider calls,
input and output tokens), and shown month by month on the store's AI tab, to check the provider's bill against.

The assistant works in two places:

- **Editor → AI tab.** Ask for anything ("use our green, bigger titles, add a seasonal slide"), attach a picture of a
  menu to have it rebuilt as an editable board, or have it design a custom board. Any other picture (a product, a
  cup, a logo, a style you like) is a reference: the assistant works from it, and puts the picture itself on the
  board when asked (it is then saved to the franchise's uploads). The latest picture stays with the conversation, so
  follow-ups can refer to it. It edits the menu with tools (add/update/delete elements, slides, prices:
  `src/lib/ai-tools.ts`) and streams its progress; the result lands as one change that **Undo** takes back, and
  nothing reaches the TVs until **Save**. The chat stays while you use the other editor tabs (a request keeps running
  meanwhile) and for the rest of the browser session; *New chat* clears it. A failed answer shows the reason and
  **Try again**.
- **Prices → Change many prices → Ask the assistant.** "Raise every latte 25¢ here", "+5% on iced drinks". The answer appears as
  highlighted, unsaved edits to review, then *Save prices*.

Keys stay on the server. `src/lib/ai.ts` holds the instructions and tools; `src/lib/ai-providers.ts` speaks each
provider's API (Claude through Anthropic's SDK with adaptive thinking, prompt caching and automatic fallback if a
request is declined; OpenAI Chat Completions; Gemini `generateContent`); `src/lib/ai-config.ts` decides which key a
franchise uses. The design tools and price answers are the same whichever provider runs them.

**Canva:** designs made in Canva can be exported (Share → Download → PNG or MP4, 1920×1080) and dropped in with
*Image / video*. Image slides can't be edited as text afterwards. Deep Canva integration (editing inside Canva and
syncing back) uses the Canva Connect API, which needs a Canva developer app and approval; it fits on top of the
existing asset upload.

## Example: Mokafé Coffee House

`assets/mokafe/` holds the brand images and the reference board (photo, screenshot, installed PDF). With the app
running, `npm run seed:mokafe` creates the franchise, a store, uploads the images, builds the TV 1 drinks menu
(`src/lib/mokafe.ts`) and prints the store code to type on the TV. It works against any deployment
(`BASE=... ADMIN_EMAIL=... ADMIN_PASSWORD=...`) and refuses to run twice.

Branding: the Mokafé board is its store sign. The whole background is the sign's forest green (`#1f5a33`, deepening
towards one corner) with white lettering, the drink photos sit on it without their black boxes, the logo has a
**shine** (a band of white takes 4 seconds to cross it, then waits 5, the same effect as the ThobeWear logo), and green
**sparkles** drift slowly behind everything. No glows: they looked blurry on TVs. To give Mokafé menus created before
this look, run `npm run mokafe:green` (safe to run again).

**Original menus.** `assets/mokafe/reference/Astoria-TV1-Drinks-original.pdf` and `Astoria-TV2-Food-original.pdf` are
the boards as Mokafé designed them. `npm run mokafe:originals` rebuilds both as editable menus in that look (black
board, engraved titles, Glacial Indifference type, the original photos from `assets/mokafe/original/`), named
"Screen 1 – Drinks" and "Screen 2 – Food". They are franchise menus, so every Mokafé store can use them, and every
price is in a price table, so prices stay editable per store. The script then puts them on a store's screens: the
screen named like "1"/"Drinks" and the one named like "2"/"Food", adding screens that are missing. Choose the store
with `STORE_NAME="..."` when the franchise has several; `UPDATE=1` rebuilds menus that already exist (edits to them
are replaced). Positions, sizes and line spacing were measured from the PDFs and checked by laying a screenshot of
each board over the PDF. Two slips in the PDFs are fixed: the Draft latte prices read "7." / "8." and the seasonal
prices sat half a line above their drinks. "PROTIEN" is spelled "Protein".

The same script adds **Screen 1 – Drinks (cup sketch)**, a suggested version of screen 1 that is put on no TV: the
whole drinks board, unchanged, with a neat line sketch of Mokafé's green cup, its emblem (the tree traced from a photo
of the cup) and rising steam standing faintly in the background (an image at 30% opacity; select it in the editor to
change that). The drawing is `assets/mokafe/sketch/cup-sketch.svg`, exported as `cup-sketch.webp`. Pick the menu for a
screen on the store page. An earlier "Suggested – Hot Coffee" menu from this script is renamed and rebuilt into it.

Tables have three settings for matching a printed menu: *Title letters* (solid, outline, or engraved: hollow
letters with fine diagonal lines), *Row height* and *Note size*. The fonts (Glacial Indifference, League Spartan,
both SIL Open Font License) are served from `public/fonts/`.

**Sync style** (editor toolbar, or the top of *Looks*) dresses the menu being edited like another menu of the
franchise, e.g. screen 2 like screen 1: background and sparkles, background artwork (a faded picture such as the cup
sketch, or one covering most of the board; it replaces the target's own, placed behind everything), the price tables' font, colours and title letters
(the style most of that menu's rows wear), text colours, divider lines, and shines (a logo's shine goes to the same
logo, or to the logo-shaped picture near the top). Layout, sizes, photos, custom boards and prices stay. It is one
change: Undo takes it back, Save keeps it.

**Looks** (editor → *Looks*) are one-click colour schemes for a whole menu, each shown on the board being edited:
the Mokafé looks tried while designing its board (sign green with and without sparkles, deep forest, near-black green
with sign badges or sage titles, navy with green badges, the original navy) and starting points for other brands
(black & gold, espresso & cream, chalkboard, berry). A look recolours the background, backdrop, price tables and
lists, text, divider lines and logo shine; layout, photos, custom boards and prices stay. Undo takes it back. Add
more in `src/lib/looks.ts`.

**Sparkles** are a moving backdrop any slide can have (click the slide background → *Moving backdrop*): a field of
twinkling dust drifting in slow waves across the whole screen, after the gold one on thobewear.com, in any two colours. It is drawn with WebGL
at 30 fps behind the slide's content; where WebGL isn't available the slide just shows its plain background. Keep the
strength low behind prices.

**Hide black background** (select a photo) lets the board show through the dark parts of a picture shot on black, so
it sits on a coloured board without a black box around it.

**Shine** is available on any image or text in the editor: select it and click *✦ Shine* in the floating toolbar, or
use the Shine section in the right panel to pick the colour, how long the band takes to cross (*Sweep lasts*) and the
wait before the next pass (*Wait between sweeps*). On images it lights up only the artwork's own pixels, so it works
best on a logo with a transparent background.

## Designing a menu from Clover or Square

- **Sections.** The editor's *Clover* (or *Square*) tab lists the register's categories. **+** makes one a section: choose
  its items and a design, *Match this menu* or one of the ready-made ones (`src/lib/section-looks.ts`: Clean, Cursive,
  Elegant, Handwritten, Chalk…; none puts anything behind the section), each previewed with the real items. It goes in a free place
  on the slide, or on a new slide when there is none (`src/lib/section.ts`). From then on it's an ordinary price table:
  drag it, pull a corner to make it bigger with its letters, change its fonts and colours by hand, or give it another design.
- **Links that last.** A price is linked to its register item when the menu is saved. Every line and size has an id
  (`src/lib/row-ids.ts`), so another name, title or place keeps the link (`src/lib/menu-save.ts`), and Save says so.
- **Sections that take new items.** With *New items join from …* on, an item added to that category at the register joins
  the section at the next sync, whatever the account's setting for new items is (`takes`, `src/lib/add-items.ts`).
- **From Canva.** A Canva export is a picture, so nothing in it can change by itself. The *Canva* tab offers: keep it as a
  locked background with live sections on top, have the AI rebuild it as an editable menu, bring an HTML design, or just
  show it. An HTML design needs no AI: a program keeps it as it is and turns each price into a live one.
- **The assistant** knows the register's categories (`<register>` in its context) and adds sections with the real items and
  links (`add_register_section`, `restyle_section`), so "add our specialty drinks in cursive" never types a price.
- The fonts are in `public/fonts` with their licences (all SIL Open Font License), so TVs draw them offline.

## What's tested

- `npm run e2e`: over 450 checks (start the server and the tests with the same `CLOVER_BASE_URL=http://localhost:4790` and `ANTHROPIC_API_URL=http://localhost:4791` to include the ones with a pretend Clover and a pretend Claude) — login, one-step franchise creation (owner, first stores, shared menu), franchise page access, store creation, code pairing, tenant isolation between franchises,
  store-manager limits, menu inheritance and per-screen override, optimistic-locking conflicts, uploads and HTTP Range,
  screen revocation, code rotation, search from anywhere, copying a store, drafts (clashes, prices that change meanwhile, publishing), the QR code on a new TV and where it leads, per-store prices reaching only that store's TVs, price permissions, custom boards, history visibility per role and undo (including later changes and redo), the TV Home screen's menu choices and choosing a menu from the TV (with undo), app version reporting, asking a TV to update from the website, the TV Editor (PIN, lockout, no-PIN mode, saving a shared menu as the store's copy, versions, History), Analytics access and AI prices, importing a store's menu (who may, the read's guards, the no-AI notice), and the public privacy page. Passes on both the dev server and the production build.
- Browser walkthrough (Playwright): admin flows, editor drag/resize/undo/save, TV pairing with a wrong then right code,
  persistence across reload.

## Known gaps / next steps

- **Android app not yet run on a real TV** (above), including the Home button, one-click update, 0.5's *Speak* and 0.6's
  quiet overnight updates.
- The privacy policy (`src/components/PrivacyText.tsx`) is a plain-language draft; have it reviewed before signing more franchises.
- Rate limits (login, code entry) are in-memory; use a shared store if you run more than one instance.
- Uploads are kept in the database in 4 MB pieces (`asset_parts`), which is fine for menus (Supabase's free plan holds 500 MB in all); move them to S3/R2 if franchises upload lots of video.
- No password reset / invite emails yet — owners get a temporary password you set.
- The AI assistant was tested against stand-ins for the Claude, OpenAI and Gemini APIs (same wire formats); try it
  with each real key before charging for it.
- Not yet built: day-part scheduling (breakfast → lunch), billing/plans, item availability ("sold out"), screen
  screenshots / remote reboot, billing, more fonts, Canva Connect.
