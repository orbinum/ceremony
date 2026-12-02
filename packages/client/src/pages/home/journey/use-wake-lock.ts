/**
 * Keeps the screen on while `active` (in line, or during one's turn), where the browser allows it
 * (the Screen Wake Lock API): a phone that dims and locks suspends the page, its heartbeats stop
 * and the turn lapses. The browser drops the lock whenever the page is hidden, so it is asked for
 * again each time the page is back in view.
 */
import { useEffect } from "react";

export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !("wakeLock" in navigator)) return;
    let live = true;
    let lock: WakeLockSentinel | null = null;
    const acquire = () => {
      if (document.visibilityState !== "visible") return;
      navigator.wakeLock.request("screen").then(
        (l) => {
          if (live) lock = l;
          else void l.release();
        },
        () => undefined,
      );
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release();
    };
  }, [active]);
}
