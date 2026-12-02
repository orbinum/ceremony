/**
 * Runs `fn` every `ms` until the returned stop is called. The ticks come from one shared worker
 * (`tick-worker.ts`), so a hidden tab still polls the line on time: its own timers would wait up to
 * a minute, past the 30 seconds a turn allows to start. Where there are no workers (tests, a very
 * old browser), a plain interval.
 */
const callbacks = new Map<number, () => void>();
let worker: Worker | null = null;
let next = 0;

function ticker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  if (!worker) {
    worker = new Worker(new URL("./tick-worker.ts", import.meta.url), { type: "module" });
    worker.addEventListener("message", (e: MessageEvent<number>) => callbacks.get(e.data)?.());
  }
  return worker;
}

export function every(ms: number, fn: () => void): () => void {
  const w = ticker();
  if (!w) {
    const timer = setInterval(fn, ms);
    return () => clearInterval(timer);
  }
  const id = ++next;
  callbacks.set(id, fn);
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  w.postMessage({ id, every: ms });
  return () => {
    callbacks.delete(id);
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    w.postMessage({ id });
  };
}
