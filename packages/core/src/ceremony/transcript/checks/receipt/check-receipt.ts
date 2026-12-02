/**
 * A receipt against the transcript a site publishes: of that ceremony and announcement; each
 * record's own chain link intact (the record is the one its chain value names); the transcript's
 * chain intact from the announcement's root; every record in the transcript, identical; the whole
 * session, so nothing of it is missing; each contribution's wallet link signed by that wallet; and
 * the attestation, when there is one, signed by the wallet over exactly the session's
 * contributions. It proves no more than the transcript it is given: a site could publish another
 * transcript, which only the announcement's hash, published on Orbinum's own channels, rules out.
 */
import { FormatError } from "../../../../primitives/errors";
import { canonicalJson } from "../../../../primitives/hashing";
import { linkPayloadOf, verifyAttestation, verifyLink } from "../../../identity";
import { nextChain, verifyChain } from "../../chain";
import { attestedContributionsOf, type Receipt } from "../../reads";
import type { Chained, ContributionRecord, TranscriptRecord } from "../../types";
import type { PublishedTranscript, ReceiptCheck } from "./types";

const withoutChain = ({ prev_chain: _p, chain: _c, ...record }: Chained): TranscriptRecord =>
  record as TranscriptRecord;

function linked(r: Chained): boolean {
  try {
    return nextChain(r.prev_chain, withoutChain(r)) === r.chain;
  } catch (error) {
    if (error instanceof FormatError) return false;
    throw error;
  }
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export function checkReceipt(receipt: Receipt, published: PublishedTranscript): ReceiptCheck[] {
  const { seq, records } = receipt;
  const checks: ReceiptCheck[] = [];
  const sameCeremony =
    receipt.ceremony_id === published.ceremonyId &&
    receipt.anchor.sha256 === published.announcementSha256;
  checks.push({
    id: "ceremony",
    ok: sameCeremony,
    detail: sameCeremony
      ? `Ceremony ${receipt.ceremony_id}, announcement ${receipt.anchor.sha256}`
      : `The receipt is of ${receipt.ceremony_id} (announcement ${receipt.anchor.sha256}), the transcript of ${published.ceremonyId} (announcement ${published.announcementSha256})`,
  });

  const broken = records.filter((r) => !linked(r)).length;
  checks.push({
    id: "intact",
    ok: broken === 0,
    detail:
      broken === 0
        ? `Each of its ${plural(records.length, "record")} matches its chain value`
        : `${plural(broken, "record")} no longer ${broken === 1 ? "matches its" : "match their"} chain value: the receipt was changed`,
  });

  const chain = verifyChain(published.records, published.genesis);
  checks.push({
    id: "transcript",
    ok: chain.ok,
    detail: chain.ok
      ? `${plural(published.records.length, "record")}, chained from the announcement`
      : `The chain breaks at record ${chain.position}`,
  });

  const byChain = new Map(published.records.map((r) => [r.chain, r]));
  const missing = records.filter((r) => {
    const found = byChain.get(r.chain);
    return !found || canonicalJson(found) !== canonicalJson(r);
  }).length;
  checks.push({
    id: "included",
    ok: missing === 0,
    detail:
      missing === 0
        ? "Every record of the receipt is in the transcript, unchanged"
        : `${plural(missing, "record")} of the receipt ${missing === 1 ? "is" : "are"} not in the transcript`,
  });

  const session = published.records.filter(
    (r) => (r.type === "contribution" || r.type === "attestation") && r.seq === seq,
  );
  const ours = new Set(records.map((r) => r.chain));
  const whole = session.length === ours.size && session.every((r) => ours.has(r.chain));
  checks.push({
    id: "session",
    ok: whole,
    detail: whole
      ? `Session #${seq}: ${plural(session.length, "record")}, all in the receipt`
      : `The transcript holds ${plural(session.length, "record")} of session #${seq}, the receipt ${records.length}`,
  });

  const contributions = records.filter(
    (r): r is Chained<ContributionRecord> => r.type === "contribution",
  );
  const identified = contributions.filter((r) => r.identity !== null && r.link_sig !== null);
  const badLinks = identified.filter(
    (r) =>
      r.identity === null ||
      r.link_sig === null ||
      !verifyLink(r.identity.scheme, linkPayloadOf(r.ceremony_id, r.identity), r.link_sig),
  ).length;
  const wallet = identified[0]?.identity;
  checks.push({
    id: "wallet",
    ok: identified.length === 0 ? null : badLinks === 0,
    detail:
      identified.length === 0
        ? "No contribution names a wallet"
        : badLinks === 0
          ? `@${wallet?.github_login} linked ${wallet?.account} by its signature`
          : `${plural(badLinks, "wallet link signature")} ${badLinks === 1 ? "does" : "do"} not verify`,
  });

  const attestation = records.find((r) => r.type === "attestation");
  if (!attestation) {
    checks.push({
      id: "attestation",
      ok: null,
      detail: "Not signed: the contributions count, without the wallet's signature",
    });
  } else {
    const { payload, scheme, signature } = attestation;
    const covered = attestedContributionsOf(records, seq, payload.github_id);
    const signed = verifyAttestation(scheme, payload, signature);
    const exact =
      covered.length > 0 &&
      canonicalJson(covered) === canonicalJson(payload.contributions) &&
      contributions
        .filter((c) => c.identity?.github_id === payload.github_id)
        .every((c) => c.identity?.account === payload.account && c.identity.scheme === scheme);
    checks.push({
      id: "attestation",
      ok: signed && exact,
      detail: !signed
        ? "The signature does not verify"
        : !exact
          ? "Signed, but not over exactly the session's contributions"
          : `Signed by ${payload.account} over its ${plural(covered.length, "contribution")}`,
    });
  }
  return checks;
}
