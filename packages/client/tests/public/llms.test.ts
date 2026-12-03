/**
 * The runbook for AI agents (`public/llms.txt`): plain ASCII; it installs the latest release of the
 * client, never a branch or a fixed version; and it never lets the token or the announcement hash
 * come from where they must not: the hash is read from the release's `announcements.json`, whose
 * every entry is a SHA-256, and the site's ceremony id reaches that lookup only as data.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const text = readFileSync(new URL("../../public/llms.txt", import.meta.url), "utf8");
const announcements = JSON.parse(
  readFileSync(new URL("../../../../announcements.json", import.meta.url), "utf8"),
) as Record<string, { site: string; announcement_sha256: string }>;

describe("llms.txt", () => {
  it("installs the latest release tag, with the lockfile's exact dependencies", () => {
    expect(text).toContain(
      "git ls-remote --tags --refs --sort=-version:refname https://github.com/orbinum/ceremony 'v*'",
    );
    expect(text).toContain(
      'git clone --depth 1 --branch "$TAG" https://github.com/orbinum/ceremony',
    );
    expect(text).toContain("pnpm install --frozen-lockfile");
    expect(text).not.toMatch(/--branch v\d|\{\{|@latest/);
  });

  it("is plain ASCII text", () => {
    expect([...text].every((c) => c === "\n" || (c >= " " && c <= "~"))).toBe(true);
  });

  it("keeps the token out of the conversation and the command line, and the hash off this site", () => {
    expect(text).toContain("read -rs T");
    expect(text).toContain('ORBINUM_CEREMONY_TOKEN="$(cat "$HOME/.orbinum-ceremony-token")"');
    expect(text).toContain('rm -f "$HOME/.orbinum-ceremony-token"');
    expect(text).toContain("Never take it from this site");
    expect(text).toContain('Untick "Start my turn automatically"');
  });

  it("reads the announcement hash from the release, never running the site's ceremony id as code", () => {
    expect(text).toContain('require("./announcements.json")[process.env.CEREMONY_ID]');
    expect(text).toContain('--announcement-sha256 "$ANNOUNCEMENT_SHA256"');
    expect(text).not.toMatch(/\['\$CEREMONY_ID'\]/);
  });

  it("lists every announced ceremony with its site and a SHA-256", () => {
    expect(Object.keys(announcements)).toContain("orbinum-testnet-public-1");
    for (const entry of Object.values(announcements)) {
      expect(entry.site).toMatch(/^https:\/\/[a-z0-9.-]+$/);
      expect(entry.announcement_sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
