/** The operator's PAUSED → OPEN, whoever paused the ceremony. */
import { reopen } from "../../moves";
import type { QueueRefusal, StepContext } from "../../types";

export function resume(ctx: StepContext): QueueRefusal | null {
  if (ctx.s.phase !== "PAUSED") return "invalid-transition";
  reopen(ctx, "operator");
  return null;
}
