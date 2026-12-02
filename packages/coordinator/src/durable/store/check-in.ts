/** A contributor checked in (polled its place, or acted in line): it is still there. */
import type { Store } from "./types";

export function checkIn(store: Store, githubId: number): void {
  store.seen.set(githubId, Date.now());
}
