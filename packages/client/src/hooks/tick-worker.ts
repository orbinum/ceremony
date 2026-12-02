/**
 * Timers kept off the page's main thread: a browser throttles a hidden tab's own timers (to once a
 * minute after a few minutes in Chrome), but not a dedicated worker's. Each request starts
 * (`every`) or stops (`stop`) a timer by id, and each tick is posted back as that id. `self` is
 * typed here as the dedicated worker scope this file uses, since the DOM lib types it as a window.
 */
interface TickScope {
  addEventListener(
    type: "message",
    listener: (e: MessageEvent<{ id: number; every?: number }>) => void,
  ): void;
  postMessage(id: number): void;
}

const scope = self as unknown as TickScope;
const timers = new Map<number, ReturnType<typeof setInterval>>();

scope.addEventListener("message", ({ data: { id, every } }) => {
  clearInterval(timers.get(id));
  timers.delete(id);
  if (every === undefined) return;
  const tick = () => {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin
    scope.postMessage(id);
  };
  timers.set(id, setInterval(tick, every));
});
