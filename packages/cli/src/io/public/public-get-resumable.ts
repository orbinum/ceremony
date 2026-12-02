/**
 * `GET <origin><path>` of a public coordinator file, resuming a stalled download from the next byte
 * instead of starting over (core's `downloadResumable`, with the client's timing): no credentials,
 * at most `maxBytes`, within `timeoutMs` overall and until `signal` aborts. A redirect is never
 * followed and, like any refusal, is a `CoordinatorRefusal` tried no more; the network, a rate
 * limit and the coordinator's own faults are tried again.
 */
import { setTimeout as delay } from "node:timers/promises";
import { CLIENT_TIMING, downloadResumable } from "@orbinum-ceremony/core";
import { CoordinatorRefusal } from "../coordinator";

const retryable = (error: unknown) =>
  !(error instanceof CoordinatorRefusal) || error.status === 429 || error.status >= 500;

const after = (ms: number, run: () => void) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

export function publicGetResumable(
  origin: string,
  path: string,
  maxBytes: number,
  timeoutMs: number,
  signal?: AbortSignal,
): Promise<Uint8Array> {
  const limit = AbortSignal.any([AbortSignal.timeout(timeoutMs), ...(signal ? [signal] : [])]);
  return downloadResumable(
    async (headers, attempt) => {
      const res = await fetch(`${origin}${path}`, { redirect: "manual", headers, signal: attempt });
      if (!res.ok) {
        await res.body?.cancel();
        throw new CoordinatorRefusal(`GET ${path}: HTTP ${res.status}`, res.status, undefined);
      }
      return res;
    },
    {
      maxBytes,
      stallMs: CLIENT_TIMING.downloadStallMs,
      tries: CLIENT_TIMING.downloadTries,
      signal: limit,
      retryable,
      after,
      wait: (ms, s) => delay(ms, undefined, { signal: s }),
    },
  );
}
