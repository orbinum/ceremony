# Coordinator

The coordinator in depth: the Worker and its middleware, every route, the `CeremonyDO` queue and
its timers, the verifier container, uploads and verdicts, publication and configuration. Written
for auditors reviewing [`packages/coordinator`](../packages/coordinator) and for operators running
a deployment. For the system as a whole see [architecture.md](architecture.md); for the operator's
procedures see [operating-a-ceremony.md](operating-a-ceremony.md).

## Source map

| Folder under `packages/coordinator/src`                                                              | Holds                                                                               |
| ---------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| [`worker.ts`](../packages/coordinator/src/worker.ts), [`app.ts`](../packages/coordinator/src/app.ts) | The Worker entry and the Hono app                                                   |
| [`routes/`](../packages/coordinator/src/routes)                                                      | Route groups: paths, middleware order, validators, one-line handlers                |
| [`middleware/`](../packages/coordinator/src/middleware)                                              | Who may call what: origin, identity, Turnstile, rate limits, operator, verifier MAC |
| [`actions/`](../packages/coordinator/src/actions)                                                    | What an endpoint does, without HTTP                                                 |
| [`durable/`](../packages/coordinator/src/durable)                                                    | `CeremonyDO`: `object` → `operations` → `store` → `db` (SQLite)                     |
| [`verifier/`](../packages/coordinator/src/verifier)                                                  | `VerifierContainer` and `VerifierEgress`                                            |
| [`services/`](../packages/coordinator/src/services)                                                  | Clients of external systems: GitHub, Turnstile, Access, the verifier                |
| [`storage/`](../packages/coordinator/src/storage)                                                    | R2 access, always scoped to one ceremony's folder                                   |
| [`session/`](../packages/coordinator/src/session)                                                    | Session and OAuth cookies, CLI tokens                                               |
| [`http/`](../packages/coordinator/src/http)                                                          | Validators, answers, edge cache, artifact responses                                 |
| [`env/`](../packages/coordinator/src/env)                                                            | Bindings, what counts as a local run, configuration checks                          |

The queue rules themselves are not here: they live in `core`, as a pure state machine
([`packages/core/src/coordination/queue`](../packages/core/src/coordination/queue)), and the
coordinator persists its results.

## Worker entry

[`worker.ts`](../packages/coordinator/src/worker.ts) exports the Hono app as the default handler,
the `CeremonyDO` and `VerifierContainer` classes under the names their bindings and migrations use,
and `VerifierEgress`, the entrypoint the verifier container reaches the coordinator through.

Every request passes, in order:

1. `secureHeaders()` on every answer.
2. `configured`: the deployment's configuration is checked once per isolate. If it is unusable
   (see [Configuration checks](#configuration-checks)) every request answers `internal` and the
   reason is logged, by setting name only.
3. The route groups below. `run_worker_first` in `wrangler.jsonc` sends `/api/*`, `/auth/*`,
   `/artifacts/*`, `/archive/*`, `/internal/*` and `/admin/*` to the Worker; any other path is
   served from the built web client as static assets, with single-page-app fallback and its own
   headers ([`packages/client/public/_headers`](../packages/client/public/_headers)). `llms.txt`,
   the agent runbook, is one of those static files.
4. Unknown routes answer `not-found`; unexpected errors answer `internal`.

Every error has one shape, `{ "error": { "code", "message" } }`. The HTTP status comes from the
code ([`api-error-status.ts`](../packages/core/src/coordination/protocol/api-error-status.ts)):
`malformed` 400, `unauthenticated` 401, `forbidden`/`banned`/`held`/`not-linked`/`turnstile` 403,
`not-found`/`unknown-job` 404, `rate-limited`/`cooldown` 429, `not-configured`/`storage` 503,
`internal` 500, and any other refusal (a conflict with the current state) 409.

## Middleware

| Middleware                        | Applies to                                | Does                                                                                                                                                 |
| --------------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sameOrigin`                      | `/api/*`, `/admin/*`, `POST /auth/logout` | Refuses a state-changing request whose `Origin` is another origin or whose `Sec-Fetch-Site` is not `same-origin`/`none`                              |
| `identity`                        | `/api/link*`, `/api/cli-token`            | The session cookie (or, on a local run, the development header). Any `Authorization` header is refused                                               |
| `contributor`                     | `/api/queue/*`, `/api/session/*`          | A CLI token in `Authorization: Bearer`, else the session cookie, else the local development header. A token that does not verify is refused outright |
| `currentCliToken`                 | after `contributor`                       | A CLI token must still be its identity's current one (not replaced by a newer one, not revoked by signing out)                                       |
| `browserOnly`                     | join, attest                              | Refuses a CLI token: these need Turnstile or the wallet                                                                                              |
| `turnstile`                       | join                                      | Verifies `X-Turnstile-Token` with Turnstile siteverify, for this hostname and action `join`. Skipped on a local run                                  |
| `rateLimit`                       | per route                                 | Workers rate-limiting bindings, keyed by GitHub id or by client network                                                                              |
| `operator`                        | `/admin/*`                                | Requires `X-Ceremony-Operator: 1`, a valid Cloudflare Access JWT, and an identity on `ACCESS_OPERATORS`; logs each admitted call                     |
| `verifierHeaders`, `verifierBody` | `/internal/*`                             | The HMAC over headers before any body byte is read, then the body against its signed digest                                                          |

A **local run** is `ENVIRONMENT=local` reached through a loopback host name. Only then are the
development identity header, `/admin` without Access, and joining without Turnstile allowed.

### Operator access

`operator` checks three things. The custom header forces a CORS preflight, so no page can make an
operator's browser call `/admin`. The `Cf-Access-Jwt-Assertion` token must be RS256-signed by the
team's keys, for `ACCESS_AUD`, issued by `ACCESS_TEAM_DOMAIN` and unexpired; a request that
bypassed the edge has none. Its identity (a person's email, or a service token's client id) must
be listed in `ACCESS_OPERATORS`.

### Rate limits

All windows are 60 s. Keys are the caller's GitHub id, except where noted "network": an IPv4
address, or an IPv6 `/64`, read from `cf-connecting-ip`. A request without a readable address is
refused outside a local run.

| Binding          | Limit | Key       | Routes                                                                                                    |
| ---------------- | ----- | --------- | --------------------------------------------------------------------------------------------------------- |
| `JOIN_LIMIT`     | 5     | GitHub id | `POST /api/queue/join` (after Turnstile)                                                                  |
| `NONCE_LIMIT`    | 10    | GitHub id | `POST /api/link/nonce`                                                                                    |
| `UPLOAD_LIMIT`   | 10    | GitHub id | `PUT /api/session/upload/:circuit`                                                                        |
| `ACTION_LIMIT`   | 60    | GitHub id | join (before Turnstile), leave, claim, heartbeat, finish, attest, `POST /api/link`, `POST /api/cli-token` |
| `POLL_LIMIT`     | 120   | GitHub id | `GET /api/queue/me`, head, result, `GET /api/link`, `GET /api/link/receipt`                               |
| `READ_LIMIT`     | 120   | network   | `/api/status`, `/api/transcript`, `/api/receipt/*`, `/api/archive`, `/api/config`                         |
| `AUTH_LIMIT`     | 30    | network   | `/auth/*`                                                                                                 |
| `ARTIFACT_LIMIT` | 1000  | network   | `/artifacts/*`, `/archive/*`                                                                              |

`/admin/*` and `/internal/*` have no rate limit: the first is behind Access, and the second checks
its MAC before reading a body, so a shared bucket there would only let others throttle the
verifier. Limits count per Cloudflare location: they guard availability, they are not a
cryptographic bound.

### Sessions and sign-in

| Credential                               | Form                                                               | Lifetime                                                                                           |
| ---------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| Session cookie `__Host-ceremony-session` | Signed token (`SESSION_KEY`), `HttpOnly`, `Secure`, `SameSite=Lax` | 12 h                                                                                               |
| OAuth cookie `__Host-oauth-state`        | Signed state and PKCE verifier; read once and cleared              | 10 min                                                                                             |
| CLI token                                | Signed token sent as `Authorization: Bearer`                       | 6 h, never past the session it was minted from; refused if less than 30 min of that session remain |
| Wallet-link nonce                        | 32 random bytes, single use                                        | 10 min                                                                                             |

Each token scope is bound to the ceremony id (`session:`, `oauth-state:`, `cli:`), so a credential
of one kind or one ceremony never passes for another.

Sign-in is GitHub's authorization-code flow with PKCE (S256), no scope requested and sign-up not
offered. On the callback the state is compared, spent once in `CeremonyDO`, the code is exchanged,
`GET /user` is read once (the access token is never stored), and admission is decided: the
announced invitations, then the GitHub thresholds. The outcome returns to the page as `/?auth=…`.

A CLI token is minted from the browser (`POST /api/cli-token`) only for a linked identity that is
neither banned nor held, and never once the ceremony is sealed. It becomes the identity's only
valid token; signing out (`POST /auth/logout`) revokes all of them.

## Routes

The exact source is [`routes/`](../packages/coordinator/src/routes); shared path constants are in
[`protocol/constants.ts`](../packages/core/src/coordination/protocol/constants.ts).

### Public

| Method and path                  | Answer                                                                       |
| -------------------------------- | ---------------------------------------------------------------------------- |
| `GET /api/status`                | Phase and counts, nothing about who is in line. Edge-cached                  |
| `GET /api/config`                | `{ network, turnstileSiteKey }` for the page                                 |
| `GET /api/transcript`            | Every record, hash-chained, with the chain genesis. Edge-cached              |
| `GET /api/receipt/:seq`          | One session's records with their chain values. Edge-cached                   |
| `GET /api/receipt/:seq/download` | The same JSON as an attachment                                               |
| `GET /api/archive`               | `{ current, ceremonies }`: ceremonies announced on this network. Edge-cached |
| `GET /artifacts/*`               | A file of the current ceremony's public folder                               |
| `GET /archive/:ceremony_id/*`    | A file of any ceremony announced on this network                             |

### Contributor

| Method and path                    | Credential     | Does                                                                                                      |
| ---------------------------------- | -------------- | --------------------------------------------------------------------------------------------------------- |
| `GET /auth/github`                 | none           | Starts sign-in                                                                                            |
| `GET /auth/github/callback`        | OAuth cookie   | Completes sign-in, sets the session cookie                                                                |
| `POST /auth/logout`                | session        | Revokes CLI tokens, clears the cookie                                                                     |
| `GET /api/link`                    | browser        | Who is signed in, the linked wallet, whether it can change, a session still to sign                       |
| `GET /api/link/receipt`            | browser        | The receipt of the caller's latest session with contributions                                             |
| `POST /api/link/nonce`             | browser        | A wallet-link nonce                                                                                       |
| `POST /api/link`                   | browser        | Links a wallet (payload and signature, verified in the Worker)                                            |
| `POST /api/cli-token`              | browser        | Mints a CLI token                                                                                         |
| `POST /api/queue/join`             | browser only   | Joins the line (Turnstile)                                                                                |
| `POST /api/queue/leave`            | browser or CLI | Leaves the line, or ends one's own idle session                                                           |
| `GET /api/queue/me`                | browser or CLI | Position or session; checks the caller in                                                                 |
| `POST /api/session/claim`          | browser or CLI | Claims the granted slot; warms the verifier                                                               |
| `POST /api/session/heartbeat`      | browser or CLI | Keeps the claimed slot                                                                                    |
| `GET /api/session/head/:circuit`   | browser or CLI | `{ index, output_sha256, url }` of the key to extend                                                      |
| `PUT /api/session/upload/:circuit` | browser or CLI | Streams one contribution; `202` with the job id                                                           |
| `GET /api/session/result/:circuit` | browser or CLI | The latest upload's status: `pending`, `valid`, `rejected` (with reason), `ambiguous`, `infra` or `stale` |
| `POST /api/session/finish`         | browser or CLI | Ends the session (not while a verification is in flight)                                                  |
| `POST /api/session/attest`         | browser only   | Records the session's signed attestation                                                                  |

An upload declares `Content-Length` and its claim (JSON in `X-Ceremony-Claim`). The claimed method
must match the credential: `cli` for a CLI token, `browser` for the session cookie.

### Operator

All behind `sameOrigin` and `operator`; bodies are size-bounded.

| Method and path          | Does                                                                                                             |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| `PUT /admin/artifacts/*` | Publishes one setup or final file with its `X-Content-SHA256`. Same bytes again: no-op; other bytes: `immutable` |
| `POST /admin/configure`  | Freezes the setup (`ceremony.json` and `init.json` texts), once                                                  |
| `POST /admin/state`      | `{ "action": "pause" \| "resume" \| "close" }`                                                                   |
| `POST /admin/unhold`     | Lifts an identity's hold                                                                                         |
| `POST /admin/finalize`   | Seals the ceremony with the beacon and one final record per circuit                                              |

Rules the operator routes enforce:

- A **setup file** is taken only before the setup is frozen, and a per-circuit one only for a
  circuit of the published `init.json`; `ceremony.json` and `init.json` must parse.
- **Configure** checks that both documents are published exactly as given, that every genesis
  has the size and hash the setup names, every r1cs its pinned hash, and (outside a `local`
  announcement) the ptau its pinned size. A testnet deployment freezes only a testnet ceremony, a
  production one only mainnet; with `ANNOUNCEMENT_SHA256` set, only that `ceremony.json`.
- A **final file** is taken only once the ceremony is `CLOSED` with no session left, for its own
  circuits; it may be replaced until `FINALIZED`. After that only the exact file its final record
  pins is accepted. Each final-file write holds finalization off until it lands (at most 15 min).
- **Finalize** requires `CLOSED` with no session, a beacon chained right after the transcript's
  head, one final record per circuit, every pinned final file already in the bucket with its hash,
  and the sealed transcript passing every transcript check. A sealed ceremony refuses every event
  after.

### Verifier

HMAC-authenticated with `VERIFIER_HMAC_KEY`. The MAC covers the direction (`dispatch` or
`callback`), the ceremony id, a timestamp (accepted within 60 s), the method, the path and the
body's SHA-256 (headers `X-Ceremony-Timestamp`, `X-Ceremony-Signature`,
`X-Ceremony-Body-Sha256`). Each MAC is spent once in `CeremonyDO`, so a replay inside the window is
refused. A query string is never accepted.

| Method and path                                | Does                                                                       |
| ---------------------------------------------- | -------------------------------------------------------------------------- |
| `GET /internal/objects/:seq/:circuit/:attempt` | Streams the private upload of a job still pending; `unknown-job` otherwise |
| `POST /internal/verifications`                 | Applies a verdict; answers `applied`, `duplicate` or `stale`               |

## CeremonyDO

One object per `CEREMONY_ID` (`env.CEREMONY.getByName(CEREMONY_ID)`): the only writer of the line,
the slot, the jobs and the transcript. Its RPC methods only delegate to `durable/operations`.
Operator events enter only through `applyOperator`, which only the admin routes call. Link and
attestation signatures are verified in the Worker before they reach it.

### Phases

| Phase       | Meaning                                                 | Left by                                                                                  |
| ----------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `SCHEDULED` | Setup frozen, not open yet                              | Opening time from the announcement                                                       |
| `OPEN`      | Contributions accepted                                  | A pause (operator, verifier, contributors), the operator's close, or the close time      |
| `PAUSED`    | Line kept, session clock stopped                        | A resume (operator, or the verifier's recovery), the operator's close, or the close time |
| `CLOSED`    | No new turns; a verification in flight may still finish | Finalize                                                                                 |
| `FINALIZED` | Sealed, read-only                                       | none                                                                                     |

A ceremony only moves forward, except `OPEN` ⇄ `PAUSED`. Each phase change is a `state` record in
the transcript, with its reason.

### The queue state machine

`core`'s `step(state, event, now, QUEUE_RULES, present)` applies one event and returns the new
state and its effects (`grant`, `release`, `absent`, `dispatch`, `accepted`, `state`,
`finalized`). Before any event, whatever expired by `now` takes effect, as if the alarm had fired
on time, so nothing is accepted after its deadline or the close. The handlers are in
[`queue/handlers`](../packages/core/src/coordination/queue/handlers) (contributor, operator,
verifier, tick) and the shared moves in [`queue/moves`](../packages/core/src/coordination/queue/moves).

Contributors may send `join`, `leave`, `claim`, `heartbeat` and `finish`. Uploads, verdicts, the
verifier's recovery and finalization enter only through their own checked operations. Only an
identity with a linked wallet may join, and a join's invitation comes from the frozen
announcement, never from the caller.

### Timers and limits

From [`packages/core/src/config`](../packages/core/src/config):

| Constant                                       | Value              | Effect                                                                                          |
| ---------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------- |
| `QUEUE_RULES.claimWindowMs`                    | 30 s               | A granted slot not claimed by then is released as a no-show                                     |
| `QUEUE_RULES.heartbeatMs` × `missedHeartbeats` | 30 s × 3           | A claimed slot without a heartbeat for 90 s is released as a no-show                            |
| `QUEUE_RULES.activeCapMs`                      | 20 min             | Active time per session (the clock stops while verifying or paused); then released as `timeout` |
| `QUEUE_RULES.noShowsForCooldown`               | 2                  | No-shows, timeouts and `infra` releases before a cooldown                                       |
| `QUEUE_RULES.cooldownMs`                       | 15 min             | Cooldown length; joining is refused meanwhile                                                   |
| `QUEUE_RULES.verifyDeadlineMs`                 | 5 min              | From upload to verdict; past it the result is `infra`                                           |
| `QUEUE_RULES.maxRejected`                      | 3                  | Rejections across sessions before an identity is banned                                         |
| `QUEUE_RULES.attemptsPerCircuit`               | 2                  | Consumed uploads per circuit per session before it is skipped                                   |
| `QUEUE_RULES.infraPerSession`                  | 2                  | `infra` or `ambiguous` results that release a session                                           |
| `QUEUE_RULES.maxInfraResults`                  | 6                  | `infra` results across sessions before an identity is held until `/admin/unhold`                |
| `ABSENT_AFTER_MS`                              | 60 s               | A waiting contributor not checked in for this long is skipped                                   |
| `UNREACHABLE_LINE`                             | 10                 | A line this long with nobody checked in pauses the ceremony                                     |
| `CLIENT_TIMING.circuitLimitMs`                 | 6 min              | Client side: from asking for the head to the upload landing; past it the client ends the turn   |
| `CLIENT_TIMING.downloadStallMs`                | 20 s               | Client side: a stalled download is resumed on a new connection                                  |
| `CLIENT_TIMING.downloadTries`                  | 5                  | Client side: resumed connections in a row with no byte before the download fails                |
| `VERIFIER_TIMEOUT_MS`                          | 10 s to 4 min 30 s | Accepted range of the verifier service's own bound per upload                                   |
| `REPORT_RESERVE_MS`                            | 15 s               | Kept back from the verifier's bound so its report lands in time                                 |

### Pauses

| Paused by    | Reason recorded            | When                                                                                          | Resumes                                                              |
| ------------ | -------------------------- | --------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Operator     | `operator`                 | `POST /admin/state {"action":"pause"}` while `OPEN`                                           | The operator's `resume`                                              |
| Verifier     | `verifier unavailable`     | An `infra` result (or a missed verify deadline) while `OPEN`                                  | On its own once the verifier is healthy again, once; or the operator |
| Contributors | `contributors unreachable` | The slot is free, at least 10 are in line, and none of them checked in within the last minute | The operator's `resume`                                              |

While the ceremony waits for the verifier, the alarm fires on every 30 s mark of the clock and
asks whether the verifier answers its health check (starting the container if needed). When it
does, a `recovered` event reopens the ceremony (`verifier recovered`). This automatic resume
happens once per pause until a contribution is accepted: a verifier that answers but still cannot
verify pauses the ceremony again, and then it waits for the operator. An operator `resume` allows
one more automatic resume.

A pause by contributors keeps the line intact: it means the contributors cannot reach the
coordinator (DNS, network), not that they all left.

### Presence

Check-ins are kept in the object's memory: every `GET /api/queue/me` and every contributor event
counts. When the slot is granted, anyone at the front of the line who has not checked in within
`ABSENT_AFTER_MS` is dropped from the line without penalty (an `absent` effect) and may join again.
Because check-ins are not persisted, for the first 60 s after the object starts (a deploy, a
restart) everyone counts as present, and nobody is dropped for what the object did not see.

### The alarm

The object has a single alarm. After each commit it is set to the earliest of: the next pending
deadline (`nextDeadline`: opening, close, claim window, heartbeat, active cap, verify deadline),
the next 30 s recovery probe while waiting for the verifier, or a 30 s publication retry. The alarm
runs `tick`, which re-derives what expired; a repeated alarm changes nothing. While a valid result
is being copied to the public bucket the queue's clock holds at that result's receipt time (for at
most a minute), so the copy's own I/O never turns a timely result into a missed deadline.

### Commits

One commit writes the new state, the transcript records its effects stand for, and the caller's
own rows (a job, the finals, an attestation) in one synchronous SQLite transaction. Then it marks
jobs the turn no longer waits for as `stale`, deletes their private uploads and any public copy the
transcript does not record, arms the alarm, and publishes `status.json` and `transcript.json`.

An object whose frozen setup names another ceremony than the deployment's `CEREMONY_ID` (an earlier
ceremony's object, still woken by its alarm) commits, publishes and deletes nothing, and drops its
alarm.

### Code updates

A deploy updates the Worker at once, but an object that never goes idle (polls and heartbeats from
everyone in line) keeps running the previous release. The Worker's stub
([`follow-code-update.ts`](../packages/coordinator/src/durable/object/follow-code-update.ts))
catches the runtime's "does not implement the method" error, calls `restart` on the object (which
aborts it so the next call runs the deployed code; its state is in storage), and retries once.
Every release keeps `CeremonyDO.restart`.

## Uploads and verification

1. **Prepare.** `CeremonyDO.prepareUpload` runs core's `checkUpload` (the caller's claimed, idle
   slot; the next circuit in order; a claim that extends the current head; a size within bound)
   and returns a private key `verify/<seq>/<circuit>/<attempt>-<random>.zkey`. It takes a hold so
   only one upload streams per job; the hold lasts the declared size at 128 KiB/s plus 2 minutes,
   and every exit releases it sooner.
2. **Stream.** The Worker writes the body to the private bucket only if it is exactly
   `Content-Length` bytes hashing to the claimed output SHA-256, and only if the key was absent.
   Any refusal or failure deletes the object and releases the hold.
3. **Record.** `CeremonyDO.uploaded` checks again (the turn may have moved on), records the job,
   freezes the session clock and sets the verify deadline. The `dispatch` effect returns a job spec.
4. **Dispatch.** Through `waitUntil`, the Worker posts the spec to `VERIFIER_URL` (`POST /verify`)
   if set, else to the `VERIFIER_CONTAINER` object. A failed dispatch is only logged: the verify
   deadline turns the silence into `infra`.
5. **Verify.** The verifier fetches the upload from `/internal/objects/…`, runs its pipeline, and
   posts its report to `/internal/verifications`, retrying network errors, 5xx and 429 until its
   deadline.
6. **Apply.** `CeremonyDO.report` advances the clock first, so a report after the deadline finds
   the job stale. A pending job's report is reconciled with the job; a `valid` one is copied to the
   public paths (one writer per public index), then settled in one commit with its transcript
   record; the private upload is deleted.

### Verdicts

| Result                    | Attempt    | Effect                                                                                                                                                                                                   |
| ------------------------- | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `valid`                   | consumed   | The key and log are published at `contributions/<circuit>/<k>.zkey` and `logs/<circuit>/<k>.log`, a contribution record is appended, the circuit is accepted. Re-enables the verifier's automatic resume |
| `rejected`                | consumed   | Counts toward the ban. The circuit may be tried again within the session, then is skipped                                                                                                                |
| `ambiguous`               | given back | Counts toward the session's `infraPerSession`; the client may upload again                                                                                                                               |
| `infra`                   | given back | The verifier's fault: pauses the ceremony (`verifier unavailable`), counts toward the identity's hold and the session's `infraPerSession`                                                                |
| no answer by the deadline | given back | Applied as `infra` by the alarm                                                                                                                                                                          |

A `valid` report that contradicts the job (another index, another contribution hash than the
client claimed, a log that is not the hashed one), or that the transcript could not hold (after
the acceptance window or the beacon), is treated as `infra`: nobody is penalized and nothing is
accepted. Once every circuit is accepted or skipped the session ends by itself. A session released
for `infra` counts toward the contributor's cooldown, so an upload that reliably stalls the
verifier cannot pause the ceremony every turn.

## VerifierContainer

[`verifier-container.ts`](../packages/coordinator/src/verifier/verifier-container.ts) runs the
verifier service as a Cloudflare Container, one per ceremony (`getByName(CEREMONY_ID)`), bound only
in the testnet and mainnet environments.

| Method          | Called by                                 | Does                                                                                                                      |
| --------------- | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `warm()`        | a successful claim                        | Records a warm-up and sets the alarm, so the first upload does not wait for a cold start                                  |
| `enqueue(spec)` | a dispatch                                | Stores the job and sets the alarm                                                                                         |
| `healthy()`     | `CeremonyDO` while paused by the verifier | `/healthz` of a running container on the current image; otherwise starts one and answers false                            |
| `alarm()`       | the platform                              | Drops stale jobs, starts the container if needed, posts every job not yet posted to this start, and watches again in 30 s |

Starting a container:

1. A container running an older image is destroyed first, so the coordinator and the verifier
   always run the same release.
2. The start counter is incremented. Jobs live in the verifier process's memory, so a job posted
   to an earlier start (a crash, a deploy) is posted again to the new one; the coordinator takes a
   second report as a duplicate.
3. Outbound HTTPS to the host of `COORDINATOR_URL` is intercepted and routed to `VerifierEgress`.
4. The container starts with internet access disabled and the environment `COORDINATOR_URL`,
   `VERIFIER_HMAC_KEY`, `INIT_SHA256` (from the frozen setup) and `NODE_EXTRA_CA_CERTS`.
5. The alarm waits until `/healthz` answers. At startup the service mirrors the published inputs
   from `/artifacts`, checks `init.json` against `INIT_SHA256` and every other input against the
   pins in `init.json`. A container not healthy within the boot limit is destroyed, so the
   platform's retry of the failed alarm starts afresh.

A job older than 6 minutes (past the verify deadline, already `infra` on the coordinator) or queued
for another ceremony is dropped without a start. A refusal from the verifier is logged, not
retried.

| Constant                          | Value        |
| --------------------------------- | ------------ |
| Port                              | 8788         |
| Instance type                     | `standard-3` |
| Boot limit                        | 5 min        |
| Idle timeout                      | 30 min       |
| Job dropped after                 | 6 min        |
| Watch interval while jobs may run | 30 s         |
| `/healthz` timeout                | 2 s          |

### No internet: VerifierEgress

The container cannot reach the internet. Its HTTPS requests to the coordinator's own host are
intercepted by the platform and handed to
[`VerifierEgress`](../packages/coordinator/src/verifier/verifier-egress.ts), a `WorkerEntrypoint`
that passes them to the Worker's own routes. The verifier therefore reaches `/artifacts` and
`/internal` without public DNS, and an outage of the domain cannot cut it off.

- These requests never crossed the edge and carry no client address, so `VerifierEgress` sets
  `cf-connecting-ip` to a fixed internal address (`10.0.0.1`); the per-network rate limits count
  the container as that one client.
- The interception presents a platform certificate; Node trusts it through
  `NODE_EXTRA_CA_CERTS=/etc/cloudflare/certs/cloudflare-containers-ca.crt`.

### A verifier elsewhere

With `VERIFIER_URL` set, jobs are posted to `<VERIFIER_URL>/verify` instead and health is
`GET <VERIFIER_URL>/healthz`; this is how local runs and the e2e tests use a verifier process. If
that verifier sits behind a Cloudflare Tunnel with Access, the optional secrets
`VERIFIER_ACCESS_CLIENT_ID` and `VERIFIER_ACCESS_CLIENT_SECRET` add the service token's headers
(over https only). Redirects are never followed. See [verifier.md](verifier.md) for the service.

## Publication

After each commit `CeremonyDO` writes `transcript.json` and `status.json` to the public bucket.
Each carries a version of its content, kept in the `published` table, so unchanged content is not
written again. Publications run one after another, so an older one never lands after a newer one;
a failed write is retried every 30 s by the alarm. A transcript that fails core's integrity checks
is withheld and logged, while `status.json` still goes out. A sealed ceremony's transcript includes
its final records.

### Edge cache

`/api/status`, `/api/transcript`, `/api/receipt/*` and `/api/archive` are served from the edge cache
for `PUBLIC_CACHE_SECONDS` (0 to 60, 5 on testnet and mainnet), so readers never queue behind the
single object. The cache key is origin and path only (no query string). Only `200` and `404`
answers are cached. Browsers are told `max-age=0`, so a polling page never freezes on a stale
status. Identified answers (one's place, link, results, tokens) are `no-store`.

### Public files

`/artifacts/*` and `/archive/*` serve files as inert bytes: `nosniff`, a sandboxing CSP, the stored
content type or `application/octet-stream`.

| Behaviour | Detail                                                                                                                                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Caching   | `genesis/` files are `immutable` for a year; everything else is `no-cache` and revalidated by ETag (`304` when current)                                                                                                   |
| Resuming  | `Range: bytes=<from>-` or `bytes=<from>-<to>` answers `206` with `Content-Range`; `If-Range` ties the span to the version the client started with, else the whole file is served. Every answer has `Accept-Ranges: bytes` |
| Archive   | `/archive/<id>/…` serves only a folder that holds `ceremony.json`, or the current ceremony's; any other name answers as a missing file, so a ceremony's name stays private until announced                                |

## Configuration

Set in [`wrangler.jsonc`](../packages/coordinator/wrangler.jsonc) per environment (`env.testnet`,
`env.mainnet`; nothing is inherited). Locally, secrets go in `.dev.vars` (see
`packages/coordinator/.dev.vars.example`).

### Bindings

| Binding                         | Kind                                                                | Purpose                                 |
| ------------------------------- | ------------------------------------------------------------------- | --------------------------------------- |
| `CEREMONY`                      | Durable Object (`CeremonyDO`, SQLite)                               | The ceremony                            |
| `VERIFIER_CONTAINER`            | Durable Object (`VerifierContainer`, SQLite) with a container image | The verifier; testnet and mainnet only  |
| `PUBLIC`                        | R2                                                                  | Published files                         |
| `PRIVATE`                       | R2                                                                  | Uploads under verification              |
| `JOIN_LIMIT` … `ARTIFACT_LIMIT` | Rate limiting                                                       | See [Rate limits](#rate-limits)         |
| assets                          | Static assets                                                       | The built web client (`../client/dist`) |

### Variables

| Variable                           | Meaning                                                                                                                                 |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `CEREMONY_ID`                      | The ceremony this deployment runs; also its folder in both buckets. Must equal the announcement's `ceremony_id`                         |
| `ENVIRONMENT`                      | `local`, `testnet` or `production` (mainnet). Decides which network's announcement may be frozen and whether local privileges can apply |
| `GITHUB_CLIENT_ID`                 | This environment's GitHub OAuth app; callback `<origin>/auth/github/callback`                                                           |
| `VERIFIER_URL`                     | A verifier run elsewhere (https; plain http only on a loopback host). Empty: the container                                              |
| `COORDINATOR_URL`                  | This deployment's public https origin, for the container. Required with `VERIFIER_CONTAINER`                                            |
| `ANNOUNCEMENT_SHA256`              | SHA-256 of the one `ceremony.json` this deployment may freeze. Empty: any of its network                                                |
| `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` | The Access application guarding `/admin/*`                                                                                              |
| `ACCESS_OPERATORS`                 | Comma-separated emails and service-token client ids allowed on `/admin`. Empty: nobody                                                  |
| `PUBLIC_CACHE_SECONDS`             | Edge-cache time of public reads, 0 to 60                                                                                                |
| `TURNSTILE_SITE_KEY`               | The join widget's site key, public by design. Empty: nobody can join outside a local run                                                |

### Secrets

| Secret                                                       | Meaning                                                                     |
| ------------------------------------------------------------ | --------------------------------------------------------------------------- |
| `SESSION_KEY`                                                | Signs session cookies, OAuth state and CLI tokens                           |
| `VERIFIER_HMAC_KEY`                                          | Authenticates coordinator ⇄ verifier requests; also passed to the container |
| `GITHUB_CLIENT_SECRET`                                       | The OAuth app's secret                                                      |
| `TURNSTILE_SECRET`                                           | Turnstile siteverify secret                                                 |
| `VERIFIER_ACCESS_CLIENT_ID`, `VERIFIER_ACCESS_CLIENT_SECRET` | Optional, together: Access service token for a verifier behind a Tunnel     |

The first four are listed as required in `wrangler.jsonc`, so a deploy is refused while one is
missing. They are set per network with `wrangler secret put <NAME> --env <network>`.

### Configuration checks

[`config-problems.ts`](../packages/coordinator/src/env/config-problems.ts) refuses to serve when:

- `CEREMONY_ID` is not a valid ceremony id;
- `SESSION_KEY` or `VERIFIER_HMAC_KEY` is shorter than 32 bytes, or the two are the same HMAC key
  (the verifier's host could otherwise mint session tokens);
- `ENVIRONMENT` is not `local`, `testnet` or `production`, or is `local` with a public
  `COORDINATOR_URL`;
- `PUBLIC_CACHE_SECONDS` is outside 0 to 60;
- `ACCESS_TEAM_DOMAIN` is not `https://<team>.cloudflareaccess.com`;
- `VERIFIER_URL` is not https (or plain http on a loopback host);
- the container is used and `COORDINATOR_URL` is not an https origin;
- `ANNOUNCEMENT_SHA256` is neither empty nor 64 lowercase hex digits;
- only one of `VERIFIER_ACCESS_CLIENT_ID` and `VERIFIER_ACCESS_CLIENT_SECRET` is set.

Deploys are described in [releases.md](releases.md); running the coordinator locally in
[development.md](development.md).
