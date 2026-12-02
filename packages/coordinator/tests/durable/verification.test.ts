/**
 * Verifier results: applied once per job, only while the job is the slot's current verification;
 * valid, rejected, ambiguous and infra each move the queue as core says, and `infra` pauses the
 * ceremony without penalizing the contributor, until the verifier answers its health check again:
 * the alarm checks every 30 s and resumes the ceremony once.
 */
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { env } from "cloudflare:workers";
import {
  QUEUE_RULES,
  sha256Hex,
  toHex,
  type VerifierReport,
  verifyChain,
} from "@orbinum-ceremony/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { tick } from "../../src/durable/operations";
import type { Store } from "../../src/durable/store";
import {
  claimOf,
  clearBuckets,
  GENESIS_SHA256,
  GENESIS_SIZES,
  linkDirect,
  LOG,
  PRIVATE,
  PUBLIC,
  readTranscript,
  setQueue,
  setupInput,
  unwrapBuckets,
  validReport,
  wrapBucket,
} from "../support";

let n = 0;
const fresh = () => env.CEREMONY.getByName(`verification-test-${++n}`);
type Stub = ReturnType<typeof fresh>;

const BYTES = new TextEncoder().encode("a contribution");
const claim = claimOf(BYTES, GENESIS_SHA256.shield);
const upload = (patch: object = {}) => ({
  githubId: 1,
  circuit: "shield" as const,
  claim,
  size: BYTES.length,
  ...patch,
});

async function inSession(): Promise<Stub> {
  const stub = fresh();
  await stub.configure(setupInput(Date.now() - 1000, Date.now() + 86_400_000));
  await runDurableObjectAlarm(stub);
  await linkDirect(stub, 1);
  await stub.apply({ type: "join", githubId: 1 });
  await stub.apply({ type: "claim", githubId: 1 });
  return stub;
}

async function uploadShield(stub: Stub) {
  const prepared = await stub.prepareUpload(upload());
  if (!prepared.ok) throw new Error(prepared.refusal);
  await PRIVATE.put(prepared.key, BYTES);
  const r = await stub.uploaded(upload(), prepared.key);
  if (!r.ok) throw new Error(r.refusal);
  return r.spec.job;
}

const contributions = async (stub: Stub) =>
  (await readTranscript(stub)).records.filter((r) => r.type === "contribution");
const sha256Of = (o: R2Object) => toHex(o.checksums.sha256 ?? new ArrayBuffer(0));
const published = async () => ({
  zkey: await PUBLIC.head("contributions/shield/1.zkey"),
  log: await PUBLIC.head("logs/shield/1.log"),
});
const expireVerification = (stub: Stub) =>
  setQueue(stub, (s) => {
    if (s.slot) s.slot.verifyDeadline = Date.now() - 1;
  });

beforeEach(clearBuckets);
afterEach(() => vi.restoreAllMocks());

const tickWithVerifierAt = (stub: Stub, VERIFIER_URL: string) =>
  runInDurableObject(stub, async (instance) => {
    const store = (instance as unknown as { store: Store }).store;
    const deployed = store.env;
    store.env = { ...deployed, VERIFIER_URL };
    try {
      await tick(store);
    } finally {
      store.env = deployed;
    }
  });

const alarmOf = (stub: Stub) => runInDurableObject(stub, (_, state) => state.storage.getAlarm());

describe("CeremonyDO uploads", () => {
  it("bounds an upload by the head it extends and the genesis size", async () => {
    const stub = await inSession();
    const max = GENESIS_SIZES.shield + 1024;
    expect(await stub.prepareUpload(upload({ size: max + 1 }))).toEqual({
      ok: false,
      refusal: "too-large",
    });
    expect(
      await stub.prepareUpload(
        upload({ claim: { ...claim, inputSha256: "00".repeat(32) }, size: 10 }),
      ),
    ).toEqual({ ok: false, refusal: "stale-head" });
    expect(await stub.prepareUpload(upload({ githubId: 2, size: 10 }))).toEqual({
      ok: false,
      refusal: "not-your-slot",
    });
    expect(await stub.prepareUpload(upload({ size: max }))).toMatchObject({ ok: true });
  });

  it("refuses a key the turn no longer expects, and queue events that bypass verification", async () => {
    const stub = await inSession();
    expect(await stub.uploaded(upload({ size: 10 }), "verify/1/shield/2-x.zkey")).toEqual({
      ok: false,
      refusal: "busy",
    });
    expect(
      await stub.apply({
        type: "verified",
        seq: 1,
        circuit: "shield",
        attempt: 1,
        outcome: "valid",
      }),
    ).toEqual({ ok: false, refusal: "invalid-transition" });
  });
});

describe("CeremonyDO verification results", () => {
  it("accepts a valid result once: copies, record, job kept without its log", async () => {
    const stub = await inSession();
    const job = await uploadShield(stub);
    expect(await stub.report(validReport(job))).toEqual({ ok: true, status: "applied" });
    expect(await stub.report(validReport(job))).toEqual({ ok: true, status: "duplicate" });
    expect(await contributions(stub)).toHaveLength(1);
    const p = await published();
    expect([p.zkey && sha256Of(p.zkey), p.log && sha256Of(p.log)]).toEqual([
      claim.outputSha256,
      sha256Hex(new TextEncoder().encode(LOG)),
    ]);
    const stored = await stub.latestJob(1, "shield");
    expect(stored?.report).not.toHaveProperty("log");
    expect((await PRIVATE.list({ prefix: "verify/1/shield/" })).objects).toEqual([]);
    const t = await readTranscript(stub);
    expect(verifyChain(t.records, t.chainGenesis).ok).toBe(true);
  });

  it("drops a valid result that arrives after the verify deadline: no record, no artifact", async () => {
    const stub = await inSession();
    const job = await uploadShield(stub);
    await expireVerification(stub);
    expect(await stub.report(validReport(job))).toEqual({ ok: true, status: "stale" });
    expect(await contributions(stub)).toEqual([]);
    expect(await published()).toEqual({ zkey: null, log: null });
    expect((await PRIVATE.list({ prefix: "verify/1/shield/" })).objects).toEqual([]);
    const s = await stub.snapshot();
    expect(s).toMatchObject({ phase: "PAUSED", pausedBy: "verifier" });
    expect(s?.slot?.circuits[0]).toMatchObject({ status: "todo", attempts: 0, infra: 1 });
  });

  it("lets a result whose copy failed be retried, and records it once", async () => {
    const stub = await inSession();
    const job = await uploadShield(stub);
    await wrapBucket(stub, "PUBLIC", (method, key) => {
      if (method === "put" && key === "contributions/shield/1.zkey") throw new Error("R2 down");
    });
    expect(await stub.report(validReport(job))).toEqual({ ok: false, refusal: "storage" });
    await unwrapBuckets(stub);
    expect(await stub.latestJob(1, "shield")).toMatchObject({ status: "pending" });
    expect(await contributions(stub)).toEqual([]);
    expect(await stub.report(validReport(job))).toEqual({ ok: true, status: "applied" });
    expect(await contributions(stub)).toHaveLength(1);
  });

  it("treats a valid result that contradicts the job as infra, never as accepted", async () => {
    for (const contradiction of [
      (r: VerifierReport) => ({ ...r, contributionHash: "ff".repeat(64) }),
      (r: VerifierReport) => ({ ...r, log: "another log" }),
      (r: VerifierReport) => ({ ...r, job: { ...r.job, index: 2 } }),
    ]) {
      const stub = await inSession();
      const job = await uploadShield(stub);
      expect(await stub.report(contradiction(validReport(job)) as VerifierReport)).toEqual({
        ok: true,
        status: "applied",
      });
      expect(await contributions(stub)).toEqual([]);
      expect(await stub.snapshot()).toMatchObject({ phase: "PAUSED", pausedBy: "verifier" });
      expect(await published()).toEqual({ zkey: null, log: null });
    }
  });

  it("releases the session after a second infra, counting it like a no-show", async () => {
    const stub = await inSession();
    let job = await uploadShield(stub);
    await stub.report({ job, result: "infra", detail: "x" });
    await stub.applyOperator({ type: "resume" });
    job = await uploadShield(stub);
    expect(job.attempt).toBe(2);
    await stub.report({ job, result: "infra", detail: "x" });
    const s = await stub.snapshot();
    expect(s?.slot).toBeNull();
    expect(s?.identities[1]).toMatchObject({ noShows: 1, rejected: 0, banned: false });
  });

  it("gives an ambiguous result's attempt back, and keeps the ceremony open", async () => {
    const stub = await inSession();
    const job = await uploadShield(stub);
    await stub.report({ job, result: "ambiguous", detail: "x" });
    expect(await stub.snapshot()).toMatchObject({ phase: "OPEN" });
    expect((await stub.snapshot())?.slot?.circuits[0]).toMatchObject({
      status: "todo",
      attempts: 0,
    });
    expect(await uploadShield(stub)).toMatchObject({ attempt: 2, index: 1 });
  });

  it("turns a verification nobody answers into infra through the alarm", async () => {
    const stub = await inSession();
    await uploadShield(stub);
    await expireVerification(stub);
    await runDurableObjectAlarm(stub);
    expect(await stub.snapshot()).toMatchObject({ phase: "PAUSED", pausedBy: "verifier" });
    expect(await stub.latestJob(1, "shield")).toMatchObject({ status: "stale" });
    expect((await PRIVATE.list({ prefix: "verify/1/shield/" })).objects).toEqual([]);
    expect(QUEUE_RULES.infraPerSession).toBe(2);
  });

  it("consumes the turn on rejected, allows one retry, and ignores unknown jobs", async () => {
    const stub = await inSession();
    const job = await uploadShield(stub);
    expect(await stub.report({ job, result: "rejected", reason: "client-hash-mismatch" })).toEqual({
      ok: true,
      status: "applied",
    });
    expect(await stub.latestJob(1, "shield")).toMatchObject({
      status: "done",
      outcome: "rejected",
    });
    expect((await PRIVATE.list({ prefix: "verify/1/shield/1-" })).objects).toEqual([]);
    const retry = await uploadShield(stub);
    expect(retry).toMatchObject({ attempt: 2, index: 1 });
    expect(
      await stub.report({ job: { ...retry, attempt: 9 }, result: "infra", detail: "x" }),
    ).toEqual({
      ok: false,
      refusal: "unknown-job",
    });
    expect(await stub.report({ job, result: "rejected", reason: "client-hash-mismatch" })).toEqual({
      ok: true,
      status: "duplicate",
    });
    expect((await stub.snapshot())?.identities[1]?.rejected).toBe(1);
  });

  it("resumes a ceremony the verifier paused once the verifier answers again, checking every 30 s", async () => {
    const stub = await inSession();
    await uploadShield(stub);
    await expireVerification(stub);
    await runDurableObjectAlarm(stub);
    expect(await stub.snapshot()).toMatchObject({ phase: "PAUSED", pausedBy: "verifier" });
    const probe = await alarmOf(stub);
    expect(probe).toBeLessThanOrEqual(Date.now() + 30_000);
    await linkDirect(stub, 2);
    await stub.apply({ type: "join", githubId: 2 });
    expect(await alarmOf(stub)).toBeLessThanOrEqual(probe as number);

    const asked: string[] = [];
    let status = 503;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      asked.push(String(input));
      return new Response("{}", { status });
    });
    await tickWithVerifierAt(stub, "https://verifier.test");
    expect(await stub.snapshot()).toMatchObject({ phase: "PAUSED", pausedBy: "verifier" });
    status = 200;
    await tickWithVerifierAt(stub, "https://verifier.test");
    expect(asked).toEqual(["https://verifier.test/healthz", "https://verifier.test/healthz"]);
    expect(await stub.snapshot()).toMatchObject({
      phase: "OPEN",
      pausedBy: null,
      autoResumed: true,
      slot: { githubId: 1 },
    });
    const states = (await readTranscript(stub)).records.filter((r) => r.type === "state");
    expect(states.slice(-2)).toMatchObject([
      { from: "OPEN", to: "PAUSED", reason: "verifier unavailable" },
      { from: "PAUSED", to: "OPEN", reason: "verifier recovered" },
    ]);
    expect(await alarmOf(stub)).toBeGreaterThan(Date.now() + 30_000);
  });

  it("waits for the operator when the verifier fails again before anything is accepted", async () => {
    const stub = await inSession();
    await uploadShield(stub);
    await expireVerification(stub);
    await runDurableObjectAlarm(stub);
    vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response("{}"));
    await tickWithVerifierAt(stub, "https://verifier.test");
    const job = await uploadShield(stub);
    await stub.report({ job, result: "infra", detail: "x" });
    expect(await stub.snapshot()).toMatchObject({ phase: "PAUSED", autoResumed: true });
    await tickWithVerifierAt(stub, "https://verifier.test");
    expect(await stub.snapshot()).toMatchObject({ phase: "PAUSED", pausedBy: "verifier" });
    expect(await stub.applyOperator({ type: "resume" })).toMatchObject({ ok: true });
    expect((await stub.snapshot())?.autoResumed).toBeUndefined();
  });
});
