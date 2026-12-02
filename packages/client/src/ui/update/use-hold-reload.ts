/**
 * Holds the reload into a newer build while `held` (a turn computing or signing would be lost);
 * when the hold ends on a hidden page, it reloads then.
 */
import { useEffect } from "react";
import { reloadIfStale } from "./reload-if-stale";
import { updateState } from "./update-state";

export function useHoldReload(held: boolean) {
  useEffect(() => {
    updateState.held = held;
    updateState.changed();
    if (!held && document.hidden) reloadIfStale();
    return () => {
      updateState.held = false;
      updateState.changed();
    };
  }, [held]);
}
