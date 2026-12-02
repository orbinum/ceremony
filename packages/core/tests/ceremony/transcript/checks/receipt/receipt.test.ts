/**
 * A receipt against the published transcript: a genuine one passes every check; one changed,
 * shortened, of another ceremony or another wallet fails the check that says so; an unsigned
 * session has nothing to check for its signature; and only a session's own records read as a
 * receipt.
 */
import { describe, expect, it } from "vitest";
import {
  buildAttestationRecord,
  type Chained,
  checkReceipt,
  type PublishedTranscript,
  type Receipt,
  type ReceiptCheck,
  receiptOf,
  transcriptOf,
  validateReceipt,
} from "../../../../../src/ceremony/transcript";
import { buildAttestationPayload } from "../../../../../src/coordination/attestation";
import { FormatError } from "../../../../../src/primitives/errors";
import {
  ANNOUNCEMENT_SHA256,
  chain,
  contribution,
  contributor,
  GENESIS,
  ID,
  OPEN,
  signAttestation,
} from "../../../../support";

const CLIENT = { name: "web", version: "1.0.0", commit: "abc1234" };
const alice = contributor(1);
const bob = contributor(2);

const second = () => ({ ...contribution(2, 1, OPEN, alice), circuit: "unshield" as const });

function ceremony(signer = 1) {
  const session = chain([contribution(1, 1, OPEN, alice), second()]);
  const payload = buildAttestationPayload({
    ceremonyId: ID,
    githubId: alice.github_id,
    account: alice.account,
    seq: 1,
    records: session,
    client: CLIENT,
  });
  return chain([
    contribution(1, 1, OPEN, alice),
    second(),
    buildAttestationRecord(payload, "eip712", signAttestation(signer, payload)),
    contribution(3, 2, OPEN, bob),
  ]);
}

const published = (records: Chained[]): PublishedTranscript => ({
  ceremonyId: ID,
  announcementSha256: ANNOUNCEMENT_SHA256,
  genesis: GENESIS,
  records,
});

const receipt = (records: Chained[], seq = 1) =>
  receiptOf(transcriptOf(ID, ANNOUNCEMENT_SHA256, records), seq) as Receipt;

const verdicts = (checks: ReceiptCheck[]) => Object.fromEntries(checks.map((c) => [c.id, c.ok]));

const ALL_PASS = {
  ceremony: true,
  intact: true,
  transcript: true,
  included: true,
  session: true,
  wallet: true,
  attestation: true,
};

describe("checkReceipt", () => {
  it("passes a genuine receipt, read back from its JSON file", () => {
    const records = ceremony();
    const file = JSON.parse(JSON.stringify(receipt(records))) as unknown;
    const checks = checkReceipt(validateReceipt(file), published(records));
    expect(verdicts(checks)).toEqual(ALL_PASS);
    expect(checks.find((c) => c.id === "attestation")?.detail).toContain(alice.account);
  });

  it("has no signature to check for a session never signed", () => {
    const records = ceremony();
    expect(verdicts(checkReceipt(receipt(records, 2), published(records)))).toEqual({
      ...ALL_PASS,
      attestation: null,
    });
  });

  it("fails a changed record: its chain value no longer matches and the transcript lacks it", () => {
    const records = ceremony();
    const changed = structuredClone(receipt(records));
    Object.assign(changed.records[0] as object, { index: 9 });
    expect(verdicts(checkReceipt(changed, published(records)))).toMatchObject({
      intact: false,
      included: false,
    });
  });

  it("fails a receipt missing a record of its session", () => {
    const records = ceremony();
    const r = receipt(records);
    const short = { ...r, records: r.records.slice(0, 2) };
    expect(verdicts(checkReceipt(short, published(records)))).toMatchObject({
      intact: true,
      included: true,
      session: false,
      attestation: null,
    });
  });

  it("fails against another ceremony's transcript or announcement", () => {
    const records = ceremony();
    expect(
      verdicts(
        checkReceipt(receipt(records), {
          ...published(records),
          announcementSha256: "00".repeat(32),
        }),
      ).ceremony,
    ).toBe(false);
    expect(
      verdicts(checkReceipt(receipt(records), { ...published(records), ceremonyId: "other-1" }))
        .ceremony,
    ).toBe(false);
  });

  it("fails a transcript whose chain breaks", () => {
    const records = ceremony();
    const broken = records.map((x, i) => (i === 3 ? { ...x, seq: 7 } : x)) as Chained[];
    expect(verdicts(checkReceipt(receipt(records), published(broken))).transcript).toBe(false);
  });

  it("fails an attestation signed by another wallet than the one it names", () => {
    const records = ceremony(2);
    expect(verdicts(checkReceipt(receipt(records), published(records)))).toMatchObject({
      intact: true,
      included: true,
      attestation: false,
    });
  });
});

const good = () => JSON.parse(JSON.stringify(receipt(ceremony()))) as Record<string, any>;

describe("validateReceipt", () => {
  it("refuses what is not one session's contributions and attestation", () => {
    const records = ceremony();
    const cases = [
      { ...good(), extra: 1 },
      { ...good(), records: [] },
      { ...good(), seq: 2 },
      { ...good(), ceremony_id: "other-1" },
      { ...good(), records: [...good().records, JSON.parse(JSON.stringify(records[3]))] },
      { ...good(), anchor: { file: "other.json", sha256: ANNOUNCEMENT_SHA256 } },
      "not a receipt",
    ];
    for (const c of cases) expect(() => validateReceipt(c)).toThrow(FormatError);
  });
});
