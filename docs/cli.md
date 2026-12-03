# Command-line client

The CLI (`orbinum-ceremony`) does everything outside the browser: contributors use it to run their turn on their own machine, third parties use it to mirror and verify a ceremony, and the operator uses it to build, announce, publish and finalize one. This page covers installation, every command with its options and exit behavior, and the environment variables it reads. Code: [`packages/cli/src`](../packages/cli/src/); each command lives in `commands/<name>/` with its usage text in `constants.ts` and its options in `parse-<name>-options.ts`.

## Install and run

Run the CLI from a git checkout of a release tag, never from `main` or another branch: a release is what was reviewed and deployed, and the lockfile pins every dependency.

```bash
git clone --depth 1 --branch vX.Y.Z https://github.com/orbinum/ceremony
cd ceremony
corepack enable                    # provides the pnpm version package.json pins
pnpm install --frozen-lockfile
pnpm ceremony <command> [options]  # runs packages/cli/src/main.ts
```

The usage texts call the program `orbinum-ceremony`; from a checkout, `pnpm ceremony` is the same program. Run it from the repository root.

| Requirement                                                              | Needed for                                                                                                                        |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| git                                                                      | Installing; `contribute` (names the checkout's commit in what it uploads), `init`, `announce`, `verify` (read the circuits clone) |
| Node.js 22 or later, pnpm 10                                             | Every command                                                                                                                     |
| circom 2.2.3 on `PATH`                                                   | `init` (refuses any other version), and `verify`'s rebuild of the circuits                                                        |
| A clone of [orbinum/circuits](https://github.com/orbinum/circuits)       | `init`, `announce`, `verify`                                                                                                      |
| groth16-proofs `pack-verifying-key`                                      | `finalize` (outside local), `verify`                                                                                              |
| [ceremony-verifier](https://github.com/orbinum/ceremony-verifier) (Rust) | `verify`                                                                                                                          |

### Help and exit status

| Invocation                                           | Output                                  | Exit |
| ---------------------------------------------------- | --------------------------------------- | ---- |
| `pnpm ceremony --help`                               | List of commands                        | 0    |
| `pnpm ceremony` or an unknown command                | List of commands (and the unknown name) | 2    |
| `pnpm ceremony <command> --help` or `-h`             | The command's usage                     | 0    |
| A usage error (unknown or missing option, bad value) | `error: …` and the command's usage      | 2    |
| Any other failure                                    | One line, `error: …`                    | 1    |
| `verify` with a failed check                         | The full report                         | 1    |
| `contribute` interrupted twice                       | Exits at once                           | 130  |

Options are parsed strictly: unknown options and positional arguments are usage errors. A SHA-256 option takes 64 hex characters in any case, with or without a `0x` prefix. URL options must be `https`, or `http` to `localhost`, `127.0.0.1` or `[::1]` only, and may not carry credentials. Commands that write a ceremony directory hold a lock on it (`<dir>/.local/lock`) while they run.

## Environment variables

| Variable                                         | Read by                         | Meaning                                                                                                                          |
| ------------------------------------------------ | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `ORBINUM_CEREMONY_TOKEN`                         | `contribute`                    | The CLI token created in the browser. Never accepted on the command line.                                                        |
| `CF_ACCESS_CLIENT_ID`, `CF_ACCESS_CLIENT_SECRET` | `publish-init`, `publish-final` | Cloudflare Access service token for the coordinator's `/admin` routes. Sent only over https; not needed for a local coordinator. |

External tools (git, circom, the vk packer, the Rust verifier) are started without a shell and with only `PATH`, `HOME`, `LANG`, `LC_ALL`, `TMPDIR` and `SystemRoot` from the environment, so secrets in the shell never reach them. snarkjs runs in child processes that get only `PATH`, `TMPDIR` and `NODE_ENV` (see [verifier.md](verifier.md#snarkjs-isolation)).

## Contributor commands

### contribute

Contributes to every circuit of the ceremony from this machine. Code: [`commands/contribute`](../packages/cli/src/commands/contribute/).

```text
pnpm ceremony contribute --coordinator <https url> --announcement-sha256 <hex> [--work <dir>]
```

| Option                  | Required | Default                                               | Meaning                                                                                                 |
| ----------------------- | -------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `--coordinator`         | yes      |                                                       | The ceremony site, for example `https://ceremony.testnet.orbinum.network` (reduced to its origin)       |
| `--announcement-sha256` | yes      |                                                       | SHA-256 of the ceremony's `ceremony.json`, from Orbinum (see below)                                     |
| `--work`                | no       | a new private temporary directory, removed at the end | Keep the session's files and its summary (`contributions-<seq>.json`) in a new directory under this one |

**Before running it**, in the browser ([web-client.md](web-client.md#the-cli-option)): sign in with GitHub, link a wallet, join the line, untick "Start my turn automatically", and create a CLI token. A token lasts at most 6 hours, never past the browser session, and a newer token or a sign-out ends it.

**The announcement hash** anchors every check the CLI makes, so it must not come from the site being checked. Take it from `announcements.json` in the release you installed (keyed by ceremony id), or from the contributor guide at <https://docs.orbinum.network/ceremony/contribute>:

```bash
CEREMONY_ID="$(curl -fsS https://<site>/artifacts/status.json \
  | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).ceremony_id')"
node -p "require('./announcements.json')['$CEREMONY_ID']?.announcement_sha256"
```

**Run it** before your turn comes. The token is read at a silent prompt, so it stays out of shell history and the process list:

```bash
read -rs ORBINUM_CEREMONY_TOKEN && export ORBINUM_CEREMONY_TOKEN
pnpm ceremony contribute --coordinator https://<site> --announcement-sha256 <hex>
```

What it does, in order:

1. **Token.** `ORBINUM_CEREMONY_TOKEN` must hold a token of the right shape. A token found on the command line is refused with its own error. A token that would expire within 30 minutes stops the run: create a new one (a waiting place in line is kept).
2. **Anchors.** `/artifacts/ceremony.json` must hash to `--announcement-sha256`, and `genesis/init.json` to the hash it pins. The checkout's version and commit are recorded as the client (`orbinum-ceremony-cli`); the command fails outside a git checkout.
3. **Wait and claim.** It polls its place every 3 s (each poll is a presence check-in), and claims the turn as soon as it is granted. It fails if the account is not in line ("join it in the browser first") or the ceremony is closed or finalized. Heartbeats every 15 s keep the turn; a refusal, or four transient failures in a row, lose it.
4. **Each circuit, in order:**
   1. downloads the head (resuming a stalled download) and checks it hashes to the head's SHA-256;
   2. checks its csHash is the announced circuit's (from `init.json`);
   3. checks the head is the end of the chain recorded in the transcript anchored in the announcement (the published transcript, or the coordinator's live one; one that is only behind is waited for up to a minute);
   4. contributes with snarkjs in a child process, which draws the randomness itself: none is passed in, so it never reaches the CLI's own process;
   5. runs the verifier's pre-checks on the output, so a fault is caught before uploading;
   6. uploads it and waits for the verdict.
5. **Retries** follow the queue's rules: a rejection is retried once and then the circuit is skipped, an ambiguous verdict is retried, `infra` and `stale` wait and come back, and a pause waits. A circuit gets at most four attempts.
6. **End.** The session is ended whatever happens, and every file it wrote is removed (unless `--work`). It then prints the session number and each accepted contribution's index and hash `h_k`, to sign in the browser (step 5 of the page).

**Per-circuit time limit.** From asking for the head until the upload lands, each circuit has 6 minutes (the snarkjs child gets what is left; the wait for the verdict is not counted). Past it, the session ends so the line moves on. What was accepted counts: join the line again and run the command for the rest.

**Ctrl-C** (or `SIGTERM`): while waiting in line, it leaves the line; during the turn, it ends the session cleanly, and what was already accepted stays recorded. A second Ctrl-C exits at once (exit 130).

**Exit.** 0 when at least one contribution was accepted (a run that stopped early says so and still prints the summary). 1 when none was, or on any other failure.

### download

Mirrors a published ceremony into a directory that `verify` reads, every file checked against the chain of pins rooted in the announcement's SHA-256. Code: [`commands/download`](../packages/cli/src/commands/download/).

```text
pnpm ceremony download --from <published https URL> --dir <out dir> --announcement-sha256 <hex>
                       [--transcript-sha256 <hex>] [--with-ptau] [--force]
```

| Option                  | Required | Default | Meaning                                                                                                                      |
| ----------------------- | -------- | ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `--from`                | yes      |         | Base URL of the published files: `https://<site>/artifacts` (the current ceremony) or `https://<site>/archive/<ceremony_id>` |
| `--dir`                 | yes      |         | Output directory                                                                                                             |
| `--announcement-sha256` | yes      |         | SHA-256 of `ceremony.json` from an official channel                                                                          |
| `--transcript-sha256`   | no       |         | SHA-256 of the sealed `transcript.json` from an official channel; no other transcript is accepted                            |
| `--with-ptau`           | no       | off     | Also fetch `ptau/` (about 75 MB), checked against its pinned BLAKE2b-512                                                     |
| `--force`               | no       | off     | Replace the local transcript even when the new one does not extend it                                                        |

Nothing unverified is kept: `ceremony.json` must have the given SHA-256, `init.json` the one it announces, r1cs and genesis files the hashes in `init.json`, and the transcript must be anchored in that `ceremony.json` with an intact chain before any file it names is fetched. A local transcript is only replaced by one that extends it, never by an older one nor one without its sealed beacon or finals (unless `--force`).

```bash
pnpm ceremony download --from https://ceremony.testnet.orbinum.network/archive/<ceremony_id> \
  --dir published --announcement-sha256 <hex> --with-ptau
```

The Archive page of each site gives this command ready to copy ([web-client.md](web-client.md#archive-archive)).

### verify

Independently re-checks a published ceremony from private copies of its files, rooted only in the announcement's SHA-256. Code: [`commands/verify`](../packages/cli/src/commands/verify/). The full procedure is in [verifying-a-ceremony.md](verifying-a-ceremony.md).

```text
pnpm ceremony verify --dir <published ceremony dir> --announcement-sha256 <hex> --network <local|testnet|mainnet>
                     --circuits-repo <path> --vk-packer <bin> --rust-verifier <bin>
                     [--transcript-sha256 <hex>] [--ptau <file>] [--rebuild-genesis] [--report <file>] [--local]
```

| Option                  | Required         | Default                                      | Meaning                                                                                                                                                                                                                                                    |
| ----------------------- | ---------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--dir`                 | yes              |                                              | A directory `download` produced                                                                                                                                                                                                                            |
| `--announcement-sha256` | yes              |                                              | SHA-256 of `ceremony.json` from an official channel (the root of trust)                                                                                                                                                                                    |
| `--network`             | yes              |                                              | The network you expect; an announcement for another one fails                                                                                                                                                                                              |
| `--circuits-repo`       | unless `--local` |                                              | Your clone of the circuits repository: its origin must be the announced repository, checked out at the announced tag and installed with `pnpm install --frozen-lockfile --ignore-scripts`. The tag is resolved, compared with its manifest and recompiled. |
| `--vk-packer`           | unless `--local` |                                              | groth16-proofs `pack-verifying-key`; recomputes each `vk_hash`                                                                                                                                                                                             |
| `--rust-verifier`       | unless `--local` |                                              | `ceremony-verifier`: re-verifies every final key and re-derives its genesis from r1cs and ptau, without snarkjs code                                                                                                                                       |
| `--transcript-sha256`   | no               |                                              | SHA-256 of `transcript.json` from an official channel; another one fails                                                                                                                                                                                   |
| `--ptau`                | no               | `<dir>/ptau/powersOfTau28_hez_final_16.ptau` | The Phase 1 file; must be exactly this one                                                                                                                                                                                                                 |
| `--rebuild-genesis`     | no               | off                                          | Also rebuild every genesis with snarkjs and require identical bytes                                                                                                                                                                                        |
| `--report`              | no               |                                              | Also write the full report as JSON (`{ ok, checks }`)                                                                                                                                                                                                      |
| `--local`               | no               | off                                          | Only for ceremonies announced as `local`: allows skipping the checks that need external inputs                                                                                                                                                             |

Checks run in three groups: the frozen inputs (ptau, circuit set, each r1cs and genesis), the transcript, then each circuit's final key, verification key and `vk_hash`. Expensive checks are skipped, and reported failed, for a circuit whose cheap checks already failed. Verification is strict: a check that cannot run is a failure. `--local` is refused for any other network, and a local ceremony needs it. The summary prints the transcript's SHA-256 and each circuit's `vk_hash` to compare with the values Orbinum publishes.

**Exit.** 0 when every check passed, 1 otherwise (the report says which).

## Operator commands

The order of a ceremony is `init` → `announce` → `publish-init` → contributions → `finalize` → `publish-final`. The whole procedure is in [operating-a-ceremony.md](operating-a-ceremony.md). A ceremony directory has this layout:

| Path                                                               | Written by                     |
| ------------------------------------------------------------------ | ------------------------------ |
| `genesis/init.json`, `genesis/<circuit>.genesis.zkey`              | `init`                         |
| `r1cs/<circuit>.r1cs`, `ptau/`                                     | `init`                         |
| `ceremony.json`                                                    | `announce`                     |
| `transcript.json`, `contributions/<circuit>/<index>.zkey`, `logs/` | contributions                  |
| `final/<circuit>.final.zkey`, `final/<circuit>.vk.json`            | `finalize`                     |
| `.local/` (lock, measurements)                                     | operator only, never published |

### init

Pins the ptau, compiles the circuits from a release tag of the circuits repository and builds the genesis zkeys, then writes `genesis/init.json`. Code: [`commands/init`](../packages/cli/src/commands/init/).

```text
pnpm ceremony init --ceremony-id <id> --circuits-repo <path> --circuits-ref <tag>
                   --circuit-ids <name>=<id>[,<name>=<id>…]
                   [--out <dir>] [--ptau <file>] [--check-determinism] [--force] [--beyond-measured-bounds]
```

| Option                     | Required | Default                   | Meaning                                                                                                                                                                                              |
| -------------------------- | -------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--ceremony-id`            | yes      |                           | 1 to 64 characters of `[a-z0-9-]`                                                                                                                                                                    |
| `--circuits-repo`          | yes      |                           | Path to a clone of the circuits repository                                                                                                                                                           |
| `--circuits-ref`           | yes      |                           | A release tag of it                                                                                                                                                                                  |
| `--circuit-ids`            | yes      |                           | The ceremony's circuits with their on-chain CircuitId, for example `shield=3,unshield=2,transfer=1`. Each must be in the release's `manifest.json`; the ceremony key becomes its active version + 1. |
| `--out`                    | no       | `artifacts/<ceremony-id>` | The ceremony directory                                                                                                                                                                               |
| `--ptau`                   | no       | downloaded                | Use a local ptau instead of downloading it from the mirrors pinned in core (its hash is checked either way)                                                                                          |
| `--check-determinism`      | no       | off                       | Build every genesis twice and require identical bytes                                                                                                                                                |
| `--force`                  | no       | off                       | Rebuild a ceremony directory that is not yet announced nor contributed to                                                                                                                            |
| `--beyond-measured-bounds` | no       | off                       | Accept circuits larger than the bounds the session and verifier were measured for (40,000 constraints per circuit, 60,000 in all), once those bounds have been re-measured                           |

circom on `PATH` must be the pinned 2.2.3. Everything is built in a staging directory and swapped in at the end, so a failed run never leaves an `init.json` beside another build's genesis files. A directory is never rebuilt once announced or once it holds contributions.

```bash
pnpm ceremony init --ceremony-id rehearsal-1 --circuits-repo ../circuits --circuits-ref v0.17.1 \
  --circuit-ids shield=3,unshield=2,transfer=1 --ptau $PTAU
```

### announce

Writes `ceremony.json`, the ceremony's root of trust, and prints its SHA-256 to publish. It pins the exact `init.json`, the circuits tag and commit, the minimum contributions, the schedule and the drand beacon round. Code: [`commands/announce`](../packages/cli/src/commands/announce/).

```text
pnpm ceremony announce --dir <ceremony dir> --network <local|testnet|mainnet>
                       --circuits-repo <path> --circuits-tag <tag> --min-contributions <n> --close <ISO time>
                       [--open <ISO time>] [--beacon-delay <seconds>] [--circuits-url <url>]
                       [--invite <id,id,…>] [--closed] [--force]
```

| Option                | Required | Default                               | Meaning                                                                                                                                             |
| --------------------- | -------- | ------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--dir`               | yes      |                                       | The directory `init` wrote                                                                                                                          |
| `--network`           | yes      |                                       | `local`, `testnet` or `mainnet`                                                                                                                     |
| `--circuits-repo`     | yes      |                                       | The circuits clone; outside `local` its origin must be `--circuits-url`                                                                             |
| `--circuits-tag`      | yes      |                                       | The release tag                                                                                                                                     |
| `--min-contributions` | yes      |                                       | Per circuit, 1 to 9,999; mainnet requires at least 50                                                                                               |
| `--close`             | yes      |                                       | When contributions close                                                                                                                            |
| `--open`              | no       | now                                   | When contributions open                                                                                                                             |
| `--beacon-delay`      | no       | `86400`                               | Seconds after close; the beacon round is the first drand round after close + delay. At least 300 on testnet and 86,400 on mainnet, at most one year |
| `--circuits-url`      | no       | `https://github.com/orbinum/circuits` | The only value allowed outside `local`                                                                                                              |
| `--invite`            | no       |                                       | Numeric GitHub ids (`gh api users/<login> --jq .id`), at most 1,000. Invited accounts skip the GitHub thresholds and join ahead of everyone else    |
| `--closed`            | no       | off                                   | Only `--invite` accounts may join; needs at least `--min-contributions` of them; never on mainnet                                                   |
| `--force`             | no       | off                                   | Overwrite an existing `ceremony.json`: only before it is published, never once a transcript exists                                                  |

The invite list is published with the announcement and stays in the archive.

```bash
pnpm ceremony announce --dir artifacts/rehearsal-1 --network testnet --circuits-repo ../circuits \
  --circuits-tag v0.17.1 --min-contributions 3 --close 2026-12-20T18:00:00Z
```

### publish-init

Publishes the frozen setup to the coordinator's public bucket and configures the ceremony there. Code: [`commands/publish-init`](../packages/cli/src/commands/publish-init/).

```text
pnpm ceremony publish-init --dir <ceremony dir> --coordinator <https url> --ptau <file> [--announcements <file>]
```

| Option            | Required | Default                                                                             | Meaning                                   |
| ----------------- | -------- | ----------------------------------------------------------------------------------- | ----------------------------------------- |
| `--dir`           | yes      |                                                                                     | The announced ceremony directory          |
| `--coordinator`   | yes      |                                                                                     | The coordinator's origin                  |
| `--ptau`          | yes      |                                                                                     | The Phase 1 file, checked against its pin |
| `--announcements` | no       | this checkout's `announcements.json` for an https coordinator; none for a local one | The list to add the ceremony to           |

Every file is read once and checked against its pin, and the bytes checked are the bytes uploaded: `genesis/` (`init.json` and the genesis zkeys), `r1cs/`, the ptau mirror and, last, `ceremony.json`, so a run that fails midway never leaves the announcement published without the files it pins. The setup is validated locally first, then `POST /admin/configure` freezes it on the coordinator. `/admin` sits behind Cloudflare Access: set `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET`.

**announcements.json.** Each entry maps a ceremony id to `{ "site", "announcement_sha256" }`. Before uploading anything, the command reads the list (a missing file is an empty list; a malformed one is refused) and stops if the same ceremony id is listed with another hash or site: a published announcement is never replaced. Once configured, it adds the entry (or says it is already listed). Commit the file and tag a release before contributors use the CLI, since contributors take the hash from the signed release, not from the coordinator.

```bash
CF_ACCESS_CLIENT_ID=... CF_ACCESS_CLIENT_SECRET=... \
pnpm ceremony publish-init --dir artifacts/rehearsal-1 --coordinator https://<site> --ptau $PTAU
```

### contribute-local

Simulates contributors on a rehearsal ceremony, verifying every upload. For `local` and `testnet` ceremonies only: core refuses simulated records on mainnet. Code: [`commands/contribute-local`](../packages/cli/src/commands/contribute-local/).

```text
pnpm ceremony contribute-local --dir <ceremony dir> [--contributors <n>] [--ptau <file>] [--cross-check-r1cs]
```

| Option               | Required | Default                                      | Meaning                                                         |
| -------------------- | -------- | -------------------------------------------- | --------------------------------------------------------------- |
| `--dir`              | yes      |                                              | The announced ceremony directory                                |
| `--contributors`     | no       | `3`                                          | Simulated sessions, 1 to 1,000, each over every circuit         |
| `--ptau`             | no       | `<dir>/ptau/powersOfTau28_hez_final_16.ptau` | The Phase 1 file                                                |
| `--cross-check-r1cs` | no       | off                                          | Also verify every upload from r1cs and require the same verdict |

Each contribution is verified like an upload and accepted only while the announced window is open.

### finalize

Seals the announced drand beacon, applies it, verifies each final key from r1cs and exports the verification keys. Run it after the close, once the announced beacon round exists. Code: [`commands/finalize`](../packages/cli/src/commands/finalize/).

```text
pnpm ceremony finalize --dir <ceremony dir> [--ptau <file>] [--vk-packer <bin>]
```

| Option        | Required                  | Default                                      | Meaning                                                                                          |
| ------------- | ------------------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| `--dir`       | yes                       |                                              | The ceremony directory, with its transcript (for a published ceremony, the output of `download`) |
| `--ptau`      | no                        | `<dir>/ptau/powersOfTau28_hez_final_16.ptau` | The Phase 1 file                                                                                 |
| `--vk-packer` | unless network is `local` |                                              | groth16-proofs `pack-verifying-key`                                                              |

The beacon round comes from `ceremony.json` and cannot be chosen. Before sealing, which is irreversible, it checks the transcript's integrity, identities and invitations, that the ceremony is closed with its minimum contributions, the vk packer, and the pinned files on disk. The round is fetched from every drand relay and agreed on by quorum. A failed run leaves any previous `final/` untouched, and a re-run rebuilds the same bytes.

```bash
pnpm ceremony download --from https://<site>/artifacts --dir artifacts/rehearsal-1 --announcement-sha256 <hex>
pnpm ceremony finalize --dir artifacts/rehearsal-1 --vk-packer $PACKER
```

### publish-final

Uploads `final/` and hands the sealed beacon and final records to the coordinator, which checks them against its own transcript, publishes the final files and the final `transcript.json`, and becomes read-only. Code: [`commands/publish-final`](../packages/cli/src/commands/publish-final/).

```text
pnpm ceremony publish-final --dir <finalized ceremony dir> --coordinator <https url>
```

| Option          | Required | Meaning                            |
| --------------- | -------- | ---------------------------------- |
| `--dir`         | yes      | The directory `finalize` completed |
| `--coordinator` | yes      | The coordinator's origin           |

Every `final/` file is checked against its final record before anything is uploaded, and the bytes checked are the bytes uploaded. Re-running it after a success changes nothing. Needs `CF_ACCESS_CLIENT_ID` and `CF_ACCESS_CLIENT_SECRET` like `publish-init`.

```bash
CF_ACCESS_CLIENT_ID=... CF_ACCESS_CLIENT_SECRET=... \
pnpm ceremony publish-final --dir artifacts/rehearsal-1 --coordinator https://<site>
```

Related: [web-client.md](web-client.md), [verifier.md](verifier.md), [ceremony-protocol.md](ceremony-protocol.md), [security-model.md](security-model.md), [releases.md](releases.md).
