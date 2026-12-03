# Verifier service

The verifier service checks every contribution uploaded to the coordinator and reports a verdict back. This page covers where it runs, what it checks and in which order, how it talks to the coordinator, how it is configured, and how to run it yourself. It is for operators and for anyone reviewing how uploads are judged. Code: [`packages/verifier/src/service`](../packages/verifier/src/service/), with the shared pipeline in [`packages/verifier/src/pipeline`](../packages/verifier/src/pipeline/).

## Where it runs

The coordinator hands each upload to the verifier as a job. Which verifier gets it depends on the coordinator's configuration ([`dispatch.ts`](../packages/coordinator/src/services/verifier/dispatch.ts)):

| Coordinator setting                              | Where the job goes                                                                                                                                                                                                     |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VERIFIER_URL` set                               | `POST <VERIFIER_URL>/verify`: a verifier process run elsewhere. https, or plain http on a loopback host only. If `VERIFIER_ACCESS_CLIENT_ID`/`_SECRET` are set, a Cloudflare Access service token is added over https. |
| `VERIFIER_URL` empty, `VERIFIER_CONTAINER` bound | The `VerifierContainer` Durable Object starts a Cloudflare Container built from [`packages/verifier/Dockerfile`](../packages/verifier/Dockerfile) and posts the job to it. This is how testnet and mainnet run.        |
| Neither                                          | Nothing is dispatched; the verify deadline turns the silence into an `infra` result.                                                                                                                                   |

In development and in the end-to-end tests the verifier is a local process and the coordinator (under `wrangler dev`) points at it with `VERIFIER_URL=http://127.0.0.1:<port>`.

## One upload, step by step

Jobs run one at a time, in arrival order ([`run-job.ts`](../packages/verifier/src/service/jobs/run-job.ts)). Each job has five minutes from when it arrived, the coordinator's verify deadline. The steps run cheapest first:

1. **Still worth running.** If 15 s or less of the deadline is left (it waited behind another job), the job is skipped without a report; the coordinator has already judged it.
2. **Pinned genesis.** The job names the genesis SHA-256 it expects; it must be the one `init.json` pins for that circuit.
3. **Own inputs re-checked.** The staged copies of the ptau and every genesis are hashed against their pins again. A copy removed by the host is staged again first. A failure here is the host's fault (`infra`), never the contributor's.
4. **Download.** The upload is fetched from `GET /internal/objects/<seq>/<circuit>/<attempt>` into a private temporary directory. It must be exactly the size the job declares. A `404` means the job is stale: it ends without a report.
5. **Pre-checks on the bytes** (core's `precheckUpload`, no pairings):
   1. the circuit has room for one more contribution;
   2. the claim is well formed;
   3. the file's SHA-256 equals the claimed output hash;
   4. the claim builds on the current head (not a stale one);
   5. the zkey has the canonical layout and the genesis' header and section sizes;
   6. the MPC chain continues the current head by exactly one entry;
   7. the Groth16 header δ equals the new entry's δ;
   8. the contribution hash h_k recomputed from the bytes equals the claimed one.
6. **Full check.** snarkjs `zkey verifyfrominit` runs on the same private copy against the pinned genesis and ptau, in a child process (see below). A passing answer must carry snarkjs's own `ZKey Ok!` in its log.
7. **Record and report.** The attempt is written to `LOG_DIR`, then the report is posted to the coordinator.

### Who is at fault

| Result     | When                                                                                                                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `valid`    | Every check passed.                                                                                                                                                                              |
| `rejected` | A pre-check failed (its reason, for example `output-hash-mismatch`, `stale-head`, `client-hash-mismatch`, `malformed`), snarkjs refused the file, or verification failed (`zkey-verify-failed`). |
| `infra`    | The fault is the host's: pins failed, our own inputs went missing, a resource ran out (file descriptors, memory, disk, …), or snarkjs hit its time or memory bound.                              |

A snarkjs error is only blamed on the upload after the verifier's own inputs have been checked again: losing one of them mid-run is `infra`. See [`classify-verifier-error.ts`](../packages/verifier/src/pipeline/classify-verifier-error.ts).

## snarkjs isolation

Every snarkjs call on untrusted input runs in its own child process ([`isolate/`](../packages/verifier/src/isolate/)), so a crafted zkey can at worst fail its own task:

- **Environment:** the child inherits only `PATH`, `TMPDIR` and `NODE_ENV`. No secret reaches the process that parses attacker bytes.
- **Memory:** JS heap capped at 1 GiB, and a watchdog stops the child once its resident memory passes 2 GiB (checked every 100 ms; snarkjs keeps most data outside the JS heap).
- **Time:** verification from the genesis gets 60 s plus 35 ms per MPC entry it re-walks, lowered to what is left of the job (`VERIFY_TIMEOUT_MS`, minus the 15 s kept for the report).
- **Answers:** the child's reply is checked for shape; anything unexpected is treated as a crash. A limit hit or a crash is `infra`.
- **Output:** the child's stderr (redacted, at most 2 KiB) goes to the host's attempt log, never into the report's detail.
- **Lifetime:** one task per child; the child exits when its parent goes away.

## Talking to the coordinator

### Authentication

Both directions use the same shared key, `VERIFIER_HMAC_KEY` (at least 32 bytes), and three headers ([`core/.../protocol/auth`](../packages/core/src/coordination/protocol/auth/)):

| Header                   | Content                                                                                    |
| ------------------------ | ------------------------------------------------------------------------------------------ |
| `x-ceremony-timestamp`   | Request time, epoch milliseconds; must be within 60 s of the receiver's clock              |
| `x-ceremony-body-sha256` | SHA-256 of the body                                                                        |
| `x-ceremony-signature`   | HMAC-SHA-256 over `direction \n ceremony_id \n timestamp \n method \n path \n body_sha256` |

The direction is `dispatch` for `/verify` and `callback` for `/internal/*`, so a request made for one side never verifies on the other. The ceremony id comes from `init.json`, so a request for one ceremony never verifies for another under a reused key.

### Dispatches it accepts

`POST /verify` ([`handle-dispatch.ts`](../packages/verifier/src/service/http/handle-dispatch.ts)) checks the MAC before reading any body byte, then the size, then the body against its digest, and only then spends the MAC so a replay inside the freshness window is refused.

| Status | Meaning                                                                   |
| ------ | ------------------------------------------------------------------------- |
| `202`  | Queued (or a repeat of the same dispatch, acknowledged and not run twice) |
| `400`  | Unreadable body or invalid job spec (the reason stays in the host's log)  |
| `401`  | Bad signature, or a replayed request                                      |
| `409`  | The same attempt was dispatched before with another spec                  |
| `413`  | Body too large                                                            |
| `503`  | Busy: 32 jobs are already queued or running                               |

`GET /healthz` answers `200 {"ok":true}` while the pins hold and no job has outlived the five-minute deadline, `503` otherwise. Connections are tightly bounded (10 s per request, 5 s for headers and idle sockets, at most 32 connections), and every answer but a `202` closes its connection.

### Reports it sends

The verdict goes to `POST <COORDINATOR_URL>/internal/verifications`, signed as above. A report names the job (seq, circuit, attempt, index) and its result:

- `valid`: contribution hash, zkey name, δ after, the snarkjs log and its SHA-256, the verifier's version (the repository's release version) and the snarkjs version.
- `rejected`: the reason, and an optional detail.
- `infra`: a detail.

Details are made printable, bounded to 1,000 characters, and operator paths are redacted (`$CEREMONY_DIR`, `$LOG_DIR`, home as `~`). Network errors, `5xx` and `429` are retried until the job's deadline, with a backoff from 0.5 s doubling up to 10 s (jittered); any other `4xx` is final. Each request has a 30 s timeout and never follows a redirect.

### Attempt logs

Each attempt leaves one record at `<LOG_DIR>/<circuit>/<index>-<seq>-<attempt>.log`: a JSON line with the job, the verdict and the timings, then the snarkjs log, then a `[report] posted` (or `[report] not delivered: …`) line. Records are operator-only and never published; the log of an accepted contribution is published by the coordinator from the report.

## Startup

The service checks everything it can before it takes a job, and exits with status 1 on any failure ([`lifecycle/prepare.ts`](../packages/verifier/src/service/lifecycle/prepare.ts)):

1. The environment is read once; every missing or invalid variable is named (never its value).
2. The installed snarkjs must be the pinned version (0.7.6).
3. With `INIT_SHA256` set, the inputs are mirrored from the coordinator (below).
4. `LOG_DIR` is created and proven writable.
5. Temporary directories a killed earlier run left behind (untouched for 6 hours) are removed.
6. `genesis/init.json` is read strictly (bounded, UTF-8, no byte-order mark) and checked against the pinned ptau and tooling.
7. The ptau and every genesis are copied into a private stage and the copies are checked against their pins. snarkjs only ever opens these copies.
8. One snarkjs task runs in a child process on a staged genesis, proving children start on this host.

### Mirroring the inputs

A host with an empty disk (the container) sets `INIT_SHA256`. At startup the service then fetches, from `<COORDINATOR_URL>/artifacts/`:

1. `genesis/init.json`, which must hash to `INIT_SHA256`;
2. every `genesis/<circuit>.genesis.zkey` it names;
3. `ptau/powersOfTau28_hez_final_16.ptau`.

Each download has 5 minutes, a size bound, no redirects, and is written to a new file. Trust comes from `INIT_SHA256`, which the coordinator takes from its frozen setup; step 7 above then pins every file against `init.json` as on any host.

### Shutdown

On `SIGTERM` or `SIGINT` the service stops taking connections, drops jobs not yet started, waits up to 30 s for the running one, then kills its snarkjs child (that job ends as `infra`) and removes the staged copies. An uncaught exception exits the process so its supervisor restarts it.

## Configuration

Read from the environment by [`load-config.ts`](../packages/verifier/src/service/config/load-config.ts).

| Variable            | Required | Default               | Meaning                                                                                                                                         |
| ------------------- | -------- | --------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `COORDINATOR_URL`   | yes      |                       | The coordinator's origin (`/internal/*`, `/artifacts/*`). https, or http on `localhost`, `127.0.0.1` or `[::1]`; no path, query or credentials. |
| `VERIFIER_HMAC_KEY` | yes      |                       | Shared with the coordinator; at least 32 bytes. Authenticates both directions.                                                                  |
| `CEREMONY_DIR`      | yes      |                       | Directory holding `genesis/init.json` and `genesis/<circuit>.genesis.zkey` (the layout `init` writes).                                          |
| `PTAU`              | yes      |                       | Path to `powersOfTau28_hez_final_16.ptau`, checked against its pin.                                                                             |
| `HOST`              | no       | `127.0.0.1`           | Listen address: an IP address or `localhost`.                                                                                                   |
| `PORT`              | no       | `8788`                | Listen port, 1 to 65535.                                                                                                                        |
| `LOG_DIR`           | no       | `<CEREMONY_DIR>/logs` | Where attempt records go; created and write-probed at startup.                                                                                  |
| `VERIFY_TIMEOUT_MS` | no       | `270000`              | snarkjs time bound per upload, from 10000 to 270000 (the coordinator's 5-minute deadline minus 30 s).                                           |
| `INIT_SHA256`       | no       |                       | 64 lowercase hex digits. When set, inputs are mirrored from the coordinator at startup and `init.json` must hash to it.                         |

The version the service reports is read from the repository's root `package.json`.

## The container

[`packages/verifier/Dockerfile`](../packages/verifier/Dockerfile) is built from the repository root; `wrangler deploy` builds it from the `containers` entry in [`packages/coordinator/wrangler.jsonc`](../packages/coordinator/wrangler.jsonc).

- Base image `node:22.15.0-bookworm-slim`, pinned by digest.
- Only core's and the verifier's production dependencies are installed, from the lockfile (`--frozen-lockfile`), with the pnpm version `packageManager` pins.
- Runs as the non-root `node` user; inputs, staged copies and logs live on its own disk under `/home/node/ceremony`.
- The image sets `CEREMONY_DIR`, `PTAU`, `HOST=0.0.0.0`, `PORT=8788` and `NODE_ENV=production`. The `VerifierContainer` Durable Object passes `COORDINATOR_URL`, `VERIFIER_HMAC_KEY`, `INIT_SHA256` (from the frozen setup) and `NODE_EXTRA_CA_CERTS`.

### Network

The container is started without internet access. Its HTTPS requests to the coordinator's host are intercepted and handed to the coordinator Worker itself ([`verifier-egress.ts`](../packages/coordinator/src/verifier/verifier-egress.ts)), so it reaches `/artifacts` and `/internal` even when the public domain does not resolve. Node trusts that interception through `NODE_EXTRA_CA_CERTS=/etc/cloudflare/certs/cloudflare-containers-ca.crt`. In the coordinator's rate limits the container counts as one address, `10.0.0.1`.

### Lifecycle and timings

From [`packages/coordinator/src/verifier/constants.ts`](../packages/coordinator/src/verifier/constants.ts) and [`verifier-container.ts`](../packages/coordinator/src/verifier/verifier-container.ts):

| What     | Value        | Behavior                                                                                                         |
| -------- | ------------ | ---------------------------------------------------------------------------------------------------------------- |
| Instance | `standard-3` | 2 vCPU, 8 GiB.                                                                                                   |
| Boot     | up to 5 min  | `/healthz` is polled every second (2 s timeout each). A container that never becomes healthy is destroyed.       |
| Idle     | 30 min       | Kept warm between turns, since a cold start eats into the next job's deadline. A claimed turn also warms it.     |
| Job kept | 6 min        | A queued job is posted until it is this old; past it the coordinator has already recorded `infra`.               |
| Watch    | every 30 s   | While jobs may still be running, the container is checked and jobs are re-posted to a new start if it restarted. |

A container running an older image than the one deployed is replaced, so coordinator and verifier run the same release. A job posted to a container that has since stopped is posted again to the next one; the coordinator takes a second report as a duplicate.

## Running it locally

The easiest way is the end-to-end stack, which starts the coordinator under `wrangler dev`, a verifier and a published setup (see [development.md](development.md)):

```bash
pnpm --filter @orbinum-ceremony/e2e stack
```

To run the service by hand against a local coordinator, use absolute paths (the script runs in `packages/verifier`) and the same key the coordinator has:

```bash
COORDINATOR_URL=http://127.0.0.1:8787 \
VERIFIER_HMAC_KEY=<the coordinator's VERIFIER_HMAC_KEY> \
CEREMONY_DIR=/abs/path/artifacts/<ceremony-id> \
PTAU=/abs/path/powersOfTau28_hez_final_16.ptau \
pnpm --filter @orbinum-ceremony/verifier start
```

Then set `VERIFIER_URL=http://127.0.0.1:8788` on the coordinator. The ceremony directory is the output of [`init`](cli.md#init).

Related: [coordinator.md](coordinator.md), [ceremony-protocol.md](ceremony-protocol.md), [security-model.md](security-model.md).
