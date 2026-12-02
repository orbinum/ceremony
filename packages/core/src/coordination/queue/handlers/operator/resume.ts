/** The operator's PAUSED → OPEN, which also allows the verifier one more automatic resume. */
import { reopen } from "../../moves";
import type { QueueRefusal, StepContext } from "../../types";

export function resume(ctx: StepContext): QueueRefusal | null {
  if (ctx.s.phase !== "PAUSED") return "invalid-transition";
  delete ctx.s.autoResumed;
  reopen(ctx, "operator");
  return null;
}
