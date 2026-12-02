/**
 * Step 1 waits for the session and the ceremony's status before it offers anything. Once an
 * account has contributed, step 5 is done only when its session is signed: one that ended unsigned
 * (run by the CLI) keeps step 5 open; once it is done, the receipt can be downloaded again.
 */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Me } from "../../../../src/api";
import { Journey } from "../../../../src/pages/home/journey";
import { NOT_ANNOUNCED } from "../../../../src/pages/home/text";

const render = (me: Me | null | undefined, announced: boolean | undefined) =>
  renderToStaticMarkup(
    createElement(Journey, { me, config: undefined, announced, reloadMe: () => {} }),
  );

describe("the sign-in step", () => {
  it("shows a placeholder, not a sign-in, while the session or the status is loading", () => {
    for (const [me, announced] of [
      [undefined, undefined],
      [undefined, true],
      [null, undefined],
    ] as const) {
      const html = render(me, announced);
      expect(html).toContain('aria-busy="true"');
      expect(html).not.toContain('href="/auth/github"');
      expect(html).not.toContain(NOT_ANNOUNCED);
    }
  });

  it("then offers the sign-in, or says the ceremony is not announced yet", () => {
    expect(render(null, true)).toContain('href="/auth/github"');
    const notAnnounced = render(null, false);
    expect(notAnnounced).toContain(NOT_ANNOUNCED);
    expect(notAnnounced).not.toContain('href="/auth/github"');
    expect(notAnnounced).not.toContain('aria-busy="true"');
  });
});

const contributed = (unsignedSeq: number | null): Me => ({
  ceremonyId: "test",
  githubId: 1,
  login: "alice",
  linked: {
    scheme: "sr25519",
    account: "5EtLxhm6ev8FCeo9SwAD7Fjb6S7oKDoDTNCMxXvgCaMfPk2L",
    linkedAt: 0,
    changeRefusal: "already-linked",
    unsignedSeq,
  },
});

const doneSteps = (html: string) => html.split('aria-label="done"').length - 1;

describe("the sign step after a contribution", () => {
  it("stays open while the account's session is unsigned", () => {
    const html = render(contributed(17), true);
    expect(doneSteps(html)).toBe(4);
    expect(html).toContain('aria-current="step"');
    expect(html).not.toContain("Thank you.");
    expect(html).not.toContain("Download the receipt");
  });

  it("is done once the session is signed or can no longer be", () => {
    const html = render(contributed(null), true);
    expect(doneSteps(html)).toBe(5);
    expect(html).not.toContain('aria-current="step"');
    expect(html).toContain("Thank you.");
    expect(html).toContain("Download the receipt");
  });
});
