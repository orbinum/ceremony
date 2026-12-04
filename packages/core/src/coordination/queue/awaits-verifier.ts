/**
 * Whether the ceremony is paused because the verifier failed and resumes on its own as soon as the
 * verifier answers again, every time: a pause of the verifier's never waits for the operator. A
 * verifier that answers but cannot verify costs the session in flight its turn (`infraPerSession`)
 * and, repeated, holds that identity (`maxInfraResults`), while the line keeps moving.
 */
import type { QueueState } from "./types";

export const awaitsVerifier = (s: QueueState): boolean =>
  s.phase === "PAUSED" && s.pausedBy === "verifier";
