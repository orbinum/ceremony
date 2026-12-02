/**
 * Advances the queue's clock (the alarm, and before applying a result): deadlines that passed take
 * effect. While the clock is held for a promotion, the alarm looks again a second later instead.
 * An object configured for another ceremony than the deployment's (its alarm still fires after the
 * deployment moved on) does nothing and drops its alarm. While the ceremony waits for the verifier
 * it paused, each alarm checks the verifier's health and resumes the ceremony once it answers; the
 * state is read again after the check, since other events may have committed meanwhile.
 */
import { awaitsVerifier, QUEUE_RULES, step } from "@orbinum-ceremony/core";
import { verifierHealthy } from "../../../services";
import * as db from "../../db";
import { commit, isBound, presentIn, type Store } from "../../store";
import { heldAt } from "./held-at";
import { queueNow } from "./queue-now";

const HELD_ALARM_MS = 1000;

export async function tick(store: Store): Promise<void> {
  if (!isBound(store)) {
    await store.storage.deleteAlarm();
    return;
  }
  const state = db.readQueue(store.sql);
  if (!state) return;
  const now = Date.now();
  if (heldAt(store, now) !== null) {
    await store.storage.setAlarm(now + HELD_ALARM_MS);
    return;
  }
  const r = step(state, { type: "tick" }, now, QUEUE_RULES, presentIn(store));
  if (r.ok) await commit(store, r.state, r.effects);
  if (!awaitsVerifier(r.state) || !(await verifierHealthy(store.env))) return;
  const latest = db.readQueue(store.sql);
  if (!latest) return;
  const back = step(latest, { type: "recovered" }, queueNow(store), QUEUE_RULES, presentIn(store));
  if (back.ok && back.effects.length > 0) await commit(store, back.state, back.effects);
}
