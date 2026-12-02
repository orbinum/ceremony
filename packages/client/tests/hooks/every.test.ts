/**
 * Polling that a hidden tab does not slow down: ticks come from one shared worker, each timer by
 * its id, until stopped; without workers, a plain interval does the same. Each test imports the
 * hooks barrel afresh (its worker is module state), which can take seconds on a cold run.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class FakeWorker {
  static last: FakeWorker | null = null;
  sent: unknown[] = [];
  private listener: ((e: MessageEvent<number>) => void) | null = null;
  constructor() {
    FakeWorker.last = this;
  }
  addEventListener(_: string, l: (e: MessageEvent<number>) => void) {
    this.listener = l;
  }
  postMessage(m: unknown) {
    this.sent.push(m);
  }
  tick(id: number) {
    this.listener?.({ data: id } as MessageEvent<number>);
  }
}

const hooks = () => import("../../src/hooks");

beforeEach(() => {
  vi.resetModules();
  FakeWorker.last = null;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("every", { timeout: 30_000 }, () => {
  it("runs each timer on its own ticks from one worker, until stopped", async () => {
    vi.stubGlobal("Worker", FakeWorker);
    const { every } = await hooks();
    const a = vi.fn<() => void>();
    const b = vi.fn<() => void>();
    const stopA = every(5000, a);
    every(15000, b);
    const worker = FakeWorker.last!;
    expect(worker.sent).toEqual([
      { id: 1, every: 5000 },
      { id: 2, every: 15000 },
    ]);
    worker.tick(1);
    worker.tick(1);
    worker.tick(2);
    expect([a.mock.calls.length, b.mock.calls.length]).toEqual([2, 1]);
    stopA();
    expect(worker.sent.at(-1)).toEqual({ id: 1 });
    worker.tick(1);
    expect(a).toHaveBeenCalledTimes(2);
  });

  it("falls back to a plain interval without workers", async () => {
    vi.useFakeTimers();
    const { every } = await hooks();
    const fn = vi.fn<() => void>();
    const stop = every(1000, fn);
    vi.advanceTimersByTime(3000);
    stop();
    vi.advanceTimersByTime(3000);
    expect(fn).toHaveBeenCalledTimes(3);
  });
});
