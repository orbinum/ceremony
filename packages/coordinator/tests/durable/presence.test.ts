/**
 * Who is still in line: reading one's place and acting in line check a contributor in, and a turn
 * goes to the next one who checked in within a minute, the others leaving the line without
 * penalty; for a minute after the object starts, everyone counts as there.
 */
import { runDurableObjectAlarm, runInDurableObject } from "cloudflare:test";
import { ABSENT_AFTER_MS } from "@orbinum-ceremony/core";
import { describe, expect, it } from "vitest";
import type { Store } from "../../src/durable/store";
import { freshId, linkDirect, setupInput, stubOf } from "../support";

async function lineOf(...ids: number[]) {
  const stub = stubOf(freshId("presence"));
  await stub.configure(setupInput(Date.now() - 1000, Date.now() + 86_400_000));
  await runDurableObjectAlarm(stub);
  for (const id of ids) {
    await linkDirect(stub, id);
    await stub.apply({ type: "join", githubId: id });
  }
  return stub;
}

const storeOf = (stub: ReturnType<typeof stubOf>) =>
  runInDurableObject(stub, (instance) => (instance as unknown as { store: Store }).store);

async function age(stub: ReturnType<typeof stubOf>, gone: number[]) {
  await runInDurableObject(stub, (instance) => {
    const store = (instance as unknown as { store: Store }).store;
    store.since = Date.now() - 2 * ABSENT_AFTER_MS;
    for (const id of gone) store.seen.set(id, Date.now() - 2 * ABSENT_AFTER_MS);
  });
}

describe("presence in line", () => {
  it("gives the turn to the next one still there, and drops the absent without penalty", async () => {
    const stub = await lineOf(1, 2, 3);
    await age(stub, [2]);
    await stub.place(3);
    const r = await stub.apply({ type: "leave", githubId: 1 });
    expect(r).toMatchObject({ ok: true });
    const s = await stub.snapshot();
    expect(s?.slot?.githubId).toBe(3);
    expect(s?.queue.map((e) => e.githubId)).toEqual([]);
    expect(s?.identities["2"]?.noShows ?? 0).toBe(0);
    expect(await stub.apply({ type: "join", githubId: 2 })).toMatchObject({ ok: true });
  });

  it("counts everyone as there for a minute after the object starts", async () => {
    const stub = await lineOf(1, 2);
    await runInDurableObject(stub, (instance) => {
      (instance as unknown as { store: Store }).store.seen.clear();
    });
    await stub.apply({ type: "leave", githubId: 1 });
    expect((await stub.snapshot())?.slot?.githubId).toBe(2);
  });

  it("checks in whoever reads their place or acts in line", async () => {
    const stub = await lineOf(1, 2);
    await stub.place(2);
    const store = await storeOf(stub);
    expect(store.seen.get(1)).toBeGreaterThan(Date.now() - 5_000);
    expect(store.seen.get(2)).toBeGreaterThan(Date.now() - 5_000);
  });
});
