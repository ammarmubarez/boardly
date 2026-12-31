-- Boardly schema (PostgreSQL 13+; also runs on PGlite for local dev)
--
-- Hierarchy:  organization (brand / franchise)  ->  location (store)  ->  screen (TV device)
-- Menus belong to an organization. A menu with location_id NULL is franchise-wide and can be
-- assigned to any location in that organization; otherwise it belongs to a single store.

create table if not exists organizations (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  slug        text not null unique,
  created_at  timestamptz not null default now()
);

create table if not exists locations (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  name             text not null,
  address          text not null default '',
  city             text not null default '',
  state            text not null default '',
  timezone         text not null default 'America/New_York',
  -- 8-digit code the store types into the TV app to add a screen to this location
  enroll_code      text not null unique,
  default_menu_id  uuid,
  created_at       timestamptz not null default now()
);
create index if not exists locations_org_idx on locations(org_id);
-- store contact details (added later; safe to re-run)
alter table locations add column if not exists zip text not null default '';
alter table locations add column if not exists phone text not null default '';

create table if not exists menus (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  location_id uuid references locations(id) on delete cascade,  -- NULL = franchise-wide
  name        text not null,
  design      jsonb not null,
  version     integer not null default 1,
  updated_at  timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create index if not exists menus_org_idx on menus(org_id);

do $$ begin
  alter table locations
    add constraint locations_default_menu_fk
    foreign key (default_menu_id) references menus(id) on delete set null;
exception when duplicate_object then null; end $$;

create table if not exists screens (
  id               uuid primary key default gen_random_uuid(),
  location_id      uuid not null references locations(id) on delete cascade,
  name             text not null default 'Screen',
  token_hash       text unique,                 -- sha256 of the device token; NULL = screen defined, no TV paired yet
  menu_id          uuid references menus(id) on delete set null,  -- overrides the location default
  device_info      jsonb not null default '{}'::jsonb,
  last_seen_at     timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists screens_location_idx on screens(location_id);
-- upgrades for databases created before screens could be defined ahead of pairing (safe to re-run)
alter table screens alter column token_hash drop not null;
alter table screens add column if not exists identify_until timestamptz;  -- "show your name on the TV" until then

create table if not exists users (
  id             uuid primary key default gen_random_uuid(),
  email          text not null unique,
  name           text not null default '',
  password_hash  text not null,
  role           text not null check (role in ('platform_admin','org_owner','location_manager')),
  org_id         uuid references organizations(id) on delete cascade,
  location_id    uuid references locations(id) on delete cascade,
  created_at     timestamptz not null default now()
);

-- upgrades: logins made by someone else must pick their own password first; when each login was last used
alter table users add column if not exists must_change_password boolean not null default false;
alter table users add column if not exists last_login_at timestamptz;
-- profile & settings: light / dark / system look, and the colour of the person's initials badge
alter table users add column if not exists theme text not null default 'system';
-- display settings from Profile & settings: {accent, density, width, text}
alter table users add column if not exists appearance jsonb not null default '{}'::jsonb;
alter table users add column if not exists avatar_color text not null default '';
-- a store manager the owners let manage the franchise's files (its Files tab; upload and delete any of them)
alter table users add column if not exists manage_files boolean not null default false;

create table if not exists sessions (
  token_hash  text primary key,
  user_id     uuid not null references users(id) on delete cascade,
  expires_at  timestamptz not null
);

create table if not exists assets (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  filename    text not null,
  mime        text not null,
  size        integer not null,
  created_at  timestamptz not null default now()
);

-- A store's own price for an item on a franchise-wide menu (e.g. Mokafé Dearborn charges 25¢ more for lattes).
-- `key` is "category|item|size" (see src/lib/prices.ts). TVs at that store show this price instead of the menu's.
create table if not exists price_overrides (
  location_id uuid not null references locations(id) on delete cascade,
  menu_id     uuid not null references menus(id) on delete cascade,
  key         text not null,
  price       text not null,
  updated_at  timestamptz not null default now(),
  primary key (location_id, menu_id, key)
);

-- A franchise's own AI service and key (the assistant in the editor and on the Prices page).
-- The key is encrypted with the server's APP_SECRET; only its last 4 characters are ever shown.
create table if not exists ai_settings (
  org_id      uuid primary key references organizations(id) on delete cascade,
  provider    text not null check (provider in ('anthropic','openai','gemini')),
  model       text not null,
  key_enc     text not null,
  key_hint    text not null,
  updated_at  timestamptz not null default now()
);

-- A store's own AI key. Work for one store (its own menus, its Prices tab) only ever uses that store's key, so each
-- store's usage is billed to its own provider account; the franchise key above is for franchise-wide work.
create table if not exists store_ai_settings (
  location_id uuid primary key references locations(id) on delete cascade,
  org_id      uuid not null references organizations(id) on delete cascade,
  provider    text not null check (provider in ('anthropic','openai','gemini')),
  model       text not null,
  key_enc     text not null,
  key_hint    text not null,
  updated_at  timestamptz not null default now()
);

-- Every AI key a franchise (location_id null) or a store has saved, one per provider, with the model last picked
-- for it. ai_settings / store_ai_settings above hold the one in use; switching provider copies a key from here.
create table if not exists ai_keys (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null references organizations(id) on delete cascade,
  location_id uuid references locations(id) on delete cascade,
  provider    text not null check (provider in ('anthropic','openai','gemini')),
  model       text not null,
  key_enc     text not null,
  key_hint    text not null,
  updated_at  timestamptz not null default now()
);
create unique index if not exists ai_keys_one on ai_keys (org_id, coalesce(location_id, '00000000-0000-0000-0000-000000000000'::uuid), provider);
insert into ai_keys (org_id, location_id, provider, model, key_enc, key_hint)
  select org_id, null, provider, model, key_enc, key_hint from ai_settings on conflict do nothing;
insert into ai_keys (org_id, location_id, provider, model, key_enc, key_hint)
  select org_id, location_id, provider, model, key_enc, key_hint from store_ai_settings on conflict do nothing;

-- One row per request to the assistant: whose key paid for it and how many tokens it used.
create table if not exists ai_usage (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references organizations(id) on delete cascade,
  location_id   uuid references locations(id) on delete set null,
  store_name    text not null default '',
  user_id       uuid references users(id) on delete set null,
  key_source    text not null,           -- store | franchise | server
  key_hint      text not null default '',
  provider      text not null,
  model         text not null,
  feature       text not null,           -- design | prices | import
  calls         int not null default 0,  -- requests sent to the provider
  input_tokens  bigint not null default 0,
  output_tokens bigint not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists ai_usage_org_idx on ai_usage(org_id, created_at);
create index if not exists ai_usage_store_idx on ai_usage(location_id, created_at);

-- "Connect from your laptop": a TV with no store code shows a short code; someone signed in to the
-- dashboard types it and picks the screen. The TV made its own device token; only its hash is kept here.
create table if not exists pairing_requests (
  code        text primary key,
  token_hash  text not null unique,
  device_info jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);

-- Uploaded files live in the database too, so a hosted Boardly is just this database plus the app
-- (no disk to keep). Older installs kept them in ./storage; those move in here the first time they're read.
create table if not exists asset_blobs (
  asset_id  uuid primary key references assets(id) on delete cascade,
  data      bytea not null
);

-- New uploads are kept in pieces of 4 MB (src/lib/storage.ts PART): sent a piece at a time, so a big video never has
-- to fit in the server's memory, and a TV asking for part of a video reads only the pieces it needs. Stored
-- uncompressed ("external"), so reading part of a piece doesn't unpack the whole of it. An upload still under way
-- has ready = false and isn't served or listed.
create table if not exists asset_parts (
  asset_id  uuid not null references assets(id) on delete cascade,
  n         integer not null,
  data      bytea not null,
  primary key (asset_id, n)
);
alter table asset_parts alter column data set storage external;
alter table assets add column if not exists ready boolean not null default true;
-- the store a file was uploaded for (from one of its menus); null: for the whole franchise (src/lib/files.ts)
alter table assets add column if not exists location_id uuid references locations(id) on delete set null;

-- Boardly Helper: a small program on a computer at a store that sets up TVs on that Wi-Fi for the online Boardly
-- (it runs adb there, which a website can't). Linked to a franchise with a short code shown in the dashboard; it then
-- keeps only the hash of its own token here. It asks for work every few seconds (helper_jobs).
create table if not exists helpers (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references organizations(id) on delete cascade,
  name            text not null default 'Computer',
  token_hash      text unique,
  link_code       text unique,
  link_expires_at timestamptz,
  info            jsonb not null default '{}'::jsonb,
  created_by      uuid references users(id) on delete set null,
  created_at      timestamptz not null default now(),
  last_seen_at    timestamptz
);
create index if not exists helpers_org_idx on helpers(org_id);

-- Work for a helper: find the TVs on its network, or install the TV app on one and pair it to a screen.
-- An install carries a fresh device token for the TV (handed over once, then removed); the screen gets its hash
-- just before the app opens, so the TV starts already connected.
create table if not exists helper_jobs (
  id          uuid primary key default gen_random_uuid(),
  helper_id   uuid not null references helpers(id) on delete cascade,
  location_id uuid references locations(id) on delete cascade,
  kind        text not null check (kind in ('scan', 'install')),
  payload     jsonb not null default '{}'::jsonb,
  token_hash  text,
  status      text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  steps       jsonb not null default '[]'::jsonb,
  result      jsonb,
  error       text,
  created_by  uuid references users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists helper_jobs_helper_idx on helper_jobs(helper_id, status, created_at);

-- History: every change someone makes to a franchise's menus, prices, stores, screens and logins, with the
-- state before and after so most changes can be undone. Names are copied in, so an entry still reads right after
-- the store, menu or person is gone.
create table if not exists activity (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references organizations(id) on delete cascade,
  location_id    uuid references locations(id) on delete set null,   -- the store it concerns; null = franchise-wide
  location_name  text not null default '',
  user_id        uuid references users(id) on delete set null,
  user_name      text not null default '',
  action         text not null,              -- menu.edit, prices.edit, store.edit, screen.add, ...
  target_id      uuid,                       -- the menu / store / screen / login it changed
  target_name    text not null default '',
  summary        text not null,              -- "changed prices on “Drinks”"
  details        jsonb not null default '[]',  -- [{ label, from, to }]
  before         jsonb,                      -- what undo puts back (null = can't be undone)
  after          jsonb,
  undo_of        uuid references activity(id) on delete set null,
  undone_at      timestamptz,
  undone_by_name text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists activity_org_idx on activity(org_id, created_at desc);
create index if not exists activity_loc_idx on activity(location_id, created_at desc);
create index if not exists activity_target_idx on activity(target_id, created_at desc);

-- Which version of the Boardly TV app each TV runs (sent with every check-in; '' = 0.3 or older, which can't say).
alter table screens add column if not exists app_version text not null default '';
alter table screens add column if not exists app_code integer not null default 0;
alter table screens add column if not exists update_requested_at timestamptz;  -- "Update the TV app" pressed on the website
alter table screens add column if not exists editor_until timestamptz;  -- the TV's Editor is unlocked (store PIN) until then
alter table locations add column if not exists tv_pin_hash text;          -- the store's PIN for the Editor on its TVs
alter table locations add column if not exists tv_editor_open boolean not null default false;  -- the Editor on its TVs needs no PIN

-- Automatic TV app updates: TVs whose app can install its own updates without anyone pressing OK (app 0.6+ on
-- Android 12+) get the newest app during the store's quiet hours, in the store's own time zone. The franchise sets
-- the hours (minutes after midnight; to < from wraps past midnight); a store can have its own.
alter table organizations add column if not exists tv_auto_update boolean not null default true;
alter table organizations add column if not exists tv_update_from smallint not null default 180;  -- 3:00 AM
alter table organizations add column if not exists tv_update_to smallint not null default 300;    -- 5:00 AM
alter table locations add column if not exists tv_update_from smallint;   -- null: the franchise's hours
alter table locations add column if not exists tv_update_to smallint;
-- Remote restart and "See the screen": the TV acts on these at its next check-in (within 10 seconds). The picture it
-- sends back (app 0.7+: a real capture of the screen; older apps: which slide of which menu it is showing) is kept,
-- one per screen, replaced each time.
alter table screens add column if not exists restart_requested_at timestamptz;
alter table screens add column if not exists snapshot_requested_at timestamptz;
create table if not exists screen_snapshots (
  screen_id   uuid primary key references screens(id) on delete cascade,
  taken_at    timestamptz not null default now(),
  image       bytea,             -- JPEG, null when the app can't capture the screen
  menu_id     uuid,
  etag        text not null default '',
  slide       int not null default 0,
  slides      int not null default 0,
  state       text not null default 'menu'  -- menu | home | no-menu
);

-- AI credits (ai-credits.ts): extra AI the platform admin adds on top of the $5 a screen a month, for a store or
-- for the franchise's pool: every month, and/or for one month only (ai_extra_month is the 1st of that month).
alter table locations add column if not exists ai_extra_monthly numeric(10,2) not null default 0;
alter table locations add column if not exists ai_extra_amount numeric(10,2) not null default 0;
alter table locations add column if not exists ai_extra_month date;
alter table organizations add column if not exists ai_extra_monthly numeric(10,2) not null default 0;
alter table organizations add column if not exists ai_extra_amount numeric(10,2) not null default 0;
alter table organizations add column if not exists ai_extra_month date;
alter table screens add column if not exists app_silent boolean not null default false;  -- its app says it can update without an OK
alter table screens add column if not exists auto_update_at timestamptz;   -- when it was last told to update itself
alter table screens add column if not exists auto_update_code integer;     -- to which app version
alter table screens add column if not exists auto_update_note text;        -- what went wrong last time, if anything ("needs-ok: …")

-- When a TV was off the network, seen when it checks in again after a gap. 'no_connection': the TV was on but couldn't
-- reach Boardly (store internet down, Boardly down) — it showed its saved menu meanwhile. 'off': it didn't check in at
-- all (switched off, unplugged, app closed). Shown on the Analytics page, never on the TV.
create table if not exists screen_outages (
  id          uuid primary key default gen_random_uuid(),
  screen_id   uuid not null references screens(id) on delete cascade,
  location_id uuid not null references locations(id) on delete cascade,
  kind        text not null check (kind in ('no_connection', 'off')),
  started_at  timestamptz not null,
  ended_at    timestamptz not null,
  created_at  timestamptz not null default now()
);
create index if not exists screen_outages_loc_idx on screen_outages(location_id, started_at desc);

-- What each AI model costs, per million tokens, typed in on the Analytics page from the provider's price list.
-- Used only to estimate what each store's assistant costs; the provider's own bill is the real number.
create table if not exists ai_prices (
  model         text primary key,
  input_per_m   numeric not null,
  output_per_m  numeric not null,
  updated_at    timestamptz not null default now()
);

-- How a TV is mounted: rotation 90 or 270 for a TV turned on its side (for portrait menus), and for a menu spread
-- over several TVs side by side, which part this one shows (0 = the leftmost; null = the whole menu).
alter table screens add column if not exists rotation smallint not null default 0;
alter table screens add column if not exists span_part smallint;

-- Offline alerts: when a TV stops checking in while its store is open, the franchise's owners and that store's
-- managers get an email (and the dashboard shows it) once it has been offline for offline_alert_minutes; another email
-- says when it's back. Opening hours: 7 entries, Sunday first, each null (closed) or [from, to] in minutes after
-- midnight, where to <= from runs past midnight and from = to is open all day. No hours set: 7 AM – 9 PM every day.
alter table locations add column if not exists open_hours jsonb;
alter table organizations add column if not exists offline_alerts boolean not null default true;
alter table organizations add column if not exists offline_alert_minutes smallint not null default 10;
-- The franchise's logo screen (src/lib/logo-screen.ts): a franchise-wide menu, the default of its stores.
alter table organizations add column if not exists logo_menu_id uuid references menus(id) on delete set null;
-- own_logo: TVs without a menu show that logo screen. Off, the default: they show Boardly's logo. Before there was a
-- choice every franchise with a logo screen showed it; adding the column (once) puts those stores on the default.
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema = current_schema() and table_name = 'organizations' and column_name = 'own_logo') then
    alter table organizations add column own_logo boolean not null default false;
    update locations l set default_menu_id = null from organizations o where o.id = l.org_id and l.default_menu_id = o.logo_menu_id;
  end if;
end $$;
alter table users add column if not exists alert_emails boolean not null default true;  -- a person can turn them off
alter table screens add column if not exists offline_alert_at timestamptz;              -- this outage was alerted
create table if not exists offline_alerts (
  id            uuid primary key default gen_random_uuid(),
  screen_id     uuid not null references screens(id) on delete cascade,
  location_id   uuid not null references locations(id) on delete cascade,
  offline_since timestamptz not null,   -- the TV's last check-in
  alerted_at    timestamptz not null default now(),
  back_at       timestamptz,
  emailed       integer not null default 0  -- how many people the alert was emailed to
);
create index if not exists offline_alerts_loc_idx on offline_alerts(location_id, alerted_at desc);
-- Every email Boardly tried to send (RESEND_API_KEY), for checking that alerts went out
create table if not exists email_log (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  to_addr    text not null,
  subject    text not null,
  status     text not null check (status in ('sent', 'failed', 'skipped')),
  error      text
);
create index if not exists email_log_at_idx on email_log(created_at desc);

-- A diagnostic log for each TV (src/lib/diagnostics.ts): what the TV app (0.8+) and the player page noticed
-- (power, Wi-Fi, standby, crashes, restarts; kept on the TV while it's offline and sent when it's back) and what the
-- server saw (missed check-ins, alerts, requests from the dashboard). `eid` is the TV's own id for an event, so one
-- sent twice is kept once. Kept 30 days.
create table if not exists tv_events (
  id         uuid primary key default gen_random_uuid(),
  screen_id  uuid not null references screens(id) on delete cascade,
  at         timestamptz not null,
  kind       text not null,
  message    text not null default '',
  source     text not null check (source in ('app', 'player', 'server')),
  eid        text,
  created_at timestamptz not null default now()
);
create unique index if not exists tv_events_eid on tv_events(screen_id, eid);
create index if not exists tv_events_screen_at on tv_events(screen_id, at desc);
-- the TV's latest health readings (Wi-Fi signal, memory, uptime, …), from its last diagnostics report
alter table screens add column if not exists vitals jsonb;
alter table screens add column if not exists vitals_at timestamptz;
-- the physical box: its serial number (on its label) and its network MAC address, read by Boardly Helper over adb or
-- typed in; cleared when another TV takes the screen's place
alter table screens add column if not exists serial text;
alter table screens add column if not exists mac text;
alter table screens add column if not exists hw_source text;   -- 'helper' or 'typed'

-- Point of sale: a franchise's Square account(s). Prices on the boards follow Square's (src/lib/pos.ts).
-- Tokens are encrypted with APP_SECRET. `catalog` and `pos_locations` are Square's items and locations as of the
-- last sync, for the dashboard to show without asking Square on every page view.
create table if not exists pos_connections (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references organizations(id) on delete cascade,
  provider         text not null default 'square' check (provider in ('square')),
  environment      text not null default 'production' check (environment in ('production', 'sandbox')),
  merchant_id      text not null,
  merchant_name    text not null default '',
  access_enc       text not null,
  refresh_enc      text,
  expires_at       timestamptz,
  catalog          jsonb not null default '[]',
  pos_locations    jsonb not null default '[]',
  last_sync_at     timestamptz,
  last_sync_error  text,
  created_at       timestamptz not null default now(),
  unique (org_id, merchant_id)
);
-- the Square location whose prices a store shows
alter table locations add column if not exists pos_connection_id uuid references pos_connections(id) on delete set null;
alter table locations add column if not exists pos_location_id text;
-- a card surcharge (percent) that the point of sale's prices include; Boardly takes it off so the boards show cash prices
alter table pos_connections add column if not exists card_fee numeric(5,2) not null default 0;
-- how often Boardly checks the point of sale for new prices, in minutes (null: Clover 2, Square 10, as Square also tells Boardly at once)
alter table pos_connections add column if not exists sync_minutes int;
-- a price on the boards ("category|item|size", see src/lib/prices.ts) and the Square item variation it follows.
-- No row: matched by name. A row with no variation: never synced.
create table if not exists pos_links (
  connection_id uuid not null references pos_connections(id) on delete cascade,
  key           text not null,
  variation_id  text,
  primary key (connection_id, key)
);
-- each sync that changed prices (or failed), for the dashboard
create table if not exists pos_syncs (
  id            uuid primary key default gen_random_uuid(),
  connection_id uuid not null references pos_connections(id) on delete cascade,
  created_at    timestamptz not null default now(),
  by_user       uuid references users(id) on delete set null,
  changed       int not null default 0,
  details       jsonb not null default '[]',
  error         text
);
create index if not exists pos_syncs_conn_idx on pos_syncs(connection_id, created_at desc);
-- What Boardly does by itself when the point of sale changes: a new item is listed for someone to add ('ask') or put on
-- the menu its kind is on ('add'); one that was removed or sold out comes off the TVs ('hide') or waits ('ask').
alter table pos_connections add column if not exists when_new text not null default 'ask';
alter table pos_connections add column if not exists when_gone text not null default 'hide';
-- what waits for someone: { fresh, suggested, look: { store id: n } }, counted by the sync so pages needn't read the catalog
alter table pos_connections add column if not exists todo jsonb not null default '{}';
-- auto: Boardly matched it by name (kept, so a new name at the register doesn't lose it); seen_on: it has been on sale since it was linked
alter table pos_links add column if not exists auto boolean not null default false;
alter table pos_links add column if not exists seen_on boolean not null default false;
-- every item an account has had, to tell what is new and what is gone. fresh: it came after the first look at the account.
create table if not exists pos_items (
  connection_id uuid not null references pos_connections(id) on delete cascade,
  id            text not null,
  name          text not null default '',
  category      text not null default '',
  first_seen_at timestamptz not null default now(),
  fresh         boolean not null default false,
  left_off      boolean not null default false,  -- someone said it doesn't belong on the menus
  renamed_from  text,
  gone_at       timestamptz,
  primary key (connection_id, id)
);
-- a price on a store's boards whose item isn't on sale at its register: 'gone' (removed) or 'out' (sold out).
-- hidden: its TVs leave it out; decided: by the setting or a person, so nobody needs to look at it.
create table if not exists pos_off (
  location_id   uuid not null references locations(id) on delete cascade,
  key           text not null,
  connection_id uuid not null references pos_connections(id) on delete cascade,
  reason        text not null,
  since         timestamptz not null default now(),
  hidden        boolean not null default false,
  decided       boolean not null default false,
  primary key (location_id, key)
);
create index if not exists pos_off_conn_idx on pos_off(connection_id);
-- Clover too (one Clover merchant is one store); for Clover, environment is its region (na, eu, la) or sandbox
alter table pos_connections drop constraint if exists pos_connections_provider_check;
alter table pos_connections add constraint pos_connections_provider_check check (provider in ('square', 'clover'));
alter table pos_connections drop constraint if exists pos_connections_environment_check;
alter table pos_connections add constraint pos_connections_environment_check check (environment in ('production', 'sandbox', 'na', 'eu', 'la'));

-- data out: about how many bytes Boardly read from the database each day (UTC), for the Analytics page's meter
create table if not exists db_reads (
  day date primary key,
  bytes bigint not null default 0
);
-- and about how many bytes Boardly sent out each day (pages, check-ins, pictures and videos): what Render counts as
-- outbound bandwidth, for the dashboard's usage meter
alter table db_reads add column if not exists web_bytes bigint not null default 0;
-- what Boardly sends to the database (its questions, and uploads being stored): the database is outside Render, so
-- Render counts it as outbound bandwidth too; Render's own count for the day (null without RENDER_API_KEY), to
-- visitors and TVs and to other services; and the database's size at the end of the day
alter table db_reads add column if not exists ask_bytes bigint not null default 0;
alter table db_reads add column if not exists render_web bigint;
alter table db_reads add column if not exists render_other bigint;
alter table db_reads add column if not exists db_size bigint;
-- how the server is doing, one row an hour (src/lib/server-stats.ts), for Analytics → Render; kept 40 days
create table if not exists server_hours (
  hour       timestamptz primary key,
  secs       real not null default 0,      -- how long it was measured this hour
  cpu_secs   real not null default 0,      -- processor time used
  mem_max    bigint not null default 0,    -- the most memory it held, in bytes
  requests   integer not null default 0,
  wait_ms    double precision not null default 0,  -- total time until each answer started
  errors     integer not null default 0    -- answers that were a server error (5xx)
);
-- every time the server started: a new version, or a restart
create table if not exists server_starts (
  id         uuid primary key default gen_random_uuid(),
  at         timestamptz not null default now(),
  version    text not null default ''      -- the commit it runs
);

-- Unfinished work on a menu, saved without going live: at most one draft per menu (src/lib/drafts.ts).
create table if not exists menu_drafts (
  menu_id       uuid primary key references menus(id) on delete cascade,
  name          text not null,
  design        jsonb not null,
  base          jsonb not null,            -- the live design it was made from, to tell what changed live since
  base_version  integer not null,
  rev           integer not null default 1,
  user_id       uuid references users(id) on delete set null,
  by_name       text not null default '',
  saved_at      timestamptz not null default now()
);

-- Hot-query & foreign-key indexes (safe to re-run)
create index if not exists menus_location_idx on menus(location_id);
create index if not exists screens_menu_idx on screens(menu_id);
create index if not exists screens_offline_alert_idx on screens(offline_alert_at) where offline_alert_at is not null;
create index if not exists locations_default_menu_idx on locations(default_menu_id);
create index if not exists locations_pos_conn_idx on locations(pos_connection_id);
create index if not exists price_overrides_menu_idx on price_overrides(menu_id);
create index if not exists sessions_user_idx on sessions(user_id);
create index if not exists sessions_expires_idx on sessions(expires_at);
create index if not exists assets_org_ready_idx on assets(org_id, ready, created_at desc);
create index if not exists users_org_idx on users(org_id);
create index if not exists users_location_idx on users(location_id);
create index if not exists offline_alerts_open_idx on offline_alerts(screen_id) where back_at is null;
create index if not exists pos_connections_org_idx on pos_connections(org_id);
create index if not exists pos_connections_merchant_idx on pos_connections(merchant_id);
create index if not exists tv_events_at_idx on tv_events(at);

-- Per-screen display calibration (#6): overscan safe-margin (0..8%), brightness (0.5..1.5), contrast (0.5..1.5)
alter table screens add column if not exists calibration jsonb not null default '{}'::jsonb;

-- Franchise Brand Kit (#10): { colors: string[], fonts: string[], logoAssetId?: string|null, priceStyle?: string }
alter table organizations add column if not exists brand_kit jsonb not null default '{}'::jsonb;

-- Reusable section / component library per franchise (#13)
create table if not exists section_library (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references organizations(id) on delete cascade,
  name       text not null,
  kind       text not null,
  element    jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists section_library_org_idx on section_library(org_id, created_at desc);

-- Clover / POS automatic Best Seller tags (1 top seller per category per store)
create table if not exists pos_best_sellers (
  location_id   uuid not null references locations(id) on delete cascade,
  category      text not null,
  item_key      text not null,
  item_name     text not null,
  sold_count    integer not null default 0,
  manual        boolean not null default false,
  updated_at    timestamptz not null default now(),
  primary key (location_id, category)
);
create index if not exists pos_best_sellers_loc_idx on pos_best_sellers(location_id);

-- Phone-first TV onboarding: pre-paired single-use Setup Passes (/go/<code>)
create table if not exists setup_passes (
  code          text primary key,
  org_id        uuid not null references organizations(id) on delete cascade,
  location_id   uuid not null references locations(id) on delete cascade,
  screen_id     uuid references screens(id) on delete cascade,
  screen_name   text,
  menu_id       uuid references menus(id) on delete set null,
  created_by    uuid references users(id) on delete set null,
  expires_at    timestamptz not null,
  created_at    timestamptz not null default now()
);
create index if not exists setup_passes_expires_idx on setup_passes(expires_at);

-- Hosted databases such as Supabase publish every table in the public schema through a web API for their
-- browser roles (anon, authenticated). Boardly never uses that API: row level security with no policies shuts it,
-- and those roles lose their grants. Boardly itself connects as the tables' owner, which RLS doesn't apply to.
do $$
declare t text;
begin
  foreach t in array array['organizations','locations','menus','screens','users','sessions','assets','price_overrides',
                           'ai_settings','store_ai_settings','ai_usage','pairing_requests','asset_blobs','asset_parts',
                           'helpers','helper_jobs','activity','screen_outages','ai_prices','ai_keys','screen_snapshots','offline_alerts','email_log',
                           'pos_connections','pos_links','pos_syncs','pos_items','pos_off','tv_events','db_reads','server_hours','server_starts','menu_drafts',
                           'section_library','pos_best_sellers','setup_passes'] loop
    execute format('alter table %I enable row level security', t);
  end loop;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on all tables in schema public from anon';
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    execute 'revoke all on all tables in schema public from authenticated';
  end if;
end $$;
