/**
 * A SHA-256 given on the command line (64 hex characters, any case, optionally `0x`-prefixed as the
 * site shows it), returned lowercase without the prefix.
 */
import { normalizeHex } from "@orbinum-ceremony/core";
import { UsageError } from "./usage-error";

export function sha256Option(value: string, flag: string): string {
  try {
    return normalizeHex(value.replace(/^0x/i, ""), `--${flag}`, 32);
  } catch {
    throw new UsageError(`--${flag} must be a SHA-256 (64 hex characters)`);
  }
}
