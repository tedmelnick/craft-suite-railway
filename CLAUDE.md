# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is
One website that serves the browser (WebAssembly) builds of 17 open-source creative apps, plus a small relay that lets Claude work in 16 of them. It is a fork of Derek Cheung's Craft Suite, an independent community project, and **this repository is public**. `README.md` is the source of truth for the apps, builds, hosting and relay setup: read the matching section before changing any of them.

## Commands
The relay's tests cover the whole repo (relay, page script, headers, Cloudflare Worker, build pins). They need Node 22 and Python, use no real account, and take about a minute. Run them from `server/`:
```
npm ci --ignore-scripts          # once, or after package-lock.json changes
npm test                         # compile, then every test file
npm run build                    # compile only (needed before running one test by hand)
node test/bridge.mjs             # one test file
```
From the top folder:
```
node tools/verify.mjs [--quick | --all]                  # /verify: the real site and relay on this computer; pictures in .verify/
node tools/test-hook.mjs                                 # the protected-file hook
node tools/test-verify.mjs                               # the checks inside /verify
python tools/release.py patch --dry-run --no-github      # rehearse a release, changes nothing
python tools/build_share_assets.py                       # rebuild portal/card.png and the guide PDF (needs playwright)
```
`server/test/mcp-live.mjs` is not part of `npm test`: it needs a connected app tab.

## How it fits together
- **`portal/`**: the main page (`index.html`, `portal.js` with the `APPS` and `CATEGORIES` lists) and the visitor guide.
- **`bridge/`**: scripts added to every app page when the site is built. `loader.js` is the ⦿ panel and the connection to the relay. `adapters.js` has one adapter per app, and talks only to that app's documented in-page API.
- **`server/`**: the relay (TypeScript). Claude connects to `/mcp` with `MCP_TOKEN`; app tabs connect with `BRIDGE_TOKEN` from a site in `ALLOWED_ORIGINS`. `index.ts` is the server and its settings, `tools.ts` the MCP tools, `registry.ts` the connected tabs, `denylist.ts` the refused commands, `urlpolicy.ts` where files may go, `limits.ts` the login and connection limits.
- **`Dockerfile`**: pins every app's version, address and SHA-256. Railway builds from it, and `cloudflare/build_site.py` reads the same lines.
- **`cloudflare/`**: the shared copy of the site. Small files are static assets; `worker.js` serves the big `.wasm` files from R2 and forwards `/relay/`.
- **`nginx/`**: the Railway site, which now only redirects to the Cloudflare one and still serves `/relay/` and `/healthz`.
- **`.github/`**: builds or mirrors the app zips (`craft-web-builds.json`, `craft-web-patches/`) and publishes to Cloudflare.

## What a push to `main` does
Pushing deploys, with no other step in between:

| Changed | What goes live |
|---|---|
| `portal/`, `bridge/`, `Dockerfile` | the Cloudflare site, and the Railway site rebuilds |
| `cloudflare/`, `.github/workflows/cloudflare.yml` | the Cloudflare site |
| `nginx/` | the Railway site |
| anything under `server/`, tests included | the relay restarts, and connected tabs have to reconnect |
| `.github/craft-web-builds.json`, `build-craft-web.yml` | new app builds, published as GitHub releases |
| anything else | nothing |

Put a test that isn't about the relay or the site in `tools/`, not `server/test/`, so it doesn't restart the relay.

## Keep in step
- **Relay change**: raise `RELAY_VERSION` (`server/src/index.ts`) and `RELAY_LATEST` (`bridge/loader.js`) together, so visitors with an older relay see the update notice. Raise `RELAY_REQUIRED` only if older relays would stop working.
- **Refused commands**: `server/src/denylist.ts` and its copy in `bridge/adapters.js` (`test/denylist.mjs` compares them).
- **Security headers and page policy**: `nginx/templates/default.conf.template`, `cloudflare/worker.js` and `cloudflare/split_assets.py` (`test/headers.mjs`).
- **App update**: the app's `*_VERSION`, `*_URL` and `*_SHA256` in the `Dockerfile`, its entry in `.github/craft-web-builds.json`, and the `versions` list in its adapter. One app per commit, so one app can be undone alone. The new build has to exist as a release in this repo before the `Dockerfile` points at it.
- **App added or removed**: also `portal/portal.js`, the app counts in `README.md`, `portal/index.html`, `portal/guide/index.html` and `server/test/build.mjs`, and `tools/card.html`. Then rebuild the image and PDF.
- **Railway settings**: `.railway/railway.ts` only describes the live setup. Nothing applies it.

## Read first
- `docs/PRODUCT.md`: who the site is for and what it deliberately doesn't do. Read it before adding or changing a feature.
- `docs/THREAT_MODEL.md`: what must stay safe, and which risks are accepted. Read it before touching `server/src/`, `bridge/`, `cloudflare/`, `nginx/`, `.github/` or the `Dockerfile`, and use it in `/security-review`.

## Rules
- **Done means `/verify` passed**: a change isn't done until `node tools/verify.mjs` passes and you have looked at the pictures it saves. The tests never build the site or open an app; `/verify` does. For an app update, a new app or a change to `bridge/`, use `--all`.
- **Never commit, push or release.** The user does that. `/release` checks everything and prints the line to run.
- **Never touch the live services**: no `railway` command, no `wrangler deploy` or upload without `--local`, no running workflows, and no connecting to a real relay. Test against a local relay with made-up tokens, as the tests do.
- **Public repo**: no tokens, account or project IDs, private addresses, names of people who aren't already credited here, or notes about private conversations. That covers code, comments, tests, `CHANGELOG.md` and commit messages.
- **Secrets**: never open or write `.env*`, `.dev.vars*`, `*.pem`, `*.key` or `.relay-tokens`. A hook blocks Claude's file tools from them; don't go around it with a shell command. Test tokens are obviously fake (`test-mcp-token-…`).
- **Don't hand-edit what a tool writes**: `package-lock.json`, `server/dist/`, `cloudflare/public/`, `portal/card.png`, the guide PDF, `portal/site-version.json`, and `version` / `released` in the top `package.json`.
- **Never weaken a check to get a pass**: not a test, a pinned SHA-256, an action or image digest, a page policy or the denylist.
- **No new outside address, package or inline script** without the user's yes. Addresses and packages are listed in `tools/verify.mjs` (`KNOWN_HOSTS`, `KNOWN_PACKAGES`).
- **Credits and trademarks stay**: the credit to Derek Cheung, both licence files, "independent, not endorsed by the ArtCraft team" on every page, and no ArtCraft name or logo in the four modified builds except the About credit. SolidCraft's logo isn't used without written permission from Tangency Labs.
- **Leave other people's repositories alone**: the ArtCraft team's (storytold), Derek Cheung's and Tangency Labs'. Reading them is fine. On a fork, GitHub's "new pull request" link points at Derek's repository by default; don't use it.
- **A save point comes before a change** to the site or relay: a `savepoint-YYYY-MM-DD-before-<what>` branch at the current `main`, pushed by the user. If there isn't one yet, say so before editing.
- **Every release** has a `## [X.Y.Z] - YYYY-MM-DD` entry at the top of `CHANGELOG.md`, in plain English, saying whether the relay changed and its version.
- **Code changes** get `/security-review` after the local commit and before the push.
- `bridge/` is plain ES5-style script with no modules or build step; keep it that way. Comments say *why*, in plain English.
