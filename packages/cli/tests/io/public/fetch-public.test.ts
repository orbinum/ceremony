/**
 * A public artifact over a real connection that drops halfway: the download asks only for the rest
 * of the same version (`Range`, `If-Range`) and keeps the whole file; a redirect is refused at
 * once, never retried or followed.
 */
import { createHash } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchAnnounced } from "../../../src/io";
import { localServer } from "../../support";

const FILE = Buffer.from(Array.from({ length: 64 * 1024 }, (_, i) => i % 251));
const ETAG = '"v1"';
let server: Awaited<ReturnType<typeof localServer>>;
let dropped = false;

beforeAll(async () => {
  server = await localServer({
    "/artifacts/contributions/transfer/1.zkey": (req, res) => {
      const range = /^bytes=(\d+)-$/.exec(req.headers.range ?? "");
      if (range && req.headers["if-range"] === ETAG) {
        const from = Number(range[1]);
        res.writeHead(206, {
          etag: ETAG,
          "content-length": FILE.length - from,
          "content-range": `bytes ${from}-${FILE.length - 1}/${FILE.length}`,
        });
        res.end(FILE.subarray(from));
        return;
      }
      res.writeHead(200, { etag: ETAG, "content-length": FILE.length });
      if (dropped) {
        res.end(FILE);
        return;
      }
      dropped = true;
      res.write(FILE.subarray(0, 40_000), () => res.destroy());
    },
    "/artifacts/moved.zkey": (_q, res) =>
      res.writeHead(302, { location: "http://127.0.0.1:1/x" }).end(),
  });
});
afterAll(() => server.close());

describe("fetchPublic", () => {
  it("resumes a connection dropped halfway from the next byte of the same version", async () => {
    const sha = createHash("sha256").update(FILE).digest("hex");
    const bytes = await fetchAnnounced(
      server.url,
      "/artifacts/contributions/transfer/1.zkey",
      sha,
      1 << 20,
    );
    expect(Buffer.from(bytes)).toEqual(FILE);
    const asked = server.requests.filter((r) => r.path.endsWith("1.zkey"));
    expect(asked).toHaveLength(2);
    expect(asked[1]?.headers.range).toMatch(/^bytes=\d+-$/);
    expect(asked[1]?.headers["if-range"]).toBe(ETAG);
  });

  it("refuses a redirect at once", async () => {
    const start = Date.now();
    await expect(
      fetchAnnounced(server.url, "/artifacts/moved.zkey", "00".repeat(32), 1024),
    ).rejects.toThrow("HTTP 302");
    expect(Date.now() - start).toBeLessThan(1000);
    expect(server.requests.filter((r) => r.path === "/artifacts/moved.zkey")).toHaveLength(1);
  });
});
