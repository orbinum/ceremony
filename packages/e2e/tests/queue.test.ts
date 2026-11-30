/**
 * The line of a public ceremony through the real stack, with several contributors at once: the
 * order they join in is the order they get the turn, positions move up as the line moves, a turn
 * not claimed in time and a turn whose heartbeats stop both pass to the next in line, leaving
 * the line or giving up one's own turn hands it on at once, two missed turns hold an account back,
 * and a returning contributor is offered only the circuits it has not had accepted. Every turn
 * builds on the latest head, so each circuit ends as one unbroken chain that stock snarkjs
 * verifies against its genesis. The claim window and the heartbeat timeout are core's real ones
 * (30 s and 90 s), so this file takes a few minutes of waiting on top of the verifications.
 */
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import {
  type Chained,
  type CircuitName,
  type ContributionRecord,
  QUEUE_RULES,
  verifyChain,
} from "@orbinum-ceremony/core";
import { verifyFromInit } from "@orbinum-ceremony/verifier";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Contributor, type Stack, startStack } from "./support";

const CIRCUITS: CircuitName[] = ["shield", "unshield", "transfer"];
const PTAU = process.env.ORBINUM_PTAU;
const CEREMONY_DIR = process.env.ORBINUM_REHEARSAL_DIR;
const OPEN_FOR_MS = Number(process.env.ORBINUM_E2E_QUEUE_OPEN_FOR_MS ?? 40 * 60_000);
const NO_SHOW_MS = QUEUE_RULES.claimWindowMs;
const DROPPED_MS = QUEUE_RULES.heartbeatMs * QUEUE_RULES.missedHeartbeats;
const MARGIN_MS = 30_000;

const positions = async (...cs: Contributor[]) =>
  Promise.all(cs.map(async (x) => (await x.me()).position as number | null));
const enter = async (x: Contributor) => x.call("POST", "/api/queue/join");

describe.skipIf(!PTAU || !CEREMONY_DIR)(
  "the line, with many contributors",
  { timeout: 2_400_000 },
  () => {
    let stack: Stack;
    let base = "";
    const ptau = PTAU as string;
    const people: Contributor[] = [];
    const owners = new Map<number, number>();
    const signed: number[] = [];
    const person = (id: number) => {
      const c = new Contributor(base, stack.ceremonyId, id, "browser", stack.work, () =>
        stack.verifier.stderr(),
      );
      people.push(c);
      return c;
    };
    let a: Contributor,
      b: Contributor,
      c: Contributor,
      d: Contributor,
      e: Contributor,
      f: Contributor;

    const status = async () =>
      (await (await fetch(`${base}/api/status`)).json()) as {
        phase: string;
        queued: number;
        active: boolean;
        sessions: number;
        contributors: number;
      };
    const transcript = async () =>
      (await (await fetch(`${base}/api/transcript`)).json()) as {
        chainGenesis: string;
        records: Chained[];
      };
    const contributions = async () =>
      (await transcript()).records.filter(
        (r): r is Chained<ContributionRecord> => r.type === "contribution",
      );
    async function contributeAll(x: Contributor): Promise<Record<string, number>> {
      const offered = ((await x.me()).slot.circuits as { circuit: CircuitName }[]).map(
        (o) => o.circuit,
      );
      const seq = await x.claim();
      owners.set(seq, x.githubId);
      const indices: Record<string, number> = {};
      try {
        for (const circuit of offered) {
          const result = await x.contributeTo(circuit);
          expect(result).toMatchObject({ status: "valid" });
          indices[circuit] = result.index as number;
        }
        await x.attest(seq, await contributions());
        signed.push(seq);
      } finally {
        x.end();
      }
      return indices;
    }

    beforeAll(async () => {
      stack = await startStack(CEREMONY_DIR as string, ptau, OPEN_FOR_MS);
      base = stack.coordinator.url;
      [a, b, c, d, e, f] = [
        person(601),
        person(602),
        person(603),
        person(604),
        person(605),
        person(606),
      ];
      for (const x of people) await x.link();
    }, 600_000);

    afterAll(async () => {
      for (const x of people) x.end();
      await stack?.stop();
    });

    it("gives the turn to the first to join, and lines up the rest in the order they joined", async () => {
      await enter(a);
      const first = await a.me();
      expect(first.position).toBeNull();
      expect(first.slot).toMatchObject({ claimed: false });
      expect(first.slot.circuits.map((x: { circuit: string }) => x.circuit)).toEqual(CIRCUITS);
      await enter(b);
      await enter(c);
      expect(await positions(b, c)).toEqual([1, 2]);

      await Promise.all([d, e, f].map(enter));
      const together = await positions(d, e, f);
      expect(together.toSorted()).toEqual([3, 4, 5]);

      expect((await b.request("POST", "/api/queue/join")).body.error?.code).toBe("already-queued");
      expect((await a.request("POST", "/api/queue/join")).body.error?.code).toBe("already-queued");
      expect((await b.request("POST", "/api/session/claim")).status).toBe(409);
      expect(await status()).toMatchObject({ phase: "OPEN", queued: 5, active: true, sessions: 1 });
    });

    it("passes a turn nobody claims to the next in line once the claim window ends", async () => {
      const claimBy = (await a.me()).slot.claimBy as number;
      const next = await b.waitForTurn(NO_SHOW_MS + MARGIN_MS);
      expect(Date.now()).toBeGreaterThanOrEqual(claimBy);
      expect(next.slot).toMatchObject({ claimed: false });
      expect(await a.me()).toMatchObject({ position: null, slot: null });
      expect((await a.request("POST", "/api/session/claim")).status).toBe(409);
      expect(await positions(c)).toEqual([1]);
      expect(await status()).toMatchObject({ queued: 4, active: true, sessions: 2 });

      await enter(a);
      expect(await positions(a)).toEqual([5]);
    });

    it("moves everyone behind up when someone leaves the line", async () => {
      const [eBefore, fBefore] = await positions(e, f);
      await d.call("POST", "/api/queue/leave");
      expect(await d.me()).toMatchObject({ position: null, slot: null });
      const [eAfter, fAfter] = await positions(e, f);
      expect(eAfter).toBe((eBefore as number) - 1);
      expect(fAfter).toBe((fBefore as number) - 1);
      expect(await positions(c, a)).toEqual([1, 4]);
      expect(await status()).toMatchObject({ queued: 4 });
    });

    it("keeps what a turn had accepted when its heartbeats stop, and passes the turn on", async () => {
      const seq = await b.claim();
      owners.set(seq, b.githubId);
      expect(await b.contributeTo("shield")).toMatchObject({ status: "valid", index: 1 });
      expect(await c.me()).toMatchObject({ position: 1, slot: null });
      b.end();
      const lastBeat = Date.now();

      const next = await c.waitForTurn(DROPPED_MS + MARGIN_MS);
      expect(Date.now() - lastBeat).toBeGreaterThan(DROPPED_MS - QUEUE_RULES.heartbeatMs);
      expect(next.slot.circuits.map((x: { circuit: string }) => x.circuit)).toEqual(CIRCUITS);
      expect(await b.me()).toMatchObject({ position: null, slot: null });
      expect((await b.request("POST", "/api/session/heartbeat")).status).toBeGreaterThanOrEqual(
        400,
      );
      const kept = await contributions();
      expect(kept.map((r) => [r.seq, r.circuit, r.index])).toEqual([[seq, "shield", 1]]);

      await enter(b);
      expect(await positions(b)).toEqual([4]);
    });

    it("lets each turn build on the latest head while the rest of the line waits", async () => {
      const waiting = [e, f, a, b];
      const before = await positions(...waiting);
      expect(before.toSorted()).toEqual([1, 2, 3, 4]);
      expect(await contributeAll(c)).toEqual({ shield: 2, unshield: 1, transfer: 1 });

      let eIndices: Record<string, number> = {};
      let fAfter: Record<string, any> = {};
      const turnOfE = async () => {
        await e.waitForTurn(MARGIN_MS);
        eIndices = await contributeAll(e);
      };
      const turnOfF = async () => {
        await f.waitForTurn(MARGIN_MS);
        await f.claim();
        f.end();
        await f.call("POST", "/api/queue/leave");
        fAfter = await f.me();
      };
      const eFirst = (before[0] as number) < (before[1] as number);
      for (const turn of eFirst ? [turnOfE, turnOfF] : [turnOfF, turnOfE]) await turn();
      expect(eIndices).toEqual({ shield: 3, unshield: 2, transfer: 2 });
      expect(fAfter).toMatchObject({ position: null, slot: null });
      expect((await c.request("POST", "/api/queue/join")).body.error?.code).toBe("nothing-left");
      expect((await e.request("POST", "/api/queue/join")).body.error?.code).toBe("nothing-left");
    });

    it("holds an account back after two missed turns", async () => {
      await a.waitForTurn(MARGIN_MS);
      await b.waitForTurn(NO_SHOW_MS + MARGIN_MS);
      expect(await a.me()).toMatchObject({ position: null, slot: null });
      expect((await a.request("POST", "/api/queue/join")).body.error?.code).toBe("cooldown");
    });

    it("offers a returning contributor only the circuits it has not had accepted", async () => {
      const offered = (await b.me()).slot.circuits.map((x: { circuit: string }) => x.circuit);
      expect(offered).toEqual(["unshield", "transfer"]);
      expect(await contributeAll(b)).toEqual({ unshield: 3, transfer: 3 });
      expect((await b.request("POST", "/api/queue/join")).body.error?.code).toBe("nothing-left");
      expect(await status()).toMatchObject({
        phase: "OPEN",
        queued: 0,
        active: false,
        sessions: 7,
        contributors: 3,
      });
    });

    it("ends with one unbroken chain per circuit, each contributor once per circuit", async () => {
      const t = await transcript();
      expect(verifyChain(t.records, t.chainGenesis).ok).toBe(true);
      const all = await contributions();
      const by = (circuit: string) => all.filter((r) => r.circuit === circuit);
      const who = (circuit: string) => by(circuit).map((r) => owners.get(r.seq));
      expect(who("shield")).toEqual([b, c, e].map((x) => x.githubId));
      expect(who("unshield")).toEqual([c, e, b].map((x) => x.githubId));
      expect(who("transfer")).toEqual([c, e, b].map((x) => x.githubId));
      for (const circuit of CIRCUITS) {
        const chain = by(circuit);
        expect(chain.map((r) => r.index)).toEqual([1, 2, 3]);
        expect(chain.slice(1).map((r) => r.input_sha256)).toEqual(
          chain.slice(0, -1).map((r) => r.output_sha256),
        );
      }
      const attested = t.records.filter((r) => r.type === "attestation").map((r) => r.seq);
      expect(attested).toEqual(signed);
    });

    it("publishes final heads that stock snarkjs verifies against the genesis", async () => {
      for (const circuit of CIRCUITS) {
        const path = join(stack.work, `queue-${circuit}-head.zkey`);
        const response = await fetch(`${base}/artifacts/contributions/${circuit}/3.zkey`);
        expect(response.status).toBe(200);
        await writeFile(path, new Uint8Array(await response.arrayBuffer()));
        const genesis = join(CEREMONY_DIR as string, "genesis", `${circuit}.genesis.zkey`);
        expect((await verifyFromInit(genesis, ptau, path)).ok).toBe(true);
      }
    });
  },
);
