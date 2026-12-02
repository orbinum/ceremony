/**
 * Why the line let go of this account while its page was away (`droppedOf`), from what the page
 * last saw of its place (`nextMemory`), kept in this browser per ceremony so a reopened tab or a
 * woken phone still says it. Leaving or joining on purpose forgets it (`forget`).
 */
import { useCallback, useEffect, useState } from "react";
import type { Slot } from "../../../api";
import { droppedOf, type LineMemory, nextMemory } from "./line-memory";

const keyOf = (ceremonyId: string) => `line:${ceremonyId}`;

function stored(key: string): LineMemory {
  try {
    const v = localStorage.getItem(key);
    return v === "waiting" || v === "turn" ? v : null;
  } catch {
    return null;
  }
}

export function useDroppedFromLine(ceremonyId: string, slot: Slot | undefined) {
  const key = keyOf(ceremonyId);
  const [last, setLast] = useState<LineMemory>(() => stored(key));
  const next = nextMemory(last, slot);
  if (next !== last) setLast(next);

  useEffect(() => {
    try {
      if (last === null) localStorage.removeItem(key);
      else localStorage.setItem(key, last);
    } catch {}
  }, [key, last]);

  const forget = useCallback(() => setLast(null), []);
  return [droppedOf(last, slot), forget] as const;
}
