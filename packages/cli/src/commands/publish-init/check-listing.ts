/**
 * Whether a ceremony can be listed in `announcements.json`: already listed with the same site and
 * hash (nothing to write), not listed yet, or listed with another one, which is refused: an
 * announcement is never replaced under the same id once Orbinum published its hash.
 */
import type { AnnouncementEntry, Announcements } from "./types";

export function checkListing(
  list: Announcements,
  id: string,
  entry: AnnouncementEntry,
): "listed" | "new" {
  const listed = Object.hasOwn(list, id) ? list[id] : undefined;
  if (!listed) return "new";
  if (listed.announcement_sha256 !== entry.announcement_sha256 || listed.site !== entry.site) {
    throw new Error(
      `announcements.json already lists ${id} with SHA-256 ${listed.announcement_sha256} at ${listed.site}: a published announcement is never replaced`,
    );
  }
  return "listed";
}
