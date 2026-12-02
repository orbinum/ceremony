/**
 * A deploy updates the Worker at once, but a Durable Object that never goes idle (heartbeats and
 * polls from everyone in line) keeps running the previous release's code until it restarts, which
 * on testnet took minutes. A method this release added is missing there: the runtime answers
 * "does not implement the method". Every call through the returned stub catches that, has the
 * object restart (`restart`, in every release from 0.7.5), and retries once on a fresh stub, which
 * runs this release's code. Any other error, and a second miss, are thrown as they are.
 */
import { lacksMethod } from "./lacks-method";

type Call = (...args: unknown[]) => Promise<unknown>;

export function followCodeUpdate<T extends object>(open: () => T): T {
  const stub = open();
  return new Proxy(stub, {
    get(target, prop) {
      const value = (target as Record<PropertyKey, unknown>)[prop];
      if (typeof prop !== "string" || prop === "then" || typeof value !== "function") return value;
      return async (...args: unknown[]) => {
        try {
          return await (target as Record<string, Call>)[prop]!(...args);
        } catch (error) {
          if (!lacksMethod(error)) throw error;
          await (open() as unknown as { restart: Call }).restart().catch(() => undefined);
          return (open() as unknown as Record<string, Call>)[prop]!(...args);
        }
      };
    },
  });
}
