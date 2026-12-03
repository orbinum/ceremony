# Orbinum Trusted Setup Ceremony

The multi-party ceremony that generates the Groth16 proving and verifying keys of Orbinum's shielded
pool circuits (`shield`, `unshield`, `transfer`). Anyone can contribute randomness from a browser or
the command line; the keys are secure as long as at least one contributor was honest, and every
step is published so anyone can check it.

Phase 1 is reused from the Hermez Powers of Tau (`powersOfTau28_hez_final_16.ptau`); this
repository runs Phase 2, one chain per circuit.

## Contribute

| Network | Site                                                                         |
| ------- | ---------------------------------------------------------------------------- |
| Testnet | [ceremony.testnet.orbinum.network](https://ceremony.testnet.orbinum.network) |
| Mainnet | ceremony.orbinum.network, once announced                                     |

Sign in with GitHub, link a wallet, join the line and keep the tab open: your turn starts on its
own and takes a few minutes. The [contributor guide](https://docs.orbinum.network/ceremony/contribute)
walks through it, including contributing from the command line or with an AI agent (the site's
**For Agents** page, `/llms.txt`).

The SHA-256 of each announced ceremony, which the command-line client checks the site against, is
listed in [`announcements.json`](announcements.json).

## How it works

```mermaid
flowchart LR
  C[Contributor<br/>browser or CLI] -->|turn, upload| W[Coordinator<br/>Cloudflare Worker + Durable Object]
  W -->|job| V[Verifier<br/>container]
  V -->|verdict| W
  W -->|transcript, keys| R[(Public bucket)]
  R -->|download + verify| A[Anyone]
```

1. The operator freezes the circuits and announces the ceremony; its announcement's SHA-256 is the
   root of trust.
2. Contributors take turns. Each downloads the latest key of every circuit, adds randomness drawn on
   their own machine, and uploads the result; a verifier checks it before it counts.
3. Each contribution is recorded in a public, hash-chained transcript, linked to the contributor's
   GitHub account and signed by their wallet.
4. After the close, a public drand beacon seals the chains and the final keys are published.
5. Anyone can download the ceremony and re-verify it end to end, with this repository's CLI and an
   independent Rust verifier.

Details: [architecture](docs/architecture.md), [protocol](docs/ceremony-protocol.md) and
[security model](docs/security-model.md).

## Documentation

|                                                                                                                           |                                                     |
| ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| [docs/](docs/README.md)                                                                                                   | Index of all documentation                          |
| [Architecture](docs/architecture.md)                                                                                      | Components, the life of a turn, storage             |
| [Ceremony protocol](docs/ceremony-protocol.md)                                                                            | Lifecycle, contributions, attestation, transcript   |
| [Security model](docs/security-model.md)                                                                                  | Guarantees, trust boundaries, threats, known limits |
| [Coordinator](docs/coordinator.md) · [Verifier](docs/verifier.md) · [Web client](docs/web-client.md) · [CLI](docs/cli.md) | Each component in depth                             |
| [Operating a ceremony](docs/operating-a-ceremony.md)                                                                      | The operator's runbook                              |
| [Verifying a ceremony](docs/verifying-a-ceremony.md)                                                                      | Re-checking a published ceremony                    |
| [Development](docs/development.md) · [Releases](docs/releases.md)                                                         | Working on the code and shipping it                 |

## Repository

| Package                                        | Responsibility                                            |
| ---------------------------------------------- | --------------------------------------------------------- |
| [`packages/core`](packages/core)               | The ceremony domain, without I/O                          |
| [`packages/cli`](packages/cli)                 | The `orbinum-ceremony` command-line client                |
| [`packages/verifier`](packages/verifier)       | Upload verification and the verifier service              |
| [`packages/coordinator`](packages/coordinator) | Cloudflare Worker, Durable Objects and verifier container |
| [`packages/client`](packages/client)           | The contributor web client                                |
| [`packages/e2e`](packages/e2e)                 | End-to-end tests of a whole ceremony                      |

The independent verifier (Rust + arkworks) lives in
[orbinum/ceremony-verifier](https://github.com/orbinum/ceremony-verifier).

```bash
pnpm install --frozen-lockfile
pnpm check        # format, lint, typecheck, tests
```

Requirements: Node.js >= 22 and pnpm 10. See [development](docs/development.md) for the test inputs
and the local stack, and [CHANGELOG.md](CHANGELOG.md) for what changed in each version.

## License and contributions

The code is published so anyone can audit what runs the ceremony; it is not open source (see
[LICENSE](LICENSE)). Issues are welcome, code contributions are not accepted, and vulnerabilities
are reported privately: see [CONTRIBUTING.md](CONTRIBUTING.md).
