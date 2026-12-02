/**
 * A download that resumes: a connection that stalls is dropped and the next asks only for the
 * rest, tied to the first answer's ETag; an answer that ignores the range, or continues from the
 * wrong byte, starts the count over; tries without a byte, the caller's limit, a failure not worth
 * retrying and a file too large end it.
 */
import { describe, expect, it } from "vitest";
import {
  DownloadStalled,
  downloadResumable,
  FormatError,
  type Send,
} from "../../../src/primitives";

const FILE = Uint8Array.from({ length: 20 }, (_, i) => i + 1);

type Plan = { status?: number; from?: number; to?: number; hang?: boolean; range?: string };

function serve(plans: Plan[], etag = '"v1"') {
  const asked: Record<string, string>[] = [];
  const send: Send = async (headers, signal) => {
    asked.push(headers);
    const p = plans.shift() ?? {};
    const from = p.from ?? 0;
    const to = p.to ?? FILE.length;
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        signal.addEventListener("abort", () => controller.error(signal.reason), { once: true });
        if (to > from) controller.enqueue(FILE.slice(from, to));
        if (!p.hang) controller.close();
      },
    });
    const status = p.status ?? 200;
    const h = new Headers({ etag });
    if (status === 206) h.set("content-range", p.range ?? `bytes ${from}-${FILE.length - 1}/20`);
    else h.set("content-length", "20");
    return new Response(body, { status, headers: h });
  };
  return { send, asked };
}

function clock() {
  const timers: (() => void)[] = [];
  return {
    after: (_ms: number, run: () => void) => {
      timers.push(run);
      return () => {
        const i = timers.indexOf(run);
        if (i !== -1) timers.splice(i, 1);
      };
    },
    stall: () => timers.at(-1)?.(),
    pending: () => timers.length,
  };
}

const refused: Send = async () => {
  throw new Error("not found");
};

const settle = () => new Promise((r) => setTimeout(r, 0));

function options(c: ReturnType<typeof clock>, extra = {}) {
  const progress: number[] = [];
  return {
    progress,
    o: {
      maxBytes: 100,
      stallMs: 20_000,
      tries: 3,
      retryable: () => true,
      progress: (n: number) => void progress.push(n),
      after: c.after,
      wait: async () => {},
      ...extra,
    },
  };
}

describe("downloadResumable", () => {
  it("downloads a file in one answer, reporting progress", async () => {
    const c = clock();
    const { send, asked } = serve([{}]);
    const { o, progress } = options(c);
    expect(await downloadResumable(send, o)).toEqual(FILE);
    expect(asked).toEqual([{}]);
    expect(progress).toEqual([20]);
    expect(c.pending()).toBe(0);
  });

  it("drops a stalled connection and asks only for the rest of the same version", async () => {
    const c = clock();
    const { send, asked } = serve([
      { to: 12, hang: true },
      { status: 206, from: 12 },
    ]);
    const { o, progress } = options(c);
    const done = downloadResumable(send, o);
    await settle();
    c.stall();
    expect(await done).toEqual(FILE);
    expect(asked).toEqual([{}, { range: "bytes=12-", "if-range": '"v1"' }]);
    expect(progress).toEqual([12, 20]);
  });

  it("starts the count over when the answer ignores the range or continues from elsewhere", async () => {
    for (const second of [{ status: 200 }, { status: 206, from: 5, range: "bytes 5-19/20" }]) {
      const c = clock();
      const { send } = serve([{ to: 12, hang: true }, second, {}]);
      const { o } = options(c);
      const done = downloadResumable(send, o);
      await settle();
      c.stall();
      expect(await done).toEqual(FILE);
    }
  });

  it("gives up after tries in a row without a byte", async () => {
    const c = clock();
    const { send } = serve([
      { to: 0, hang: true },
      { to: 0, hang: true },
      { to: 0, hang: true },
    ]);
    const { o } = options(c);
    const done = downloadResumable(send, o);
    for (let i = 0; i < 3; i++) {
      await settle();
      c.stall();
    }
    await expect(done).rejects.toBeInstanceOf(DownloadStalled);
  });

  it("stops at once with the caller's reason", async () => {
    const c = clock();
    const { send } = serve([{ to: 12, hang: true }]);
    const limit = new AbortController();
    const { o } = options(c, { signal: limit.signal });
    const done = downloadResumable(send, o);
    await settle();
    limit.abort(new Error("the circuit took too long"));
    await expect(done).rejects.toThrow("the circuit took too long");
  });

  it("passes on a failure not worth retrying, and refuses a file too large", async () => {
    const c = clock();
    await expect(
      downloadResumable(refused, options(c, { retryable: () => false }).o),
    ).rejects.toThrow("not found");
    await expect(
      downloadResumable(serve([{}]).send, options(c, { maxBytes: 10 }).o),
    ).rejects.toThrow(FormatError);
  });

  it("resumes a connection dropped while reading, though the request itself is not retried", async () => {
    const c = clock();
    let first = true;
    const send: Send = async (headers) => {
      const resuming = !first;
      first = false;
      let sent = false;
      const body = new ReadableStream<Uint8Array>({
        pull(controller) {
          if (resuming) {
            controller.enqueue(FILE.slice(8));
            controller.close();
          } else if (!sent) {
            sent = true;
            controller.enqueue(FILE.slice(0, 8));
          } else {
            controller.error(new TypeError("network connection lost"));
          }
        },
      });
      return resuming
        ? new Response(body, {
            status: 206,
            headers: { etag: '"v1"', "content-range": `bytes ${headers.range?.slice(6, 7)}-19/20` },
          })
        : new Response(body, { headers: { etag: '"v1"', "content-length": "20" } });
    };
    const { o } = options(c, { retryable: () => false });
    expect(await downloadResumable(send, o)).toEqual(FILE);
  });
});
