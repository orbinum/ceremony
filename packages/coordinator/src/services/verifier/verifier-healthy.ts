/**
 * Whether the verifier answers its health check now: `GET <url>/healthz` by `VERIFIER_URL`, or
 * else the `VERIFIER_CONTAINER` Durable Object, which also starts a container that is not running.
 * Never throws: no answer, or any failure, is false.
 */
import { accessHeaders } from "./access-headers";

const TIMEOUT_MS = 5_000;

export async function verifierHealthy(env: Env): Promise<boolean> {
  try {
    if (env.VERIFIER_URL) {
      const url = new URL("/healthz", env.VERIFIER_URL);
      const response = await fetch(url, {
        headers: accessHeaders(env, url),
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      await response.body?.cancel();
      return response.ok;
    }
    return env.VERIFIER_CONTAINER
      ? await env.VERIFIER_CONTAINER.getByName(env.CEREMONY_ID).healthy()
      : false;
  } catch (error) {
    console.error("verifier health:", error);
    return false;
  }
}
