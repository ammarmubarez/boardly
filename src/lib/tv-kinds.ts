/** What each entry in a TV's diagnostic log is called and how it's coloured (shared by the server and the dashboard). */
export type Tone = "bad" | "warn" | "ok" | "info";
export interface KindInfo { label: string; tone: Tone }

export const KINDS: Record<string, KindInfo> = {
  // the TV app (Android)
  app_start: { label: "Boardly app started", tone: "info" },
  prev_exit: { label: "How the app last closed", tone: "warn" },
  box_boot: { label: "Box started up", tone: "warn" },
  box_shutdown: { label: "Box shut down", tone: "warn" },
  network_lost: { label: "Network lost", tone: "bad" },
  network_back: { label: "Network back", tone: "ok" },
  wifi_weak: { label: "Weak Wi-Fi", tone: "warn" },
  screen_off: { label: "Box went to standby", tone: "bad" },
  screen_on: { label: "Box woke up", tone: "ok" },
  app_background: { label: "Boardly left the screen", tone: "bad" },
  app_foreground: { label: "Boardly back on screen", tone: "ok" },
  renderer_gone: { label: "Menu page crashed", tone: "bad" },
  page_error: { label: "Couldn't load the menu page", tone: "bad" },
  low_memory: { label: "Low memory", tone: "warn" },
  updated: { label: "App updated", tone: "info" },
  app_restart: { label: "App restarting", tone: "warn" },
  // the player page
  page_start: { label: "Menu page started", tone: "info" },
  checkin_failed: { label: "Can't reach Boardly", tone: "bad" },
  checkin_back: { label: "Reaching Boardly again", tone: "ok" },
  browser_offline: { label: "No internet", tone: "bad" },
  browser_online: { label: "Internet back", tone: "ok" },
  page_hidden: { label: "Menu hidden", tone: "warn" },
  page_visible: { label: "Menu shown again", tone: "ok" },
  js_error: { label: "Page error", tone: "warn" },
  video_playing: { label: "Video playing", tone: "ok" },
  video_error: { label: "A video won't play", tone: "bad" },
  video_no_picture: { label: "A video shows no picture", tone: "bad" },
  video_probe: { label: "Video check", tone: "info" },
  app_restart_skipped: { label: "Didn't restart again", tone: "warn" },
  // the server
  offline: { label: "No check-ins", tone: "bad" },
  alert: { label: "Offline alert sent", tone: "info" },
  requested: { label: "Asked from the dashboard", tone: "info" },
  app_version: { label: "App version changed", tone: "info" },
  connected: { label: "TV connected", tone: "ok" },
};
export const kindInfo = (k: string): KindInfo => KINDS[k] ?? { label: k.replace(/_/g, " "), tone: "info" };

