/**
 * The place in line from which the "almost your turn" chime plays (three turns or fewer ahead), and
 * how often the line is polled: every 5 s, and every 2 s for whoever is next, so the turn is seen
 * as soon as it is granted.
 */
export const ALMOST_POSITION = 3;

export const LINE_POLL_MS = 5_000;

export const NEXT_POLL_MS = 2_000;
