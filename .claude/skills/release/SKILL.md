---
name: release
description: Pre-release check for the Craft Suite. Checks the branch, what changed, the CHANGELOG entry and the things that must stay in step, says what the push will put live, rehearses the release, and prints the Release.bat line for the user to run. Never commits, pushes or releases.
disable-model-invocation: true
argument-hint: "[patch|minor|major]"
allowed-tools: Read, Grep, Glob, Bash(git rev-parse --abbrev-ref HEAD), Bash(git rev-parse --show-toplevel), Bash(git status --porcelain -uall), Bash(git log -1 '--format=%h %s' 'HEAD^{/^Release v}'), Bash(git log --oneline 'HEAD^{/^Release v}..HEAD'), Bash(git diff --name-status 'HEAD^{/^Release v}'), Bash(git diff 'HEAD^{/^Release v}'), Bash(git for-each-ref --sort=-creatordate --count=3 '--format=%(objectname:short) %(refname:short)' 'refs/remotes/origin/savepoint-*'), Bash(node tools/test-hook.mjs), Bash(python tools/release.py patch --dry-run --no-github), Bash(python tools/release.py minor --dry-run --no-github), Bash(python tools/release.py major --dry-run --no-github)
---

# /release: check, then hand over the command

**Never** run `git add`, `git commit`, `git push`, `git tag`, `Release.bat`, or `tools/release.py` without
`--dry-run`, and don't edit files unless the user asks. The user runs the release. Pushing `main` deploys.
Run the git commands exactly as written here: only these are pre-approved, because looser ones can write files.

This repo has its own `tools/release.py`. It always needs `patch`, `minor` or `major`, takes no message
(the commit is always "Release vX.Y.Z"), and has no `release.json`.

1. **Branch.** `git rev-parse --abbrev-ref HEAD` must be `main`. If not, stop.
2. **What changed** since the last release:
   - the last release: `git log -1 '--format=%h %s' 'HEAD^{/^Release v}'`
   - the commits: `git log --oneline 'HEAD^{/^Release v}..HEAD'`
   - the files: `git diff --name-status 'HEAD^{/^Release v}'`
   - not committed yet: `git status --porcelain -uall`

   Then:
   - `release.py` commits only `CHANGELOG.md`, `package.json`, `package-lock.json` and
     `portal/site-version.json` (which it writes itself), and refuses to run with
     any other changed **or untracked** file. So everything else must be committed first. If something isn't,
     list it, say which new files need `git add`, and stop.
   - **Hard stop** on anything that looks like a secret (`.env*` except templates, `.dev.vars*`, `*.pem`,
     `*.key`, `.relay-tokens`). Name it, don't open it.
3. **What goes live.** Use the table "What a push to `main` does" in `CLAUDE.md` and say it plainly. If the
   relay restarts, say that connected tabs will have to reconnect. Every release writes
   `portal/site-version.json`, so it always republishes the site. If nothing else would change (docs,
   `.claude/`, `tools/`), say so, and that these commits can also wait for the next release.
4. **Bump.** Use the word in `$ARGUMENTS` if there is one. Otherwise suggest: `minor` for a new app, card or
   feature, `patch` for fixes, safety work, app updates, wording and docs, `major` only if the user says so.
   The new version counts from `"version"` in the top `package.json`. If that number was changed by hand
   since the last release, stop: release.py raises it itself.
5. **Notes.** `CHANGELOG.md` needs `## [<new version>] - YYYY-MM-DD` as its top entry, not empty, in plain
   English, saying whether the relay changed. If it is missing or wrong, say what to add and stop (offer to
   draft it). It may be left uncommitted: release.py commits it.
6. **Keep in step.** For the files that changed, check the "Keep in step" list in `CLAUDE.md`: relay version
   in both places if `server/src/` changed, the denylist copies, the security headers, an app's version,
   address, SHA-256, build entry and adapter, and the app counts.
7. **Public repo.** Read the changed text (`git diff 'HEAD^{/^Release v}'`, notes and comments included) for anything personal: tokens,
   account or project IDs, private addresses, people who aren't already credited. Report by file and line.
8. **Rehearse.** Run `node tools/test-hook.mjs`, then
   `python tools/release.py <bump> --dry-run --no-github`. The second runs all the tests, so allow a few minutes.
   If it says "STOPPED", report the reason and stop.
9. **/verify.** If anything but `.md` files changed, `/verify` must have passed on these changes. If the user hasn't said
   so in this session and you didn't see it pass, ask, and **don't print the command yet**. `release.py` doesn't run it.
   An app added or updated needs `node tools/verify.mjs --all`.
10. **Security review.** Needed if any changed file is code or config that runs: `.ts`, `.js`, `.mjs`, `.py`,
   `.bat`, `.html`, `.patch`, `.rs.in`, a `Dockerfile`, `package.json` or a lock file, `nginx/`, `cloudflare/`,
   `.github/`, `.railway/`, `.claude/hooks/` or `.claude/settings.json`. If the user hasn't said in this session that
   `/security-review` came back clean on these commits, ask, and **don't print the command yet**. Only
   docs-only changes (`.md`) skip it.
11. **Report.** Each check as passed or failed, what goes live, and whether a `savepoint-…` branch exists for
    this change. `git for-each-ref --sort=-creatordate --count=3 '--format=%(objectname:short) %(refname:short)' 'refs/remotes/origin/savepoint-*'`
    lists the newest ones this computer knows about; if none fits, ask. If anything failed, print no command. Otherwise give the one PowerShell line, using the folder from `git rev-parse --show-toplevel`:

    `cd <folder>; .\Release.bat <patch|minor|major> --no-github`

    Leave out `--no-github` only if the user says this one is a published GitHub release.
12. **Last step: the live site.** End with this, after the line: once the publish has finished, open
    <https://craft-suite.tedme.workers.dev>, click the faint dot at the very end of the footer, and check that it
    shows the new version and the time of this release. Click it again to hide it. Never open the site yourself.
