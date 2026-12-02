/** PAUSED → OPEN for `reason`: a fresh claim window if unclaimed, the clock back if idle. */
import { unfreeze } from "../slot";
import type { StepContext } from "../types";
import { grantNext } from "./grant-next";
import { setPhase } from "./set-phase";

export function reopen(ctx: StepContext, reason: string): void {
  const { s, now } = ctx;
  s.pausedBy = null;
  setPhase(ctx, "OPEN", reason);
  if (s.slot && s.slot.claimedAt === null) s.slot.grantedAt = now;
  if (s.slot && s.slot.verifyDeadline === null) unfreeze(s.slot, now);
  grantNext(ctx);
}
