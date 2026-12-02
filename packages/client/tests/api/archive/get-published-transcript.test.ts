/**
 * What a receipt is checked against: the ceremony's announcement hash and chain root from its
 * archived `ceremony.json`, and its transcript from the archive once finished, or from
 * `/api/transcript` while it is the current one; nothing for a ceremony this network never ran.
 */
import {
  buildAnnouncement,
  chainGenesis,
  CIRCUITS_REPO_URL,
  parseAnnouncement,
  serializeJson,
  sha256Hex,
  transcriptOf,
  utf8,
} from "@orbinum-ceremony/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getPublishedTranscript } from "../../../src/api";

const announcementOf = (id: string) =>
  serializeJson(
    buildAnnouncement({
      ceremonyId: id,
      network: "testnet",
      initSha256: "ab".repeat(32),
      circuitsSource: { repo: CIRCUITS_REPO_URL, tag: "v0.17.1", commit: "e".repeat(40) },
      minContributions: 2,
      open: new Date("2026-12-01T00:00:00.000Z"),
      close: new Date("2026-12-04T00:00:00.000Z"),
      beaconDelaySeconds: 3600,
    }),
  );

const asked: string[] = [];

function serve(files: Record<string, string>) {
  asked.length = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const path = String(input);
    asked.push(path);
    const body = files[path];
    return body === undefined
      ? Response.json(
          { error: { code: "not-found", message: "no such artifact" } },
          { status: 404 },
        )
      : new Response(body);
  });
}

const index = JSON.stringify({ current: "public-1", ceremonies: ["old-1", "public-1"] });

afterEach(() => vi.restoreAllMocks());

describe("getPublishedTranscript", () => {
  it("reads the current ceremony's records live until it is finished", async () => {
    const text = announcementOf("public-1");
    serve({
      "/api/archive": index,
      "/archive/public-1/ceremony.json": text,
      "/api/transcript": JSON.stringify({ chainGenesis: "00".repeat(32), records: [] }),
    });
    expect(await getPublishedTranscript("public-1")).toEqual({
      ceremonyId: "public-1",
      announcementSha256: sha256Hex(utf8(text)),
      genesis: chainGenesis("public-1", parseAnnouncement(text)),
      records: [],
    });
    expect(asked).toContain("/api/transcript");
  });

  it("reads a finished ceremony's transcript from the archive", async () => {
    const text = announcementOf("old-1");
    const sha = sha256Hex(utf8(text));
    serve({
      "/api/archive": index,
      "/archive/old-1/ceremony.json": text,
      "/archive/old-1/transcript.json": JSON.stringify(transcriptOf("old-1", sha, [])),
    });
    expect(await getPublishedTranscript("old-1")).toMatchObject({
      ceremonyId: "old-1",
      records: [],
    });
    expect(asked).not.toContain("/api/transcript");
  });

  it("has nothing for a ceremony this network never ran, and fails on a missing finished one", async () => {
    serve({ "/api/archive": index });
    expect(await getPublishedTranscript("other-9")).toBeNull();
    serve({ "/api/archive": index, "/archive/old-1/ceremony.json": announcementOf("old-1") });
    await expect(getPublishedTranscript("old-1")).rejects.toThrow("no such artifact");
  });
});
