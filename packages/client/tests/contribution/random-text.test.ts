/** The turn's random extra randomness: the length asked for, from its own alphabet, never twice. */
import { describe, expect, it } from "vitest";
import { randomText } from "../../src/contribution";

describe("randomText", () => {
  it("draws distinct strings of the asked length from an unambiguous alphabet", () => {
    const a = randomText();
    expect(a).toMatch(/^[A-HJ-NP-Za-km-z2-9]{48}$/);
    expect(randomText(12)).toHaveLength(12);
    expect(new Set(Array.from({ length: 50 }, () => randomText())).size).toBe(50);
  });
});
