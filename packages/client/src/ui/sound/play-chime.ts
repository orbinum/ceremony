/**
 * Chimes synthesized with Web Audio, so the page ships no sound files. A browser lets a page make
 * sound only after a click or a key on it: `unlockSound`, called from such an event, opens the
 * audio context; until then, and while chimes are off, `playChime` does nothing. A chime that
 * cannot play now is dropped, never queued to sound late.
 */
import { ATTACK_S, CHIMES, HARMONICS, NOTE_PEAK } from "./constants";
import { soundOn } from "./sound-on";
import type { Chime } from "./types";

let context: AudioContext | null = null;

export function unlockSound() {
  if (typeof AudioContext === "undefined") return;
  context ??= new AudioContext();
  if (context.state === "suspended") void context.resume().catch(() => undefined);
}

export function playChime(chime: Chime) {
  if (context?.state !== "running" || !soundOn()) return;
  const at = context.currentTime + 0.02;
  for (const n of CHIMES[chime]) note(context, at + n.start, n.freq, n.decay);
}

function note(ctx: AudioContext, t: number, freq: number, decay: number) {
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(0, t);
  envelope.gain.linearRampToValueAtTime(NOTE_PEAK, t + ATTACK_S);
  envelope.gain.setTargetAtTime(0, t + ATTACK_S, decay);
  envelope.connect(ctx.destination);
  const end = t + ATTACK_S + decay * 9;
  for (const h of HARMONICS) {
    const osc = ctx.createOscillator();
    const level = ctx.createGain();
    osc.frequency.value = freq * h.multiple;
    level.gain.value = h.level;
    osc.connect(level).connect(envelope);
    osc.start(t);
    osc.stop(end);
  }
}
