/**
 * Reads `announcements.json`: a missing file is an empty list, anything but an object of
 * `{ site, announcement_sha256 }` entries is refused, so a damaged list is never overwritten.
 */
import { readFile } from "node:fs/promises";
import type { Announcements } from "./types";

const SHA256 = /^[0-9a-f]{64}$/;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export async function readAnnouncements(file: string): Promise<Announcements> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw e;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`${file}: not JSON`);
  }
  if (!isObject(parsed)) throw new Error(`${file}: not a JSON object`);
  for (const [id, entry] of Object.entries(parsed)) {
    if (
      !isObject(entry) ||
      typeof entry.site !== "string" ||
      typeof entry.announcement_sha256 !== "string" ||
      !SHA256.test(entry.announcement_sha256)
    ) {
      throw new Error(`${file}: ${id} is not { site, announcement_sha256 }`);
    }
  }
  return parsed as Announcements;
}
