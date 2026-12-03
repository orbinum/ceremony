# Architecture

What the Orbinum trusted setup ceremony system is made of, where each part runs, how a
contribution travels through it, and where its data lives. Written for auditors, operators and
contributors to the code who want the whole picture before reading a single package. The
coordinator itself is covered in depth in [coordinator.md](coordinator.md).

## Overview

The repository runs a multi-party Groth16 Phase-2 ceremony for the Orbinum shielded-pool circuits,
on top of a reused Phase 1 (the Hermez `powersOfTau28_hez_final_16.ptau`). Contributors take turns:
each downloads the latest key of every circuit, mixes in their own randomness, and uploads the
result. A coordinator on Cloudflare runs the line, stores every upload privately, has a separate
verifier service check it, and publishes the accepted keys with a hash-chained transcript. After
the close, the operator seals a drand beacon round and publishes the final keys. Anyone can then
download everything that was published and verify it from a single SHA-256: that of the announced
`ceremony.json`.

## Components

| Package                                  | Responsibility                                                                                                                                                                                    | Where it runs                                                                        |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| [`core`](../packages/core)               | The ceremony domain: file formats, pins, transcript chain and checks, the queue state machine, the coordinator/verifier protocol. No I/O, no clock, no randomness of its own                      | Imported by every other package                                                      |
| [`cli`](../packages/cli)                 | Commands for operators (`init`, `announce`, `publish-init`, `finalize`, `publish-final`), contributors (`contribute`) and third parties (`download`, `verify`); `contribute-local` for rehearsals | The user's machine (Node.js)                                                         |
| [`verifier`](../packages/verifier)       | The upload verification pipeline (snarkjs in bounded child processes) and the verifier service the coordinator dispatches jobs to                                                                 | A Cloudflare Container started by the coordinator; the CLI uses the pipeline locally |
| [`coordinator`](../packages/coordinator) | The Cloudflare Worker (Hono routes, static assets), the `CeremonyDO` and `VerifierContainer` Durable Objects, and the `VerifierEgress` entrypoint                                                 | Cloudflare Workers, one deployment per network                                       |
| [`client`](../packages/client)           | The contributor web client (Vite + React): sign-in, wallet link, line, in-browser contribution, attestation, archive and verify pages                                                             | The contributor's browser, served by the coordinator                                 |
| [`e2e`](../packages/e2e)                 | A whole ceremony through `wrangler dev` and the verifier service                                                                                                                                  | Tests only                                                                           |

The independent verifier (Rust + arkworks, no snarkjs code) lives in its own repository,
[orbinum/ceremony-verifier](https://github.com/orbinum/ceremony-verifier); `cli verify` runs it as
one of its checks.

## Deployed system

```mermaid
flowchart LR
  subgraph Users
    browser["Contributor browser<br/>(web client)"]
    ccli["Contributor CLI"]
    ocli["Operator CLI / browser"]
  end

  subgraph CF["Cloudflare: one deployment per network"]
    access["Cloudflare Access"]
    worker["Worker (Hono)<br/>routes + static assets"]
    egress["VerifierEgress<br/>entrypoint"]
    cdo[("CeremonyDO<br/>queue, transcript<br/>SQLite")]
    vdo["VerifierContainer<br/>Durable Object"]
    container["Verifier container<br/>(no internet)"]
    pub[("R2 public bucket")]
    priv[("R2 private bucket")]
  end

  github["GitHub OAuth"]
  turnstile["Turnstile siteverify"]
  drand["drand relays"]

  browser -->|"/api, /auth, /artifacts, /archive"| worker
  ccli -->|"Bearer CLI token"| worker
  ocli -->|"/admin"| access --> worker
  worker -->|"sign-in"| github
  worker -->|"join check"| turnstile
  worker -->|"RPC"| cdo
  worker -->|"streamed uploads"| priv
  worker -->|"reads, operator files"| pub
  cdo -->|"status.json, transcript.json,<br/>accepted keys and logs"| pub
  worker -->|"enqueue, warm"| vdo
  cdo -->|"health probe"| vdo
  vdo -->|"start, POST /verify"| container
  container -->|"HTTPS to the coordinator's host<br/>(intercepted)"| egress
  egress -->|"/artifacts, /internal"| worker
  ocli -->|"finalize: beacon round"| drand
```

| Element             | Role                                                                                                                                                                                                                                               |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Worker              | Every HTTP request: the API, sign-in, public files, operator and verifier routes. Unknown paths get the web client (a single-page app served as static assets)                                                                                     |
| `CeremonyDO`        | One per ceremony id. The only writer of the line, the active slot, the jobs and the transcript; its state is in SQLite. Publishes `status.json` and `transcript.json`                                                                              |
| `VerifierContainer` | One per ceremony id. Starts the verifier container on demand, keeps dispatched jobs until their deadline and posts them to it                                                                                                                      |
| Verifier container  | The verifier service ([`packages/verifier/Dockerfile`](../packages/verifier/Dockerfile)). It has no internet access: its HTTPS to the coordinator's host is intercepted and handed to `VerifierEgress`, which passes it to the Worker's own routes |
| R2 public / private | Published files, and uploads waiting for verification ([Storage](#storage))                                                                                                                                                                        |
| GitHub OAuth        | Sign-in. The public profile decides admission (thresholds or invitation)                                                                                                                                                                           |
| Turnstile           | Bot check on joining the line                                                                                                                                                                                                                      |
| Cloudflare Access   | Guards `/admin/*` at the edge; the Worker verifies the Access token again and checks an allowlist                                                                                                                                                  |
| drand               | The beacon. The operator's CLI fetches the announced quicknet round at `finalize`; the coordinator verifies the sealed round's BLS signature offline and never contacts drand                                                                      |

## Life of a turn

Routes are relative to the coordinator's origin. The CLI follows the same steps with a CLI token
minted in the browser; joining and attesting stay in the browser.

1. **Sign in.** `GET /auth/github` starts an OAuth authorization-code flow with PKCE. On the
   callback the Worker checks admission once (the announced invitations, then the GitHub
   thresholds) and sets a session cookie.
2. **Link a wallet.** `POST /api/link/nonce` issues a single-use nonce; the wallet signs a link
   payload; `POST /api/link` verifies the signature in the Worker, and `CeremonyDO` enforces the
   nonce and one wallet per GitHub account. Only a linked identity may join.
3. **Join.** `POST /api/queue/join` (browser only) passes Turnstile and the join rate limit;
   `CeremonyDO` applies a `join` event. Invited contributors are queued ahead of everyone else.
4. **Check in while waiting.** The page polls `GET /api/queue/me` (every 5 s; the CLI every 3 s).
   Each poll checks the contributor in. Whoever has not checked in for 60 s is skipped when their
   turn comes and leaves the line without penalty.
5. **Grant.** When the slot is free and the ceremony is `OPEN`, the next eligible contributor who
   is still there is granted the slot (a session with its `seq`). `/api/queue/me` now shows it,
   with the time it must be claimed by.
6. **Claim.** `POST /api/session/claim` within 30 s. The session's clock starts and the Worker
   warms the verifier container in the background. From now on the client sends
   `POST /api/session/heartbeat` (every 15 s from the web client); three missed 30 s windows end
   the turn.
7. **Download the head.** For each circuit, in order, `GET /api/session/head/<circuit>` names the
   index, SHA-256 and URL of the key to extend; the client downloads it from `/artifacts/…`,
   resuming with `Range` if the connection stalls, and checks its hash and the circuit's csHash.
8. **Contribute.** snarkjs `zkey contribute` runs in a fresh Web Worker (the browser) or a child
   process (the CLI), with entropy drawn there. The client checks its own output with the
   verifier's pre-checks before uploading.
9. **Upload.** `PUT /api/session/upload/<circuit>` streams the key with its claim in
   `X-Ceremony-Claim`. `CeremonyDO` checks the upload before a byte moves; the Worker streams it
   into the private bucket only if it is exactly the declared size and SHA-256; the object checks
   it again, records the job, freezes the session clock and sets a 5-minute verify deadline. The
   answer is `202` with the job id.
10. **Verifier job.** The Worker dispatches the job to `VerifierContainer`, which starts the
    container if needed and posts the signed job to `POST /verify`. The verifier fetches the upload
    from `GET /internal/objects/<seq>/<circuit>/<attempt>` and verifies it against the pinned
    genesis.
11. **Result.** The verifier posts `POST /internal/verifications` (HMAC-signed). For `valid`,
    `CeremonyDO` copies the key and the verifier log to their public paths, appends a contribution
    record to the transcript, and drops the private upload. The client polls
    `GET /api/session/result/<circuit>` until it sees the verdict.
12. **Next circuit.** Steps 7 to 11 repeat for each remaining circuit. A rejected circuit may be
    tried once more; `ambiguous` and `infra` give the attempt back.
13. **Finish.** Once every circuit is accepted or skipped the session ends by itself;
    `POST /api/session/finish` ends it early.
14. **Attest.** The linked wallet signs an attestation covering exactly the session's accepted
    records; `POST /api/session/attest` (browser only) verifies it and appends it to the
    transcript. A session the CLI ran is signed from the page afterwards. No attestation is taken
    from the announced beacon time on.
15. **Receipt.** `GET /api/receipt/<seq>` returns the session's records with their chain values;
    `/api/receipt/<seq>/download` serves the same JSON as a file, and `GET /api/link/receipt`
    finds the caller's latest one.

The timers, limits and what each verdict does are listed in [coordinator.md](coordinator.md); the
cryptographic meaning of each step is in [ceremony-protocol.md](ceremony-protocol.md).

## Package layering

Packages import each other only through their barrel (the package root); the one exception is
`@orbinum-ceremony/core/snarkjs-child`, a slim entry for processes that only run snarkjs. Inside
each package, [`.oxlintrc.json`](../.oxlintrc.json) enforces a layer order: a layer may import only
the layers below it.

| Package       | Layers, lowest first                                                                                                                                                                                             |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `core`        | `config` → `primitives` → `formats` → `verification` → `ceremony` → `coordination`                                                                                                                               |
| `verifier`    | `text` → `files` → `pins` → `isolate` → `snarkjs` → `pipeline` → `service`                                                                                                                                       |
| `cli`         | `io` → `args`, `ui`, `artifacts`, `tools` → `source`, `store` → `commands`                                                                                                                                       |
| `coordinator` | leaves (`services`, `storage`, `session`) → `durable` (`db` → `store` → `operations` → `object`) → `actions` → `routes`; `middleware` guards requests and imports neither routes, actions nor the Durable Object |
| `client`      | `api`, `wallets` → `contribution` → `attestation` → `hooks` → `pages` (`ui` for pages)                                                                                                                           |

Further rules enforced by lint:

- `core` is pure domain: no I/O or ambient runtime, time is passed in as an argument, and so is
  randomness. The queue rules are therefore tested without a Worker runtime.
- In the coordinator, routes only route (storage and external services through `actions`, the
  Durable Object through the `durable` barrel); actions never touch HTTP; the Durable Object class
  only delegates to `operations`, which commit through `store` over `db` (SQLite).
- The verifier's library barrel exports the library only; `service/http` reaches verification
  only through `service/jobs`.
- The client depends only on `core`.

Dependencies between packages:

| Package       | Depends on                        |
| ------------- | --------------------------------- |
| `core`        | none of the workspace             |
| `verifier`    | `core`                            |
| `cli`         | `core`, `verifier`                |
| `coordinator` | `core`                            |
| `client`      | `core`                            |
| `e2e`         | `cli`, `core`, `verifier` (tests) |

Both the client and the verifier pin snarkjs `0.7.6`.

## Storage

### Durable Object state

`CeremonyDO` keeps everything that changes in its SQLite database
([`durable/db/schema.ts`](../packages/coordinator/src/durable/db/schema.ts)), written only by the
object:

| Table         | Holds                                                                 |
| ------------- | --------------------------------------------------------------------- |
| `setup`       | The frozen setup: announcement, `init.json`, chain genesis            |
| `queue_state` | Phase, schedule, line, active slot, each identity's standing          |
| `records`     | The transcript, hash-chained, one row per record                      |
| `jobs`        | Each upload's job and its outcome                                     |
| `identities`  | Linked wallets (GitHub id, scheme, account, link signature and nonce) |
| `nonces`      | Wallet-link nonces until used or expired                              |
| `cli_tokens`  | The current CLI token of each identity, by MAC                        |
| `spent`       | Single-use values: OAuth states and verifier request MACs             |
| `holds`       | Uploads streaming now, and final-file writes in flight                |
| `published`   | The version of `status.json` and `transcript.json` last written to R2 |
| `finals`      | The final records sealed at finalization                              |

Who in line checked in when is kept in the object's memory only. `VerifierContainer` keeps its
queued jobs, a pending warm-up and a start counter in its own Durable Object storage.

### R2 buckets

Each network has one pair of buckets. Every key the Worker uses is scoped to the ceremony's own
folder, `<ceremony_id>/…`, so a deployment moved to its next ceremony never touches an earlier
one's files, which stay published.

| Bucket  | Keys under `<ceremony_id>/`                                                                                                           | Written by                                                          |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| Public  | `ceremony.json`, `genesis/init.json`, `genesis/<circuit>.genesis.zkey`, `r1cs/<circuit>.r1cs`, `ptau/powersOfTau28_hez_final_16.ptau` | Operator, `publish-init` (before the setup is frozen)               |
| Public  | `contributions/<circuit>/<k>.zkey`, `logs/<circuit>/<k>.log`                                                                          | `CeremonyDO`, on an accepted upload                                 |
| Public  | `transcript.json`, `status.json`                                                                                                      | `CeremonyDO`, after each change                                     |
| Public  | `final/<circuit>.final.zkey`, `final/<circuit>.vk.json`                                                                               | Operator, `publish-final`                                           |
| Private | `verify/<seq>/<circuit>/<attempt>-<random>.zkey`                                                                                      | Worker, while an upload waits for its verdict; deleted once settled |

Published files are immutable, with one exception: `final/` files may be replaced until the
ceremony is `FINALIZED`. The private bucket is never served to the public; the verifier reads a
pending upload only through the HMAC-authenticated `/internal/objects` route.

### `/artifacts` and `/archive`

| Path                           | Serves                                                                                                                    |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| `/artifacts/<key>`             | The current ceremony's public folder                                                                                      |
| `/archive/<ceremony_id>/<key>` | Any ceremony announced on this network (its folder holds `ceremony.json`), the current one included                       |
| `GET /api/archive`             | `{ current, ceremonies }`: the announced ceremony ids; `current` is set only once this deployment's ceremony is announced |
| `/archive`                     | The web client's archive page                                                                                             |

A ceremony stays verifiable after the deployment moves on:
`download --from <origin>/archive/<ceremony_id>` mirrors it. See
[verifying-a-ceremony.md](verifying-a-ceremony.md).

## Trust boundaries

The full model is in [security-model.md](security-model.md). In brief:

| Party                 | Is trusted for                                                                        | Is not trusted for                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contributors          | Nothing individually: the keys are safe if any one of them destroyed their randomness | Their uploads, which are checked before acceptance                                                                                                    |
| Coordinator           | Liveness: running the line, storing and publishing                                    | Integrity: everything it publishes is checked against the chain of pins rooted in the announced `ceremony.json`, by the CLI's `download` and `verify` |
| Verifier service      | Judging uploads for the coordinator (authenticated both ways with a shared HMAC key)  | Its own inputs: it mirrors them from the coordinator and checks them against `INIT_SHA256` and the pins in `init.json`                                |
| Operator              | Publishing the setup and finalizing, through Cloudflare Access plus an allowlist      | The beacon: the round is fixed by the announcement and checked by anyone                                                                              |
| The announcement hash | The root of trust                                                                     | Must come from an official channel, never from the coordinator it checks                                                                              |

Each announced ceremony's SHA-256 is listed in [`announcements.json`](../announcements.json),
shipped in signed releases apart from the ceremony site. A deployment can be pinned to one
announcement with `ANNOUNCEMENT_SHA256`, and then freezes no other.

## Deployment topology

Each network's ceremony is its own deployment of the coordinator, defined in
[`packages/coordinator/wrangler.jsonc`](../packages/coordinator/wrangler.jsonc):

| Environment   | Worker                         | Domain                             | Notes                                                             |
| ------------- | ------------------------------ | ---------------------------------- | ----------------------------------------------------------------- |
| top level     | `ceremony-coordinator`         | none                               | Local runs (`wrangler dev`, tests); no verifier container binding |
| `env.testnet` | `ceremony-coordinator-testnet` | `ceremony.testnet.orbinum.network` | The public rehearsal                                              |
| `env.mainnet` | `ceremony-coordinator-mainnet` | `ceremony.orbinum.network`         | The ceremony whose keys ship                                      |

Each environment has its own Worker, `CeremonyDO`, `VerifierContainer` and container image, pair of
R2 buckets, rate-limit namespaces, GitHub OAuth app, Access settings and secrets; bindings, vars
and secrets are not inherited between environments. The Worker is reachable only on its custom
domain (`workers_dev` and preview URLs are off), so Access and WAF rules cannot be bypassed. One
client build serves every network: the page asks `GET /api/config` which network it is on.

A signed tag deploys to testnet, and the same version is then promoted to mainnet; see
[releases.md](releases.md). Local development is in [development.md](development.md).
