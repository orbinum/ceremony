/**
 * `GET /api/receipt/:seq`: a session's records, cut from the transcript; edge-cached. With
 * `/download`, the same JSON as an attachment named after the ceremony and the session, so a
 * browser saves it as a file, in-app browsers' download managers included. It is its own path, as
 * the edge cache keys on the path alone.
 */
import { Hono } from "hono";
import { ceremony } from "../../../durable";
import type { AppEnv } from "../../../env";
import { edgeCache, fail, seqParam } from "../../../http";
import { readLimit } from "./read-limit";

export const receipt = new Hono<AppEnv>()
  .get("/:seq", readLimit, seqParam, edgeCache, async (c) => {
    const r = await ceremony(c.env).receipt(c.req.valid("param").seq);
    return r ? c.json(r) : fail(c, "not-found", "no such session");
  })
  .get("/:seq/download", readLimit, seqParam, edgeCache, async (c) => {
    const r = await ceremony(c.env).receipt(c.req.valid("param").seq);
    if (!r) return fail(c, "not-found", "no such session");
    c.header(
      "content-disposition",
      `attachment; filename="${r.ceremony_id}-session-${r.seq}-receipt.json"`,
    );
    return c.json(r);
  });
