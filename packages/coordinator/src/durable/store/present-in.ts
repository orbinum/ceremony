/**
 * Who in line is still there: a contributor whose page (or CLI) checked in within
 * `ABSENT_AFTER_MS`. Check-ins live only in this object's memory, so for that long after it starts
 * (a deploy, a restart) everyone counts as there, and nobody is dropped for what it did not see.
 */
import { ABSENT_AFTER_MS } from "@orbinum-ceremony/core";
import type { Store } from "./types";

export const presentIn =
  (store: Store) =>
  (githubId: number): boolean => {
    const now = Date.now();
    return (
      now - store.since < ABSENT_AFTER_MS || (store.seen.get(githubId) ?? 0) > now - ABSENT_AFTER_MS
    );
  };
