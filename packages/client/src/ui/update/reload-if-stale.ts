/** Reloads into the newer build unless a reload would lose work now; returns whether it did. */
import { updateState } from "./update-state";

export function reloadIfStale(reload: () => void = () => window.location.reload()): boolean {
  if (!updateState.stale || updateState.held) return false;
  reload();
  return true;
}
