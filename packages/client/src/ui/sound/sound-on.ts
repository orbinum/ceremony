/** Whether chimes are on in this browser: on unless turned off here, and on without storage. */
import { SOUND_KEY } from "./constants";

export function soundOn(): boolean {
  try {
    return localStorage.getItem(SOUND_KEY) !== "off";
  } catch {
    return true;
  }
}
