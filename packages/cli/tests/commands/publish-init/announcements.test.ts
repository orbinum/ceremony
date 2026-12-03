/**
 * `announcements.json` as `publish-init` keeps it: a missing file is an empty list, a damaged one is
 * refused rather than overwritten, a ceremony listed with the same site and hash needs nothing, and
 * another hash or site under a listed id is refused.
 */
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { checkListing, readAnnouncements } from "../../../src/commands/publish-init";

const A = "a".repeat(64);
const B = "b".repeat(64);
const SITE = "https://ceremony.example";

async function file(text?: string) {
  const path = join(await mkdtemp(join(tmpdir(), "orbinum-announcements-")), "announcements.json");
  if (text !== undefined) await writeFile(path, text);
  return path;
}

describe("readAnnouncements", () => {
  it("reads a missing file as an empty list, and a valid one as it is", async () => {
    expect(await readAnnouncements(await file())).toEqual({});
    const list = { one: { site: SITE, announcement_sha256: A } };
    expect(await readAnnouncements(await file(JSON.stringify(list)))).toEqual(list);
  });

  it.each([
    ["not JSON", "{", /not JSON/],
    ["an array", "[]", /not a JSON object/],
    ["an entry without a site", JSON.stringify({ one: { announcement_sha256: A } }), /one is not/],
    ["a short hash", JSON.stringify({ one: { site: SITE, announcement_sha256: "ab" } }), /one is/],
  ])("refuses %s", async (_what, text, error) => {
    await expect(readAnnouncements(await file(text))).rejects.toThrow(error);
  });
});

describe("checkListing", () => {
  const list = { one: { site: SITE, announcement_sha256: A } };

  it("needs nothing for the same entry, and lists a new id", () => {
    expect(checkListing(list, "one", { site: SITE, announcement_sha256: A })).toBe("listed");
    expect(checkListing(list, "two", { site: SITE, announcement_sha256: B })).toBe("new");
    expect(checkListing(list, "constructor", { site: SITE, announcement_sha256: B })).toBe("new");
  });

  it("never replaces a listed hash or site", () => {
    expect(() => checkListing(list, "one", { site: SITE, announcement_sha256: B })).toThrow(
      /already lists one with SHA-256 a+ .*never replaced/,
    );
    expect(() =>
      checkListing(list, "one", { site: "https://other.example", announcement_sha256: A }),
    ).toThrow(/already lists one/);
  });
});
