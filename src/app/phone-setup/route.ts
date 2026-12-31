import fs from "node:fs/promises";
import path from "node:path";

/**
 * The Boardly Phone Setup Android app (com.boardly.setup): lets an Android phone on the store's Wi-Fi
 * discover Android TV / Fire TV boxes and install the Boardly TV app over wireless ADB — no computer
 * and no Downloader app needed. Public on purpose; the APK holds no secrets.
 */
export const dynamic = "force-dynamic";

const APK = () => path.join(process.cwd(), "android", "dist", "boardly-phone-setup.apk");

export async function GET() {
  let file: Buffer;
  try {
    file = await fs.readFile(APK());
  } catch {
    return new Response(
      "The Boardly Phone Setup APK hasn't been built on this server yet. Build it with: cd android && ./gradlew :phone-setup:assembleRelease and copy the APK to android/dist/boardly-phone-setup.apk.",
      { status: 404, headers: { "content-type": "text/plain; charset=utf-8" } },
    );
  }
  return new Response(new Uint8Array(file), {
    headers: {
      "content-type": "application/vnd.android.package-archive",
      "content-disposition": 'attachment; filename="boardly-phone-setup.apk"',
      "content-length": String(file.length),
      "cache-control": "no-cache",
    },
  });
}
