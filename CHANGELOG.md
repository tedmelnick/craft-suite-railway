# Changelog

All notable changes to the Craft Suite are recorded here, newest first.

`Release.bat` won't release a version unless this file has a `## [X.Y.Z]` entry for it, and it
uses that entry as the notes of the GitHub release. Write the entry, then run
`Release.bat patch`, `minor` or `major`.

## [0.15.1] - 2026-12-31

Claude's commands can no longer replace the project you have open in FilmCraft, TextureCraft or MaterialCraft,
or crash SoundCraft with a score export. The relay changes from version 8 to version 10 (9 was never released). If you run your own
relay, update it: the ⦿ panel tells you when it is behind.

### Changed

- FilmCraft: the relay and the page refuse everything that swaps your open project for another one or empties
  it, because undo can't bring it back: a new project, opening a project or the demo project, starting one from
  a template, an import that replaces what is there, and sending in an `.fcproj` file. FilmCraft has no way to
  add a project to the open one, so open or start projects yourself; Claude can then edit them.
- TextureCraft: Claude can't open the sample project over yours.
- MaterialCraft: Claude can't start the atomic sample, which replaces the package you are in. It can still add a
  new package beside it.
- SoundCraft: Claude can export or print a score only with a file path. Without one, the browser version crashes
  and unsaved work is lost.

## [0.15.0] - 2026-12-30

VectorCraft moves from 0.24.1 to 0.27.0. The relay restarts, but it is unchanged (version 8).

### Changed

- VectorCraft 0.27.0, the official release. New since 0.24.1: many more Repeater layouts, a bigger Create
  Font, an SVG Source panel, smoother typing and dragging, and fixes for opening and exporting files.
- Saved `.vectorcraft` files now include a preview picture by default, so they are a little bigger.
- Its download is more than twice as big (about 86 MB compressed, up from 37 MB), so the first visit takes longer.

### Fixed

- VectorCraft's plug-in files keep the same names in every version, so the site now has browsers check them
  each time. Otherwise a browser could keep an old one for a year, and plug-ins would stop working.

## [0.14.1] - 2026-12-30

Claude can no longer replace the project you have open in EffectCraft. The relay changes to
version 8. If you run your own relay, update it: the ⦿ panel tells you when it is behind.

### Changed

- EffectCraft: the relay and the page refuse everything that swaps your open project for another one,
  because undo can't bring it back: opening a project, a recent project or the demo project, starting
  one from a template, sending in an `.ecproj` file, and scripts that open or start a project. Claude can still add a project to the
  open one, and you can undo that.
- VectorCraft: Claude can't delete the sets in the Actions panel, because undo can't bring them back. The
  same goes for clearing, replacing or resetting them, commands that come with a later VectorCraft.
  Adding a fresh copy of the default set is still allowed.
- WordCraft: Claude can't delete your default template (a command that comes with WordCraft 0.22).

### Fixed

- `get_file` counted one or two bytes too many for most files, so it showed the wrong size and refused a
  file that was exactly at the limit.

## [0.14.0] - 2026-12-30

EffectCraft moves from 0.22.0 to 0.27.0. The relay is unchanged (version 7).

### Changed

- EffectCraft 0.27.0, the official release. New since 0.22.0: better recovery when the graphics card
  has a problem, more reliable exports, fixes for MPEG video, faster previews, easier 3D work in the
  viewer, and closer matches when opening After Effects projects.
- Its download is bigger (about 33 MB compressed, up from 22 MB), so the first visit takes a little longer.

### Known problems

- In a composition larger than about 8.4 megapixels (4096 × 2160, for example) with an adjustment
  layer, EffectCraft may stop using the graphics card until you reload, and draw more slowly.

## [0.13.0] - 2026-12-29

SolidCraft moves from 0.70.0 to 0.77.0. The relay is unchanged (version 7).

### Changed

- SolidCraft 0.77.0, the official release by Tangency Labs. New since 0.70.0: more modelling, surface
  and drawing tools, and fixes for tools that could give a wrong part without a message.
- SolidCraft's new "Try again" button, for when its files don't finish loading, works under the site's
  page policy. `/verify --all` checks it.

### Known problems

- Some tools can still give a wrong part without a warning, above all Shell, Fillet, Chamfer and
  Offset Face. Check the volume or a section view before you make a part. The list, with
  workarounds, is on SolidCraft's 0.77.0 release page.
- A saved sketch with a line or arc tangent to a spline, conic or ellipse can move when you open the
  design. SolidCraft says so. Keep a copy of designs that matter before you open them.

## [0.12.4] - 2026-12-25

A few small fixes. The relay is unchanged (version 7).

### Changed

- Main page: the site can show its own version and release time.

### Fixed

- SolidCraft: the ⦿ button no longer covers a button in the usage statistics notice on a first visit.
- Main page on a phone: the two guide buttons no longer touch.
- `docs/THREAT_MODEL.md` now says that the protected-file guard lets an edit through if it can't read
  the request.

## [0.12.3] - 2026-12-24

Behind the scenes only: nothing on the site or in the apps changes. The relay is unchanged (version 7).

### Added

- A full check to run before each release. It builds the real site, runs the relay on the
  maintainer's own computer, opens real apps in a hidden browser and has a stand-in for Claude use
  them. It never touches the live site or anyone's relay.
- `docs/PRODUCT.md` (what the site is for) and `docs/THREAT_MODEL.md` (what it protects, and which
  risks are accepted).
- `CLAUDE.md` and project settings for working on this repository with Claude Code, including a guard
  that keeps Claude's file tools away from secrets and generated files.

### Security

- `.gitignore` now covers `.dev.vars`, Cloudflare's local secrets file.

## [0.12.2] - 2026-12-23

A colour change. The relay is unchanged (version 7).

### Changed

- Main page: SolidCraft's letter badge is now the same green as "Craft" in its name, with a dark S.

## [0.12.1] - 2026-12-23

Two small fixes and a colour change. The relay is unchanged (version 7).

### Fixed

- SolidCraft: the ⦿ button no longer covers the usage statistics notice. It sits higher until you
  press OK, then returns to the corner (this can take up to a minute).
- The relay test waits until the relay answers instead of pausing 1.5 seconds, so a slow start no
  longer stops a release.

### Changed

- Main page: the letter S on SolidCraft's card is now blue, like SolidCraft's own logo.

## [0.12.0] - 2026-12-23

A 17th app, and a new "Coming soon" card. The relay is now version 7.

### Added

- SolidCraft 0.70.0 under 3D & CAD: parametric 3D CAD, a community app by Tangency Labs, as its
  official release. Claude can drive it: run its commands, look at the window, open files, and
  export STEP, STL, 3MF, OBJ, GLB or the editable design.
- A "Coming soon" card for LoopCraft under Video & Audio. It has no stable release yet.
- The guide says when SolidCraft can go online: anonymous usage statistics, only after you press OK,
  and its EasyPrint upload.

### Changed

- The relay and the page refuse the SolidCraft commands that would replace the open design, delete
  saved files, upload the model to EasyPrint or set up its built-in assistant. If you run your own
  relay, update it when convenient; the page already blocks them.

## [0.11.2] - 2026-12-23

### Added

- A "Coming soon" card for StencilCraft under Graphics & Design. It has no official browser build
  yet, so the card links to its repository.

## [0.11.1] - 2026-12-23

### Fixed

- A second tab of LightCraft, which the app itself blocks as "already open", can no longer connect
  the agent and take over from the tab that is running it. It now says why instead.

## [0.11.0] - 2026-12-23

### Added

- A "Deploy your relay on Railway" button in the guide's setup section, and a small link on the main page. Both use a relay-only Railway template that creates the two tokens for you. The manual steps are still there.
- A note by each link saying it is a referral link, with a plain link as an alternative.

## [0.10.0] - 2026-12-22

Two app updates and a relay fix. The relay is now version 6.

### Changed
- LightCraft 0.22.0 to 0.23.0 and FilmCraft 0.20.1 to 0.21.1, both the ArtCraft team's official
  releases.

### Fixed
- A reloaded or reconnected app tab replaces its own old relay session at once, instead of holding
  a second slot for up to 30 seconds. If you run your own relay, update it to get this.
  Adapted from Derek Cheung's fork.

## [0.9.0] - 2026-12-22

Claude can now get exchange-format files out of three apps. The relay is unchanged (version 5).

### Added
- VectorCraft: `get_file` or `send_file` with a `.png` or `.svg` name exports the open document.
- FigCraft: a `.png` name exports the current page.
- DeckCraft: a `.pptx` name exports the open presentation.

A file that `list_files` already shows is returned as before. Adapted from Derek Cheung's fork,
without its Craft Cloud feature.

## [0.8.1] - 2026-12-22

Security hardening, part 7: how the apps and the relay are built. Nothing changes in the apps, and
the relay is still version 5.

### Changed
- Building an app from the ArtCraft team's source can no longer touch this repository. The build job
  is read-only and has no GitHub token or shared build cache; a separate job that runs nothing from
  outside makes the release.
- App builds use an exact Rust version (1.100.1) and an exact trunk version (0.22.2) whose download
  is checked against its SHA-256, instead of whatever is newest that day.
- The relay's Node image is pinned to an exact version and digest (22.24.0, the one already running).
  Dependabot keeps it current within Node 22.
- GitHub's checkout action is version 7.0.1 (was 4.4.0).
- The relay's example settings no longer list the Railway site, which only redirects. Relay owners
  can take it out of `ALLOWED_ORIGINS`.

### Added
- "Build Craft web apps" has a test run: give it an app name and it builds that app without
  publishing anything.

### Fixed
- If an app ever ships a page besides `index.html`, its enforced Content-Security-Policy now also
  covers the page's address without `.html`. No app has one today.

## [0.8.0] - 2026-12-22

Security hardening, part 6: the site itself. The relay is unchanged (still version 5).

### Changed
- Every app page now enforces its Content-Security-Policy (until now it only logged). A page runs the
  site's own scripts and the exact inline scripts it was built with; anything else is blocked. The
  list is worked out from each app when the site is published, so updating an app needs no edit, and
  the publish stops if an app has something the policy would break. Relays on `localhost` still work.
- App pages have one address each: odd spellings of it lead to the real page instead of a copy
  without the policy.
- Old versions of the Cloudflare site no longer have public preview addresses.
- The Railway site runs nginx 1.31.11 (was 1.27, which no longer gets fixes) and builds on Alpine 3.25.

### Fixed
- On Cloudflare, an address like `/relay//other.site/` made the site fetch `other.site` and show its
  answer as if it were part of the Craft Suite. `/relay/` now only ever reaches the relay.
- After a wrong bridge token the page tried again about once a second, forever. It now stops, forgets
  the token and asks for the right one, with a dot on the ⦿ button.
- When the relay turns a tab away for another reason, the page waits longer between tries.
- `/healthz`, `/relay/`, redirects and "method not allowed" answers on Cloudflare were missing the
  security headers.

## [0.7.0] - 2026-12-22

Security hardening, part 5: the relay (now version 5) and the bridge.

### Changed
- The bridge token never goes into a web address by itself. The relay refuses any connection with
  `?token=`, and the page no longer falls back to it after a failed connection. For someone's relay
  from before Dec 15, 2026, the agent panel offers a **Connect the old way** button with a warning.
  Tabs left open from before Dec 15 need a reload.
- Failed logins can no longer lock anyone out: a correct token always works. Failures are counted by
  an address the caller can't forge (Railway's `X-Real-IP`; set `TRUST_X_REAL_IP=1` behind another
  proxy that sets it). When too many connections are waiting to log in, an old one is dropped instead
  of the new one being refused.
- The denylist looks inside batches, menus, macros, scripts and CADCraft's command line, and covers
  every command found in the apps that quits, closes, reverts or loses work for good. Deletes that
  can be undone stay allowed.
- `send_file` only uploads to sites listed in the new `SEND_ALLOW_HOSTS` variable (none by default)
  and no longer follows redirects. The shared shelf works as before.
- `send_file` and `put_file` refuse addresses written with a trailing dot (`https://nas.local./`) and
  public names that point to a private address.
- MCP SDK 1.32.3 and ws 8.23.3.

### Fixed
- A malformed connection could stop the relay, without any token.

## [0.6.0] - 2026-12-19

Link preview and a PDF of the guide.

### Added
- A link-preview image (`portal/card.png`, 1200x630) and Open Graph / Twitter tags on the main page
  and the guide, so a shared link shows a card listing all 16 apps instead of a bare URL.
- `guide/Craft-Suite-Guide.pdf`: the visitor guide as a four-page PDF, linked from the guide
  ("Download as PDF") and from the main page. The guide also has a print layout, so printing it
  from a browser gives the same light, ink-friendly pages.
- `tools/build_share_assets.py` rebuilds the card and the PDF; run it after changing the app list
  or the guide text.

## [0.5.1] - 2026-12-15

The Railway copy of the site now redirects to Cloudflare.

### Changed
- Every page and file on the Railway site (`craft-suite-production-d671.up.railway.app`) answers
  with a permanent redirect (301) to the same path, query string included, on the Cloudflare site
  (`craft-suite.tedme.workers.dev`), which is the shared copy. Old links and bookmarks keep working.
- `/relay/` and `/healthz` are still served on the Railway site, so tabs opened before this change
  keep their relay connection. The Craft Relay service itself is unchanged.

## [0.2.0] - 2026-12-15

Security hardening, part 1: the Craft Relay.

### Changed
- The relay checks the MCP token **before** reading a request body, and refuses compressed
  bodies, so a caller without the token can't make it buffer or unpack a large request.
- Dependencies upgraded: MCP SDK 1.32.2, ws 8.23.2, zod 4.6.7, body-parser 1.20.9 (npm audit: 0
  known vulnerabilities, was 9).
- Failed logins and failed bridge connections are limited per client (20 a minute by default,
  `AUTH_FAIL_LIMIT`); a client over the limit gets 429 until the minute is up.
- The relay log no longer records file names, file paths or upload/download URLs.
- Errors never show stack traces or internal details, whatever `NODE_ENV` is.
- `send_file` and `put_file` only use `https` addresses on public hosts (plus the shared shelf).
  Plain `http`, `localhost`, home-network and other private addresses are refused by the relay
  and again in the page. A deliberate local receiver can be allowed with `URL_ALLOW_HOSTS`.

## [0.3.0] - 2026-12-15

Security hardening, part 2: the bridge connection. **Relay owners: set `ALLOWED_ORIGINS`
before updating** (see the README); the relay won't start without it.

### Changed
- `ALLOWED_ORIGINS` is required: only the listed Craft Suite sites can open bridge connections.
- The bridge token is sent in the tab's first message instead of the connection URL, so it no
  longer appears in proxy or edge logs. Relays older than this (version 4) still work: the page
  falls back to the old way and shows the relay-update notice. Tabs left open from before the
  update also keep working until reloaded.

## [0.4.0] - 2026-12-15

Security hardening, part 3: site headers.

### Added
- Every page and file now sends `X-Frame-Options: SAMEORIGIN` (no framing by other sites),
  `Referrer-Policy`, `Strict-Transport-Security`, and `server_tokens off` on nginx, on both
  Railway and Cloudflare.
- A Content-Security-Policy in **report-only** mode: browsers list in the console anything it
  would block, but nothing is blocked. Enforcing it is a separate later step.

### Changed
- The main page's script moved from inline to `portal.js`, and the icon fallback uses a
  listener instead of an inline `onerror`, so the page can run under an enforced CSP later.

## [0.5.0] - 2026-12-15

### Changed
- The main page and the guide now **enforce** a Content-Security-Policy (they have no inline
  scripts and load only their own files). The apps keep the report-only one.
- Base images in the site's `Dockerfile` are pinned to digests (`alpine:3.20`, `nginx:1.27-alpine`).

### Added
- Dependabot (`.github/dependabot.yml`): weekly grouped pull requests for the relay's npm packages,
  the root package, the GitHub Actions pins and the base images. Merging one deploys, like any push;
  run `git pull` before the next `Release.bat`.

## [0.4.1] - 2026-12-15

Security hardening, part 4: the build.

### Changed
- Every app zip has a pinned SHA-256 in the `Dockerfile`; the Railway and Cloudflare builds stop
  if a download doesn't match. Update the `*_SHA256` line whenever an app version changes.
- GitHub Actions pinned to commit SHAs; `build-craft-web` is read-only except for its build job.
- The relay's Dockerfile installs with `npm ci` and runs as the unprivileged `node` user.
- `.gitignore` covers `.env` files and key files.

## [0.1.0] - 2026-12-10

First tracked release of the suite.

### Included
- **Craft Relay** (`server/`): the MCP relay between Claude Desktop and the browser-hosted apps.
- **Bridge** (`bridge/`): connects each app tab to the relay, with a relay version check that
  tells visitors whose own relay needs updating.
- **16 ArtCraft web apps** on one site, 15 of them with Claude control. Official releases are
  mirrored unmodified; DesignCraft, MaterialCraft, TextureCraft and PhotoCraft are built here
  with the ArtCraft name removed.
- **Hosting** on Railway (`Dockerfile`, nginx) and on Cloudflare's free plan (`cloudflare/`).
- **Independence and trademark notices** on every page.
- **One-command releases:** `Release.bat patch|minor|major` (`tools/release.py`).
