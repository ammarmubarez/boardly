import fs from "node:fs/promises";
import path from "node:path";

/**
 * The Boardly TV app, for installing on a TV without a computer: in the free "Downloader" app on the TV,
 * type this site's address followed by /tv. The app it installs opens the online Boardly and shows a pairing code.
 * Public on purpose (a TV can't sign in); the APK holds no secrets.
 */
export const dynamic = "force-dynamic";

const APK = () => path.join(process.cwd(), "android", "dist", "boardly-player.apk");

export async function GET() {
  let file: Buffer;
  try {
    file = await fs.readFile(APK());
  } catch {
    return new Response("The TV app isn't on this server.", { status: 404 });
  }
  return new Response(new Uint8Array(file), {
    headers: {
      "content-type": "application/vnd.android.package-archive",
      "content-disposition": 'attachment; filename="boardly.apk"',
      "content-length": String(file.length),
      "cache-control": "no-cache",
    },
  });
}
