/**
 * The verifier container's Durable Object against a fake container: a claimed turn warms it, a
 * job is posted once per container start and kept until its deadline, so a container lost
 * mid-job (a crash, a deploy) gets it again, and a stale job, or a job or warm-up queued for the
 * ceremony a deployment has since moved on from, never starts one. Its health is whether a container
 * on the current image answers `/healthz`; asking starts one that is not running. Every start has no
 * internet and hands its HTTPS to the coordinator's host to `VerifierEgress`, registered first.
 */
import { env } from "cloudflare:workers";
import { type JobSpec, sha256Utf8 } from "@orbinum-ceremony/core";
import { describe, expect, it } from "vitest";
import { VerifierContainer } from "../../src/verifier";
import { freshId, setupInput, stubOf } from "../support";

function fakeStorage() {
  const data = new Map<string, unknown>();
  let alarm: number | null = null;
  return {
    data,
    alarm: () => alarm,
    get: async <T>(key: string) => data.get(key) as T | undefined,
    put: async (key: string, value: unknown) => void data.set(key, structuredClone(value)),
    delete: async (keys: string | string[]) => {
      for (const k of [keys].flat()) data.delete(k);
    },
    list: async <T>({ prefix }: { prefix: string }) =>
      new Map([...data].filter(([k]) => k.startsWith(prefix)) as [string, T][]),
    setAlarm: async (at: number) => void (alarm = at),
  };
}

const EGRESS = {};

function fakeContainer() {
  const c = {
    running: false,
    starts: 0,
    posted: [] as { start: number; job: string }[],
    healthy: true,
    images: { verifier: "image:v1" },
    image: "image:v1",
    log: [] as string[],
    options: undefined as ContainerStartupOptions | undefined,
    interceptOutboundHttps: async (host: string, to: unknown) =>
      void c.log.push(`intercept ${host} ${to === EGRESS ? "egress" : "other"}`),
    start: (options?: ContainerStartupOptions) => {
      c.log.push("start");
      c.options = options;
      c.running = true;
      c.starts += 1;
      c.image = c.images.verifier;
    },
    destroy: async () => void (c.running = false),
    inspect: async () => ({ image: c.image }),
    setInactivityTimeout: async () => undefined,
    getTcpPort: () => ({
      fetch: async (url: string | URL, init?: RequestInit) => {
        if (String(url).endsWith("/healthz")) {
          return new Response("{}", { status: c.healthy ? 200 : 503 });
        }
        const spec = JSON.parse(String(init?.body)) as JobSpec;
        c.posted.push({ start: c.starts, job: `${spec.job.seq}/${spec.job.circuit}` });
        return new Response(null, { status: 202 });
      },
    }),
  };
  return c;
}

const spec = (seq: number) =>
  ({
    job: { seq, circuit: "shield", attempt: 1, index: 1 },
    claim: { inputSha256: sha256Utf8("in"), outputSha256: sha256Utf8("out") },
  }) as unknown as JobSpec;

function objectOn(ctx: DurableObjectState, ceremony: string): VerifierContainer {
  const routed = {
    ...env,
    CEREMONY_ID: ceremony,
    VERIFIER_URL: "",
    COORDINATOR_URL: "https://ceremony.example",
  } as Env;
  const o = Object.create(VerifierContainer.prototype) as VerifierContainer;
  Object.defineProperties(o, { ctx: { value: ctx }, env: { value: routed } });
  return o;
}

async function object() {
  const ceremony = freshId("container");
  await stubOf(ceremony).configure(setupInput(Date.now() - 1000, Date.now() + 86_400_000));
  const storage = fakeStorage();
  const container = fakeContainer();
  const ctx = {
    storage,
    container,
    exports: { VerifierEgress: EGRESS },
  } as unknown as DurableObjectState;
  const moved = async () => {
    const next = freshId("container-next");
    await stubOf(next).configure(setupInput(Date.now() - 1000, Date.now() + 86_400_000));
    return objectOn(ctx, next);
  };
  return { o: objectOn(ctx, ceremony), ceremony, storage, container, moved };
}

describe("VerifierContainer", () => {
  it("starts the container for a claimed turn, before any job", async () => {
    const { o, storage, container } = await object();
    await o.warm();
    expect(storage.alarm()).not.toBeNull();
    await o.alarm();
    expect([container.running, container.starts, container.posted]).toEqual([true, 1, []]);
  });

  it("starts each container without internet, reaching the coordinator only through the Worker", async () => {
    const { o, container } = await object();
    await o.warm();
    await o.alarm();
    container.running = false;
    await o.alarm();
    await o.warm();
    await o.alarm();
    const once = ["intercept ceremony.example egress", "start"];
    expect(container.log).toEqual([...once, ...once]);
    expect(container.options).toMatchObject({
      enableInternet: false,
      env: {
        COORDINATOR_URL: "https://ceremony.example",
        NODE_EXTRA_CA_CERTS: "/etc/cloudflare/certs/cloudflare-containers-ca.crt",
      },
    });
  });

  it("posts a job once per container start and keeps it until its deadline", async () => {
    const { o, storage, container } = await object();
    await o.enqueue(spec(1));
    await o.alarm();
    await o.alarm();
    expect(container.posted).toEqual([{ start: 1, job: "1/shield" }]);
    expect(storage.data.has("job:1/shield/1")).toBe(true);
    expect(storage.alarm()).toBeGreaterThan(Date.now());
  });

  it("posts a job again to a container that replaced the one that had it (a crash, a deploy)", async () => {
    const { o, container } = await object();
    await o.enqueue(spec(2));
    await o.alarm();
    container.running = false;
    await o.alarm();
    container.images.verifier = "image:v2";
    await o.alarm();
    expect(container.posted.map((p) => p.start)).toEqual([1, 2, 3]);
  });

  it("drops a job past its deadline without starting anything", async () => {
    const { o, ceremony, storage, container } = await object();
    await storage.put("job:3/shield/1", { spec: spec(3), ceremony, at: Date.now() - 7 * 60_000 });
    await o.alarm();
    expect([container.starts, storage.data.size]).toEqual([0, 0]);
  });

  it("drops a job queued for the ceremony the deployment moved on from, without starting anything", async () => {
    const { o, storage, container, moved } = await object();
    await o.enqueue(spec(4));
    await (await moved()).alarm();
    expect([container.starts, container.posted, storage.data.size]).toEqual([0, [], 0]);
  });

  it("drops a warm-up for the ceremony the deployment moved on from, without starting anything", async () => {
    const { o, storage, container, moved } = await object();
    await o.warm();
    await (await moved()).alarm();
    expect([container.starts, storage.data.size]).toEqual([0, 0]);
  });

  it("is healthy only while a container on the current image answers, and starts one otherwise", async () => {
    const { o, storage, container } = await object();
    expect(await o.healthy()).toBe(false);
    expect([storage.data.has("warm"), storage.alarm()]).toEqual([true, expect.any(Number)]);
    await o.alarm();
    expect(await o.healthy()).toBe(true);
    container.healthy = false;
    expect(await o.healthy()).toBe(false);
    container.healthy = true;
    container.images.verifier = "image:v2";
    expect(await o.healthy()).toBe(false);
    await o.alarm();
    expect([await o.healthy(), container.starts]).toEqual([true, 2]);
  });
});
