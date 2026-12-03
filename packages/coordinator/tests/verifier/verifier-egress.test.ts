/**
 * The container's way to the coordinator: each request reaches the Worker's own routes unchanged,
 * counted under the egress address whatever client address the container claims.
 */
import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { VerifierEgress } from "../../src/verifier";

const seen: Request[] = [];

const reached = async (request: Request) => {
  seen.push(request);
  return new Response("ok");
};

function egress(): VerifierEgress {
  const ctx = { exports: { default: { fetch: reached } } };
  const o = Object.create(VerifierEgress.prototype) as VerifierEgress;
  Object.defineProperties(o, { ctx: { value: ctx }, env: { value: env } });
  return o;
}

describe("VerifierEgress", () => {
  it("hands the request to the Worker under the egress address", async () => {
    const response = await egress().fetch(
      new Request("https://ceremony.example/internal/verifications", {
        method: "POST",
        headers: { "cf-connecting-ip": "203.0.113.9", "x-ceremony-signature": "sig" },
        body: "{}",
      }),
    );
    expect(await response.text()).toBe("ok");
    const got = seen.at(-1) as Request;
    expect(got.url).toBe("https://ceremony.example/internal/verifications");
    expect(got.method).toBe("POST");
    expect(got.headers.get("cf-connecting-ip")).toBe("10.0.0.1");
    expect(got.headers.get("x-ceremony-signature")).toBe("sig");
    expect(await got.text()).toBe("{}");
  });
});
