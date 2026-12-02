/**
 * `/artifacts/*`: the public bucket, read-only, every answer (refusals included) inert bytes; a
 * download resuming gets the rest of a file (`Range`, tied to its version by `If-Range`).
 */
import { Hono } from "hono";
import { publicArtifact } from "../actions";
import type { AppEnv } from "../env";
import { artifactKey, artifactResponse, fail, parseRange } from "../http";
import { byNetwork, rateLimit } from "../middleware";

export const artifacts = new Hono<AppEnv>()
  .use(async (c, next) => {
    await next();
    c.res.headers.set("content-security-policy", "default-src 'none'; sandbox");
  })
  .get("/*", rateLimit("ARTIFACT_LIMIT", byNetwork), artifactKey, async (c) => {
    const key = c.req.valid("param").key;
    const object = await publicArtifact(c.env, key, {
      ifNoneMatch: c.req.header("if-none-match"),
      range: parseRange(c.req.header("range")),
      ifRange: c.req.header("if-range"),
    });
    return object ? artifactResponse(object, key) : fail(c, "not-found", "no such artifact");
  });
