/**
 * One request of a resumable download: `send` asks for the file with these extra headers (none, or
 * a `Range` and `If-Range`) and this abort signal, and throws on any answer but 200 or 206. The
 * options bound it: at most `maxBytes`; a connection dropped after `stallMs` without a byte;
 * `tries` connections in a row without a byte before giving up; `signal`, the caller's own limit;
 * `retryable`, which failures of `send` are worth another try; `progress`, bytes received of the
 * total once known; `after`, a timer that returns its cancel; and `wait`, a pause between tries
 * that ends early, rejecting with the signal's reason, if the signal aborts.
 */
export type Send = (headers: Record<string, string>, signal: AbortSignal) => Promise<Response>;

export interface DownloadOptions {
  maxBytes: number;
  stallMs: number;
  tries: number;
  signal?: AbortSignal;
  retryable: (error: unknown) => boolean;
  progress?: (received: number, total: number | null) => void;
  after: (ms: number, run: () => void) => () => void;
  wait: (ms: number, signal?: AbortSignal) => Promise<void>;
}
