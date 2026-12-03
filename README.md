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
| **Franchise owner** | all stores in *their* franchise | add stores, make franchise-wide menus, assign menus, create store-manager logins |
| **Store manager** | their one store | edit their store's menus, manage their screens |

A menu is either **franchise-wide** (owner designs once, any store can show it) or **store-only**.
Menus are managed on each store's page and on the franchise page (there is no separate Menus page).
A store has a *default menu*; any single screen can override it.

## How a store gets connected

1. You create the franchise (and owner login) with **Home → Create franchise**. Then click **Add store** (on Home, Stores or the franchise page). One dialog takes the store's name, address, phone and time zone, and which menu its TVs show: a franchise-wide menu, a copy of another location's menu, a new menu from a template, or "later". **Save & add another** keeps the dialog open for brands with many locations. A new store page shows a setup checklist until it has details, a menu, a screen and a connected TV.
2. Each store has an **8-digit code** (Store page → *Store code*). Give it to the store.
3. Optionally define the store's **screens** ahead of time (Store page → *Add a screen*, e.g. "TV 1 – Drinks", "TV 2 – Food"), each with its own menu.
4. On each TV, they open the Boardly app and type the code with the remote. If the store has unpaired screens, the TV asks **"Which screen is this?"** and the person picks one (or *Add as a new screen*). With no screens defined, the TV just appears as "Screen N".
5. Assign a menu per screen (screens without one show the store default). Edits go live on the TVs within ~30 seconds.

Each screen row has **Identify** (flashes the screen's name on that TV for ~45 s, so you can tell which is which), **Disconnect TV** (keeps the screen and its menu, so a replacement TV can claim it with the same code) and **Delete**. Deleting a screen disconnects its TV, which falls back to the code-entry screen.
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

Set `DATABASE_URL` to use a hosted Postgres instead (see Deploy). New columns are added automatically at startup, so restart the server after pulling. Open `/player` in another browser tab to act as a TV.

```bash
npm run typecheck
npm run e2e        # 59 API checks against the running server (BASE=http://localhost:3000)
```

## Deploy

Any Node host (Fly, Render, Railway, a VPS) plus a Postgres database.

| Env var | Purpose |
|---|---|
| `DATABASE_URL` | Postgres connection string. The schema in `db/schema.sql` is applied automatically at startup. |
| `BOOTSTRAP_ADMIN_EMAIL`, `BOOTSTRAP_ADMIN_PASSWORD` | Creates the first platform admin when the users table is empty. Remove afterwards. |
| `STORAGE_DIR` | Where uploaded images/videos are kept (default `./storage`). |

`npm run build && npm start`. Serve it over **HTTPS** (session cookies are `Secure` in production, and Android blocks
cleartext traffic).

## The Android TV app (`android/`)

A small Kotlin kiosk that loads `/player` in a full-screen WebView, keeps the screen awake, retries when the network
drops, reloads every 6 h, and relaunches after a power cut. Open `android/` in Android Studio (it creates the Gradle
wrapper), or:

```bash
cd android && gradle assembleRelease -PPLAYER_URL=https://menus.yourcompany.com/player
```

- **Fire TV:** sideload the APK (adb, or the *Downloader* app), later publish to the Amazon Appstore.
- **onn / Google TV:** sideload, or publish to Google Play.
- Needs Android 9+/Fire OS 7+ (Fire TV Stick 4K, 4K Max, Lite; onn 4K / 4K Pro). Older sticks have a WebView too old
  for the player.
- Auto-start after boot needs *Display over other apps* granted on Android 10+ devices (onn); Fire OS 7 doesn't.

> **Status:** the web app and API are tested (see below). The Android project was written but **not compiled or run on
> a device** — the build environment could not reach the Android SDK. Expect to do a first build in Android Studio and
> fix any small issues, then test on a real Fire Stick and an onn box.

## Menu design

Each menu is JSON (`src/lib/design.ts`): a list of 1920×1080 slides, each with text, shapes, images, videos and
**price lists**. The editor, preview and TV all render the same JSON.

**Price tables** (`+ Price table`) handle size columns such as *12 oz / 16 oz* and column groups such as *HOT / ICED*,
with optional small text under an item. Row heights are fixed and derived from the font sizes, so the editor, preview
and TV always agree; names that are too wide for their column are squeezed to fit instead of running into the prices.

**Canva:** designs made in Canva can be exported (Share → Download → PNG or MP4, 1920×1080) and dropped in with
*Image / video*. Image slides can't be edited as text afterwards. Deep Canva integration (editing inside Canva and
syncing back) uses the Canva Connect API, which needs a Canva developer app and approval; it fits on top of the
existing asset upload.

## Example: Mokafé Coffee House

`assets/mokafe/` holds the brand images and the reference board (photo, screenshot, installed PDF). With the app
running, `npm run seed:mokafe` creates the franchise, a store, uploads the images, builds the TV 1 drinks menu
(`src/lib/mokafe.ts`) and prints the store code to type on the TV. It works against any deployment
(`BASE=... ADMIN_EMAIL=... ADMIN_PASSWORD=...`) and refuses to run twice.

Branding: Mokafé's signature green is the logo's `#38570a`. Category titles use a brighter tint of it (`#8dbf45`) with
a deep-green glow so they read on the dark board, and the logo has a **shine**: a green band sweeps across it every
6 seconds, the same effect as the ThobeWear logo. To apply this to Mokafé menus created before, run
`npm run mokafe:green` (safe to run again).

**Shine** is available on any image or text in the editor: select it and click *✦ Shine* in the floating toolbar, or
use the Shine section in the right panel to pick the colour and how often it sweeps. On images it lights up only the
artwork's own pixels, so it works best on a logo with a transparent background.

## What's tested

- `npm run e2e`: 39 checks — login, franchise/store creation, code pairing, tenant isolation between franchises,
  store-manager limits, menu inheritance and per-screen override, optimistic-locking conflicts, uploads and HTTP Range,
  screen revocation, code rotation. Passes on both the dev server and the production build.
- Browser walkthrough (Playwright): admin flows, editor drag/resize/undo/save, TV pairing with a wrong then right code,
  persistence across reload.

## Known gaps / next steps

- **Android app not built or device-tested** (above).
- Rate limits (login, code entry) are in-memory; use a shared store if you run more than one instance.
- Uploads are on local disk; swap `src/lib/storage.ts` for S3/R2 before running multiple instances.
- No password reset / invite emails yet — owners get a temporary password you set.
- Not yet built: day-part scheduling (breakfast → lunch), per-store price overrides on a franchise menu, screen
  screenshots / remote reboot, billing, audit log, more fonts, Canva Connect.
