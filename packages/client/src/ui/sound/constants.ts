/**
 * The chimes, as soft bell notes: each a sine with two quiet harmonics, an 8 ms attack and an
 * exponential decay (`decay`, its time constant in seconds), started `start` seconds in. "almost"
 * rises a fourth (G5, C6); "turn" climbs the C major chord to C6 and holds the last note. The
 * browser storage key keeps whether they are on.
 */
import type { Chime } from "./types";

export const SOUND_KEY = "sound";

export const CHIMES: Record<Chime, readonly { start: number; freq: number; decay: number }[]> = {
  almost: [
    { start: 0, freq: 783.99, decay: 0.35 },
    { start: 0.16, freq: 1046.5, decay: 0.55 },
  ],
  turn: [
    { start: 0, freq: 523.25, decay: 0.4 },
    { start: 0.12, freq: 659.25, decay: 0.4 },
    { start: 0.24, freq: 783.99, decay: 0.45 },
    { start: 0.36, freq: 1046.5, decay: 0.9 },
  ],
};

export const HARMONICS: readonly { multiple: number; level: number }[] = [
  { multiple: 1, level: 1 },
  { multiple: 2, level: 0.18 },
  { multiple: 3, level: 0.05 },
];

export const NOTE_PEAK = 0.1;

export const ATTACK_S = 0.008;
