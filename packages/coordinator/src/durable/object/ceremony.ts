/**
 * How the Worker reaches the ceremony's Durable Object: one per `CEREMONY_ID`, through a stub that
 * moves the object onto this release's code when it is still running an older one.
 */
import { followCodeUpdate } from "./follow-code-update";

export const ceremony = (env: Env) =>
  followCodeUpdate(() => env.CEREMONY.getByName(env.CEREMONY_ID));
