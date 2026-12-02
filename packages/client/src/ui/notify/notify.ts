/**
 * A system notification about one's turn, shown only while this tab is hidden (in view, the chime
 * and the page say it) and only once the browser granted it. Clicking it brings the tab back. A
 * browser that allows notifications only from a service worker (Chrome on Android) throws here;
 * that is ignored, as the chime and the tab's title still tell.
 */
import { NOTIFY_TAG } from "./constants";

export function notify(title: string, body: string, urgent = false) {
  if (!("Notification" in window) || Notification.permission !== "granted" || !document.hidden) {
    return;
  }
  try {
    const n = new Notification(title, { body, tag: NOTIFY_TAG, requireInteraction: urgent });
    n.addEventListener("click", () => {
      window.focus();
      n.close();
    });
  } catch {}
}
