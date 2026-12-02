/**
 * The page asks which build is live: the same commit, an unreadable answer or no answer changes
 * nothing; another commit marks it stale, and a hidden page reloads at once, a visible one not.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const reload = vi.fn<() => void>();
const answering = (body: unknown, ok = true) =>
  vi.fn<typeof fetch>(async () => ({ ok, json: async () => body }) as Response);
const ui = () => import("../../../src/ui");

beforeEach(() => {
  vi.resetModules();
  reload.mockClear();
  vi.stubGlobal("window", { location: { reload } });
});

afterEach(() => vi.unstubAllGlobals());

describe("checkForUpdate", () => {
  it("changes nothing for this build, a failed answer or an unreadable one", async () => {
    vi.stubGlobal("document", { hidden: true });
    const { checkForUpdate } = await ui();
    await checkForUpdate(answering({ commit: ORBINUM_CLIENT_COMMIT }));
    await checkForUpdate(answering({ commit: "0123456789ab" }, false));
    await checkForUpdate(answering({ id: 1 }));
    await checkForUpdate(vi.fn<typeof fetch>(async () => Promise.reject(new Error("offline"))));
    expect(reload).not.toHaveBeenCalled();
  });

  it("reloads a hidden page into a newer build, and asks without a cache", async () => {
    vi.stubGlobal("document", { hidden: true });
    const { checkForUpdate } = await ui();
    const fetchImpl = answering({ commit: "0123456789ab" });
    await checkForUpdate(fetchImpl);
    expect(reload).toHaveBeenCalledOnce();
    expect(fetchImpl).toHaveBeenCalledWith(expect.stringMatching(/^\/version\.json\?t=\d+$/), {
      cache: "no-store",
    });
  });

  it("leaves a visible page to its banner", async () => {
    vi.stubGlobal("document", { hidden: false });
    const { checkForUpdate } = await ui();
    await checkForUpdate(answering({ commit: "0123456789ab" }));
    expect(reload).not.toHaveBeenCalled();
  });
});
