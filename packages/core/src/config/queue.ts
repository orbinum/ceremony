/**
 * The session queue's timers and limits, in milliseconds; and how long a waiting page may go
 * without checking in before it counts as gone (`ABSENT_AFTER_MS`: a page polls every 5 s, the CLI
 * every 3 s). A line of at least `UNREACHABLE_LINE` where nobody checks in is not a line of leavers but
 * an outage between the contributors and the coordinator (DNS, network): the ceremony pauses and keeps
 * the line instead of dropping everyone in it.
 */
import { VERIFY_DEADLINE_MS } from "./verifier";

export const QUEUE_RULES = {
  claimWindowMs: 30_000,
  heartbeatMs: 30_000,
  missedHeartbeats: 3,
  activeCapMs: 20 * 60_000,
  noShowsForCooldown: 2,
  cooldownMs: 15 * 60_000,
  verifyDeadlineMs: VERIFY_DEADLINE_MS,
  maxRejected: 3,
  attemptsPerCircuit: 2,
  infraPerSession: 2,
  maxInfraResults: 6,
} as const;

export const ABSENT_AFTER_MS = 60_000;

export const UNREACHABLE_LINE = 10;
