/**
 * Whether a call failed because the running object lacks the method (it still runs an older
 * release): the runtime's "does not implement the method", which it names only in its message.
 */
const MISSING = /does not implement the method/;

export const lacksMethod = (error: unknown) =>
  error instanceof Error && MISSING.test(error.message);
