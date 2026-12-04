# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.7.16] - 2026-12-04

### Fixed

- A pause by the verifier no longer waits for the operator. It lifted by itself only once until a
  contribution was accepted, so two failures in a row left the testnet ceremony paused overnight
  for two hours. Now it lifts every time the verifier answers its health check again; a session
  in flight is still released after two failures, and an identity whose uploads keep failing is
  still held.
- The verifier downloads an upload again when the transfer is cut. A download that stalled past
  its 30 s bound ended as `infra` and paused the ceremony; the whole download now starts again, up
  to five times within the job's deadline. An existing file is still never overwritten.

### Changed

- The coordinator no longer keeps Workers Logs (`observability` off); `wrangler tail` still
  streams them live.

## [0.7.15] - 2026-12-03

### Added

- `announcements.json` lists each announced ceremony's SHA-256, keyed by ceremony id, so the
  command-line client's `--announcement-sha256` has a source apart from the ceremony's site: every
  release carries it, and the contributor guide lists the same hashes.
- The runbook for AI agents (`/llms.txt`) reads the hash from the release it just installed,
  shows it to the human to compare with the guide, and asks for it only when the release does not
  list the ceremony. The site's ceremony id reaches that lookup only as data, never as code.
- The page's command-line option links to `announcements.json`.
- `publish-init` lists the ceremony it configured in `announcements.json` (this checkout's for an
  https coordinator, or `--announcements <file>`), to commit and release; another hash already
  listed under the same id stops it before anything is uploaded.

## [0.7.14] - 2026-12-03

### Fixed

- A line nobody can reach is kept, not emptied. On testnet the ceremony's domain stopped resolving
  for about four hours; once no page could check in, every turn would have dropped the next people
  in line as gone. Now, when at least 10 are waiting and none of them checked in within the last
  minute, the ceremony pauses with the line intact ("contributors unreachable") for the operator to
  resume once they are back; resuming before anyone is back pauses it again instead of emptying the
  line.
- The verifier no longer depends on the public domain. It reached the coordinator through the
  domain, so the same outage paused the ceremony as "verifier unavailable". The verifier container
  now has no internet at all: its requests to the coordinator go straight to the coordinator's own
  Worker, without DNS.

## [0.7.13] - 2026-12-02

### Changed

- The line skips whoever is no longer there instead of waiting out their turn. On testnet, after
  two stalls, about 75 turns in a row went to people whose page was closed, each waiting its 30
  seconds, so for 40 minutes nobody contributed; over the whole ceremony about 4 in 10 turns were
  never started. Now every waiting page (every 5 seconds, 2 when next), and the CLI (every 3), checks
  in when it reads its place, and a turn goes only to someone who checked in within the last
  minute; the others leave the line without penalty and may join again. For a minute after the
  coordinator restarts, everyone counts as there. The automatic start is unchanged: a page that is
  open is still given its turn and starts it on its own.
- A page that comes back to find itself out of the line says why: it stopped checking in for over
  a minute (a closed or sleeping tab, a locked phone), or its turn passed unstarted; joining or
  leaving on purpose clears it.

## [0.7.12] - 2026-12-02

### Fixed

- A stalled download of the current key no longer holds a turn. On testnet, Cloudflare R2 served
  one `transfer` key at about 12 KB/s past its first 12 MB, so every contributor who reached it
  stayed on "Downloading the current key" until the turn's 20-minute cap. Now:
  - `/artifacts` and `/archive` answer byte ranges (`206`, `Content-Range`), tied to the file's
    version by `If-Range`, and say `Accept-Ranges: bytes`.
  - The page and the CLI download a key so a connection that brings nothing for 20 seconds, or
    drops, is replaced by one that asks only for the rest; five tries in a row without a byte fail
    it. Core's `downloadResumable` does it for both.
  - The page shows the download's progress ("8.8 of 17.6 MB").
  - Each circuit has 6 minutes from asking for the key until its upload lands. Past that, the
    download or the computation stops and the turn ends, so the line moves on; what was accepted
    counts, and a new turn does the rest. The verdict, which the coordinator bounds, is not
    counted.

## [0.7.11] - 2026-12-02

### Added

- "Verify a Receipt" (`/verify`, in the header): a contributor's receipt, its file or pasted text,
  checked in the browser against the transcript the site publishes: of that ceremony and
  announcement, each record unchanged and in the transcript, the transcript's chain intact from
  the announcement, the whole session, the wallet link signatures, and the attestation signed over
  exactly the session's contributions (EIP-712, sr25519 and ed25519). It works for the current
  ceremony and archived ones, and points to the full verification for an independent check. Core
  gains `validateReceipt` and `checkReceipt`.
- "For Agents" (`/llms.txt`, in the header): a runbook for AI agents asked to contribute. The
  person signs in, links a wallet, joins the line and signs at the end; the agent installs the
  latest release of the command-line client (its newest `v*` tag, with the lockfile's exact
  dependencies) and contributes. The token never passes through the agent's conversation or
  command line, and the announcement hash comes from the person, never from the site.

## [0.7.10] - 2026-12-02

### Fixed

- A ceremony the verifier paused resumes on its own once the verifier answers again, instead of
  waiting for the operator: on testnet a deploy restarted the verifier mid-verification, and the
  line stayed paused until resumed by hand. While paused by the verifier, the coordinator checks
  the verifier's health every 30 seconds (starting its container if needed) and resumes once it
  answers, recorded in the transcript as `verifier recovered`. It does so once until a contribution
  is accepted: a verifier that answers but still cannot verify pauses the ceremony again and waits
  for the operator, so it never ends turn after turn.

## [0.7.9] - 2026-12-02

### Changed

- A turn moves on sooner after each circuit: the page polls the verifier's verdict every second
  instead of every two, since the next circuit waits on it.
- Whoever is next in line sees their turn sooner: their page polls the line every 2 seconds instead
  of 5, so the 30 seconds to start begin when the turn is granted, not up to 5 seconds later.
- A turn starts on its own, 5 seconds after it is granted, with random extra randomness: "Start my
  turn automatically" in the line's card, ticked by default and remembered in this browser. It saves
  the seconds a contributor takes to notice and press Start, and turns that would pass on unstarted.
  The automatic start never joins a turn already claimed (a CLI waiting for the same turn polls every
  3 seconds and claims it first) and then stops without ending that turn. Untick it to start by hand;
  the extra randomness box is now prefilled with random characters either way.
- A turn keeps its pace in a background tab: its heartbeats and pauses are timed by the same worker
  as the line's polls.

## [0.7.8] - 2026-12-02

### Fixed

- "Download the receipt" works in in-app browsers (a wallet's or a social app's WebView), where it
  opened a broken `blob:` page (`ERR_FILE_NOT_FOUND`): such browsers ignore the `download`
  attribute, and the page revoked the `blob:` URL at once. The receipt now downloads from the new
  `GET /api/receipt/:seq/download`, the same JSON as an attachment, which download managers handle;
  and a "View the receipt" link opens it for a browser that does not download at all.

## [0.7.7] - 2026-12-02

### Added

- System notifications about one's turn, so the line can wait in a background tab: "Notify me"
  under the place in line asks for them (desktop browsers; phones notify pages only from a service
  worker). While the tab is hidden, a notification comes at 3 turns left and another when the turn
  comes, kept on screen until clicked, which brings the tab back. The line's step says other tabs
  are fine on desktop, and to keep the page in front with the screen on, on a phone.

### Fixed

- A tab in the background now learns of its turn on time. Browsers throttle a hidden tab's timers
  (Chrome to once a minute after a few minutes), so the page polled the line that rarely and could
  learn of its turn after the 30 seconds it has to start, without its chime. The page's polls now
  tick from a dedicated worker, which is not throttled.

## [0.7.6] - 2026-12-02

### Changed

- A CLI token can be revoked. Only the latest token an account created works: creating a new one
  ends the one before, and signing out ends it too, at once rather than when it expires (two
  contributors had posted theirs in screenshots). The Durable Object keeps each account's current
  token by its MAC (`cli_tokens`); the queue, session and upload routes refuse any other with
  `unauthenticated`. Tokens created before this release keep working until they expire, so a CLI
  running during the deploy is not cut off; and while the object still runs an older release, tokens
  are accepted as before.
- When the coordinator cannot be reached (a dropped connection, a phone that paused the page), the
  page says so ("Could not reach the ceremony server…") instead of the browser's "Failed to fetch".
- On phones: the screen is kept on (Screen Wake Lock, where the browser has it) from joining the
  line to the end of the turn, since a locked phone pauses the page and the turn passes on; the
  line's step also says to keep the tab in front with the screen on.
- The line's step is one card: the place in line with one instruction, and a footer with the sound
  switch (a speaker icon that says when the chimes play) and "Leave the line", instead of loose rows.

## [0.7.5] - 2026-12-02

### Fixed

- A deploy that adds a Durable Object method no longer breaks the page while the object runs the
  previous release. The ceremony's object never goes idle (heartbeats and polls from everyone in
  line), so after v0.7.4 shipped it kept the old code for about 7 minutes, and every signed-in
  `GET /api/link` answered 500 (`The RPC receiver does not implement the method
  "unsignedSession"`). The Worker's stub now catches that error, has the object restart
  (`CeremonyDO.restart`) and retries once on the new code. The object's state is in storage; only
  calls in flight at that moment fail. This takes effect from the deploy after this one, once the
  running object has `restart`.
- The receipt can be downloaded again after a reload. Step 5 offered it only right after the
  turn ended, from what the page held; once reloaded it showed "Thank you" with no way to get it.
  It now offers "Download the receipt", which fetches the account's latest session's receipt from
  the new `GET /api/link/receipt`. The Worker finds that session in the transcript the object
  already serves, so this release adds no object method the running object would lack.

## [0.7.4] - 2026-12-02

### Added

- An end-to-end test of the line with six contributors on the local stack, with core's real
  timers: turns go in join order (concurrent joins get distinct places), an unclaimed turn and a
  turn whose heartbeats stop pass to the next in line, leaving moves everyone behind up, giving up
  one's own turn hands it on without penalty, two missed turns start the cooldown, and a returning
  contributor is offered only the circuits it has left. Each circuit ends as one unbroken chain of
  three contributions that stock snarkjs verifies against its genesis.
- Sound alerts for those in line: a soft chime when three turns or fewer are left before theirs,
  and another when their turn comes, synthesized in the page with Web Audio (no sound files). The
  first click or key on the page enables them, as browsers require; a "Sound alerts" switch under
  the place in line turns them off in this browser.
- Open pages move to the live build after a deploy, as the Hub does: each build writes
  `version.json` with its commit, and the page asks for it every 5 minutes, on focus and when it
  comes back into view. A newer build shows a banner with a reload; a hidden page reloads on its
  own, except while a turn computes or signs, which it waits for. A deploy removes the old build's
  files, so a stale page in line would otherwise fail to load its contribution worker when its turn
  starts. A chunk that fails to load reloads the page as well.

### Fixed

- A session contributed through the CLI can be signed again (#11). The CLI ends its session without
  signing and points to the browser, but the page marked step 5 done with nothing to sign. `GET
  /api/link` now names the account's session that ended unsigned (`linked.unsignedSeq`, until the
  beacon time and while the ceremony is not finalized), and step 5 reopens for it, built from its
  receipt, until it is signed.

### Security

- react-router 7.18.4 → 7.18.7: prototype pollution in its vendored turbo-stream deserializer
  (GHSA-2rq8-3rm6-2w8f, GHSA-qhgm-jj2j-75wj, fixed in 7.18.5).
- ws pinned to 8.23.1 under miniflare (the coordinator's tests and `wrangler dev`): automatic pong
  replies could exhaust memory (GHSA-37g9-w4hg-h9qr, fixed in 8.23.0).

## [0.7.3] - 2026-11-28

### Added

- Copy buttons for the transcript SHA-256 and the Archive's verify command.

### Changed

- The Archive's "Verify it yourself" command carries the hashes this site serves, the
  announcement's and, once finalized, the transcript's (`--transcript-sha256`), ready to copy; the
  page asks to compare them with the ones Orbinum published on its own channels.
- `--announcement-sha256` and `--transcript-sha256` (and every other SHA-256 option) accept a
  `0x` prefix, as the site shows hashes.

## [0.7.2] - 2026-11-28

### Added

- The Archive shows each finalized ceremony's transcript SHA-256 (`0x`-prefixed), the hash that
  pins its whole record.
- Once the current ceremony is finalized, the home page replaces the contribution steps with its
  transcript SHA-256 and a link to the Archive.

### Changed

- The Archive cards keep two columns of facts until there is room for four, and break long ids,
  hashes and file names instead of widening the page on phones.

## [0.7.1] - 2026-11-28

### Changed

- The testnet deployment moves to `orbinum-testnet-public-1`, the public test ceremony: open
  admission, contributions from 2026-12-02T00:00Z to 2026-12-05T00:00Z, at least 15 per circuit,
  sealed with drand quicknet round 34543012 (2026-12-05T01:00Z). The deployment is pinned to its
  announcement (`ANNOUNCEMENT_SHA256` 5e7b4d4e…a7117). The finalized `orbinum-testnet-private-1`
  stays published under `/archive/orbinum-testnet-private-1`.

## [0.7.0] - 2026-11-27

### Changed

- **Code layout.** Every package holds one thing per file, named after it in kebab-case, with each
  folder's shared types in `types.ts` and its constants in `constants.ts`. Barrels only re-export:
  the Worker entry is now `packages/coordinator/src/worker.ts` and the CLI entry
  `packages/cli/src/main.ts`. No behaviour, route, format or exported name changes.
- **Folders.** Crowded directories are grouped into subfolders by responsibility (about eight
  files each at most, each with its barrel), and tests mirror them. Lint now also refuses deep
  imports past a client or core-coordination barrel, and coordinator layer imports from two levels
  up.
- **Comments.** Each source and test file opens with one header saying what it holds and why, and
  carries no other comment. Lint enforces both rules: `unicorn/filename-case` and
  `ceremony/header-only-comments` (`scripts/oxlint-ceremony-plugin.mjs`).
- The CLI help no longer cites internal spec sections.

### Security

These changes harden the ceremony after a full source audit.

- **One ceremony per object.** A ceremony's Durable Object acts only while the deployment's
  `CEREMONY_ID` is the one it was configured for. Once a deployment moves to its next ceremony, an
  earlier object's alarm no longer publishes, chains a record or deletes anything in the new
  ceremony's folder; it drops its alarm instead. The verifier container likewise stores the
  ceremony with each queued job and drops jobs of another ceremony.
- **Operator events only from `/admin`.** Pause, resume, close and unhold go through their own
  call. The contributor path refuses them.
- **A fair claim window.** A turn granted when a verification result is applied starts its 30 s
  claim window when it is granted, no longer at the result's receipt time. Attestations stop
  exactly at the announced beacon time.
- **Per-circuit cap.** An upload beyond 9,999 contributions on a circuit is refused
  (`circuit-full`), at upload and by the verifier, so every circuit stays finalizable.
- **Uploads clean up after themselves.** An upload whose write was not stored, or whose
  hand-over failed, leaves no private object behind. A report for a contribution still being
  promoted is answered `storage` and retried. The verifier spends a request's MAC only once its
  body matches the signature.
- **`/archive/<id>/*`** serves only ceremonies that were announced, plus the current one.
- **CLI and site:**
  - **Token handling.** The site's CLI command reads the token at a silent prompt, so it never
    lands in shell history.
  - **Pins and checks.**
    - `verify --transcript-sha256` pins the transcript, and the summary prints the transcript
      SHA-256 and every `vk_hash`, to compare with the official channel.
    - `verify` and `init` require the circuits clone at the release commit.
    - `finalize` checks identities and invitations before sealing the beacon.
    - `announce` validates the tag and the clone's origin.
  - **Downloads.** Downloads refuse more internal address ranges.
  - **Attestation.** The site refuses to sign a receipt that does not match the session exactly.
- **Release.** The deploy job no longer restores the pnpm store cache that CI runs write.

## [0.6.3] - 2026-11-27

### Fixed

- **"Contributors" counts contributors.** The home page and the archive showed `sessions`, the
  turns given, which also counts a turn that ended with nothing accepted (a no-show, a rejection):
  11 for 10 contributors. `/api/status` and `status.json` now also carry `contributors`, the
  accounts with at least one accepted contribution, and both pages show it.

## [0.6.2] - 2026-11-26

### Changed

- **Followers are no longer an admission threshold.** A GitHub account needs its age (created
  before the inputs were frozen, at least 30 days old), a public repository and five accounts it
  follows; how many follow it no longer counts, and its follower count is no longer read.

## [0.6.1] - 2026-11-26

### Fixed

- **`publish-init` and `publish-final` say why Cloudflare Access turned them away.** A call that
  Access redirects to its login page now reports whether no service token was sent
  (`CF_ACCESS_CLIENT_ID` / `CF_ACCESS_CLIENT_SECRET` unset) or the one sent was not let in,
  instead of a bare `fetch failed`. Redirects are still never followed.
- **A page no longer shows a status hours old.** On an edge-cache hit, Cloudflare's Browser Cache
  TTL rewrote the public reads' `max-age=0` to its zone default (4 h), so a browser kept
  `/api/status` (and the transcript, receipts and archive list) from its first load: the home
  page showed 0 contributors after a contribution. A hit is now served with `max-age=0` again.

### Changed

- **One version, in the root `package.json` only.** The packages stay at `0.0.0`; the client,
  the CLI (`contribute`'s client record) and the verifier read the release version from the
  root manifest, and a release checks only that one.

## [0.6.0] - 2026-11-25

### Added

- **The archive: every ceremony a network published, served by its coordinator.**
  `GET /archive/<ceremony_id>/*` serves any of their public files, the current one included,
  read-only and inert like `/artifacts/*` (same cache rules, never the private bucket), and
  `GET /api/archive` lists the announced ceremonies (`{current, ceremonies}`). A finished ceremony
  stays downloadable and verifiable after the deployment moves on:
  `download --from https://<coordinator>/archive/<ceremony_id>`.
- **One responsive header on every page** (contribute, archive, errors), aligned with the page's
  content: from `sm` up the pages as tabs, the account, the network and the theme, every control
  32 px high; on a phone the brand, the theme and a menu (pages, network, account) with 40 px+
  targets, closed by Escape (focus back on its button), a press outside or a page change.
- **Archive page** (`/archive`) in the client, linked from that header: each
  ceremony with its network, window, phase, contributors and contributions per circuit, an
  invite-only badge, links to its files, and the `download` command to verify it against the
  announcement hash Orbinum published.

### Changed

- **One folder per ceremony in each network's buckets.** The coordinator keeps every file under
  `<CEREMONY_ID>/` in the public and private buckets, so a deployment moves to its next ceremony by
  changing `CEREMONY_ID`, with no new or emptied buckets, and earlier ceremonies stay published.
  Every bucket call goes through `storage/buckets.ts`, the only module that names the bindings
  (checked by a test over the sources). `/artifacts/*` serves the current ceremony's folder; its
  URLs are unchanged.
- The testnet deployment runs `orbinum-testnet-private-1`, a closed rehearsal, so
  `orbinum-testnet-rehearsal-1` stays for the public one.

## [0.5.0] - 2026-11-25

### Added

- **Invited contributors and closed rehearsals.** `announce --invite <id,id,…>` pins numeric
  GitHub ids in `ceremony.json` (`admission`): invited accounts skip the GitHub thresholds and are
  queued ahead of everyone else. `--closed` admits only them (`not-invited` at sign-in and on
  joining), for private rehearsals: core refuses a closed mainnet announcement and one inviting
  fewer accounts than `min_contributions`, and `verify` fails a closed ceremony with any
  contributor outside the list. The coordinator takes the invitation from the frozen announcement,
  never from the request. An announcement without invitations keeps its bytes.

### Changed

- The CI fetches the ptau and the test vectors from their own immutable releases in
  ceremony-verifier (`ptau-hez-final-16`, `vectors-testnet-rehearsal-2`), each checked against
  its pin.

## [0.4.0] - 2026-11-24

### Changed

- **Circuits come from the circuits release, not from code.** `init --circuit-ids
  <name>=<id>,…` names the ceremony's circuits and their on-chain `CircuitId`; each r1cs must be
  the one the release's `manifest.json` publishes for its active version, the ceremony key becomes
  the next version, and the constraints and public signals are read from the r1cs. `init.json`
  pins them all, in session order (fewest constraints first), and every component (coordinator,
  verifier, `verify`, browser client) takes the circuit list from it. A new circuits release or a
  new circuit needs no code change. With circuits v0.17.1: transfer v3 → v4 (34,200 constraints),
  unshield v3 → v4 (17,290), shield v1 → v2 (736).
- A ceremony may cover any circuits of its release on every network (the full-coverage check is
  gone); circuit names are `[a-z][a-z0-9_]{0,31}` and never an `Object.prototype` key.
- An attestation lists the session's contributions in transcript order, which is the session
  order (uploads are sequential); a payload in another order still fails to match.
- Before the setup freezes, the coordinator takes a circuit's `r1cs/` or `genesis/` file only
  for a circuit of the already published `genesis/init.json` (`publish-init` uploads it first).
- `verify` fails a `transcript.finals` that names a circuit outside `init.json`.
- A queue state stored before this release takes its circuits from the frozen setup.
- The CI clones circuits v0.17.1, the release of the test vectors (shield's r1cs is unchanged).
- Session and verifier bounds stay sized for circuits v0.17.1 (KL-61).
- The real-key test vectors are `testnet-rehearsal-2` (circuits v0.17.1), from ceremony-verifier's
  `vectors-testnet-rehearsal-2` release (reproducible by its `pack-vectors.py`); the ptau comes from its
  `ptau-hez-final-16` release.

### Security

- **The coordinator ↔ verifier MAC is checked before any body byte is read.** It now covers the
  body's SHA-256, sent in `x-ceremony-body-sha256`, instead of the body itself; the bounded body
  must then hash to it. An unauthenticated `/internal/*` or `/verify` request costs one HMAC over
  its headers, where a forged one with a fresh timestamp used to make the Worker buffer up to
  ~2 MiB and hash it (KL-54). Coordinator and verifier must run this release together.
- The release deploy checks out the commit the signed tag named when it was verified, and fails
  unless it is that commit: a tag moved (or shadowed by a branch) after the check is not shipped.
- `ceremony.json` and `genesis/init.json` are parsed before `PUT /admin/artifacts` publishes them,
  and refused above 1 MiB: a document that does not parse can no longer freeze unusable.
- `init.json` is refused unless its circuits are in session order, each `domain_power` is the one
  its constraints and public signals need, and each `ceremony_version` is at least 1; a release
  manifest that already publishes the version after the active one is refused (two keys would
  share it). The circomlib version is read from the lockfile in linear time.
- A failed write deletes the object only while it is still the version that write made.
- The browser's CLI command no longer pre-fills `--announcement-sha256` from the coordinator it
  checks: the contributor fills in the hash Orbinum published; the site's own is shown to compare.
- A coordinator with `ENVIRONMENT=local` and a public `COORDINATOR_URL` (an overridden deployment)
  refuses to serve.
- The verifier container is not started for jobs past their deadline, and one that does not
  become healthy is destroyed instead of blocking every later job.
- `verify` keeps the ptau's prerequisite apart from a circuit named `ptau`.
- After a reload mid-verification, the browser still signs a circuit accepted meanwhile.
- Gitleaks also catches a literal `VERIFIER_ACCESS_CLIENT_SECRET`.
- No attestation is taken from the announced beacon time on: a transcript downloaded after it is
  the one the beacon follows, so `finalize` never has to run again for a late attestation.
- Each OAuth state completes one sign-in, and each authentic coordinator ↔ verifier request is
  taken once (its MAC is spent until its window closes): a copied cookie or a replayed request
  inside the ±60 s window is refused.
- Contributions and logs are revalidated by ETag (`304` when unchanged) instead of cached for a
  year, so a leftover of a failed promotion is never kept by a reader; `genesis/` stays immutable.
- `download --transcript-sha256` pins the sealed transcript from an official channel: a mirror
  can no longer make it fetch an invented chain.
- SS58 accounts are checked (checksum, one spelling) wherever core reads an account, without
  @polkadot.
- KL-32, KL-35, KL-43, KL-44, KL-46 and KL-62 removed; KL-45 narrowed (no body before the MAC).
- The verifier container is warmed when a turn is claimed, so its start no longer counts inside
  the first upload's deadline; its Durable Object keeps each job until that deadline and posts it
  again to a container that crashed or was replaced by a deploy (KL-59 removed, KL-27 narrowed to
  a verifier run elsewhere).
- Upload and final-write holds live in the Durable Object's SQLite, so an evicted object keeps
  them; an upload's hold lasts 2 minutes plus its size at 128 KiB/s instead of 15 minutes (KL-51
  narrowed).
- snarkjs verification bounds grow with the MPC entries a zkey holds (KL-47 narrowed).
- `download` connects to a redirect hop over https only at a public address, checked at the
  connection's own DNS lookup (CGNAT and NAT64 count as internal); `undici` 7.30.1 (already in the
  lockfile) is now a direct dependency of the CLI (KL-56 removed).
- `ANNOUNCEMENT_SHA256` (empty by default) pins a deployment to one `ceremony.json`:
  `/admin/configure` refuses any other (KL-58 narrowed).
- A verifier test rebuilds every genesis key of the real-key vectors and requires the pinned
  bytes; CI runs it on Linux, the vectors were built on macOS (KL-14 removed).
- CI clones the circuits repo in a job of its own, the only one that sees `CIRCUITS_READ_TOKEN`;
  the test jobs get the tree as an artifact (KL-53 removed).

### Changed (known limits, UX and operations)

- `contribute` checks the head against the coordinator's live transcript (`/api/transcript`)
  when the published `transcript.json` is withheld or behind, under the same anchor and checks,
  instead of ending the session (KL-52 removed).
- The wallet picker and the wallet step show the Solana (base58) form of an ed25519 account
  beside its SS58 form (KL-50 removed).
- `init` downloads the ptau from Orbinum's copies first (the testnet coordinator's
  `/artifacts/ptau/…`, ceremony-verifier's `ptau-hez-final-16` release), then the original hosts
  (KL-25 removed).
- snarkjs children load core through `@orbinum-ceremony/core/snarkjs-child`, without the wallet
  libraries: about 100 MB and 0.3 s less per child (KL-33 narrowed).
- `init` refuses circuits past the envelope the session and verifier bounds were measured for
  (`MEASURED_CIRCUITS`: 40,000 constraints per circuit, 60,000 in all) unless
  `--beyond-measured-bounds` says they were re-measured (KL-61 narrowed).
- The CLI's code is split by responsibility: one reader of the coordinator's answers and one
  `CoordinatorRefusal` for the contributor and operator APIs; `contribute` as retry, token, session
  API, anchors and head checks, one contribution, and the session; `download` as pinned files and
  transcript acceptance; `verify`'s prerequisite gate, release and independent checks on their own.
  The sequential loops no longer carry a lint suppression each.
- `verify` gates every circuit's expensive checks on a ptau that could not be staged again (its
  prerequisite was recorded under the wrong key).

### Fixed

- The sign-in step shows a placeholder until the session and the ceremony's status are known,
  instead of offering "Sign in with GitHub" and then switching to "not announced yet".

## [0.3.0] - 2026-11-23

### Added

- **The verifier as a Cloudflare Container**, instead of a VPS: on testnet and mainnet the
  coordinator's `VerifierContainer` Durable Object keeps each dispatched job and, from an alarm,
  starts `packages/verifier/Dockerfile` when it is not running (`standard-3`), waits for
  `/healthz` and posts the job, signed as any dispatch. Nothing to host: no VPS, Tunnel or Access
  application. `VERIFIER_URL` still serves a verifier run elsewhere.
- The verifier mirrors its inputs at startup when `INIT_SHA256` is set: init.json from the
  coordinator's `/artifacts` must hash to the setup's `init_sha256`; the genesis keys and the ptau
  follow, then pinned as on any host (KL-58, KL-59). `COORDINATOR_URL` var on each deployment.

## [0.2.1] - 2026-11-23

### Added

- Cloudflare Access for testnet's `/admin`: the `ceremony.testnet` application, a Service Auth
  policy for the CLI's service token and an operator's email; `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`
  and `ACCESS_OPERATORS` set in `env.testnet`.
- The client's not-found page (any path the page does not have) and an error page for a render
  failure, in the page's style, with the way back; never the error itself.

### Fixed

- Before the ceremony is published, the page says it is not announced yet (status, and the
  sign-in step instead of its button) rather than letting a sign-in end in "Sign-in failed": the
  coordinator admits accounts only against a published ceremony's rules.

## [0.2.0] - 2026-11-23

### Added

- **`client`**: the contributor's web page, served by the coordinator.
  - A contribution as five guided steps (sign in with GitHub, link a wallet, join the line,
    contribute, sign), each done, current or upcoming; the ceremony's status and window at the
    top; how it works and its common questions beside them.
  - A whole turn in the browser: each circuit's head checked, snarkjs in a fresh Web Worker, the
    output pre-checked as the verifier does before its upload, the verdicts, then the attestation
    signed with the linked wallet and the receipt. When the turn comes the tab's title says so
    (30 s to start), with a countdown and a way to give the turn away.
  - Wallets picked in a dialog, by family as in the Orbinum app: Substrate extensions (only the
    one picked is asked for access; sr25519 or ed25519 accounts), Solana wallets (Wallet
    Standard) and EVM wallets (EIP-6963, each signing through its own provider, EIP-55 address,
    one retry after 4100). Logos are the ones each wallet injects, initials when there is none.
  - The CLI option: a token for `orbinum-ceremony contribute` and the whole command to run.
  - Orbinum's style, as the Hub: its design tokens, square edges, Instrument Sans and JetBrains
    Mono (served from the page's origin, no font CDN), the Orbinum logo, a dark/light switch (the
    system's preference until one is picked; Turnstile follows it), and a layout for phones.
  - A network selector in the header: each network's ceremony is its own deployment on its own
    site, so picking another one goes there (mainnet marked "Soon" until it is deployed).
  - CI builds and tests it.
- The coordinator serves the client as static assets (one origin, no CORS): `/api`, `/auth`,
  `/artifacts`, `/internal` and `/admin` reach the Worker, any other path is the page, with its
  own CSP (scripts, styles and requests on this origin but Turnstile; no framing), HSTS and COOP.
  `pnpm run deploy` and `dev` build the client first.
- `GET /api/config` (`network`, `turnstileSiteKey`) and the Turnstile widget on joining (a new one
  after each attempt).
- A contributor can change the linked wallet (or account) until a contribution names it, never
  during their own turn: `POST /api/link` with another wallet replaces the link, `GET /api/link`
  says whether it can change (`linked.changeRefusal`), and the page offers "Change wallet". The
  transcript still holds one wallet per GitHub account.
- A third wallet signature scheme, **`ed25519`**, for Solana wallets (`solana:signMessage`, the
  message bare) and ed25519 accounts of Substrate extensions (a Ledger, `<Bytes>`-wrapped): the
  account is the SS58 form of the 32-byte public key; links, attestations, the transcript and
  `verify` accept it, and a signature of another curve by the same address is refused.
- A deployment per network in the coordinator's `wrangler.jsonc`, each with its own Worker,
  Durable Object, buckets, rate-limit namespaces, OAuth app, Turnstile key and secrets:
  - `env.testnet`, the public rehearsal on `ceremony.testnet.orbinum.network`;
  - `env.mainnet` on `ceremony.orbinum.network`, prepared: its OAuth app, Access, verifier and
    Turnstile values are filled before its first deploy.
- `pnpm --filter @orbinum-ceremony/e2e stack`: a local ceremony that stays open, to work on the
  client against.

### Changed

- **Releases ship by tag**, as the explorer's: a signed `vX.Y.Z` tag on a commit of `main` that
  passed CI deploys that version to testnet (client built, `wrangler deploy --env testnet`) and
  creates its GitHub release with the client bundle; `gh workflow run release.yml -f
  version=X.Y.Z` ships the same tag to mainnet, only after testnet. CI never cancels a run on
  `main`.
- `GET /api/link` also answers who is signed in (`githubId`, `login`) and the `ceremonyId`:
  everything a link payload names but the nonce.

### Fixed

- The coordinator sends the Access service token of the verifier's Tunnel with every dispatch
  (`VERIFIER_ACCESS_CLIENT_ID` / `VERIFIER_ACCESS_CLIENT_SECRET`, optional secrets, both or
  neither, https only): with Access in front of the verifier, as documented, every dispatch was
  refused.
- `publish-init` and `publish-final` send an operator call again when it is lost to the network,
  a rate limit or a server-side failure (3 attempts, with backoff): every one is idempotent. A
  dropped connection inside `wrangler dev` made the e2e stack fail now and then while publishing.

### Security

From three security audits of the repository (source review; every lead reproduced with a
test before its fix).

- **Every uploaded BN254 point is on its curve**, and a new G2 point is in its subgroup: snarkjs
  reads points as raw bytes and its pairing check accepted an off-curve `g1_s` with secret −1
  (`g1_sx = −g1_s`), which every later key copies and the independent verifier refuses, so one
  turn could lose the circuit's ceremony after the beacon. Core now checks the curve of every
  point it decodes (δ, MPC entries, L and H) in the verifier, `contribute` and the browser.

- **ed25519 signatures follow one strict rule everywhere** (core `verify.ts`): RFC 8032 with
  canonical encodings and a prime-order public key and `R`. The library default the coordinator
  ran (ZIP-215 in its JS backend: workerd cannot load the wasm one) accepted a small-order key
  that verifies any message, so anyone could link a keyless "wallet", and torsion-mixed keys,
  so one secret could link several GitHub accounts; Node's wasm backend refused most of these,
  so a sealed transcript could fail `verify`. sr25519's identity key is refused too.
- `hono` 4.13.19 (GHSA-h7mg-cq63-vhpq: some route sets skipped wildcard middleware, the way this
  coordinator mounts its guards; GHSA-4m76-xfj5-7975, GHSA-46wx-v44x-9hh2,
  GHSA-4h7h-rv7c-7m2v, GHSA-3gg2-335m-rxc6). `wrangler` 4.165.0 and
  `@cloudflare/vitest-plugin` 1.8.5 (development: undici and zod advisories). `pnpm audit`: none.
- The coordinator ↔ verifier MAC carries its direction, follows from the path, and signs no other
  path; both sides refuse a stale or future timestamp before reading the body. The coordinator
  and the verifier must be deployed together. `/internal/*` has no rate limit ahead of the MAC
  (a shared per-network bucket let anyone on the verifier's network throttle it, and a throttled
  report ended the upload as `infra`), and the verifier retries a 429 like a 5xx.
- `SESSION_KEY` and `VERIFIER_HMAC_KEY` must differ as HMAC keys; `ENVIRONMENT` must be `local`,
  `testnet` or `production`.
- `/admin/*` refuses a foreign origin; an Access identity is the token's `email` (with an `@`),
  or a service token's Client ID (`<32 hex>.access`), never another `common_name`.
- Setup files are frozen once the setup is, so configure first checks every r1cs against its pin
  (and the ptau's size outside a local rehearsal); a final file is replaced only over the version
  just seen, and finalization waits while one is being written; a testnet coordinator freezes
  only a testnet announcement, production only mainnet. Sealing arms a publish retry first.
- An `ambiguous` result counts toward the session's infra bound; a verdict of the independent
  verifier that is not ok fails even without a named check; an artifact key longer than R2 allows
  is not found.
- One upload streams per job at a time (a second is refused before its bytes move); joining
  spends a per-identity limit before the Turnstile check.
- The verifier queues at most 32 jobs, runs each against a deadline counted from its dispatch
  (skipping one that waited it out), refuses another spec under an attempt already taken,
  re-checks its staged copy of the upload before blaming the file, counts `EBUSY`, `EAGAIN` and
  `ENOBUFS` as its own faults, checks a staged copy's size, and sweeps what a killed run left in
  tmpdir.
- The client shows only the sign-in refusal reasons it knows, revalidates every download, signs an
  attestation only if the receipt matches the contributions it showed, keeps the first wallet
  announced per rdns, and ships `_headers` that forbid framing; the dev proxy drops identity
  headers a browser sends, signs in only loopback clients, rewrites only its own origin and
  serves no CORS; the e2e stack draws fresh keys per run.
- The CLI takes only tag names git takes, refuses `.git` in every spelling git refuses when it
  exports a release, keeps https on every redirect hop of a download (and loopback on an http
  one, never a private address after https), and `contribute` refuses a head that forks from or
  lags the published transcript.
- `/internal/*` judges the MAC headers' shape and freshness before reading any body byte (a
  body without `Content-Length` was read first). The Worker accepts a Turnstile solve only from
  the join widget (action `join`).
- Each final-file write holds finalization on its own (two writes of one file no longer release
  each other's hold); a verifier report counts as received before the queue's clock catches up,
  so a timely result is never judged late; a commit keeps the publish-retry alarm a later
  commit still needs.
- `contribute` refuses a head whose bytes are not the key the published transcript records last
  (or the pinned genesis), not only one whose contributions differ.
- Releases ship only a tag signed by the release key, on `main`, whose commit passed CI there;
  versions reach shells through the environment; the circuits are cloned by the pinned commit
  (not a ref name someone could move) before any dependency is installed, and installed without
  scripts, pnpmfile or package-manager switch; `packageManager` pins pnpm's hash; the trufflehog
  image is pinned; the client's CI steps fail if their filter matches nothing.

## [0.1.0] - 2026-10-21

### Added

- **Multi-party Groth16 phase-2 ceremony** for the Orbinum shielded-pool circuits (`shield`,
  `unshield`, `transfer`), on top of the Hermez `powersOfTau28_hez_final_16.ptau` (phase 1,
  pinned by BLAKE2b-512). Soundness rests on one honest contributor per circuit.
- **`core`**: the ceremony domain without I/O. Announcement and `init.json` (circuits release,
  pins, policy), strict zkey/r1cs/ptau readers, the transcript and `h_k` chain, the drand
  beacon, the queue's state machine (slots, heartbeats, retries, held identities) and the
  coordination protocol shared by the coordinator, the verifier service and the CLI.
- **`cli`** (`pnpm ceremony`):
  - operator commands: `init`, `announce`, `publish-init`, `download`, `finalize` (drand
    beacon) and `publish-final`;
  - `contribute-local` for an offline contribution;
  - `contribute`, the CLI path against the coordinator with a short-lived token minted in the
    browser;
  - `verify`, the strict third-party verification: announcement, circuits rebuilt from their
    release, genesis, every contribution, beacon, final keys, `vk_hash`, and the independent
    Rust verifier ([ceremony-verifier](https://github.com/orbinum/ceremony-verifier) ≥ 0.1.0).
- **`coordinator`**: Cloudflare Worker and Durable Object. GitHub sign-in, Turnstile, one wallet
  per GitHub identity, the queue and its slots, uploads to R2, rate limits, operator routes
  behind Cloudflare Access, and the CLI token.
- **`verifier`**: the upload verification pipeline and its service, which talks to
  the coordinator over an HMAC-authenticated channel and runs snarkjs 0.7.6 in isolated, bounded
  child processes.
- **`e2e`**: a whole ceremony through `wrangler dev` and the verifier service, with three
  contributors (one through the CLI path), the attacks of the threat model and a real drand
  round.
- **Hardening**: every value validated where it enters, hostile-input tests (`*.attacks.test.ts`)
  for each package.
- **CI** on every push to `main` and pull request into `main`: format, lint and typecheck, and
  every test as parallel jobs (core and coordinator, verifier, the cli in three shards, e2e),
  each with only the real inputs it reads, each pinned: the finished testnet-rehearsal-1 with its
  whole chain, the ptau, the vk packer, a circuits clone, circom and the independent Rust
  verifier. A CI sentinel test in `core`, `verifier` and `cli` fails if an input is missing, so
  no suite is skipped. A blocking `pnpm audit`, trufflehog and gitleaks; every action pinned by
  commit, read-only tokens.
- **Releases** on a push to `main` that changes `package.json`: only a new version, the same in
  every `package.json`, with its dated CHANGELOG section, after the whole CI passes on that
  commit (a passed CI run of that commit on `main` is reused). A `vX.Y.Z` tag and a GitHub
  release with the CHANGELOG section.
