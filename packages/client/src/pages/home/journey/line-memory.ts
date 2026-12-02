/**
 * What the page remembers of its place in line, and what that says once the place is gone. It
 * remembers `waiting` while in line and `turn` while its turn waits unstarted; a started turn
 * forgets. Not in line, without a turn, while the ceremony runs: a remembered `waiting` means the
 * page stopped checking in (`absent`), a remembered `turn` that the turn passed unstarted
 * (`missed`).
 */
import type { Slot } from "../../../api";
import type { Dropped } from "../steps";

export type LineMemory = "waiting" | "turn" | null;

export function nextMemory(last: LineMemory, slot: Slot | undefined): LineMemory {
  if (slot === undefined) return last;
  if (slot.position !== null) return "waiting";
  if (slot.slot) return slot.slot.claimed ? null : "turn";
  return last;
}

export function droppedOf(last: LineMemory, slot: Slot | undefined): Dropped | null {
  if (!slot || slot.position !== null || slot.slot) return null;
  if (slot.phase !== "OPEN" && slot.phase !== "PAUSED") return null;
  return last === "waiting" ? "absent" : last === "turn" ? "missed" : null;
}
