/**
 * Makes a newly minted CLI token (by its MAC) the only one its identity may use, or, with null
 * (sign-out), revokes every one of them.
 */
import * as db from "../../db";
import type { Store } from "../../store";

const REVOKED = "revoked";

export function replaceCliToken(store: Store, githubId: number, mac: string | null) {
  db.writeCliToken(store.sql, githubId, mac ?? REVOKED);
}
