/**
 * One check of a receipt against a published transcript: passed, failed, or null when it does not
 * apply (a session never signed, or contributions without a wallet), with the line that says why;
 * and what the receipt is checked against: the ceremony's id, its announcement's SHA-256, the chain
 * value its announcement roots, and the transcript's records.
 */
import type { Chained } from "../../types";

export interface ReceiptCheck {
  id: "ceremony" | "intact" | "transcript" | "included" | "session" | "wallet" | "attestation";
  ok: boolean | null;
  detail: string;
}

export interface PublishedTranscript {
  ceremonyId: string;
  announcementSha256: string;
  genesis: string;
  records: readonly Chained[];
}
