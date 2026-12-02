/**
 * A download resuming: `/artifacts` and `/archive` answer one span of a file (`206`, its
 * `Content-Range`) while the file is the version `If-Range` names, and the whole file otherwise
 * (another version, a span past its end, any other form of `Range`); every answer says ranges are
 * accepted.
 */
import { env } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";
import { clearBuckets, PUBLIC, raw } from "../support";

beforeEach(clearBuckets);

const BYTES = Uint8Array.from({ length: 20 }, (_, i) => i + 1);
const KEY = "contributions/transfer/1.zkey";

async function stored() {
  await PUBLIC.put(KEY, BYTES);
  const whole = await raw(`/artifacts/${KEY}`);
  await whole.arrayBuffer();
  return whole.headers.get("etag") as string;
}

const get = (path: string, headers: Record<string, string>) => raw(path, { headers });

describe("ranges of public files", () => {
  it("answers the rest of the file for the version named, as 206", async () => {
    const etag = await stored();
    const r = await get(`/artifacts/${KEY}`, { range: "bytes=12-", "if-range": etag });
    expect(r.status).toBe(206);
    expect(r.headers.get("content-range")).toBe("bytes 12-19/20");
    expect(r.headers.get("content-length")).toBe("8");
    expect(r.headers.get("accept-ranges")).toBe("bytes");
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(BYTES.slice(12));
    const closed = await get(`/artifacts/${KEY}`, { range: "bytes=2-4" });
    expect([closed.status, closed.headers.get("content-range")]).toEqual([206, "bytes 2-4/20"]);
    expect(new Uint8Array(await closed.arrayBuffer())).toEqual(BYTES.slice(2, 5));
  });

  it("answers the whole file for another version, a span past its end or another form", async () => {
    await stored();
    const cases: Record<string, string>[] = [
      { range: "bytes=12-", "if-range": '"another"' },
      { range: "bytes=20-" },
      { range: "bytes=-5" },
      { range: "bytes=1-2,4-5" },
      { range: "items=1-" },
    ];
    for (const headers of cases) {
      const r = await get(`/artifacts/${KEY}`, headers);
      expect(r.status).toBe(200);
      expect(r.headers.get("accept-ranges")).toBe("bytes");
      expect(new Uint8Array(await r.arrayBuffer())).toEqual(BYTES);
    }
  });

  it("resumes an archived file the same way, inert as ever", async () => {
    const etag = await stored();
    const r = await get(`/archive/${env.CEREMONY_ID}/${KEY}`, {
      range: "bytes=10-",
      "if-range": etag,
    });
    expect([r.status, r.headers.get("content-range")]).toEqual([206, "bytes 10-19/20"]);
    expect(r.headers.get("content-security-policy")).toBe("default-src 'none'; sandbox");
    expect(new Uint8Array(await r.arrayBuffer())).toEqual(BYTES.slice(10));
  });
});
