/**
 * The place in line from which the "almost your turn" chime plays (three turns or fewer ahead), and
 * how often the line is polled: every 5 s, and every 2 s for whoever is next, so the turn is seen
 * as soon as it is granted. A turn starts on its own (unless turned off in this browser, kept under
 * `AUTO_START_KEY`) 5 s after it is granted: a CLI waiting for the same turn polls every 3 s and
 * claims it first.
 */
export const ALMOST_POSITION = 3;

export const LINE_POLL_MS = 5_000;

export const NEXT_POLL_MS = 2_000;

export const AUTO_START_KEY = "auto-start";

export const AUTO_START_DELAY_MS = 5_000;
