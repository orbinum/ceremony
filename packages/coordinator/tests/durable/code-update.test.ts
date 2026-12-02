/**
 * After a deploy, the object may still run the previous release: a method this release added is
 * missing there. The Worker's stub then has the object restart and retries once on a fresh stub;
 * any other error is the caller's. Restarting a real object loses none of its state.
 */
import { runDurableObjectAlarm } from "cloudflare:test";
import { env } from "cloudflare:workers";
import { describe, expect, it, vi } from "vitest";
import { ceremony } from "../../src/durable";
import { setupInput } from "../support";

const MISSING = new TypeError('The RPC receiver does not implement the method "unsignedSession".');

function stubs(...answers: (() => Promise<unknown>)[]) {
  const restart = vi.fn<() => Promise<void>>(async () => {
    throw new Error("Durable Object reset");
  });
  let opened = 0;
  const getByName = () => {
    const answer = answers[Math.min(opened++, answers.length - 1)]!;
    return { restart, unsignedSession: answer, label: "stub" };
  };
  const stub = ceremony({ CEREMONY: { getByName }, CEREMONY_ID: "test" } as unknown as Env);
  return { stub: stub as unknown as ReturnType<typeof getByName>, restart };
}

describe("the Worker's stub after a deploy", () => {
  it("restarts an object still on the previous release and retries once", async () => {
    const { stub, restart } = stubs(
      async () => Promise.reject(MISSING),
      async () => 17,
    );
    await expect(stub.unsignedSession()).resolves.toBe(17);
    expect(restart).toHaveBeenCalledOnce();
  });

  it("throws any other error, and a second miss, without more restarts", async () => {
    const other = new Error("storage unavailable");
    const failing = stubs(async () => Promise.reject(other));
    await expect(failing.stub.unsignedSession()).rejects.toBe(other);
    expect(failing.restart).not.toHaveBeenCalled();

    const stuck = stubs(async () => Promise.reject(MISSING));
    await expect(stuck.stub.unsignedSession()).rejects.toBe(MISSING);
    expect(stuck.restart).toHaveBeenCalledOnce();
  });

  it("leaves what is not a method alone, and is not a thenable", () => {
    const { stub } = stubs(async () => 1);
    expect(stub.label).toBe("stub");
    expect((stub as unknown as { then?: unknown }).then).toBeUndefined();
  });
});

describe("CeremonyDO.restart", () => {
  it("resets the object and keeps its state", async () => {
    const id = `code-update-${Date.now()}`;
    const stub = env.CEREMONY.getByName(id);
    await stub.configure(setupInput(Date.now() - 1000, Date.now() + 86_400_000));
    await runDurableObjectAlarm(stub);
    const before = await stub.snapshot();
    await expect(stub.restart()).rejects.toThrow("restarting onto the deployed code");
    expect(await env.CEREMONY.getByName(id).snapshot()).toEqual(before);
  });
});
