# Versions, releases and deployment

How a version is cut, how it reaches testnet and mainnet, and what each network's deployment needs.
Written for maintainers who ship releases.

## Versions

- One version for the whole repository, in the root [`package.json`](../package.json) only; the
  packages stay at `0.0.0`. The web client, the CLI and the verifier all report it (the client's
  attestations name it, with the commit).
- [Semantic Versioning](https://semver.org). Changes are described in
  [CHANGELOG.md](../CHANGELOG.md), one section per version.
- A release is its own commit, `release: vX.Y.Z`, holding the version bump and its CHANGELOG
  section; the commits before it hold the changes.

## Networks

Each network's ceremony is its own deployment of the coordinator, which also serves the web client:
`env.testnet` and `env.mainnet` in
[`packages/coordinator/wrangler.jsonc`](../packages/coordinator/wrangler.jsonc), each with its own
Worker, Durable Objects, verifier container, buckets, secrets and domain.

| Network | Domain                             | Shipped by                                                                  |
| ------- | ---------------------------------- | --------------------------------------------------------------------------- |
| Testnet | `ceremony.testnet.orbinum.network` | Pushing a signed tag                                                        |
| Mainnet | `ceremony.orbinum.network`         | A manual run of the release workflow, for a version testnet already shipped |

## Cutting a release

1. Bump `version` in the root `package.json` and add `## [X.Y.Z] - YYYY-MM-DD` to the CHANGELOG.
   Merge into `main` and wait for CI to pass there.
2. Tag that commit of `main` with the release key and push the tag:

   ```bash
   git checkout main && git pull
   git tag -s vX.Y.Z -m "vX.Y.Z"
   git push origin vX.Y.Z
   ```

3. The tag deploys testnet ([`.github/workflows/release.yml`](../.github/workflows/release.yml)):
   the client is built, `wrangler deploy --env testnet` runs, and a GitHub release is created.
4. Check testnet, then ship the same tag to mainnet:

   ```bash
   gh workflow run release.yml -f version=X.Y.Z
   ```

Before deploying, a run fails when the tag:

- is not signed by the release key;
- is not on `main`;
- is not the version of the root `package.json`, or has no CHANGELOG section;
- points at a commit whose CI did not pass on `main`;
- (mainnet) was never shipped to testnet.

A failed run is retried with "Re-run failed jobs".

## Deploying while a ceremony is live

A deploy updates the Worker at once, but the ceremony's Durable Object never goes idle while people
are in line, so it can keep running the previous release for minutes. The Worker's stub
([`durable/object/follow-code-update.ts`](../packages/coordinator/src/durable/object/follow-code-update.ts))
handles it: when a call names a method the running object lacks, it has the object restart onto the
deployed code and retries once. Keep `CeremonyDO.restart` in every release.

The verifier container is replaced when its image changes: a job posted to a container that has
since been replaced is posted again to the new one ([coordinator.md](coordinator.md)).

## Secrets

| Where                                                      | Secret                                                                                                                                                | Purpose                                                                                                              |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| GitHub repository                                          | `RELEASE_GPG_PUBLIC_KEY`                                                                                                                              | The release key's public part, to check tag signatures                                                               |
| GitHub environments `testnet`, `mainnet`                   | `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`                                                                                                       | Deploying (Workers Scripts edit and Containers edit, on this account); `mainnet` requires reviewers                  |
| GitHub (CI)                                                | `CIRCUITS_READ_TOKEN`                                                                                                                                 | A fine-grained token limited to `orbinum/circuits`, Contents read-only; only the CI job that clones circuits sees it |
| Each Worker (`wrangler secret put <NAME> --env <network>`) | `SESSION_KEY`, `VERIFIER_HMAC_KEY`, `GITHUB_CLIENT_SECRET`, `TURNSTILE_SECRET`; optional `VERIFIER_ACCESS_CLIENT_ID`, `VERIFIER_ACCESS_CLIENT_SECRET` | Sessions, the verifier's HMAC, GitHub OAuth, Turnstile, a verifier behind Access                                     |

A deploy is refused while one of the Worker's secrets is missing. See [coordinator.md](coordinator.md)
for every variable and what it configures.

## Bringing up mainnet

Mainnet is not live yet. Before its first ceremony:

1. Fill the empty values of `env.mainnet` in `wrangler.jsonc`: the GitHub OAuth app, Cloudflare
   Access, the verifier, the Turnstile site key, and `ANNOUNCEMENT_SHA256` (the published
   `ceremony.json`'s SHA-256, set before `/admin/configure`, so the deployment can freeze no other
   ceremony).
2. Deploy the first time by hand, `wrangler deploy --env mainnet --secrets-file …`: a new Worker
   cannot inherit secrets.
3. Remove "Soon" from the client's network selector.
4. Run the ceremony as in [operating-a-ceremony.md](operating-a-ceremony.md), and list it in
   `announcements.json` in a release before contributors use the CLI.
