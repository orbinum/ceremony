/**
 * Heartbeats until stopped, the first at once, keeping the claimed turn. The turn counts as lost
 * on a refusal (the coordinator ended it) or after `HEARTBEAT_FAILURES` transient failures in a
 * row, never on one. A `Heart` says why it was lost (null while it holds) and stops it. `repeat`
 * schedules the beats: the page passes one a hidden tab does not throttle.
 */
import { isTransient } from "../../api";
import { HEARTBEAT_FAILURES, HEARTBEAT_MS } from "../constants";
import type { SessionApi } from "../types";

export interface Heart {
  lost(): Error | null;
  stop(): void;
}

const interval = (ms: number, fn: () => void) => {
  const timer = setInterval(fn, ms);
  return () => clearInterval(timer);
};

export function keepAlive(
  api: Pick<SessionApi, "heartbeat">,
  everyMs = HEARTBEAT_MS,
  repeat: (ms: number, fn: () => void) => () => void = interval,
): Heart {
  let lost: Error | null = null;
  let failures = 0;
  const beat = () =>
    api.heartbeat().then(
      () => {
        failures = 0;
      },
      (error: unknown) => {
        failures += 1;
        if (!isTransient(error) || failures >= HEARTBEAT_FAILURES) {
          const why = error instanceof Error ? error.message : "heartbeat failed";
          lost = new Error(`your turn ended: ${why}`);
          stop();
        }
      },
    );
  const stop = repeat(everyMs, () => void beat());
  void beat();
  return { lost: () => lost, stop };
}
