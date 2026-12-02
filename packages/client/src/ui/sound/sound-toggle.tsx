/** Turns the chimes on or off in this browser; turning them on plays one, so it is heard. */
import { useState } from "react";
import { SOUND_KEY } from "./constants";
import { playChime, unlockSound } from "./play-chime";
import { soundOn } from "./sound-on";

export function SoundToggle() {
  const [on, setOn] = useState(soundOn);
  const toggle = () => {
    try {
      localStorage.setItem(SOUND_KEY, on ? "off" : "on");
    } catch {}
    setOn(!on);
    unlockSound();
    if (!on) playChime("almost");
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={on}
      className="text-xs text-muted underline underline-offset-2 hover:text-text"
    >
      Sound alerts: {on ? "on" : "off"}
    </button>
  );
}
