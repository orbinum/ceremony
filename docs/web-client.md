# Web client

The web client is the page contributors use: they sign in, link a wallet, wait in line, contribute from the browser and sign the result. This page describes what each step does, how the line and a turn work in the browser, the other pages of the site, and how to develop the client. It is for contributors who want to know what the page does with their machine, and for developers. Code: [`packages/client`](../packages/client/) (Vite + React).

The coordinator serves the built client from its own origin, so each network's site (for example `https://ceremony.testnet.orbinum.network`) is one deployment of the coordinator with the client in it. See [coordinator.md](coordinator.md).

## Pages

| Path        | Page             | What it does                                                                                                   |
| ----------- | ---------------- | -------------------------------------------------------------------------------------------------------------- |
| `/`         | Contribute       | The ceremony's status and the five steps below. Once the ceremony is finalized, its record replaces the steps. |
| `/archive`  | Archive          | Every ceremony this network ran, with its files and a command to verify it.                                    |
| `/verify`   | Verify a Receipt | Checks a contributor's receipt in the browser against the published transcript.                                |
| `/llms.txt` | For Agents       | A plain-text runbook for an AI agent contributing through the CLI.                                             |

The header also offers a network selector (each network is its own site) and a theme toggle.

## The five steps

The contribute page ([`pages/home`](../packages/client/src/pages/home/)) shows five numbered steps. Each is done, current or upcoming from what the coordinator says, and only the current one asks for anything.

### 1. Sign in with GitHub

"Your GitHub account keeps the line fair: one contribution per person."

The button is a full navigation to `/auth/github`; the coordinator redirects to GitHub and back. No permission is requested. To join the line the account must be at least 30 days old, have a public repository and follow five accounts; accounts the announcement invites skip these thresholds. Before the ceremony is announced, the step says sign-in is not open yet.

### 2. Link a wallet

"It signs your contribution. No transaction, no fee."

A dialog lists the wallets this browser offers, in three families ([`wallets/`](../packages/client/src/wallets/)):

| Family    | Detected through                                                 | Examples                             | Signature scheme                  |
| --------- | ---------------------------------------------------------------- | ------------------------------------ | --------------------------------- |
| Substrate | Browser extensions (`window.injectedWeb3`)                       | Talisman, SubWallet, Polkadot{.js}   | `sr25519` or `ed25519`            |
| Solana    | Wallet Standard (`solana:signMessage`)                           | Phantom, Solflare, Backpack          | `ed25519`                         |
| EVM       | EIP-6963 announcements, falling back to a bare `window.ethereum` | MetaMask, Rabby, multi-chain wallets | `eip712` (`eth_signTypedData_v4`) |

Ethereum (`0x…`) accounts listed by Substrate extensions are not offered there. To link, the page asks the coordinator for a nonce, builds a payload naming the ceremony, the GitHub account, the wallet account and that nonce, and has the wallet sign it. One GitHub account has one wallet. It can be changed (by signing again with the new one) until a contribution names it, and not during the account's own turn. The page remembers which wallet was used, so the attestation in step 5 is signed by the same one.

### 3. Join the line

"One contributor at a time; you wait your turn on this page."

Joining requires a Cloudflare Turnstile check (skipped in a local run, where the coordinator has no site key). Each attempt spends its token and gets a fresh widget. Once in line, the step shows the place in line, the "Start my turn automatically" checkbox, sound and notification toggles, and a "Leave the line" button. The CLI option (below) is offered here too. See [The line](#the-line).

### 4. Contribute

"Your browser adds its randomness to every circuit of the ceremony. A few minutes."

When the turn comes, the page shows an editable field prefilled with random characters (extra randomness, never sent), a "Start contributing" button and, while the turn is unclaimed, "Give my turn away". After the start it lists each circuit with its stage: downloading, adding randomness, checking, uploading, being verified, then accepted, rejected or trying again. See [A turn in the browser](#a-turn-in-the-browser).

### 5. Sign and get your receipt

"Your wallet signs what you contributed, for the public record."

The linked wallet signs the session's accepted contributions, by their hashes, as the transcript recorded them ([`attestation/`](../packages/client/src/attestation/)). The coordinator records the attestation and ends the session. "Finish without signing" ends it instead: the contributions still count, as unattested. A session that ended unsigned (one the CLI ran) reopens this step so it can be signed later.

Then "Download the receipt" saves `<ceremony_id>-session-<seq>-receipt.json`, served by the coordinator from `/api/receipt/<seq>/download`. For browsers that do not download files (some in-app browsers), a link opens the same JSON at `/api/receipt/<seq>`. After a reload, the receipt of a recorded contribution can be downloaded again.

## The line

From [`pages/home/journey`](../packages/client/src/pages/home/journey/) and [`hooks/`](../packages/client/src/hooks/).

| Behavior         | Detail                                                                                                                                                                                                                                                                                   |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Polling          | The page reads its place (`GET /api/queue/me`) every 5 s, and every 2 s while it is next.                                                                                                                                                                                                |
| Presence         | Each of those reads is a check-in. A page that does not check in for over a minute counts as gone and is dropped from the line.                                                                                                                                                          |
| Claim window     | A granted turn must be started within 30 seconds or it passes to the next person. After two missed turns, joining is paused for 15 minutes.                                                                                                                                              |
| Automatic start  | On by default: the turn starts on its own 5 s after it is granted, with random extra randomness. Unticking "Start my turn automatically" turns it off; the choice is kept in this browser. The automatic start never takes a turn something else (the CLI, another tab) already claimed. |
| Chimes           | A chime at three turns or fewer before yours, and another when your turn comes. Browsers only allow sound after a click or key press on the page. Sound can be turned off.                                                                                                               |
| Notifications    | With permission ("Notify me"), the same two moments show a system notification while the tab is hidden. Not offered on phones, whose browsers only notify from a service worker.                                                                                                         |
| Tab title        | While the turn waits to be started, the title reads "Your turn — start now".                                                                                                                                                                                                             |
| Background tabs  | Polls, heartbeats and pauses are timed by a dedicated worker, because browsers throttle a hidden tab's own timers (to once a minute in Chrome), longer than the claim window.                                                                                                            |
| Screen wake lock | From joining the line to the end of the turn, the page asks the browser to keep the screen on (Screen Wake Lock API, where available) and asks again each time the page comes back into view. A phone that locks suspends the page and the turn lapses.                                  |
| Newer builds     | An open page checks `/version.json` every 5 minutes, on focus and when it comes back into view, and reloads into a newer build while hidden, except while a turn computes or signs.                                                                                                      |

### Dropped from the line

The page remembers, per ceremony in this browser, whether it was waiting or had a turn waiting. If the line let go of the account while the page was away, step 3 says why above the "Join the line" button:

- **Absent:** "You are no longer in line: this page stopped checking in for over a minute (a closed or sleeping tab, a locked phone), so the line moved on without you. Join again when you can keep this page open."
- **Missed:** "Your turn passed: it was not started within 30 seconds. Join again; with "Start my turn automatically" ticked, it starts on its own."

Joining or leaving on purpose clears the message.

## A turn in the browser

From [`contribution/`](../packages/client/src/contribution/) and [`hooks/use-turn.ts`](../packages/client/src/hooks/use-turn.ts).

1. **Claim and keep.** The page claims the turn, then sends a heartbeat every 15 s. The turn counts as lost on a refusal or after four transient failures in a row. While the turn runs, leaving the page asks for confirmation first.
2. **Circuits in order.** Circuits are contributed one at a time, in the order the coordinator gives. If the ceremony pauses, the page waits and resumes on its own.
3. **Download.** The current head of the circuit is downloaded. A connection that receives nothing for 20 s is dropped and the download resumes from the next byte; five resumed connections in a row without a byte fail it. Progress is shown in MB.
4. **Checks before computing.** The bytes must hash to the head's announced SHA-256, and the key's csHash must be the circuit's.
5. **Contribution.** snarkjs 0.7.6 runs `zkey contribute` in a fresh Web Worker ([`compute/worker.ts`](../packages/client/src/contribution/compute/worker.ts)). The worker draws 32 bytes from `crypto.getRandomValues` and mixes in the contributor's text; snarkjs adds 64 bytes of its own. The page never holds the entropy. The worker answers once and is terminated, and the bytes the page held are zeroed.
6. **Pre-checks before upload.** The output must pass the verifier's own pre-checks (core's `precheckUpload`): it extends the downloaded key by exactly one entry, at the next index, with the claimed hashes. Nothing is uploaded otherwise.
7. **Upload.** The output is uploaded with its claim (input and output SHA-256, contribution hash) and the client's name, version and build commit (`orbinum-ceremony-web`).
8. **Verdict.** The page polls the verdict every second (up to 15 minutes). A rejection is tried again while the coordinator offers the circuit; `infra` and `stale` wait for the coordinator. Each circuit gets at most four attempts per turn.

**Per-circuit time limit.** From asking for the head until the upload lands, each circuit has 6 minutes (the wait for the verdict is not counted). Past it, the download or the worker is stopped and the turn ends, so the line moves on. Accepted contributions count; the contributor can join again for the rest.

Whatever fails, the page ends the turn so it never lapses as a no-show.

## The CLI option

Inside step 3, "Prefer the command line? Contribute from your own machine" opens the CLI path ([`steps/cli-option.tsx`](../packages/client/src/pages/home/steps/cli-option.tsx)):

1. Join the line on the page.
2. Press "Create a CLI token". The token acts as the account for a few hours (at most 6, and never past the browser session). Creating a new token or signing out ends it at once.
3. Run the command the page gives, before the turn comes. It never carries the token: `read -rs` takes it at a silent prompt, so it stays out of shell history.

   ```bash
   read -rs ORBINUM_CEREMONY_TOKEN && export ORBINUM_CEREMONY_TOKEN && orbinum-ceremony contribute --coordinator <site origin> --announcement-sha256 <sha256-published-by-orbinum>
   ```

4. Come back to the page to sign the contribution (step 5).

The command leaves `--announcement-sha256` to fill in from Orbinum's own list, [`announcements.json`](https://github.com/orbinum/ceremony/blob/main/announcements.json), linked from the page, or the contributor guide. The page shows the SHA-256 of the announcement it serves only to compare. If the turn is to run in the CLI, untick "Start my turn automatically" so the page leaves it alone (the CLI polls faster and usually claims first anyway). See [cli.md](cli.md#contribute).

## Other pages

### Archive (`/archive`)

Lists every ceremony this network ran, the current one included, from `GET /api/archive` ([`pages/archive`](../packages/client/src/pages/archive/)). Each card shows the ceremony's phase, whether it was invite-only, its facts, its heads, the transcript hash once finalized, and links to `ceremony.json`, `genesis/init.json`, `transcript.json` and `status.json` under `/archive/<ceremony_id>/`. "Verify it yourself" gives a ready-to-copy command:

```bash
pnpm ceremony download --from <origin>/archive/<ceremony_id> --dir <ceremony_id> \
  --announcement-sha256 0x<hash> [--transcript-sha256 0x<hash>]
```

The hashes in it are the ones this site serves; the page asks to compare them with the ones Orbinum publishes. See [verifying-a-ceremony.md](verifying-a-ceremony.md).

### Verify a Receipt (`/verify`)

Takes a receipt file or its text and checks it in the browser against the transcript this site publishes for that ceremony ([`pages/verify`](../packages/client/src/pages/verify/)). Each check is shown as passed, failed or not applicable:

| Check                      | Meaning                                                                                   |
| -------------------------- | ----------------------------------------------------------------------------------------- |
| Same ceremony              | The receipt is for this ceremony and announcement                                         |
| Receipt unchanged          | Each record matches the chain value it carries                                            |
| Transcript intact          | The published transcript's chain is intact from the announcement's root                   |
| Recorded in the transcript | Every record of the receipt is in the transcript, identical                               |
| Whole session              | Nothing of the session is missing from the receipt                                        |
| Wallet link                | Each contribution's wallet link is signed by that wallet                                  |
| Wallet signature           | The attestation, if any, is signed by the wallet over exactly the session's contributions |

This proves the receipt is part of this site's record. That the record is the ceremony Orbinum announced is what a full verification establishes; the page points there.

### For Agents (`/llms.txt`)

A plain-text runbook ([`public/llms.txt`](../packages/client/public/llms.txt)) for an AI agent asked to contribute: the human signs in, links a wallet, joins the line, unticks the automatic start and creates a CLI token (stored by the human, never seen by the agent); the agent installs the latest release, reads the announcement hash from that release's `announcements.json`, runs `pnpm ceremony contribute`, and the human signs at the end.

## Security headers

[`public/_headers`](../packages/client/public/_headers) is served with the built page: a Content-Security-Policy that keeps scripts, styles and requests on the site's origin (except Turnstile and wallet logos), framing denied, `Cross-Origin-Opener-Policy: same-origin` and HSTS.

## Development

Requirements: Node 22 or later and pnpm 10, from the repository root after `pnpm install --frozen-lockfile`. See [development.md](development.md) for the test inputs.

1. Start a local ceremony (the end-to-end stack: coordinator under `wrangler dev`, verifier, published setup). It needs `ORBINUM_PTAU` and `ORBINUM_REHEARSAL_DIR`, stays open for `ORBINUM_DEV_HOURS` (default 8) and prints the coordinator's URL:

   ```bash
   set -a; . ./.test-inputs.env; set +a
   pnpm --filter @orbinum-ceremony/e2e stack
   ```

2. Start the dev server against it:

   ```bash
   ORBINUM_DEV_COORDINATOR=<coordinator url> ORBINUM_DEV_GITHUB_ID=4242 \
     pnpm --filter @orbinum-ceremony/client dev
   ```

| Variable                   | Meaning                                                                                                        |
| -------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `ORBINUM_DEV_COORDINATOR`  | Where the dev server proxies `/api`, `/auth`, `/artifacts` and `/archive/*` (default `http://localhost:8787`). |
| `ORBINUM_DEV_GITHUB_ID`    | Without a GitHub OAuth app: signs every proxied request in as this numeric GitHub id.                          |
| `ORBINUM_DEV_GITHUB_LOGIN` | The login that goes with it.                                                                                   |

These can also go in `packages/client/.env.local`. The dev identity is added only for clients on this machine (a loopback address), and the coordinator honours it only in a local run (`ENVIRONMENT=local`) on a loopback host. The dev server sends no CORS headers and rewrites `Origin` only for its own pages.

### Tests and build

```bash
pnpm --filter @orbinum-ceremony/client test        # unit tests (Node, a fake coordinator)
pnpm --filter @orbinum-ceremony/client typecheck
pnpm --filter @orbinum-ceremony/client build       # writes packages/client/dist
```

The build must run in a git checkout: it records the repository's version and the commit in what uploads claim and attestations sign, and writes `version.json` with that commit. The coordinator serves `packages/client/dist` as static assets (single-page fallback), with `/api/*`, `/auth/*`, `/artifacts/*`, `/archive/*` and `/internal/*` going to the Worker first. Deploying is covered in [releases.md](releases.md).
