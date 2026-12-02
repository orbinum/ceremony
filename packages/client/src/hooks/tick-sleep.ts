/** A pause timed by the shared worker (`every`), so a turn in a hidden tab is not slowed down. */
import type { Sleep } from "../contribution";
import { every } from "./every";

export const tickSleep: Sleep = (ms) =>
  new Promise((resolve) => {
    const stop = every(ms, () => {
      stop();
      resolve();
    });
  });
