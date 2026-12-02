/**
 * Whether a CLI token (by its MAC) is the one its identity may use now: the latest minted, unless
 * the identity signed out since. An identity that minted none since tokens were tracked keeps its
 * older tokens until they expire.
 */
import * as db from "../../db";
import type { Store } from "../../store";

export function cliTokenCurrent(store: Store, githubId: number, mac: string): boolean {
  const current = db.readCliToken(store.sql, githubId);
  return current === null || current === mac;
}
