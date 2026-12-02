/**
 * The client's build and dev server. The coordinator serves the built client from its own origin.
 *
 * The build names this client in what the upload claims and the attestation signs: the
 * repository's version and the commit it was built from (core wants 7–40 hex, so a build outside
 * a git checkout fails here). It also writes `version.json` beside the page with that commit: an
 * open page polls it, and a different commit means a newer build is live (`ui/update`). snarkjs
 * runs in a module worker (`contribution/compute/worker.ts`).
 *
 * In development, the routes the coordinator answers go to `wrangler dev`
 * (`ORBINUM_DEV_COORDINATOR`, e.g. from the e2e package's `stack`). This server's own pages call it
 * as if from its origin (its CSRF check compares `Origin`, and Vite's allowedHosts check has already
 * refused a foreign Host, as DNS rebinding would send); any other page keeps its `Origin`, so the
 * coordinator refuses it. No CORS: a page on another local port must not read what the proxy
 * answers. A local run without a GitHub OAuth app sets `ORBINUM_DEV_GITHUB_ID` (and `_LOGIN`) in
 * `.env.local` to sign every proxied request in as that identity; `wrangler dev` honours it only
 * with `ENVIRONMENT=local` on a loopback host. The browser never chooses that identity, and only
 * this machine (a loopback address, as Node reports a client's) gets it: a dev server started with
 * `--host` would otherwise sign any LAN client in. A tunnel or reverse proxy in front of this server
 * makes remote visitors look like loopback.
 */
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import type { TLSSocket } from "node:tls";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig, loadEnv, type Plugin, type ProxyOptions } from "vite";

const commit = () =>
  execFileSync("git", ["rev-parse", "--short=12", "HEAD"], { encoding: "utf8" }).trim();

export const clientDefines = () => ({
  ORBINUM_CLIENT_VERSION: JSON.stringify(
    (JSON.parse(readFileSync("../../package.json", "utf8")) as { version: string }).version,
  ),
  ORBINUM_CLIENT_COMMIT: JSON.stringify(commit()),
});

const versionFile = (): Plugin => ({
  name: "orbinum-version-file",
  apply: "build",
  generateBundle() {
    this.emitFile({
      type: "asset",
      fileName: "version.json",
      source: JSON.stringify({ commit: commit() }),
    });
  },
});

const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ".", "ORBINUM_DEV_");
  const COORDINATOR = env.ORBINUM_DEV_COORDINATOR ?? "http://localhost:8787";
  const dev: Record<string, string | undefined> = {
    "x-dev-github-id": env.ORBINUM_DEV_GITHUB_ID,
    "x-dev-github-login": env.ORBINUM_DEV_GITHUB_LOGIN,
  };
  const target: ProxyOptions = {
    target: COORDINATOR,
    changeOrigin: true,
    configure: (proxy) =>
      proxy.on("proxyReq", (req, incoming) => {
        const scheme = (incoming.socket as TLSSocket).encrypted ? "https" : "http";
        if (req.getHeader("origin") === `${scheme}://${incoming.headers.host}`) {
          req.setHeader("origin", COORDINATOR);
        }
        for (const k of Object.keys(dev)) req.removeHeader(k);
        if (!LOOPBACK.has(incoming.socket.remoteAddress ?? "")) return;
        for (const [k, v] of Object.entries(dev)) if (v) req.setHeader(k, v);
      }),
  };
  return {
    define: clientDefines(),
    plugins: [react(), babel({ presets: [reactCompilerPreset()] }), tailwindcss(), versionFile()],
    worker: { format: "es" },
    server: {
      host: "localhost",
      cors: false,
      proxy: { "/api": target, "/auth": target, "/artifacts": target, "^/archive/": target },
    },
    preview: { host: "localhost", cors: false },
  };
});
