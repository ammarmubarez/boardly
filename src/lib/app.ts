/** Boardly opened from an iPad's or iPhone's Home Screen: full screen, with no address bar, tabs or downloads list. */
export const isInstalled = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as { standalone?: boolean }).standalone === true;

/** iPads call themselves Macs; a Mac has no touch screen. */
export const isAppleTouch = () =>
  /iPad|iPhone|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1);

/** Saves a file made in the page. On an iPad or iPhone it opens the share sheet (Save to Files, Mail…). */
export async function saveFile(name: string, blob: Blob) {
  const file = new File([blob], name, { type: blob.type });
  if (isAppleTouch() && navigator.canShare?.({ files: [file] })) {
    try { return await navigator.share({ files: [file] }); }
    catch (e) { if ((e as Error).name === "AbortError") return; /* couldn't share: download it instead */ }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
