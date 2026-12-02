/**
 * What a receipt of ceremony `id` is checked against, as this site publishes it: the
 * announcement's SHA-256 and the chain value it roots, and the transcript's records, each
 * validated. The finished transcript is read from the archive; the current ceremony's, until it
 * is finalized, from `/api/transcript`. Null when this network never ran that ceremony.
 */
import {
  CEREMONY_LAYOUT,
  chainGenesis,
  fromUtf8,
  parseAnnouncement,
  parseJsonText,
  type PublishedTranscript,
  sha256Hex,
  validateChained,
  validateTranscript,
} from "@orbinum-ceremony/core";
import { ApiError, call, getBytes } from "../http";
import { archivedFile } from "./archived-file";

async function recordsOf(id: string, current: boolean) {
  try {
    const bytes = await getBytes(archivedFile(id, CEREMONY_LAYOUT.transcript));
    return validateTranscript(parseJsonText(fromUtf8(bytes), "transcript.json")).records;
  } catch (error) {
    if (!current || !(error instanceof ApiError) || error.status !== 404) throw error;
  }
  const live = await call<{ records: unknown[] }>("GET", "/api/transcript");
  return live.records.map((r, i) => validateChained(r, `transcript.records[${i}]`));
}

export async function getPublishedTranscript(id: string): Promise<PublishedTranscript | null> {
  const index = await call<{ current: string | null; ceremonies: string[] }>("GET", "/api/archive");
  if (!index.ceremonies.includes(id)) return null;
  const bytes = await getBytes(archivedFile(id, CEREMONY_LAYOUT.announcement));
  const announcement = parseAnnouncement(fromUtf8(bytes));
  return {
    ceremonyId: announcement.ceremony_id,
    announcementSha256: sha256Hex(bytes),
    genesis: chainGenesis(announcement.ceremony_id, announcement),
    records: await recordsOf(id, id === index.current),
  };
}
