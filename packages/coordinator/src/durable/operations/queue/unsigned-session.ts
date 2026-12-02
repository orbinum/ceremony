/**
 * The caller's latest session that recorded contributions but no attestation, while it can still
 * take one: before the announced beacon time, not in a finalized ceremony, and not the slot the
 * caller still holds (that turn signs as it ends). A session run by the CLI ends without signing,
 * so the page signs it afterwards; null when there is nothing left to sign.
 */
import * as db from "../../db";
import { records, type Store } from "../../store";

export function unsignedSession(store: Store, githubId: number): number | null {
  const state = db.readQueue(store.sql);
  const setup = db.readSetup(store.sql);
  if (!state || !setup || state.phase === "FINALIZED") return null;
  if (Date.now() >= Date.parse(setup.announcement.schedule.beacon)) return null;
  const all = records(store);
  const signed = new Set(all.filter((r) => r.type === "attestation").map((r) => r.seq));
  let latest: number | null = null;
  for (const r of all) {
    if (r.type !== "contribution" || r.identity?.github_id !== githubId) continue;
    if (signed.has(r.seq) || r.seq === state.slot?.seq) continue;
    if (latest === null || r.seq > latest) latest = r.seq;
  }
  return latest;
}
