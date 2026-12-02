/**
 * Chimes, and system notifications while the tab is hidden, for someone in line who may not be
 * looking at the page: once when three turns or fewer are left before theirs, and once when their
 * turn comes. A browser allows sound only after a click or a key on the page, so any of them
 * unlocks it.
 */
import { useEffect } from "react";
import { notify, playChime, unlockSound } from "../../../ui";
import { QUEUE_RULES } from "@orbinum-ceremony/core";
import { ALMOST_POSITION } from "./constants";

const CLAIM_S = QUEUE_RULES.claimWindowMs / 1000;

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
    if (!almost) return;
    playChime("almost");
    notify("Almost your turn", "Three turns or fewer before yours. Keep the ceremony tab open.");
  }, [almost]);

  useEffect(() => {
    if (!turnWaiting) return;
    playChime("turn");
    notify("It's your turn", `Start within ${CLAIM_S} seconds in the ceremony tab.`, true);
  }, [turnWaiting]);
}
