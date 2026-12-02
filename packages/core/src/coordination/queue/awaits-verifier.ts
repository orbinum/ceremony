/**
 * Whether the ceremony is paused because the verifier failed and may resume on its own once the
 * verifier answers again: once per pause until a contribution is accepted, so a verifier that
 * answers but cannot verify pauses the ceremony again and waits for the operator, instead of
 * releasing turn after turn.
 */
import type { QueueState } from "./types";

export const awaitsVerifier = (s: QueueState): boolean =>
  s.phase === "PAUSED" && s.pausedBy === "verifier" && !s.autoResumed;
