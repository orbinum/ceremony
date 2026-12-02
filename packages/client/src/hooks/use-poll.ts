/**
 * A value loaded now, then every `everyMs` while the page is open (on time even in a hidden tab, see
 * `every`), and on demand.
 */
import { useEffect, useState } from "react";
import { every } from "./every";

export function usePoll<T>(load: () => Promise<T>, everyMs: number) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<unknown>();

  useEffect(() => {
    let live = true;
    const run = () =>
      load().then(
        (v) => live && (setData(v), setError(undefined)),
        (e: unknown) => live && setError(e),
      );
    void run();
    const stop = every(everyMs, () => void run());
    return () => {
      live = false;
      stop();
    };
  }, [load, everyMs]);

  const reload = () =>
    void load().then(
      (v) => (setData(v), setError(undefined)),
      (e: unknown) => setError(e),
    );
  return { data, error, reload };
}
