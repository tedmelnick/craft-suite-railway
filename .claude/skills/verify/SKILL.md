---
name: verify
description: Check that the Craft Suite really works after a change. Runs the tests, looks for leaked secrets and mismatched versions, builds the real site, runs the real relay on this computer, then opens real apps in a hidden browser and has a stand-in for Claude use them. Never touches Cloudflare, Railway or anyone's relay. Use after changing any file in portal/, bridge/, server/, cloudflare/, nginx/, tools/ or the Dockerfile, before saying a change is done, and before /security-review.
allowed-tools: Read, Glob, Grep, Bash(node tools/verify.mjs), Bash(node tools/verify.mjs --quick), Bash(node tools/verify.mjs --all), PowerShell(node tools/verify.mjs), PowerShell(node tools/verify.mjs --quick), PowerShell(node tools/verify.mjs --all)
---

# /verify: prove the change works

The tests in `server/` use made-up tabs and small fake pages. They never build the site or open an app, so they can pass
while the site is broken. This check does both, on this computer, with made-up tokens. The relay and the browser can't
reach the internet. It takes about a minute and opens no windows.

1. **Run it** from the top folder. Give the command up to 10 minutes.
   - `node tools/verify.mjs`: the normal check, with PhotoCraft, GridCraft and FigCraft. The first run downloads them
     (about 40 MB, from this repo's own GitHub releases) into `.verify/cache`.
   - `node tools/verify.mjs --all`: every app. Use it when an app is updated or added, or when `bridge/`, the page
     policies or the build scripts change. The first run downloads about 480 MB, so say so before you start it.
   - `node tools/verify.mjs --quick`: no site, relay or browser. Only for changes to `.md` files or tests.
   - It needs Node 22, Python, Chrome or Edge, and the relay's packages (`npm ci --ignore-scripts` in `server/`).
2. **Look at the pictures in `.verify/`.** Always read `computer-main.png`, `phone-main.png` and `app-gridcraft.png`, plus
   `computer-guide.png` and `phone-guide.png` if the guide changed, and `app-<name>.png` for each app the change touches.
   A PASS means the page loaded, had no errors and didn't scroll sideways. It doesn't mean it looks right. Check for cut-off
   or overlapping text, missing icons, and the ⦿ panel covering something important. If a check waited too long,
   `stuck.png` shows where.
3. **Exercise the change itself.** The checks are general. Say how this particular change was tested. If nothing covers
   it, add a test: relay, page script, headers and build in `server/test/`; the checker itself in `tools/test-verify.mjs`.
4. **Fix and run again.** Fix a failure at its cause. Never weaken a check, change a pinned SHA-256 to match a surprise, or
   edit `tools/verify*` to get a pass. A new web address or package needs the user's yes first. After three failed tries,
   stop and explain what is wrong.
5. **Read `docs/THREAT_MODEL.md`** if the change touches `server/src/`, `bridge/`, `cloudflare/`, `nginx/`, `.github/` or
   the `Dockerfile`, and say whether each promise there still holds.

## What this can't check
Say which of these apply, and ask the user to check them after the push:
- the live site and relay, their settings and tokens, and that the publish and the relay's restart finished
- Cloudflare's own part: a stand-in here serves the files and passes on the WebSocket
- the Railway redirect (`nginx/`): only the header tests read that file
- the real Claude, and connecting it to a relay
- a real graphics card. The apps draw with the processor here, so speed, WebGPU and "graphics device lost" problems don't show.
- Firefox, Safari, a real phone, and files opened or saved by hand
- whether an app does its own work well. That is its makers' job. Only GridCraft, FigCraft and PhotoCraft are given a job.

Never check these yourself: don't open the live site, use a Craft connector, or run `railway` or `wrangler`.

## Report
Plain English, short: the result of each check, what you saw in the pictures, how the change itself was tested, and what
the user still needs to look at. Never commit or push.
