/**
 * One contributor's look at the queue (`GET /api/queue/me`): it checks them in, so the line knows
 * they are still there, and reads the state without changing it (null before `configure`).
 */
import type { QueueState } from "@orbinum-ceremony/core";
import * as db from "../../db";
import { checkIn, type Store } from "../../store";

export function place(store: Store, githubId: number): QueueState | null {
  checkIn(store, githubId);
  return db.readQueue(store.sql);
}
