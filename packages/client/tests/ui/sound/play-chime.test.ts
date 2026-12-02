/**
 * The chimes on a stand-in AudioContext that records each note's oscillators: nothing sounds before
 * a gesture unlocks the context or while chimes are off; "almost" plays G5 then C6, "turn" the C
 * major chord up to C6, each note with its two harmonics.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

class FakeContext {
  static started: number[] = [];
  state = "running";
  currentTime = 0;
  destination = {};
  async resume() {}
  createGain() {
    return {
      gain: { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, setTargetAtTime() {} },
      connect: (n: unknown) => n,
    };
  }
  createOscillator() {
    const osc = {
      frequency: { value: 0 },
      connect: (n: unknown) => n,
      start: () => FakeContext.started.push(osc.frequency.value),
      stop() {},
    };
    return osc;
  }
}

const store = new Map<string, string>();
const sound = () => import("../../../src/ui");
const fundamentals = () => FakeContext.started.filter((_, i) => i % 3 === 0);

beforeEach(() => {
  vi.resetModules();
  FakeContext.started = [];
  store.clear();
  vi.stubGlobal("AudioContext", FakeContext);
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  });
});

afterEach(() => vi.unstubAllGlobals());

describe("playChime", () => {
  it("is silent until a gesture unlocks the sound", async () => {
    const { playChime } = await sound();
    playChime("turn");
    expect(FakeContext.started).toEqual([]);
  });

  it("plays each chime's notes, each with its harmonics", async () => {
    const { playChime, unlockSound } = await sound();
    unlockSound();
    playChime("almost");
    expect(fundamentals()).toEqual([783.99, 1046.5]);
    expect(FakeContext.started.slice(0, 3)).toEqual([783.99, 783.99 * 2, 783.99 * 3]);
    FakeContext.started = [];
    playChime("turn");
    expect(fundamentals()).toEqual([523.25, 659.25, 783.99, 1046.5]);
  });

  it("is silent while chimes are off in this browser", async () => {
    store.set("sound", "off");
    const { playChime, unlockSound } = await sound();
    unlockSound();
    playChime("turn");
    expect(FakeContext.started).toEqual([]);
  });
});
