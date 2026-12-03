/**
 * Gives the free slot to the next eligible contributor, offering only the circuits it has not had
 * accepted yet; banned, held, cooling-down or finished entries are dropped on the way, and so is
 * anyone no longer there (`present` says no): their page stopped checking in, so the turn would
 * only wait out its claim window. They leave the line without penalty (`absent`) and may join
 * again. A line of at least `UNREACHABLE_LINE` where nobody is there means the contributors cannot
 * reach the coordinator: the ceremony pauses with the line intact, for the operator to resume once
 * they are back.
 */
import { UNREACHABLE_LINE } from "../../../config";
import type { StepContext } from "../types";
import { setPhase } from "./set-phase";
import { standing } from "./standing";

function unreachable(ctx: StepContext): boolean {
  const { s, present } = ctx;
  return (
    present !== undefined &&
    s.queue.length >= UNREACHABLE_LINE &&
    !s.queue.some((entry) => present(entry.githubId))
  );
}

export function grantNext(ctx: StepContext): void {
  const { s } = ctx;
  if (s.phase === "OPEN" && !s.slot && unreachable(ctx)) {
    s.pausedBy = "contributors";
    setPhase(ctx, "PAUSED", "contributors unreachable");
    return;
  }
  while (s.phase === "OPEN" && !s.slot && s.queue.length > 0) {
    const entry = s.queue.shift();
    if (!entry) break;
    const id = standing(s, entry.githubId);
    if (id.banned || id.held || id.cooldownUntil > ctx.now) continue;
    if (ctx.present && !ctx.present(entry.githubId)) {
      ctx.effects.push({ type: "absent", githubId: entry.githubId });
      continue;
    }
    const circuits = s.circuits.filter((c) => !id.accepted.includes(c));
    if (circuits.length === 0) continue;
    s.slot = {
      seq: s.nextSeq++,
      githubId: entry.githubId,
      grantedAt: ctx.now,
      claimedAt: null,
      lastHeartbeat: ctx.now,
      activeMs: 0,
      runningSince: null,
      circuits: circuits.map((circuit) => ({
        circuit,
        status: "todo",
        attempts: 0,
        uploads: 0,
        infra: 0,
      })),
      verifyDeadline: null,
    };
    ctx.effects.push({ type: "grant", githubId: entry.githubId, seq: s.slot.seq });
  }
}
