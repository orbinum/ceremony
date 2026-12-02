/**
 * A circuit that ran past the client's time limit (a download or a device too slow): the turn is
 * ended so the line moves on, and what was accepted counts.
 */
import { CLIENT_TIMING } from "@orbinum-ceremony/core";

export class CircuitTooSlow extends Error {
  override readonly name = "CircuitTooSlow";

  constructor(readonly circuit: string) {
    super(
      `${circuit} took more than ${CLIENT_TIMING.circuitLimitMs / 60_000} minutes (a slow connection or device), so your turn was ended and the line moves on. Your accepted contributions count: join the line again to contribute to the rest.`,
    );
  }
}
