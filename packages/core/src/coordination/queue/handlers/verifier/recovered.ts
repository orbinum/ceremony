/**
 * The verifier answers again after it paused the ceremony: PAUSED → OPEN, as the operator's resume,
 * once (see `awaitsVerifier`). Anything else is left as it is, so a late or repeated signal, or one
 * after the operator's own pause or resume, changes nothing.
 */
import { awaitsVerifier } from "../../awaits-verifier";
import { reopen } from "../../moves";
import type { QueueRefusal, StepContext } from "../../types";

export function recovered(ctx: StepContext): QueueRefusal | null {
  if (!awaitsVerifier(ctx.s)) return null;
  ctx.s.autoResumed = true;
  reopen(ctx, "verifier recovered");
  return null;
}
