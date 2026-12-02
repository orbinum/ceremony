/**
 * After `contributor`: a CLI token must still be its identity's current one. A newer token from
 * "Create a CLI token", or a sign-out, ends it here, so a token pasted where others can see it can
 * be cut off before it expires.
 */
import { createMiddleware } from "hono/factory";
import { cliTokenCurrent } from "../../../actions";
import type { AppEnv } from "../../../env";
import { fail } from "../../../http";

export const currentCliToken = createMiddleware<AppEnv>(async (c, next) => {
  const mac = c.get("cliMac");
  if (c.get("via") !== "cli" || mac === undefined) return next();
  if (await cliTokenCurrent(c.env, c.get("githubId"), mac)) return next();
  return fail(
    c,
    "unauthenticated",
    "this CLI token was replaced by a newer one or revoked by signing out: create a new one in the browser",
  );
});
