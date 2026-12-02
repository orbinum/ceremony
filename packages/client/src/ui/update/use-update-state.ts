/** Whether a newer build is live and whether a reload is held now, for a component. */
import { useSyncExternalStore } from "react";
import { updateState } from "./update-state";

const subscribe = (l: () => void) => {
  updateState.listeners.add(l);
  return () => {
    updateState.listeners.delete(l);
  };
};

const isStale = () => updateState.stale;

const isHeld = () => updateState.held;

export function useUpdateState() {
  const stale = useSyncExternalStore(subscribe, isStale, isStale);
  const held = useSyncExternalStore(subscribe, isHeld, isHeld);
  return { stale, held };
}
