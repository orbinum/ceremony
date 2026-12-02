/**
 * Keeps an open page on the live build (built pages only): a deploy removes the old build's files,
 * so a stale page would fail to load its contribution worker when its turn starts. It checks on an
 * interval, on focus and when the page comes back, and reloads while hidden, once nothing is held.
 */
import { CHECK_MS } from "./constants";
import { checkForUpdate } from "./check-for-update";
import { reloadIfStale } from "./reload-if-stale";

const check = () => void checkForUpdate();

export function watchForUpdates() {
  if (import.meta.env.DEV) return;
  setInterval(check, CHECK_MS);
  window.addEventListener("focus", check);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) reloadIfStale();
    else check();
  });
}
