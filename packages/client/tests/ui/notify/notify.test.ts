/**
 * A notification about one's turn: only while the tab is hidden and once granted, tagged so a newer
 * one replaces the last, and nothing thrown where the browser refuses page notifications.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { notify } from "../../../src/ui";

const shown: { title: string; options: NotificationOptions }[] = [];

function stub(permission: NotificationPermission, hidden: boolean, throws = false) {
  shown.length = 0;
  class FakeNotification {
    static permission = permission;
    constructor(title: string, options: NotificationOptions) {
      if (throws) throw new TypeError("Illegal constructor");
      shown.push({ title, options });
    }
    addEventListener() {}
  }
  vi.stubGlobal("Notification", FakeNotification);
  vi.stubGlobal("window", { Notification: FakeNotification, focus() {} });
  vi.stubGlobal("document", { hidden });
}

afterEach(() => vi.unstubAllGlobals());

describe("notify", () => {
  it("shows a tagged notification while hidden and granted, kept on screen when urgent", () => {
    stub("granted", true);
    notify("It's your turn", "Start within 30 seconds.", true);
    expect(shown).toEqual([
      {
        title: "It's your turn",
        options: {
          body: "Start within 30 seconds.",
          tag: "orbinum-ceremony-line",
          requireInteraction: true,
        },
      },
    ]);
  });

  it("stays quiet in view, without permission, and where the browser refuses", () => {
    stub("granted", false);
    notify("a", "b");
    expect(shown).toEqual([]);
    for (const permission of ["default", "denied"] as const) {
      stub(permission, true);
      notify("a", "b");
      expect(shown).toEqual([]);
    }
    stub("granted", true, true);
    expect(() => notify("a", "b")).not.toThrow();
  });
});
