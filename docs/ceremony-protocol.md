# Ceremony protocol

This document describes how the Orbinum trusted setup ceremony works from start to finish: the inputs it freezes, the lifecycle, one contributor's session, the checks every upload must pass, the identity and signature formats, the drand beacon, finalization and the transcript. It is written for auditors and for anyone who wants to check a published ceremony. For what the ceremony guarantees and what it does not, see [security-model.md](security-model.md).

## 1. Overview

The ceremony produces Groth16 proving and verification keys for the circuits of the Orbinum shielded pool (`shield`, `unshield`, `transfer` in the current ceremonies). A Groth16 setup has two phases:

| Phase                   | What it produces                                 | How this ceremony gets it                                                 |
| ----------------------- | ------------------------------------------------ | ------------------------------------------------------------------------- |
| Phase 1 (Powers of Tau) | Powers of a secret τ, independent of any circuit | Reused: the Hermez file `powersOfTau28_hez_final_16.ptau`, pinned by hash |
| Phase 2 (per circuit)   | The circuit's proving key, with a secret δ       | Run here: one multi-party chain per circuit, then a public drand beacon   |

Each Phase 2 contribution multiplies δ by a fresh secret and proves knowledge of it. The final key of a circuit is sound as long as at least one contribution in that circuit's chain was honest (see [security-model.md](security-model.md)).

The parties involved:

| Party            | Role                                                                                                                                    |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Operator         | Freezes the inputs, announces the ceremony, publishes the setup, finalizes after the close                                              |
| Coordinator      | Cloudflare Worker and Durable Object: sign-in, queue, uploads, transcript, publication ([coordinator.md](coordinator.md))               |
| Verifier service | Checks every upload before the chain advances ([verifier.md](verifier.md))                                                              |
| Contributor      | Adds secret randomness to every circuit in one session, from the browser ([web-client.md](web-client.md)) or the CLI ([cli.md](cli.md)) |
| drand            | Public randomness for the beacon, at a round fixed before contributions open                                                            |
| Anyone           | Re-verifies the published ceremony from its announced hash ([verifying-a-ceremony.md](verifying-a-ceremony.md))                         |

## 2. Phase 1: the reused Powers of Tau

| Field       | Value                                                                                                                              |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| File        | `powersOfTau28_hez_final_16.ptau` (Hermez / Polygon zkEVM Powers of Tau)                                                           |
| Curve       | BN254 (`bn128` in snarkjs)                                                                                                         |
| Power       | 16: up to 2^16 = 65,536 domain points                                                                                              |
| Size        | 75,580,568 bytes                                                                                                                   |
| BLAKE2b-512 | `6a6277a2f74e1073601b4f9fed6e1e55226917efb0f0db8a07d98ab01df1ccf43eb0e8c3159432acd4960e2f29fe84a4198501fa54c8dad9e43297453efec125` |
| Pin         | [`../packages/core/src/config/ptau.ts`](../packages/core/src/config/ptau.ts)                                                       |

The file is pinned by its BLAKE2b-512, not by where it comes from: any mirror is acceptable, and every tool (`init`, the verifier service, `verify`) refuses a file with another hash. The original Hermez hosts stopped serving it in September 2026; Orbinum's own copies (each deployed coordinator's `/artifacts/ptau/…` and a `ceremony-verifier` release) are listed first.

Why 2^16. snarkjs needs an evaluation domain of the next power of two at or above `constraints + public signals + 1` ([`domain-power.ts`](../packages/core/src/formats/r1cs/domain-power.ts)). The largest circuit, `transfer` (34,200 constraints and 9 public signals in circuits v0.17.1), needs 2^16, the whole file. `init` refuses any circuit that does not fit.

Use exactly this file. When a circuit's domain is the full size of the ptau, the circuit hash (csHash) snarkjs computes depends on the file itself, not only on its Phase 1 values. A larger Hermez file of the same Phase 1 (`_17`, or the full file) gives `transfer` another csHash, and `snarkjs zkey verify` then reports a correct key as `Circuit does not match`. The CLI refuses any other file for `--ptau`.

## 3. Phase 2 inputs

Everything a circuit's chain depends on is frozen before contributions open and pinned in `genesis/init.json` (schema `orbinum-ceremony/init/v1`, [`init/types.ts`](../packages/core/src/ceremony/init/types.ts)):

| Input          | Source                                                                                                                         | Pinned as                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------ |
| Circuit source | A tagged release of [`orbinum/circuits`](https://github.com/orbinum/circuits)                                                  | `source.ref`, `source.commit` (and in `ceremony.json`) |
| Compiler       | circom 2.2.3, flags `--r1cs --O1`; circomlib as the release's lockfile pins it                                                 | `tooling`                                              |
| R1CS           | Compiled from the tag; its SHA-256 must equal the one the release's `manifest.json` publishes for the circuit's active version | `r1cs_sha256` per circuit                              |
| ptau           | Section 2                                                                                                                      | `ptau.file`, `ptau.blake2b512`, `ptau.size`            |
| snarkjs        | 0.7.6, exact version                                                                                                           | `tooling.snarkjs`                                      |
| Genesis zkey   | `snarkjs groth16 setup <r1cs> <ptau>`: δ is the generator, so it is insecure by construction and only roots the chain          | `genesis_sha256`, `cs_hash` per circuit                |

Per circuit, `init.json` also records `name`, `circuit_id` (the on-chain circuit id the operator names), `ceremony_version` (the release's active version + 1: the version the final key is registered as), `constraints`, `public_signals`, `wires` and `domain_power`. `created_at` is when the inputs were frozen; it also serves as the GitHub account age cutoff (section 6.1).

Circuits are listed in session order, fewest constraints first ([`session-order.ts`](../packages/core/src/ceremony/init/circuits/session-order.ts)), so a client problem surfaces on the smallest circuit. With circuits v0.17.1 that is `shield → unshield → transfer`.

The session and verifier time bounds were measured for circuits of up to 40,000 constraints each and 60,000 in total ([`circuits.ts`](../packages/core/src/config/circuits.ts)). `init` refuses larger circuits unless the operator passes `--beyond-measured-bounds` after re-measuring.

Why the R1CS is frozen: the proving key encodes this exact constraint system. If it changed mid-ceremony, every earlier contribution would be to a different circuit; after the ceremony, a changed circuit needs a new Phase 2.

## 4. Lifecycle

```mermaid
flowchart LR
  init[init] --> announce[announce]
  announce --> pub[publish SHA-256<br/>announcements.json]
  pub --> pinit[publish-init]
  pinit --> open[OPEN]
  open --> contrib[contributions]
  contrib --> close[CLOSED]
  close --> beacon[drand round R]
  beacon --> finalize[finalize]
  finalize --> pfinal[publish-final]
  pfinal --> fin[FINALIZED]
  fin --> verify[verify]
```

1. **`init`** compiles each circuit from the tagged release, checks its r1cs against the release manifest, builds each genesis zkey and writes `genesis/init.json`.
2. **`announce`** writes `ceremony.json`, the root of trust (section 4.1), and prints its SHA-256.
3. **Publish the hash.** The SHA-256 of `ceremony.json` is published on Orbinum's official channels and listed in [`announcements.json`](../announcements.json) in this repository, keyed by ceremony id. A signed release carries it, apart from the ceremony's site, so a contributor never has to take the hash from the coordinator it is meant to check.
4. **`publish-init`** checks every setup file against its pin and uploads those same bytes to the coordinator, in a fixed order with `ceremony.json` last ([`setup-files.ts`](../packages/core/src/ceremony/layout/files/setup-files.ts)): `init.json`, each r1cs and genesis, the ptau, then the announcement. Published files are immutable, so the announcement is never public before every file it pins. It then configures the coordinator, which validates the setup again. For an https coordinator it adds the ceremony to `announcements.json`, and refuses another hash under an id already listed.
5. **Open.** The coordinator's alarm moves the ceremony from `SCHEDULED` to `OPEN` at `schedule.open`.
6. **Contributions.** One session at a time (section 5).
7. **Close.** At `schedule.close` (or earlier, by the operator) the ceremony moves to `CLOSED`. No new upload is taken, but an upload already in verification may still be accepted until close + 5 minutes (the verify deadline). A session still open at the close is released without penalty.
8. **Beacon.** The drand round fixed in the announcement is emitted at `schedule.beacon` or just after (section 7).
9. **`finalize`** (operator, offline) seals the beacon into the transcript, applies it to each circuit, verifies the final keys and writes `final/` (section 8).
10. **`publish-final`** uploads `final/*` and hands the sealed beacon and final records to the coordinator, which checks them against its own transcript and becomes read-only (`FINALIZED`).
11. **`verify`** lets anyone re-check everything from the announced hash ([verifying-a-ceremony.md](verifying-a-ceremony.md)).

Commands are described in [cli.md](cli.md) and the operator's procedure in [operating-a-ceremony.md](operating-a-ceremony.md).

### 4.1 `ceremony.json`: the root of trust

Schema `orbinum-ceremony/announcement/v1` ([`announcement/types.ts`](../packages/core/src/ceremony/announcement/types.ts), validated by [`validate-announcement.ts`](../packages/core/src/ceremony/announcement/document/validate-announcement.ts)):

| Field                    | Content                                                                                         | What it fixes                                            |
| ------------------------ | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `ceremony_id`, `network` | Instance id; `local`, `testnet` or `mainnet`                                                    | Testnet keys cannot pass as mainnet keys                 |
| `init_sha256`            | SHA-256 of the exact bytes of `genesis/init.json`                                               | Every r1cs, genesis and csHash                           |
| `circuits_source`        | `{ repo, tag, commit }`; outside `local` the repo must be `https://github.com/orbinum/circuits` | Which audited source the circuits come from              |
| `min_contributions`      | Minimum per circuit; at least 50 on mainnet                                                     | Ceremonies with too few contributions                    |
| `admission` (optional)   | `{ mode: open \| closed, invited: [GitHub ids, ascending] }`                                    | Who is invited, and in `closed` mode who may join at all |
| `schedule`               | `open`, `close`, `beacon` (ISO times)                                                           | The contribution window and the beacon time              |
| `beacon`                 | `{ network: quicknet, chain_hash, round, iterations_exp: 10 }`                                  | The drand round, derived from `schedule.beacon`          |

Validation rules: `open < close ≤ beacon`; the beacon is at least 5 minutes after the close on testnet and 24 hours on mainnet (default delay 24 hours); `round` must be exactly the first drand round at or after `schedule.beacon`; a `closed` ceremony is never allowed on mainnet and must invite at least `min_contributions` accounts.

Each announced ceremony's `ceremony.json` is published at `/archive/<ceremony_id>/ceremony.json` on its network's site, and its SHA-256 in [`announcements.json`](../announcements.json).

From this one hash everything else is reachable by pins: `ceremony.json` → `init.json` (by its bytes) → r1cs and genesis files (by SHA-256) → transcript (anchored in `ceremony.json`) → contributions, logs and final files (by the SHA-256 their records carry).

### 4.2 Ceremony states

| State       | Meaning                                                          |
| ----------- | ---------------------------------------------------------------- |
| `SCHEDULED` | Set up, not open yet                                             |
| `OPEN`      | Turns are granted                                                |
| `PAUSED`    | No new turn; the active session's clock is frozen                |
| `CLOSED`    | No turn and no upload; a verification in flight may still finish |
| `FINALIZED` | Read-only: every event, attestations included, is refused        |

```mermaid
stateDiagram-v2
  [*] --> SCHEDULED
  SCHEDULED --> OPEN: schedule.open
  OPEN --> PAUSED: operator, verifier failure,<br/>contributors unreachable
  PAUSED --> OPEN: operator, verifier back (once)
  OPEN --> CLOSED: schedule.close or operator
  PAUSED --> CLOSED: schedule.close or operator
  CLOSED --> FINALIZED: publish-final (sealed beacon)
```

Every transition is appended to the transcript as a `state` record with a reason, except `CLOSED → FINALIZED`, which the sealed beacon record stands for. A pause caused by the verifier lifts by itself when the verifier answers again, but only once until a contribution is accepted; a verifier that answers yet cannot verify pauses the ceremony again and waits for the operator. A pause because nobody in a long line is reachable also waits for the operator ([security-model.md](security-model.md#outages)).

## 5. A contributor's session

One session is active at a time, and it covers every circuit of the ceremony in session order. An identity that loses its turn can queue again and is offered only the circuits it has not contributed to yet.

### 5.1 Admission and the queue

1. **Sign in with GitHub** (authorization-code flow with PKCE S256). An account may join if it was created before `init.json`'s `created_at` and at least 30 days before joining, has at least 1 public repository and follows at least 5 accounts ([`contributors.ts`](../packages/core/src/config/contributors.ts)). Invited accounts skip these thresholds; in a `closed` ceremony only invited accounts may join.
2. **Link a wallet**: the wallet signs a link payload over a single-use nonce (section 6.2).
3. **Join the queue** from the browser, behind a Turnstile check. Invited accounts are queued ahead of everyone not invited.
4. **Turn granted**: the contributor has 30 seconds to claim it. A page that stopped checking in for 60 seconds is skipped without penalty when its turn comes.
5. **Heartbeats** every 30 seconds keep the claimed session alive.

A CLI contributor does steps 1 to 3 in the browser, then mints a CLI token there and runs `orbinum-ceremony contribute` with it ([cli.md](cli.md)).

### 5.2 One circuit, step by step

1. **Download the head**, the latest accepted zkey of the circuit, from the public artifacts. The download resumes after a stall.
2. **Check the head**: its SHA-256 must be the head the coordinator announced and its csHash the circuit's csHash from `init.json`. The CLI also requires the head to be the last key of the circuit's chain in a transcript anchored in the announced `ceremony.json`.
3. **Contribute**: snarkjs 0.7.6 `zkey contribute` on the head (section 5.3).
4. **Self-check**: the client runs the verifier's own pre-checks (section 5.4, checks 1 to 9) on its output with the same core code, before a byte is uploaded.
5. **Upload** the zkey to the Worker (`PUT /api/session/upload/:circuit`) with a claim `{ input_sha256, output_sha256, contribution_hash }`. `Content-Length` is required and bounded by the genesis size + 1 KiB × k ([`max-upload-size.ts`](../packages/core/src/verification/upload/max-upload-size.ts)). The Worker streams the body into the private bucket under a key only it writes (`verify/<seq>/<circuit>/<attempt>-<random>.zkey`) and keeps it only if it is exactly the declared length and hashes to the claimed `output_sha256`. The contributor never gets bucket credentials or a URL.
6. **Verify**: the coordinator sends the verifier a job (never a URL); the verifier reads the bytes through the coordinator's HMAC-authenticated `/internal/objects` route and runs the checks of section 5.4. The session clock is frozen meanwhile.
7. **Result**: on `valid` the coordinator copies the object and its verify log to their public paths (R2 checks both SHA-256s), advances the head and appends the contribution record, in one commit.

Each circuit has 6 minutes from asking for the head until the upload lands ([`client.ts`](../packages/core/src/config/client.ts)); past it the client ends the turn so the line moves on, and what was accepted still counts.

### 5.3 Randomness

| Path    | Where the secret is drawn                                                                                                                                                                                                                          | What else holds it                                                                                                   |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Browser | A fresh module Web Worker per circuit ([`worker.ts`](../packages/client/src/contribution/compute/worker.ts)): 32 bytes of `crypto.getRandomValues`, plus optional text from the contributor; snarkjs adds 64 bytes of its own from the same source | Nothing: the page never receives it. The worker zeroes its buffers, answers once, closes, and the page terminates it |
| CLI     | A child process per circuit ([`in-process/contribute.ts`](../packages/verifier/src/snarkjs/in-process/contribute.ts)): 32 bytes of Node's `randomBytes` (the OS CSPRNG); snarkjs adds its own                                                      | Nothing: the parent process passes an empty entropy and never holds it; the child exits after the contribution       |

`Math.random` is never used. Each circuit gets its own fresh randomness; nothing is shared across circuits. JavaScript cannot guarantee memory erasure (see [security-model.md](security-model.md#known-limits)).

### 5.4 Upload checks, in order

The checks run cheapest first; any failure ends the job with `rejected` and a reason. Checks 1 to 9 are core's pure pre-checks ([`precheck-upload.ts`](../packages/core/src/verification/upload/precheck-upload.ts)); check 10 is snarkjs in a bounded child process ([`verify-upload.ts`](../packages/verifier/src/pipeline/verify-upload.ts)).

| #   | Check                                                                                                                                                                                                                                                                                                                                                                         | Reject reason                                                                                                                 |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| 1   | The circuit holds fewer than 9,999 contributions                                                                                                                                                                                                                                                                                                                              | `malformed`                                                                                                                   |
| 2   | The claim is well formed (hex of the right lengths, normalized to lowercase)                                                                                                                                                                                                                                                                                                  | `malformed-claim`                                                                                                             |
| 3   | SHA-256 of the bytes = the claimed `output_sha256`                                                                                                                                                                                                                                                                                                                            | `output-hash-mismatch`                                                                                                        |
| 4   | The claimed `input_sha256` = the current head's `output_sha256`                                                                                                                                                                                                                                                                                                               | `stale-head`                                                                                                                  |
| 5   | Canonical layout: binfile version 1, sections 1 to 10 exactly once and in order, nothing after the last, at most 32 sections ([`check-zkey-structure.ts`](../packages/core/src/formats/mpc/check-zkey-structure.ts))                                                                                                                                                          | `malformed`                                                                                                                   |
| 6   | Same as the genesis: header section byte-equal, Groth16 header byte-equal outside δ, sections 3 to 9 of the genesis' sizes; δ in G1 and G2 canonical, on the curve, not at infinity, δ₂ in the G2 subgroup; every L and H point canonical and on its curve ([`check-against-genesis.ts`](../packages/core/src/verification/upload/genesis/check-against-genesis.ts))          | `malformed`                                                                                                                   |
| 7   | MPC section parsed with at most k entries; every point on its curve; the new entry's `g2_spx` in the G2 subgroup; names non-empty UTF-8                                                                                                                                                                                                                                       | `malformed`                                                                                                                   |
| 8   | Continuity ([`check-continuity.ts`](../packages/core/src/verification/upload/check-continuity.ts)): csHash = the circuit's; exactly k entries; entries 1..k−1 equal the recorded ones in hash, name and kind; entry k is a plain contribution (no beacon parameters) named in printable ASCII, 1 to 64 characters; its δ differs from the genesis δ and from every recorded δ | `cs-hash-mismatch`, `wrong-count`, `prefix-mismatch`, `name-rewritten`, `not-a-contribution`, `bad-name`, `noop-contribution` |
| 9   | The Groth16 header's δ equals the new entry's δ; h_k recomputed from the bytes (BLAKE2b-512, as snarkjs computes it) equals the claimed `contribution_hash`                                                                                                                                                                                                                   | `malformed`, `client-hash-mismatch`                                                                                           |
| 10  | `snarkjs zkvi` (verify from the pinned genesis and ptau) returns true **and** logs `ZKey Ok!`                                                                                                                                                                                                                                                                                 | `zkey-verify-failed`                                                                                                          |

Verifying from the genesis is equivalent to verifying from the r1cs because the genesis was built from r1cs + ptau, is pinned in `init.json`, and anyone can rebuild it byte for byte (`verify --rebuild-genesis`). The final keys are always verified from the r1cs (section 8).

If snarkjs throws on an upload, the result is `rejected / malformed`, not `infra`, unless the error is resource exhaustion (out of memory, file descriptors, disk) or a time or memory bound of the child process, or the verifier's own inputs went missing ([`classify-verifier-error.ts`](../packages/verifier/src/pipeline/classify-verifier-error.ts)). Otherwise a crafted upload could pause the ceremony at will.

The verify log (snarkjs output, printable and bounded) is published as `logs/<circuit>/<k>.log` and its SHA-256 goes into the record.

### 5.5 Result contract

| Result      | Meaning                                                                       | Effect on the session                                                                                                                                                            |
| ----------- | ----------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `valid`     | Every check passed                                                            | Head advances, record appended                                                                                                                                                   |
| `rejected`  | A definitive fault in the upload                                              | Attempt consumed: one retry, then the circuit is skipped for this session. Three rejections across sessions ban the identity                                                     |
| `ambiguous` | Reserved: accepted by the coordinator, never returned by the current verifier | Attempt given back; counts toward the session's `infra` bound                                                                                                                    |
| `infra`     | The verifier failed, timed out (5-minute deadline) or could not be reached    | Attempt given back; the ceremony pauses and the session clock stays frozen. The second `infra` in a session releases it; six for one identity hold it until the operator reviews |

The coordinator never takes a `valid` that contradicts the job (another index, another h_k than the client claimed, or a log that is not the hashed one): such a report counts as `infra`. Each job is identified by `(seq, circuit, attempt)`, where `attempt` is never reused within a session, so a late result can never apply to a later upload.

### 5.6 End of session: attestation and receipt

After the last circuit, the linked wallet signs one attestation covering every contribution of the session (section 6.3). The coordinator records it as an `attestation` record and ends the session. A CLI contributor signs it in the browser with the hashes the CLI prints.

If the attestation is never signed (tab closed, wallet refused), the contributions stay valid and in the chain; they are reported as unattested. No attestation is accepted from `schedule.beacon` on, so the transcript the beacon follows is final.

The contributor can download a **receipt**: the session's contribution and attestation records, each with its chain value, under the transcript's anchor ([`receipt-of.ts`](../packages/core/src/ceremony/transcript/reads/receipt-of.ts)). The site's verify page checks a receipt against the published transcript ([`check-receipt.ts`](../packages/core/src/ceremony/transcript/checks/receipt/check-receipt.ts)):

| Check         | Passes when                                                                                              |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| `ceremony`    | The receipt's ceremony id and announcement SHA-256 are the transcript's                                  |
| `intact`      | Every receipt record still matches its own chain value                                                   |
| `transcript`  | The published chain verifies from the announcement                                                       |
| `included`    | Every receipt record is in the transcript, unchanged                                                     |
| `session`     | The transcript holds no record of that session that the receipt lacks                                    |
| `wallet`      | Each contribution's wallet link signature verifies (not applicable without a wallet)                     |
| `attestation` | The attestation verifies and covers exactly the session's contributions (not applicable if never signed) |

A receipt proves no more than the transcript it is checked against; only the announcement hash from an official channel rules out a site serving another transcript.

## 6. Identity and signatures

Identity serves queue admission and attribution only. It is not part of the cryptographic argument.

### 6.1 Rules

- One GitHub account links one wallet, and one wallet belongs to one GitHub account, across the whole ceremony.
- A GitHub account (and a wallet) contributes at most once per circuit.
- An account may change its wallet with a new signed link until a contribution names that wallet, and not during its own session.
- The transcript stores the numeric `github_id` (stable across renames) and the login.

### 6.2 Link (on joining)

Signed once, before any compute is spent, to prove control of the wallet. Payload ([`identity/types.ts`](../packages/core/src/ceremony/identity/types.ts)):

| Field                       | Content                                                                                         |
| --------------------------- | ----------------------------------------------------------------------------------------------- |
| `ceremony_id`               | The ceremony                                                                                    |
| `github_id`, `github_login` | The signed-in GitHub account                                                                    |
| `account`                   | EVM address (lowercase or valid EIP-55 checksum) or SS58 address (valid checksum, one spelling) |
| `nonce`                     | 32 random bytes, lowercase hex, issued by the coordinator, single-use, valid 10 minutes         |
| `issued_at`                 | Unix seconds; must be within 10 minutes of the coordinator's clock                              |

### 6.3 Attestation (end of session)

| Field                                 | Content                                                                                                                               |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `ceremony_id`, `github_id`, `account` | As linked                                                                                                                             |
| `seq`                                 | The session number                                                                                                                    |
| `contributions`                       | At least one entry, in session order, each circuit at most once: `{ circuit, index, input_sha256, output_sha256, contribution_hash }` |
| `client`                              | `{ name, version, commit }` of the client build                                                                                       |

Only hashes are signed, never files. Because `input_sha256` is the unique head at that position, an attestation cannot be moved to another position or chain.

### 6.4 Signature schemes

| Wallets                                                      | Scheme    | Signed bytes                                                                                                                                                         | Signature size             |
| ------------------------------------------------------------ | --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| EVM (EIP-6963 wallets, `window.ethereum`)                    | `eip712`  | EIP-712 typed data, primary type `Link` or `Attestation`; domain `{ name: "Orbinum Trusted Setup", version: "1", salt: keccak256(utf8(ceremony_id)) }`, no `chainId` | 65 bytes, or 64 (EIP-2098) |
| Substrate extensions (Talisman, SubWallet, polkadot-js)      | `sr25519` | `"Orbinum Trusted Setup v1\n" + type + "\n" + JCS(payload)`, `type` = `link` or `attestation`; bare or `<Bytes>`-wrapped                                             | 64 bytes                   |
| Solana wallets (Wallet Standard), ed25519 extension accounts | `ed25519` | Same text as sr25519; the account is the SS58 form (prefix 42) of the ed25519 key                                                                                    | 64 bytes                   |

Verification is the same code in the Worker, the CLI and the browser ([`verify-signed.ts`](../packages/core/src/ceremony/identity/signatures/verify-signed.ts)). EIP-712 signatures are recovered with ethers and must recover to `account`. sr25519 counts only if the signature verifies as sr25519. ed25519 follows RFC 8032 with canonical encodings, and both the public key and `R` must be of prime order (the permissive ZIP-215 rules are not used). Every signature of an identity must be of the scheme it linked with.

### 6.5 Canonical forms and hashes

| Item                          | Rule                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------- |
| JSON that is hashed or signed | RFC 8785 (JCS) ([`canonical-json.ts`](../packages/core/src/primitives/hashing/canonical-json.ts)) |
| File hashes                   | SHA-256, lowercase hex                                                                            |
| csHash, h_k                   | BLAKE2b-512, lowercase hex, as snarkjs computes them                                              |
| Transcript chain              | SHA-256 over raw digest bytes                                                                     |
| `vk_hash`                     | `0x` + blake2_256 of the packed verifying key, as the chain stores it                             |

### 6.6 Replay protection

| Replay                                                   | Prevented by                                                                                                            |
| -------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| A testnet signature used on mainnet                      | `ceremony_id` in the payload and in the EIP-712 salt                                                                    |
| A link signature used again later                        | Single-use nonce, 10-minute expiry, `issued_at` skew bound                                                              |
| A link used as an attestation                            | Different EIP-712 primary type; different `type` line in the text                                                       |
| An attestation moved to another position                 | It binds `circuit`, `index` and the unique `input_sha256`                                                               |
| An OAuth callback replayed with a copied state cookie    | Each OAuth state is spent once in the Durable Object                                                                    |
| A coordinator ↔ verifier request replayed                | HMAC-SHA-256 over direction, ceremony id, timestamp, method, path and body digest; ±60 s window; each MAC accepted once |
| A session or CLI token of one deployment used on another | Tokens are scoped to the deployment's ceremony                                                                          |

## 7. The drand beacon

After the close, public randomness nobody could predict is applied to every circuit's chain, so the last contributor cannot choose the final key.

| Field            | Value ([`beacon.ts`](../packages/core/src/config/beacon.ts))             |
| ---------------- | ------------------------------------------------------------------------ |
| Network          | drand mainnet `quicknet` (League of Entropy)                             |
| Chain hash       | `52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971`       |
| Scheme           | `bls-unchained-g1-rfc9380` (BLS12-381)                                   |
| Genesis, period  | 1692803367, 3 s                                                          |
| Relays           | `api.drand.sh`, `api2.drand.sh`, `api3.drand.sh`, `drand.cloudflare.com` |
| Value used       | The round's `randomness` = SHA-256(signature)                            |
| `iterations_exp` | 10 (2^10 iterations, the snarkjs minimum)                                |

**Round selection.** `announce` sets `schedule.beacon = close + delay` and derives `round = ceil((beacon − genesis) / period) + 1`, the first round emitted at or after that time ([`round-at.ts`](../packages/core/src/ceremony/beacon/round-at.ts)). The round is never chosen, and validation rejects any other value. The delay is at least the 5-minute verify deadline on testnet and 24 hours on mainnet, so no contribution can be accepted once the value is public.

**Sealing** ([`seal-beacon.ts`](../packages/cli/src/commands/finalize/seal-beacon.ts)):

1. `finalize` refuses to run before round R is emitted.
2. It asks every relay for round R. Each answer must carry a BLS signature that verifies under the pinned group key, with `randomness = SHA-256(signature)`.
3. Answers are grouped by value; the largest group must have at least 2 relays ([`relay-quorum.ts`](../packages/core/src/ceremony/beacon/relay-quorum.ts)). One bad relay can neither change the value nor block finalization.
4. The round is appended to the transcript as a `beacon` record (round, randomness, signature, relays, `sealed_at`). From then on a re-run reuses and re-checks the sealed record; no code path fetches or accepts another value.

**Failure rules.** There is no fallback source. If fewer than 2 relays agree on a valid round R, `finalize` fails and is run again later. Waiting cannot change the value: round R's signature is fixed by the drand group key and the round number.

**Application.** For each circuit, `snarkjs zkey beacon <head> <final> <randomness> 10`, named `drand round <R>`. The final zkey's beacon entry stores the value used.

## 8. Finalization

`finalize` runs on the operator's copy of the published ceremony ([`run-finalize.ts`](../packages/cli/src/commands/finalize/run-finalize.ts)):

1. **Preflight**, before anything irreversible: transcript integrity, identities and invitations, contributions closed, at least `min_contributions` per circuit, every contribution inside the window, the r1cs and each head zkey matching their pins, and the vk packer present outside `local`.
2. **Seal the beacon** (section 7).
3. **Per circuit**, into a temporary directory ([`finalize-circuit.ts`](../packages/cli/src/commands/finalize/finalize-circuit.ts)):
   1. apply the beacon;
   2. verify the final zkey from **r1cs** + ptau with snarkjs;
   3. re-walk the final key against the transcript: exactly the recorded contributions in order, with their recorded names, followed by the sealed beacon, and at least the announced minimum ([`check-final-entries.ts`](../packages/core/src/verification/final/check-final-entries.ts));
   4. export `vk.json`;
   5. check δ ≠ γ, δ ≠ −γ and δ ≠ the genesis δ ([`check-delta.ts`](../packages/core/src/verification/final/check-delta.ts));
   6. compute `vk_hash` with the packer (required outside `local`).
4. Swap the new `final/` in only when every circuit succeeded, and write the final records into the transcript.

Each circuit's final record:

| Field                                 | Content                                                               |
| ------------------------------------- | --------------------------------------------------------------------- |
| `circuit`                             | Circuit name                                                          |
| `contributions`                       | Number of accepted contributions                                      |
| `final_zkey_sha256`, `vk_json_sha256` | SHA-256 of `final/<circuit>.final.zkey` and `final/<circuit>.vk.json` |
| `vk_hash`                             | `0x` + blake2_256 of the packed VK; null only in a `local` ceremony   |
| `cs_hash`                             | The circuit's csHash                                                  |
| `delta_neq_gamma`                     | Always `true`                                                         |
| `final_chain`                         | The chain value of the sealed beacon record                           |

**Handover.** `publish-final` checks every `final/` file against its record, uploads them (immutable, hash-checked by the bucket) and posts the beacon and final records to the coordinator. The coordinator ([`check-finalize.ts`](../packages/core/src/coordination/finalize/check-finalize.ts)) requires: the ceremony `CLOSED` with no session left; the beacon chaining onto its own transcript head (a beacon sealed on an older download is refused); one final record per circuit bound to that beacon; and the sealed transcript passing every transcript check. It then appends the beacon, publishes the final `transcript.json`, and becomes `FINALIZED`.

## 9. Transcript

`transcript.json` (schema `orbinum-ceremony/transcript/v1`, [`transcript/types.ts`](../packages/core/src/ceremony/transcript/types.ts)) holds `ceremony_id`, `anchor { file: "ceremony.json", sha256 }`, the chained `records` in acceptance order, and `finals`.

### 9.1 Record types

| Type           | Appended when              | Content                                                                                                      |
| -------------- | -------------------------- | ------------------------------------------------------------------------------------------------------------ |
| `state`        | A lifecycle transition     | `from`, `to`, `at`, `reason`                                                                                 |
| `contribution` | An upload is accepted      | Section 9.2                                                                                                  |
| `attestation`  | A contributor signs        | `seq`, `payload` (section 6.3), `scheme`, `signature`                                                        |
| `beacon`       | `finalize` seals the round | `source: "drand"`, `chain_hash`, `round`, `randomness`, `signature`, `iterations_exp`, `relays`, `sealed_at` |

Every record carries `ceremony_id`, `prev_chain` and `chain`. Each record is validated against a strict schema before it is chained (exact fields, lowercase hex, bounded printable strings, canonical dates), so nothing malformed can enter the chain.

### 9.2 Contribution record

| Field                           | Content                                                                                                               |
| ------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `seq`                           | Session number                                                                                                        |
| `circuit`, `index`              | Circuit and position k in its chain                                                                                   |
| `input_sha256`, `output_sha256` | The head extended and the key produced                                                                                |
| `contribution_hash`             | h_k as the verifier computed it                                                                                       |
| `client_contribution_hash`      | h_k as the client claimed it (must be equal)                                                                          |
| `zkey_name`                     | The MPC entry's name, outside h_k, recorded so it cannot be rewritten                                                 |
| `delta_after`                   | δ·G1 after the contribution                                                                                           |
| `method`                        | `browser` or `cli`                                                                                                    |
| `client`                        | `{ name, version, commit }`                                                                                           |
| `identity`                      | `{ github_id, github_login, account, scheme, nonce, issued_at }`: with `ceremony_id`, exactly the signed link payload |
| `link_sig`                      | The link signature, lowercase hex without `0x`                                                                        |
| `gist_url`                      | Optional, null when none                                                                                              |
| `verified_by`                   | `{ verifier_version, snarkjs_version, at }`; `at` is when the result was accepted                                     |
| `verifier_log_sha256`           | SHA-256 of `logs/<circuit>/<k>.log`                                                                                   |

`identity` and `link_sig` are null only for simulated contributions (made by `contribute-local`), which are allowed only on `local` and `testnet`; a mainnet transcript with one fails verification.

### 9.3 The hash chain

```text
chain_0 = SHA-256( UTF-8(ceremony_id) ‖ SHA-256(JCS(ceremony.json)) )
chain_n = SHA-256( chain_{n-1} ‖ SHA-256(JCS(record_n without prev_chain and chain)) )
```

Digests are concatenated as raw bytes ([`chain-genesis.ts`](../packages/core/src/ceremony/transcript/chain/chain-genesis.ts), [`next-chain.ts`](../packages/core/src/ceremony/transcript/chain/next-chain.ts)). There is one global chain over all records.

```mermaid
flowchart LR
  A["ceremony.json<br/>(announced SHA-256)"] --> C0["chain_0"]
  C0 --> R1["record 1<br/>state: SCHEDULED→OPEN"]
  R1 --> R2["record 2<br/>contribution shield #1"]
  R2 --> R3["record 3<br/>contribution unshield #1"]
  R3 --> R4["…"]
  R4 --> RA["attestation seq 1"]
  RA --> RN["…"]
  RN --> B["beacon<br/>(last record)"]
  B --> F["finals[].final_chain"]
```

snarkjs already chains contributions cryptographically within each zkey. The outer chain adds tamper evidence for the metadata: identities, signatures, ordering and file hashes.

### 9.4 What a transcript must satisfy

Integrity, at every moment ([`check-transcript-integrity.ts`](../packages/core/src/ceremony/transcript/checks/integrity/check-transcript-integrity.ts)); the coordinator publishes a transcript only if it passes:

- anchored in the pinned `ceremony.json` (same id, same SHA-256);
- the chain verifies from `chain_0`;
- per circuit, contributions link genesis → 1 → … → head with no gap (index k at position k, input = previous output, client h_k = verified h_k), for known circuits only;
- every record is this ceremony's, and every contribution was accepted between `schedule.open` and `schedule.close` + 5 minutes;
- no simulated contribution on mainnet.

Once finished ([`check-transcript.ts`](../packages/core/src/ceremony/transcript/checks/finished/check-transcript.ts)), also:

- every link and attestation signature verifies; each attestation covers exactly its session's contributions; one GitHub account per session; at most one contribution per GitHub account and per wallet in each circuit; one wallet per GitHub account and the reverse; outside `local`, only a simulated contribution may lack an identity;
- in a `closed` ceremony, every contributor was invited;
- every circuit has at least `min_contributions`;
- exactly one beacon record: the announced round, from the pinned chain, with the announced iterations, BLS-valid, not sealed before the round was emitted, with no contribution after it;
- final records only for the ceremony's circuits.

## 10. Published layout

Every file of a ceremony uses the same relative keys on disk, in the bucket and on the verifier ([`layout/constants.ts`](../packages/core/src/ceremony/layout/constants.ts)):

```text
ceremony.json                          announcement, the root of trust
genesis/init.json                      frozen inputs, pinned by ceremony.json
r1cs/<circuit>.r1cs                    pinned by init.json
genesis/<circuit>.genesis.zkey         pinned by init.json
ptau/powersOfTau28_hez_final_16.ptau   mirror of Phase 1, pinned by BLAKE2b-512
contributions/<circuit>/<k>.zkey       accepted contributions, pinned by their records
logs/<circuit>/<k>.log                 verify log per contribution, pinned by its record
transcript.json                        records, chain and finals
status.json                            phase, counts, heads, record count, chain head (no identities)
final/<circuit>.final.zkey             pinned by the final record
final/<circuit>.vk.json                pinned by the final record
```

A coordinator serves its current ceremony at `/artifacts/*` and any ceremony its network published at `/archive/<ceremony_id>/*`. `orbinum-ceremony download --announcement-sha256 <hex>` mirrors a ceremony, checking each file against the chain of pins before the next is fetched; `--transcript-sha256` pins the final transcript from an official channel.

## 11. Bounds that matter

| Bound                    | Value                                                                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------- |
| Claim window             | 30 s after a turn is granted                                                                    |
| Heartbeat                | Every 30 s; 3 missed release the session                                                        |
| Active cap               | 20 min per session; the clock stops while a verification is in flight or the ceremony is paused |
| Per-circuit client limit | 6 min from asking for the head until the upload lands                                           |
| Verify deadline          | 5 min per upload                                                                                |
| Attempts                 | 2 consumed uploads per circuit per session                                                      |
| Cooldown                 | 2 releases for a no-show, a timeout or repeated `infra` → 15 min before queuing again           |
| Ban                      | 3 rejections across sessions                                                                    |
| Hold                     | 6 `infra` results for one identity, until the operator lifts it                                 |
| Contributions            | At most 9,999 per circuit                                                                       |

The full table, with how each rule is applied, is in [coordinator.md](coordinator.md). Values live in [`queue.ts`](../packages/core/src/config/queue.ts), [`client.ts`](../packages/core/src/config/client.ts) and [`limits.ts`](../packages/core/src/config/limits.ts).
