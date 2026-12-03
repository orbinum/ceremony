# Documentation

Everything about the Orbinum trusted setup ceremony beyond the introduction in the
[repository README](../README.md). Each document covers one subject; pick by what you want to do.

## Taking part

| Document                                                              | For                                | What it covers                                                                      |
| --------------------------------------------------------------------- | ---------------------------------- | ----------------------------------------------------------------------------------- |
| [Contributor guide](https://docs.orbinum.network/ceremony/contribute) | Contributors                       | Contributing step by step, on the site, the CLI or with an AI agent                 |
| [web-client.md](web-client.md)                                        | Contributors, developers           | The site: its steps, the line, a turn in the browser, receipts, Archive, For Agents |
| [cli.md](cli.md)                                                      | Contributors, operators, verifiers | Every command of the `orbinum-ceremony` CLI, its options and environment            |

## Understanding it

| Document                                     | For                    | What it covers                                                                                         |
| -------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------------ |
| [architecture.md](architecture.md)           | Everyone               | The parts of the system, where each runs, the life of a turn, storage                                  |
| [ceremony-protocol.md](ceremony-protocol.md) | Auditors               | Phase 1 and 2, the lifecycle, contributions and their checks, identity and attestation, the transcript |
| [security-model.md](security-model.md)       | Auditors, contributors | What the ceremony guarantees, the trust boundaries, threats and known limits, privacy                  |
| [coordinator.md](coordinator.md)             | Auditors, operators    | The Worker and Durable Objects: routes, the line and its rules, pauses, verification, configuration    |
| [verifier.md](verifier.md)                   | Auditors, operators    | The verifier service: its checks, isolation, configuration and container                               |

## Running and checking it

| Document                                           | For       | What it covers                                                         |
| -------------------------------------------------- | --------- | ---------------------------------------------------------------------- |
| [operating-a-ceremony.md](operating-a-ceremony.md) | Operators | Preparing, announcing, publishing, steering and finalizing a ceremony  |
| [verifying-a-ceremony.md](verifying-a-ceremony.md) | Verifiers | Re-checking a published ceremony from scratch with two implementations |

## Working on the code

| Document                         | For         | What it covers                                                  |
| -------------------------------- | ----------- | --------------------------------------------------------------- |
| [development.md](development.md) | Developers  | Setup, test inputs, the local stack, CI and code conventions    |
| [releases.md](releases.md)       | Maintainers | Versions, the release workflow, deployment per network, secrets |
