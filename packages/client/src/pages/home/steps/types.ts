/**
 * What the steps share with the journey: a turn as the contribute and sign steps share it (what
 * `useTurn` hands the page), and why the line let go of this account while its page was away.
 */
import type { useTurn } from "../../../hooks";

export type Turn = ReturnType<typeof useTurn>;

export type Dropped = "absent" | "missed";
