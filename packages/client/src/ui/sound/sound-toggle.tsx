/**
 * Turns the chimes on or off in this browser, as a speaker that is crossed out when off; turning
 * them on plays one, so it is heard. It says when they play, so the line's step need not.
 */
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
      className="inline-flex min-w-0 items-center gap-2 text-left text-xs text-muted hover:text-text"
    >
      <svg
        viewBox="0 0 24 24"
        className={`h-4 w-4 shrink-0 ${on ? "text-accent" : ""}`}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M11 5 6 9H3v6h3l5 4V5Z" />
        {on ? (
          <path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" />
        ) : (
          <path d="m16 9 6 6m0-6-6 6" />
        )}
      </svg>
      <span>
        <span className="font-medium text-text">Sound alerts {on ? "on" : "off"}</span>
        <span className="hidden sm:inline"> · at 3 turns left and on your turn</span>
      </span>
    </button>
  );
}
