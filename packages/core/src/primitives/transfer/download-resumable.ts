/**
 * Downloads one file, resuming instead of starting over. A connection that brings nothing for
 * `stallMs` is dropped, and the next asks only for the rest: `Range` from the next byte, with
 * `If-Range` naming the first answer's ETag, so a file replaced meanwhile comes whole (200) and the
 * count starts again. A partial answer must continue exactly where the bytes stopped, for the same
 * total, or the download starts over. Stalls, connections dropped while reading, early ends and
 * failures of the request `retryable` accepts are tried again after a pause that grows while no
 * byte comes; `tries` connections in a row without a byte fail it (`DownloadStalled`), and the
 * caller's `signal` stops it at once with its reason. More than `maxBytes`, or more than the total
 * announced, is a `FormatError`. The bytes are checked by the caller (their hash), as for any
 * download. Time comes from the caller (`after`, `wait`), as core keeps no clock.
 */
import { FormatError } from "../errors";
import { DownloadStalled } from "./download-stalled";
import type { DownloadOptions, Send } from "./types";

const CONTENT_RANGE = /^bytes (\d+)-(\d+)\/(\d+)$/;
const FIRST_PAUSE_MS = 1_000;
const MAX_PAUSE_MS = 15_000;
const NOTHING = () => {};

function concat(chunks: Uint8Array[], size: number): Uint8Array {
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

export async function downloadResumable(send: Send, o: DownloadOptions): Promise<Uint8Array> {
  let chunks: Uint8Array[] = [];
  let received = 0;
  let total: number | null = null;
  let etag: string | null = null;
  let idle = 0;
  let wait = FIRST_PAUSE_MS;
  const restart = () => {
    chunks = [];
    received = 0;
    total = null;
    etag = null;
  };
  for (;;) {
    o.signal?.throwIfAborted();
    const before = received;
    const attempt = new AbortController();
    const stop = () => attempt.abort(o.signal?.reason);
    o.signal?.addEventListener("abort", stop, { once: true });
    let disarm = NOTHING;
    let reading = false;
    const arm = () => {
      disarm();
      disarm = o.after(o.stallMs, () =>
        attempt.abort(new DownloadStalled(`no data for ${o.stallMs / 1000} s`)),
      );
    };
    try {
      arm();
      const resuming = received > 0 && etag !== null;
      const headers: Record<string, string> = resuming
        ? { range: `bytes=${received}-`, "if-range": etag as string }
        : {};
      // oxlint-disable-next-line no-await-in-loop
      const res = await send(headers, attempt.signal);
      if (res.status === 206) {
        const m = CONTENT_RANGE.exec(res.headers.get("content-range") ?? "");
        if (!resuming || !m || Number(m[1]) !== received || Number(m[3]) !== total) {
          // oxlint-disable-next-line no-await-in-loop
          await res.body?.cancel();
          restart();
          throw new DownloadStalled("the partial answer did not continue the download");
        }
      } else {
        restart();
        const declared = res.headers.get("content-length");
        total = declared === null ? null : Number(declared);
        etag = res.headers.get("etag");
      }
      if (total !== null && total > o.maxBytes) {
        throw new FormatError(`the file is larger than ${o.maxBytes} bytes`);
      }
      if (!res.body) throw new DownloadStalled("the answer has no body");
      reading = true;
      const reader = res.body.getReader();
      for (;;) {
        // oxlint-disable-next-line no-await-in-loop
        const { done, value } = await reader.read();
        if (done) break;
        received += value.length;
        if (received > o.maxBytes) {
          throw new FormatError(`the file is larger than ${o.maxBytes} bytes`);
        }
        if (total !== null && received > total) {
          throw new FormatError("more bytes than the file announced");
        }
        chunks.push(value);
        arm();
        o.progress?.(received, total);
      }
      if (total === null || received === total) return concat(chunks, received);
    } catch (error) {
      if (o.signal?.aborted) throw o.signal.reason;
      if (error instanceof FormatError) throw error;
      const dropped = reading || error instanceof DownloadStalled || attempt.signal.aborted;
      if (!dropped && !o.retryable(error)) throw error;
    } finally {
      disarm();
      o.signal?.removeEventListener("abort", stop);
    }
    const moved = received > before;
    idle = moved ? 0 : idle + 1;
    if (idle >= o.tries) {
      throw new DownloadStalled(`the download stopped after ${o.tries} tries without data`);
    }
    wait = moved ? FIRST_PAUSE_MS : Math.min(2 * wait, MAX_PAUSE_MS);
    // oxlint-disable-next-line no-await-in-loop
    await o.wait(wait, o.signal);
  }
}
