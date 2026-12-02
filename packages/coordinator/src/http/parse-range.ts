/**
 * A request's `Range`, when it asks for one span of bytes in the only forms a resuming download
 * sends (`bytes=<from>-` or `bytes=<from>-<to>`); anything else (several spans, a suffix, another
 * unit) is ignored, and the whole file is served, as HTTP allows.
 */
import type { ByteRange } from "../storage";

const SPAN = /^bytes=(\d{1,15})-(\d{0,15})$/;

export function parseRange(header: string | undefined): ByteRange | null {
  const m = header === undefined ? null : SPAN.exec(header.trim());
  if (!m) return null;
  const offset = Number(m[1]);
  if (m[2] === "") return { offset };
  const last = Number(m[2]);
  return last < offset ? null : { offset, length: last - offset + 1 };
}
