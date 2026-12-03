# Operating a ceremony

The operator's runbook: preparing a ceremony, announcing and publishing it, steering it while it
is open, and finalizing it. Everything here uses the CLI ([cli.md](cli.md)) and the coordinator's
`/admin` routes ([coordinator.md](coordinator.md)). For what each step means cryptographically, see
[ceremony-protocol.md](ceremony-protocol.md).

## Overview

```mermaid
flowchart LR
  init[init] --> announce[announce] --> publish[publish-init]
  publish --> open((OPEN))
  open -->|close time| closed((CLOSED))
  closed --> download[download] --> finalize[finalize] --> final[publish-final]
  final --> finalized((FINALIZED))
```

| Step        | Command                                 | Result                                                                       |
| ----------- | --------------------------------------- | ---------------------------------------------------------------------------- |
| 1. Prepare  | `init`                                  | Genesis keys and `genesis/init.json` from a tagged circuits release          |
| 2. Announce | `announce`                              | `ceremony.json`, the root of trust, and the SHA-256 to publish               |
| 3. Publish  | `publish-init`                          | Setup uploaded and frozen on the coordinator; listed in `announcements.json` |
| 4. Run      | (the line)                              | Contributors take turns; the operator can pause, resume, close               |
| 5. Finalize | `download`, `finalize`, `publish-final` | Beacon applied, final keys published, coordinator read-only                  |

## Before you start

- The coordinator for the network is deployed and configured ([releases.md](releases.md)).
- A Cloudflare Access service token whose Client ID is in the Worker's `ACCESS_OPERATORS` list and
  which an Access policy ("Service Auth") lets through to `/admin`. The CLI reads it from
  `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`, and only sends it over https.
- The Hermez ptau, `powersOfTau28_hez_final_16.ptau`, checked against its pin (every command checks
  it again).
- A clone of the circuits repository at the tag being set up, and the `pack-verifying-key` tool
  from groth16-proofs for `finalize` and `verify`.

Load the service token without echoing it:

```bash
read -r "CF_ACCESS_CLIENT_ID?Client ID: "
read -rs "CF_ACCESS_CLIENT_SECRET?Client Secret: "; echo
export CF_ACCESS_CLIENT_ID CF_ACCESS_CLIENT_SECRET
```

(`read -p` instead of the `?` prompt in bash.)

## 1. Prepare: `init`

```bash
PTAU=<path to powersOfTau28_hez_final_16.ptau>

pnpm ceremony init --ceremony-id orbinum-testnet-public-1 --circuits-repo ../circuits \
  --circuits-ref v0.17.1 --circuit-ids shield=3,unshield=2,transfer=1 --ptau $PTAU
```

`init` takes the circuits and their on-chain ids from `--circuit-ids` and everything else from the
tagged release: each r1cs must be the one the release's `manifest.json` publishes for the active
version, and the ceremony key becomes the next version. Circuits larger than the bounds the session
and verifier were measured for (40,000 constraints each, 60,000 in all) are refused unless
`--beyond-measured-bounds` is passed after re-measuring those bounds.

## 2. Announce: `announce`

```bash
pnpm ceremony announce --dir artifacts/orbinum-testnet-public-1 --network testnet \
  --circuits-repo ../circuits --circuits-tag v0.17.1 --min-contributions 3 --close <ISO time>
```

`ceremony.json` pins `init.json`, the circuits tag and commit, the minimum contributions, the
invited contributors, the schedule and the drand round of the beacon. Its SHA-256, printed by the
command, is what contributors and verifiers check everything against. Publish it on Orbinum's
channels before the ceremony opens.

Invitations:

- `--invite <id,id,…>` names GitHub accounts by numeric id (`gh api users/<login> --jq .id`). They
  skip the GitHub account thresholds and are queued ahead of everyone else.
- `--closed` admits only the invited accounts, for private rehearsals. A mainnet ceremony is always
  open, and `verify` fails a closed ceremony with any contributor outside the list.
- The list is public with the announcement and stays in the archive, including invitees who never
  contribute: tell invitees before collecting their ids.

## 3. Publish: `publish-init`

```bash
pnpm ceremony publish-init --dir artifacts/orbinum-testnet-public-1 \
  --coordinator https://ceremony.testnet.orbinum.network --ptau $PTAU
```

1. Every file is checked against its pin, and the bytes checked are the bytes uploaded.
2. `genesis/`, `r1cs/`, the ptau mirror and, last, `ceremony.json` are uploaded to the public bucket.
3. The coordinator validates the setup again and freezes it. Publishing the same setup again is a
   no-op; a different one is refused.
4. The ceremony is added to [`announcements.json`](../announcements.json) at the repository root,
   with its site and announcement SHA-256.

`announcements.json` is how contributors get the hash from a source other than the ceremony's site:
the agent runbook and the CLI instructions read it from the release they install. After
`publish-init`:

- Commit `announcements.json` and tag a release ([releases.md](releases.md)) before contributors
  use the CLI.
- Add the same row to the contributor guide (docs.orbinum.network, "Where and when").

`publish-init` never replaces an entry: if the list already has the ceremony id with another hash
or site, it stops before uploading anything. A local coordinator (http) is not listed unless
`--announcements <file>` names a list.

The ceremony opens on its own at the announced time.

## 4. While it is open

### Watching it

| Source                          | What it tells                                                                 |
| ------------------------------- | ----------------------------------------------------------------------------- |
| `GET /api/status`               | Phase, people in line, whether a turn is active, sessions, contributors       |
| `GET /artifacts/status.json`    | The same plus each circuit's head and the transcript's head                   |
| `GET /api/transcript`           | The live transcript, including every `state` record (pauses and their reason) |
| `wrangler tail --env <network>` | Worker, Durable Object and verifier container logs                            |

### Operator actions

State changes go to `POST /admin/state` with one action; `POST /admin/unhold` lifts a hold on an
identity.

```bash
curl -sS -X POST https://ceremony.testnet.orbinum.network/admin/state \
  -H "x-ceremony-operator: 1" \
  -H "content-type: application/json" \
  -H "cf-access-client-id: $CF_ACCESS_CLIENT_ID" \
  -H "cf-access-client-secret: $CF_ACCESS_CLIENT_SECRET" \
  -d '{"action":"resume"}'
```

| Request body                         | Allowed in   | Effect                                                      |
| ------------------------------------ | ------------ | ----------------------------------------------------------- |
| `{"action":"pause"}`                 | OPEN         | Pauses the line; the active session's clock stops           |
| `{"action":"resume"}`                | PAUSED       | Reopens; also allows the verifier one more automatic resume |
| `{"action":"close"}`                 | OPEN, PAUSED | Closes early; a verification in flight may still finish     |
| `{"githubId": N}` to `/admin/unhold` | any          | Lifts a hold placed after repeated infrastructure failures  |

The `x-ceremony-operator: 1` header is required on every `/admin` call. `cloudflared access token`
does not apply to service tokens; send the two `cf-access-client-*` headers as above.

### Pauses and what to do

| Reason in the transcript   | Cause                                                                                                                       | What happens                                                                       | What to do                                                      |
| -------------------------- | --------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `operator`                 | You paused it                                                                                                               | Waits for you                                                                      | `resume` when ready                                             |
| `verifier unavailable`     | A verification failed for infrastructure reasons                                                                            | Resumes on its own once the verifier answers again, once per accepted contribution | If it stays paused, check the container logs, then `resume`     |
| `contributors unreachable` | At least 10 people in line and none of them checked in within a minute (an outage between contributors and the coordinator) | The line is kept intact                                                            | Wait until contributors can reach the site again, then `resume` |

After an outage of the domain, resolvers may keep the "does not exist" answer for up to the zone's
negative TTL (an hour for `.network`). Wait before resuming: while paused, every page that reads its
place still counts as present, so the longer you wait, the more people keep their place. Resuming
while nobody is back pauses the ceremony again rather than emptying the line.

## 5. Finalize

After the close and the announced drand round:

```bash
PACKER=../groth16-proofs/target/release/pack-verifying-key

pnpm ceremony download --from https://ceremony.testnet.orbinum.network/artifacts \
  --dir artifacts/orbinum-testnet-public-1 --announcement-sha256 <hex>
pnpm ceremony finalize --dir artifacts/orbinum-testnet-public-1 --vk-packer $PACKER
pnpm ceremony publish-final --dir artifacts/orbinum-testnet-public-1 \
  --coordinator https://ceremony.testnet.orbinum.network
```

`finalize` seals the announced drand round, builds and checks the final keys. `publish-final` hands
the result to the coordinator, which checks it against its own transcript, publishes `final/*` and
the final `transcript.json`, and becomes read-only. Then publish the transcript's SHA-256 and each
circuit's `vk_hash` on Orbinum's channels, so verifiers can compare
([verifying-a-ceremony.md](verifying-a-ceremony.md)).

## Moving to the next ceremony

Each network keeps one pair of buckets and each ceremony its own folder (`<ceremony_id>/…`). A
deployment moves to its next ceremony by changing `CEREMONY_ID` in `wrangler.jsonc` and deploying;
earlier ceremonies stay published under `/archive/<ceremony_id>/` and on the site's Archive page.

## Rehearsing locally

The whole flow runs locally without Cloudflare: `contribute-local` simulates contributors on one
machine, and the e2e stack runs a real coordinator and verifier ([development.md](development.md)).

```bash
pnpm ceremony init --ceremony-id rehearsal-1 --circuits-repo ../circuits --circuits-ref v0.17.1 \
  --circuit-ids shield=3,unshield=2,transfer=1 --ptau $PTAU
pnpm ceremony announce --dir artifacts/rehearsal-1 --network testnet --circuits-repo ../circuits \
  --circuits-tag v0.17.1 --min-contributions 3 --close <ISO time>
pnpm ceremony contribute-local --dir artifacts/rehearsal-1 --ptau $PTAU --contributors 3
pnpm ceremony finalize --dir artifacts/rehearsal-1 --ptau $PTAU --vk-packer $PACKER
```
