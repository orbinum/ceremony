/**
 * The runbook for AI agents (`public/llms.txt`): plain ASCII; it installs the latest release of the
 * client, never a branch or a fixed version; and it never lets the token or the announcement hash
 * come from where they must not.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const text = readFileSync(new URL("../../public/llms.txt", import.meta.url), "utf8");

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
});
