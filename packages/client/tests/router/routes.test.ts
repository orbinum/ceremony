/**
 * The routes: the ceremony at the root, the archive at `/archive`, the receipt check at `/verify`
 * (its page loaded when visited), not-found everywhere else, and an error element above every page.
 */
import { matchRoutes } from "react-router";
import { describe, expect, it } from "vitest";
import { routes } from "../../src/router/routes";

const leaf = (path: string) => matchRoutes(routes, path)?.at(-1)?.route.path;

describe("routes", () => {
  it("shows the ceremony at the root, the archive at /archive and not-found elsewhere", () => {
    expect(leaf("/")).toBe("/");
    expect(leaf("/archive")).toBe("/archive");
    expect(leaf("/verify")).toBe("/verify");
    for (const path of ["/nope", "/admin", "/a/b/c", "/%2e%2e/x", "/archive/x"]) {
      expect(leaf(path)).toBe("*");
    }
  });

  it("loads the receipt check's page when /verify is visited", async () => {
    const route = matchRoutes(routes, "/verify")?.at(-1)?.route;
    const lazy = route?.lazy as (() => Promise<{ Component: unknown }>) | undefined;
    expect(typeof (await lazy?.())?.Component).toBe("function");
  });

  it("has an error element above every page", () => {
    expect(routes[0]?.errorElement).toBeDefined();
  });
});
