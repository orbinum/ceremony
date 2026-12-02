/**
 * The receipt of the caller's latest session that recorded contributions, or null when none did:
 * what the page offers to download again after a reload. The session is found in the transcript the
 * object already serves, read here in the Worker: a new object method would fail until the running
 * object restarts onto this release. Reading the whole transcript (about 2 MB on testnet) is fine
 * for a click; a dedicated object method can replace it once every running object has `restart`.
 */
import type { Receipt } from "@orbinum-ceremony/core";
import { ceremony } from "../../durable";

export async function ownReceipt(env: Env, githubId: number): Promise<Receipt | null> {
  const stub = ceremony(env);
  const transcript = await stub.transcript();
  let seq: number | null = null;
  for (const r of transcript?.records ?? []) {
    if (
      r.type === "contribution" &&
      r.identity?.github_id === githubId &&
      (seq === null || r.seq > seq)
    ) {
      seq = r.seq;
    }
  }
  return seq === null ? null : stub.receipt(seq);
}
