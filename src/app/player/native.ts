"use client";
/**
 * The Boardly TV app's side of the player page (Android): its storage, and from app 0.4 its own details, settings and
 * one-click update. On a browser or an older app these are missing and the page does without them.
 */

/** Storage the Boardly TV app provides (Android). It outlives the server's address changing, which localStorage doesn't. */
export type NativeStore = {
  get(k: string): string | null; set(k: string, v: string): void; remove(k: string): void; setServer?(url: string): void;
  // app 0.4+
  appInfo?(): string;             // JSON: AppInfo
  changeServer?(): void;          // the app's "Boardly server" dialog
  powerCutSetting?(): void;       // Android's "Display over other apps" page for Boardly
  installUpdate?(url: string): void; // download the app from url and open Android's install screen; progress → window.boardlyUpdateStatus
  // app 0.5+
  listen?(): void;                // Android's speech recogniser; the words → window.boardlySpeech({text} | {error})
  canListen?(): boolean;          // whether this device has one (Google TV does; Fire TV may not)
  // app 0.6+
  installUpdateQuietly?(url: string): void; // the overnight update: nothing on screen, and no Install screen left waiting;
                                            // progress → window.boardlyQuietUpdate({state, message})
  // app 0.7+
  restartApp?(): void;            // start the app afresh (the dashboard's "Restart the TV"); 0.9+ ends and reopens the whole app
  captureScreen?(): void;         // a small JPEG of the screen → window.boardlySnapshot("data:image/jpeg;base64,…" | null)
  // app 0.8+
  diagnostics?(): string;         // JSON { events: [{id, t, k, m}], vitals: {...} }: the app's own log (power, Wi-Fi, standby, crashes)
  diagnosticsSent?(upTo: string): void; // the events up to this time (ms) reached Boardly: the app drops them
  // app 0.9+
  restartFor?(reason: string): boolean; // the TV restarts the whole app itself (it ran out of video decoders); false if
                                        // it already did in the last 10 minutes. restartApp() also restarts the whole app.
  // app 0.9.1+
  refresh?(): void;               // load the page again behind a picture of the menu, so the screen never goes black
  painted?(): void;               // the menu is drawn: the app takes that picture away
  /** the TV simulator's stand-in: its storage is the only storage (no localStorage shared with other tabs) */
  isolated?: boolean;
};
export const native = (): NativeStore | null => {
  try { return (window as unknown as { BoardlyNative?: NativeStore }).BoardlyNative ?? null; } catch { return null; }
};

/**
 * This Boardly says it has moved online (BOARDLY_CLOUD_URL on the old one). The TV app saves the new address;
 * the device token travels with it in the app's storage, so the TV stays paired. Returns true when leaving.
 */
export function followMove(moveTo: unknown): boolean {
  if (typeof moveTo !== "string") return false;
  let target: URL;
  try { target = new URL(moveTo); } catch { return false; }
  if (target.origin === window.location.origin || !/^https?:$/.test(target.protocol)) return false;
  const n = native();
  if (n?.setServer) n.setServer(target.href);
  else window.location.href = target.href;
  return true;
}

export const ls = {
  get: (k: string) => {
    const n = native();
    try {
      const v = n?.get(k);
      if (v != null || n?.isolated) return v ?? null;
    } catch {}
    let v: string | null = null;
    try { v = localStorage.getItem(k); } catch {}
    // a TV paired before the app kept the token: move it over
    if (v != null && n) { try { n.set(k, v); } catch {} }
    return v;
  },
  set: (k: string, v: string) => {
    try { native()?.set(k, v); } catch {}
    if (native()?.isolated) return;
    try { localStorage.setItem(k, v); } catch {}
  },
  del: (k: string) => {
    try { native()?.remove(k); } catch {}
    if (native()?.isolated) return;
    try { localStorage.removeItem(k); } catch {}
  },
};

/** What the TV app (0.4+) says about itself and the device. */
export interface AppInfo {
  versionCode: number; versionName: string; model: string; manufacturer: string; android: string; needsPowerCut: boolean;
  /** 0.6+: Android lets the app install its own updates without anyone pressing OK (Android 12+, installing allowed) */
  quietUpdates?: boolean;
}
export function appInfo(): AppInfo | null {
  try {
    const raw = native()?.appInfo?.();
    return raw ? (JSON.parse(raw) as AppInfo) : null;
  } catch { return null; }
}
/** Sent with each check-in, so the dashboard knows which TVs have an old app. */
export function appHeader(): Record<string, string> {
  const a = appInfo();
  return a ? { "x-boardly-app": `${a.versionCode} ${a.versionName}${a.quietUpdates ? " quiet" : ""}` } : {};
}
