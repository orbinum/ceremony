/**
 * Tests run inside workerd with the Worker's own wrangler.jsonc (bindings, Durable Object). The
 * first request of a file loads the Worker cold (ethers, the sr25519 WASM), which takes seconds,
 * hence the timeout. `CeremonyDO.restart` resets its object on purpose
 * (tests/durable/code-update.test.ts) and workerd also reports that reset as uncaught: expected, not
 * a failure, so only that error is ignored. The bindings are test-only secrets and the OAuth app id,
 * never real values.
 */
import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    testTimeout: 30_000,
    onUnhandledError: (error) =>
      (error as { durableObjectReset?: boolean }).durableObjectReset === true ? false : undefined,
  },
  plugins: [
    cloudflareTest({
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          ENVIRONMENT: "local",
          PUBLIC_CACHE_SECONDS: "0",
          SESSION_KEY: "test-session-key-of-32-bytes-or-more",
          GITHUB_CLIENT_SECRET: "test-client-secret",
          VERIFIER_HMAC_KEY: "test-verifier-key-of-32-bytes-or-more",
          TURNSTILE_SECRET: "test-turnstile-secret",
          GITHUB_CLIENT_ID: "test-client-id",
        },
      },
    }),
  ],
});
