/**
 * A receipt read from outside (the file a contributor kept, or text they pasted): one session of
 * one ceremony, its records each valid by its schema with its chain values, every one a
 * contribution or the attestation of that session in that ceremony, and no more than a session
 * holds (one per circuit and the attestation).
 */
import { MAX_CIRCUITS } from "../../../config";
import { FormatError } from "../../../primitives/errors";
import { asArray, asCeremonyId, asHex, asOneOf, asRecord, asU32 } from "../../../primitives/schema";
import type { Receipt } from "../reads";
import type { AttestationRecord, Chained, ContributionRecord } from "../types";
import { validateChained } from "./validate-chained";

export function validateReceipt(v: unknown): Receipt {
  const o = asRecord(v, "receipt", ["ceremony_id", "anchor", "seq", "records"]);
  const anchor = asRecord(o.anchor, "receipt.anchor", ["file", "sha256"]);
  const ceremonyId = asCeremonyId(o.ceremony_id, "receipt.ceremony_id");
  const seq = asU32(o.seq, "receipt.seq");
  const records = asArray(o.records, "receipt.records", MAX_CIRCUITS + 1, 1).map((r, i) => {
    const record = validateChained(r, `receipt.records[${i}]`);
    if (record.type !== "contribution" && record.type !== "attestation") {
      throw new FormatError(`receipt.records[${i}]: not a contribution or an attestation`);
    }
    if (record.ceremony_id !== ceremonyId || record.seq !== seq) {
      throw new FormatError(`receipt.records[${i}]: belongs to another ceremony or session`);
    }
    return record as Chained<ContributionRecord | AttestationRecord>;
  });
  return {
    ceremony_id: ceremonyId,
    anchor: {
      file: asOneOf(anchor.file, "receipt.anchor.file", ["ceremony.json"] as const),
      sha256: asHex(anchor.sha256, "receipt.anchor.sha256", 32),
    },
    seq,
    records,
  };
}
