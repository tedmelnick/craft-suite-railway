# Threat model

What this site and its relay protect, from whom, and which risks are accepted. It is written for people changing the code, and for Claude when it reviews a change. How each part works is in the [README](../README.md).

## What is worth protecting
1. **Visitors' files and computers.** People open their own photos, documents and spreadsheets here. Everything runs from one web address, so a bad script on any page could read the saved work of every app.
2. **Control of a connected tab.** Whoever holds a relay's `MCP_TOKEN` can act in every app tab connected to it: read what is open, change it, and take files out.
3. **The two tokens.** `MCP_TOKEN` lets Claude in. `BRIDGE_TOKEN` lets a page in. They are different on purpose.
4. **The accounts behind it.** GitHub, Cloudflare and Railway. Anyone who can push to `main` changes the site for every visitor.
5. **Other people's names and work.** The apps, their brands, and the credit to those who made them.

## Promises that must stay true
A change that breaks one of these needs the maintainer's clear yes first.

| Promise | Where it is kept | Checked by |
|---|---|---|
| Visitors' files are never sent to the site or stored on the relay | There is nowhere to send them: the site only hands out files, and the relay keeps nothing | Review; `/verify` watches every connection |
| Nothing connects to a relay until the person presses Connect with a token | `bridge/loader.js` | `npm test`, `/verify` |
| Claude's side needs `MCP_TOKEN`, checked before the request is read | `requireMcpAuth` in `server/src/index.ts` | `npm test`, `/verify` |
| A page needs `BRIDGE_TOKEN` and must come from a site in `ALLOWED_ORIGINS`. The relay won't start without that list. | `server/src/index.ts` | `npm test`, `/verify` |
| A token never goes in a web address, unless the person clicks "Connect the old way" for their own old relay | `bridge/loader.js`; the relay refuses such addresses | `npm test`, `/verify` |
| Wrong logins are slowed down, but can't lock out the right token | `server/src/limits.ts` | `npm test` |
| A malformed or oversized connection can't stop the relay | `server/src/index.ts` | `npm test` |
| Commands that quit, close, revert or lose work for good are refused, also inside batches, menus and scripts, and so is a file that would replace the open project (EffectCraft, FilmCraft), by the relay and again by the page | `server/src/denylist.ts` and its copy in `bridge/adapters.js` | `npm test`, `/verify` |
| Read-only mode stops edits, uploads and imports. Disconnect ends access at once and forgets the token. | `bridge/loader.js` | `/verify` |
| Claude can't reach someone's home network, and can upload only to the shared shelf or a site the relay's owner listed | `server/src/urlpolicy.ts`, and `urlProblem` in `bridge/loader.js` | `npm test`, `/verify` |
| The relay's log holds no tokens, file names, contents or full addresses | `log()` calls in `server/src/` | `npm test`, `/verify` |
| Every page runs only the scripts it is meant to, and can't be shown inside another site | `cloudflare/split_assets.py`, `cloudflare/worker.js`, `nginx/` | `npm test`, `/verify` |
| `/relay/` reaches only our own relay, never another site | `relay()` in `cloudflare/worker.js` | `npm test`, `/verify` |
| Every app is the exact file that was checked in: a changed download stops the build | `*_SHA256` in the `Dockerfile` | `npm test`, and the build itself |
| No job that runs outside code can write to this repository, and every Action, image and build tool is pinned | `.github/workflows/`, both Dockerfiles | `npm test` |
| No secret or personal detail reaches this public repository | `.gitignore`, the Claude Code hook | `/verify` |

## Who we defend against
- **Our own mistakes.** Rules kept in two or three places that drift apart, a relay change without a new version number, a header lost on one kind of file. This is the most likely problem, so it has the most checks.
- **Another website** open in the same browser, trying to connect to a relay or to put our pages inside its own.
- **A stranger who finds a relay's address.** They can knock. Without a token they must learn nothing, change nothing and not be able to stop it.
- **Text that tries to steer Claude.** A document, web page or file name can contain instructions. The refused commands, the upload list, read-only mode and undo limit what a misled Claude could do.
- **A changed download**: an app release, a package, an Action or a base image replaced after it was checked.
- **An old or misbehaving relay.** The page checks commands and addresses itself and doesn't rely on the relay.

## Accepted risks
These are known. Don't report them as new findings or add complicated code to fix them without asking.
- **The GitHub, Cloudflare or Railway account being taken over.** Two-step sign-in on all three is the defense.
- **The apps are other people's code.** We check that a file is the one we chose, not that every line in it is safe. All apps share one web address, so they could read each other's saved work. That is also what makes the shelf work.
- **Whoever has `MCP_TOKEN` controls the connected tabs.** One token covers all of them. If it leaks, change it.
- **Raw clicks and key presses can't be judged.** Claude could press a menu item that a named command would be refused for. Read-only mode blocks that. Undoable deletes are allowed on purpose.
- **Claude sees what it asks for.** Pictures and text from a connected app go through the relay to Claude. That is the feature, and the panel says so.
- **App pages may connect to any secure address.** Visitors need that to reach their own relay and to open files from links. Inline styles are allowed too. Scripts are not.
- **The daily free allowance could be used up.** The big app files and `/relay/` would then stop until midnight UTC. Nothing is billed.
- **Visitors' relays are as current as they keep them.** The panel tells them when theirs is behind. It can't update it.
- **The Railway site's page policy is report-only.** Those pages only redirect.
- **The Claude Code hook covers Claude's file tools only,** and matches file names. It lets an edit through if it can't read the request. It prevents accidents.

## When a change needs extra care
Look at every promise above again if a change does any of these:
- adds a tool to the relay, or a new way for Claude to read or send files
- changes how a tab or Claude signs in, or what is written to the log
- loosens a page policy, adds an outside address, or adds an inline script
- adds an app or a package, or changes a pinned version, SHA-256 or Action
- adds an adapter command that carries other commands or script text. The refused-command check has to look inside it, in both copies.
- lets a workflow write, or gives it a secret
