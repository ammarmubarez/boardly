import fs from "node:fs";
import path from "node:path";

/**
 * Local-disk asset storage. For production on multiple instances, swap these three functions
 * for S3 / R2 / GCS; nothing else in the app touches the filesystem.
 */
const DIR = process.env.STORAGE_DIR || path.join(process.cwd(), "storage");

export function assetPath(id: string) {
  if (!/^[0-9a-f-]{36}$/.test(id)) throw new Error("bad asset id");
  return path.join(DIR, id);
}
export async function saveAsset(id: string, data: Buffer) {
  await fs.promises.mkdir(DIR, { recursive: true });
  await fs.promises.writeFile(assetPath(id), data);
}
export async function deleteAsset(id: string) {
  await fs.promises.rm(assetPath(id), { force: true });
}
