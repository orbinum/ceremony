/**
 * A public file's bytes, downloaded so a stalled connection resumes from the next byte instead of
 * starting over (core's `downloadResumable`, with the client's timing). A refusal is an
 * `ApiError`; transient failures (the network, a rate limit, the coordinator's fault) and stalls are
 * tried again. Never a cached copy, as `getBytes`. `signal` stops it with its reason; `progress`
 * reports the bytes received.
 */
import { CLIENT_TIMING, downloadResumable, MAX_FILE_BYTES } from "@orbinum-ceremony/core";
import { answerOf } from "./answer-of";
import { isTransient } from "./is-transient";
import { reach } from "./reach";

export interface DownloadControl {
  signal?: AbortSignal;
  progress?: (received: number, total: number | null) => void;
}

const after = (ms: number, run: () => void) => {
  const timer = setTimeout(run, ms);
  return () => clearTimeout(timer);
};

const wait = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(signal.reason);
      },
      { once: true },
    );
  });

export const getBytesResumable = (path: string, control: DownloadControl = {}) =>
  downloadResumable(
    async (headers, signal) => {
      const r = await reach(path, {
        credentials: "same-origin",
        cache: "no-store",
        headers,
        signal,
      });
      if (!r.ok) await answerOf(r);
      return r;
    },
    {
      maxBytes: MAX_FILE_BYTES,
      stallMs: CLIENT_TIMING.downloadStallMs,
      tries: CLIENT_TIMING.downloadTries,
      signal: control.signal,
      progress: control.progress,
      retryable: isTransient,
      after,
      wait,
    },
  );
