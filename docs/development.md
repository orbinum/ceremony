# Development

How to build, test and change this repository: setup, the test inputs, the local stack, CI and the
code conventions every change follows. Written for the Orbinum team and for auditors who want to
run the tests themselves; code contributions from outside the team are not accepted
([CONTRIBUTING.md](../CONTRIBUTING.md)).

## Repository layout

| Path                                              | Responsibility                                                                            |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| [`packages/core`](../packages/core)               | The ceremony domain without I/O: formats, checks, the queue state machine, protocol types |
| [`packages/cli`](../packages/cli)                 | The `orbinum-ceremony` commands for operators, contributors and verifiers                 |
| [`packages/verifier`](../packages/verifier)       | Upload verification: the pipeline the CLI uses, and the verifier service                  |
| [`packages/coordinator`](../packages/coordinator) | Cloudflare Worker, Durable Objects and the verifier container (`wrangler.jsonc`)          |
| [`packages/client`](../packages/client)           | The contributor web client (Vite + React), served by the coordinator                      |
| [`packages/e2e`](../packages/e2e)                 | A whole ceremony through `wrangler dev` and the verifier service (tests only)             |

The independent verifier (Rust + arkworks) has its own repository:
[orbinum/ceremony-verifier](https://github.com/orbinum/ceremony-verifier). See
[architecture.md](architecture.md) for how the parts fit together.

## Setup

Requirements: Node.js >= 22, pnpm 10 (`corepack enable` provides the pinned version), git. Docker
only to build the verifier image.

```bash
pnpm install --frozen-lockfile
pnpm check          # format:check + lint + typecheck + test
pnpm format         # Oxfmt
pnpm lint           # Oxlint
pnpm typecheck      # every package
pnpm test           # every package
```

## Test inputs

Most tests run with what is in the repository. The ones that run a real ceremony need inputs that
are too large or external, and are skipped when they are missing:

| Variable                | Input                                                                                                                               | Used by                        |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------ |
| `ORBINUM_PTAU`          | The 75 MB Hermez `powersOfTau28_hez_final_16.ptau`                                                                                  | CLI, verifier, e2e             |
| `ORBINUM_REHEARSAL_DIR` | A ceremony directory with all three genesis keys and `genesis/init.json` (e.g. `ceremony-verifier`'s `testnet-rehearsal-2` vectors) | e2e, attack suites             |
| `ORBINUM_VK_PACKER`     | groth16-proofs' `pack-verifying-key`                                                                                                | strict verification tests      |
| `ORBINUM_CIRCUITS_REPO` | A clone of the circuits repository                                                                                                  | r1cs rebuild tests             |
| `ORBINUM_RUST_VERIFIER` | The `ceremony-verifier` binary                                                                                                      | independent verification tests |

The ptau's original hosts are offline since September 2026: use any mirror and check
`b2sum -l 512` against the pin in
[`packages/core/src/config/ptau.ts`](../packages/core/src/config/ptau.ts); every tool checks it
again.

The scripts fetch or build them, checked against their pins, and print the environment to use:

```bash
.github/scripts/fetch-test-inputs.sh > .test-inputs.env     # ptau + rehearsal vectors
.github/scripts/build-vk-packer.sh >> .test-inputs.env      # pack-verifying-key (Rust toolchain)
set -a && . ./.test-inputs.env && set +a
pnpm test
```

The ptau and the vectors come from `ceremony-verifier`'s releases (`ptau-hez-final-16` and
`vectors-testnet-rehearsal-2`), each published once and never changed. `build-vk-packer.sh` builds
the tool at a pinned commit with a pinned lockfile.

## The end-to-end tests

`packages/e2e` runs a real (shield-only) ceremony: the coordinator under `wrangler dev`, the
verifier service, three contributors (one through stock snarkjs, as the CLI path) and a tampered
upload.

```bash
ORBINUM_PTAU=... ORBINUM_REHEARSAL_DIR=artifacts/testnet-rehearsal-2 \
  pnpm --filter @orbinum-ceremony/e2e test
```

The attack suites of `core` and `verifier` walk the same rehearsal's whole chain: every
contribution, each final's `vk.json` and `transcript.json`.

## A local ceremony to work against

The e2e stack also runs on its own, open for `ORBINUM_DEV_HOURS` (default 8), until Ctrl-C:

```bash
set -a; . ./.test-inputs.env; set +a
pnpm --filter @orbinum-ceremony/e2e stack
```

It prints the coordinator's URL, the announcement SHA-256 and the operator directory. Point the web
client's dev server at it ([web-client.md](web-client.md)):

```bash
ORBINUM_DEV_COORDINATOR=<url> ORBINUM_DEV_GITHUB_ID=4242 pnpm --filter @orbinum-ceremony/client dev
```

Without a GitHub OAuth app, `ORBINUM_DEV_GITHUB_ID` (and `ORBINUM_DEV_GITHUB_LOGIN`) signs every
request in as that identity; the coordinator honours it only in a local run on a loopback host.

## CI

[`.github/workflows/ci.yml`](../.github/workflows/ci.yml) runs on every pull request into `main` and
every push to `main`:

- format check, lint, typecheck, the client's build and tests;
- every package's tests with the test inputs, split into parallel jobs, the end-to-end ceremony and
  the strict verification included;
- the checks that rebuild the r1cs from a circuits clone (read with the `CIRCUITS_READ_TOKEN`
  secret) and the independent Rust verifier;
- a blocking `pnpm audit` and a secrets scan.

[`.github/scripts/fetch-ci-tools.sh`](../.github/scripts/fetch-ci-tools.sh) fetches the Rust verifier
and circom, pinned by SHA-256.

## Code conventions

These rules apply to every `.ts` and `.tsx` file under `packages/*/src` and `packages/*/tests`.

- **One thing per file, named after it in kebab-case.** `canonicalJson` lives in
  `canonical-json.ts`, `CoordinatorRefusal` in `coordinator-refusal.ts`. Each folder's shared types
  go in its `types.ts` and its constants in its `constants.ts`; each error gets its own file. Lint
  enforces kebab-case (`unicorn/filename-case`).
- **Small folders.** A directory holds about eight files of its own at most; beyond that its files
  are grouped into subfolders by responsibility.
- **Barrels only re-export.** Every directory has an `index.ts`, and imports from another directory
  go through it. Oxlint enforces each package's layer order ([`.oxlintrc.json`](../.oxlintrc.json)).
- **One comment per file.** The `/** … */` header above the imports says what the file holds and
  why. Nothing else is commented except lint directives and `///` references. The
  `ceremony/header-only-comments` rule in
  [`scripts/oxlint-ceremony-plugin.mjs`](../scripts/oxlint-ceremony-plugin.mjs) enforces it.
- **Tests live in `tests/`**, mirroring the `src` folders. Attack and fuzz suites end in
  `.attacks.test.ts` and `.fuzz.test.ts`.
- **No timers or I/O in core.** The queue state machine takes `now` and returns effects; the
  coordinator runs them. Lint forbids timer globals there.

## Changes and commits

- Branch from `main`; one commit per change, in the conventional style used by the history
  (`fix: …`, `feat(client): …`, `test: …`).
- A release is its own commit (`release: vX.Y.Z`) with the root `package.json` version and its
  CHANGELOG section ([releases.md](releases.md)).
- `pnpm check` must pass locally; CI runs the full suite with the test inputs.
