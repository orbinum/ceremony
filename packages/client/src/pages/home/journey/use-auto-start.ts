/**
 * Starts one's turn on its own, with random extra randomness, a few seconds after it is granted:
 * on unless turned off in this browser. Each granted session is started at most once, and the
 * automatic start never takes a turn something else already claimed (see `useTurn`).
 */
import { useEffect, useRef, useState } from "react";
import { randomText } from "../../../contribution";
import { every } from "../../../hooks";
import { AUTO_START_DELAY_MS, AUTO_START_KEY } from "./constants";

const stored = () => {
  try {
    return localStorage.getItem(AUTO_START_KEY) !== "off";
  } catch {
    return true;
  }
};

export function useAutoStart(
  waitingSeq: number | null,
  start: (text: string, auto: boolean) => Promise<void>,
) {
  const [on, setOn] = useState(stored);
  const started = useRef<number | null>(null);
  const startRef = useRef(start);
  useEffect(() => {
    startRef.current = start;
  }, [start]);

  useEffect(() => {
    if (!on || waitingSeq === null || started.current === waitingSeq) return;
    const stop = every(AUTO_START_DELAY_MS, () => {
      stop();
      started.current = waitingSeq;
      void startRef.current(randomText(), true);
    });
    return stop;
  }, [on, waitingSeq]);

  const set = (value: boolean) => {
    setOn(value);
    try {
      localStorage.setItem(AUTO_START_KEY, value ? "on" : "off");
    } catch {}
  };
  return [on, set] as const;
}
