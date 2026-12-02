/**
 * What the page remembers of its place in line and what it says once the place is gone: taken out
 * while away (`absent`), the turn passed unstarted (`missed`), and nothing after a started turn,
 * before ever joining, or once the ceremony stopped.
 */
import { describe, expect, it } from "vitest";
import type { Slot } from "../../../src/api";
import { droppedOf, type LineMemory, nextMemory } from "../../../src/pages/home/journey";

const view = (patch: Partial<Slot>): Slot => ({
  phase: "OPEN",
  position: null,
  slot: null,
  ...patch,
});
const turn = (claimed: boolean) =>
  ({ seq: 7, claimed, claimBy: null, circuits: [] }) as unknown as Slot["slot"];

function replay(...views: Slot[]) {
  let last: LineMemory = null;
  for (const v of views) last = nextMemory(last, v);
  return droppedOf(last, views.at(-1));
}

describe("line memory", () => {
  it("says the page was taken out of the line while away", () => {
    expect(replay(view({ position: 4 }), view({ position: 1 }), view({}))).toBe("absent");
  });

  it("says the turn passed unstarted", () => {
    expect(replay(view({ position: 1 }), view({ slot: turn(false) }), view({}))).toBe("missed");
  });

  it("says nothing after a started turn, before ever joining, or once the ceremony stopped", () => {
    expect(replay(view({ position: 1 }), view({ slot: turn(true) }), view({}))).toBeNull();
    expect(replay(view({}))).toBeNull();
    expect(replay(view({ position: 2 }), view({ phase: "CLOSED" }))).toBeNull();
    expect(replay(view({ position: 2 }))).toBeNull();
  });

  it("keeps what it remembered while the line is not known yet", () => {
    expect(nextMemory("waiting", undefined)).toBe("waiting");
    expect(droppedOf("waiting", view({}))).toBe("absent");
    expect(droppedOf(null, view({}))).toBeNull();
  });
});
