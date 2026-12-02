/**
 * Chimes for someone in line who may not be looking at the page: once when three turns or fewer
 * are left before theirs, and once when their turn comes. A browser allows sound only after a
 * click or a key on the page, so any of them unlocks it.
 */
import { useEffect } from "react";
import { playChime, unlockSound } from "../../../ui";
import { ALMOST_POSITION } from "./constants";

export function useQueueChimes(position: number | null, turnWaiting: boolean) {
  const almost = position !== null && position <= ALMOST_POSITION;

  useEffect(() => {
    window.addEventListener("pointerdown", unlockSound);
    window.addEventListener("keydown", unlockSound);
    return () => {
      window.removeEventListener("pointerdown", unlockSound);
      window.removeEventListener("keydown", unlockSound);
    };
  }, []);

  useEffect(() => {
    if (almost) playChime("almost");
  }, [almost]);

  useEffect(() => {
    if (turnWaiting) playChime("turn");
  }, [turnWaiting]);
}
