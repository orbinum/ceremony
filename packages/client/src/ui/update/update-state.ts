/**
 * Whether a newer build than this page's is live (`stale`), whether a reload would lose work now
 * (`held`: a turn computing or signing), and who wants to hear when either changes.
 */
export const updateState = {
  stale: false,
  held: false,
  listeners: new Set<() => void>(),
  changed() {
    for (const l of this.listeners) l();
  },
};
