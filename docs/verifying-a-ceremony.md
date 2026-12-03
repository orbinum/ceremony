# Verifying a ceremony

How anyone can check a published ceremony from scratch: mirror what was published, check every
file against the chain of pins rooted in the announcement, and re-verify every contribution and
final key with two independent implementations. Written for third-party verifiers and auditors.
For checking a single contributor's receipt, the site's **Verify a Receipt** page is enough
([web-client.md](web-client.md)).

## What you need

| Input                    | Where it comes from                                                                                                                                                                      |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The announcement SHA-256 | [`announcements.json`](../announcements.json) in a release of this repository, the contributor guide at docs.orbinum.network, or Orbinum's channels. Never from the ceremony site itself |
| The published ceremony   | The coordinator's `/archive/<ceremony_id>/` (any ceremony the network published) or `/artifacts/` (the current one)                                                                      |
| The Hermez ptau          | `powersOfTau28_hez_final_16.ptau`, exactly this file; checked against its pin                                                                                                            |
| The circuits repository  | `github.com/orbinum/circuits`, checked out at the announced tag                                                                                                                          |
| `pack-verifying-key`     | From groth16-proofs, to rebuild each circuit's packed verifying key                                                                                                                      |
| The Rust verifier        | `github.com/orbinum/ceremony-verifier`, an independent implementation with no snarkjs code                                                                                               |
| This repository          | At a release tag, `pnpm install --frozen-lockfile`                                                                                                                                       |

## 1. Mirror the ceremony

```bash
pnpm ceremony download --from https://ceremony.testnet.orbinum.network/archive/<ceremony_id> \
  --dir published --announcement-sha256 <hex> [--transcript-sha256 <hex>]
```

Every file is checked against the pins rooted in `ceremony.json`, whose SHA-256 must be the one you
passed. `GET /api/archive` lists the ceremonies a network published; the site's **Archive** page
shows each one, links its files and gives this command.

## 2. Prepare the independent tools

```bash
git clone https://github.com/orbinum/ceremony-verifier ../ceremony-verifier
make -C ../ceremony-verifier release

git clone https://github.com/orbinum/circuits ../circuits
git -C ../circuits checkout <announced circuits tag>
pnpm --dir ../circuits install --frozen-lockfile --ignore-scripts
```

The circuits clone must be at the announced tag and installed from that tag's own lockfile with
`--frozen-lockfile --ignore-scripts`: the r1cs rebuild compiles the tag's sources against that
`node_modules`, and only the tag's lockfile pins every dependency (circomlib included) by
integrity. `verify` checks the clone's origin and refuses a clone whose `HEAD` is not the tag.

## 3. Verify

```bash
pnpm ceremony verify --dir published --announcement-sha256 <hex> \
  --network mainnet --ptau $PTAU --circuits-repo ../circuits --vk-packer $PACKER \
  --rust-verifier ../ceremony-verifier/target/release/ceremony-verifier \
  [--transcript-sha256 <hex>] [--rebuild-genesis]
```

What it checks, in order (cheap checks gate the expensive ones per circuit):

1. **Inputs:** the ptau, the circuit set, each r1cs against `init.json`, the announced release and
   its source rebuilt from your circuits clone, and each genesis key.
2. **Transcript:** integrity and completeness exactly as core checks them (hash chain, records,
   identity links and attestations), and the sealed drand beacon.
3. **Final keys:** each circuit's final key, verifying key and `vk_hash` (recomputed with
   `pack-verifying-key`) against the transcript, verified with snarkjs.
4. **Second implementation:** the Rust verifier re-verifies every final key and re-derives its
   genesis from the pinned r1cs and ptau; its contribution hashes must be exactly the transcript's.
   `--rebuild-genesis` also rebuilds every genesis with snarkjs and requires identical bytes.

`--report <file>` also writes the full report as JSON.

Verification is strict: a security check that cannot run (no `--circuits-repo`, `--vk-packer` or
`--rust-verifier`) is a failure. Only ceremonies announced as `local` may be verified with
`--local`, which allows those skips and says so in the report.

`--ptau` must be exactly `powersOfTau28_hez_final_16.ptau`; the CLI rejects any other file. A larger
Hermez file of the same Phase 1 gives `transfer` another csHash.

## 4. Compare with what Orbinum published

The report's summary names the transcript's SHA-256 and each circuit's `vk_hash`. Compare them with
the values Orbinum publishes, or pass `--transcript-sha256` so `verify` requires that transcript.

## Related

- [ceremony-protocol.md](ceremony-protocol.md): what each record and check means.
- [security-model.md](security-model.md): what a successful verification proves, and what it cannot.
- [cli.md](cli.md): every option of `download` and `verify`.
