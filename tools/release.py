"""Maintainer tool: one-command release for the Craft Suite.

    python tools/release.py patch          (or minor / major)
    python tools/release.py minor --dry-run

Run it from Release.bat. In order, it:

  1. checks you are on main, that nothing is changed except CHANGELOG.md, and that you are
     not behind origin/main;
  2. works out the new version from package.json and checks CHANGELOG.md has an entry for it
     (write the entry first: a "## [X.Y.Z] - date" heading and what changed under it);
  3. runs the relay tests (npm ci if needed, then `npm test` in server/);
  4. bumps "version" in package.json (and package-lock.json) and stamps "released" with the
     current time and this PC's UTC offset; writes the same version and time to
     portal/site-version.json (the main page shows it), so every release republishes the site;
  5. commits ("Release vX.Y.Z") and pushes;
  6. if the GitHub command-line tool (gh) is installed and signed in: waits for the Actions
     runs on that commit to finish green, then creates the vX.Y.Z GitHub release with the
     notes taken from the CHANGELOG.md entry plus a table of the app versions pinned in the
     Dockerfile. Without gh it tells you to publish the release on github.com instead.

`--github-only` (no patch/minor/major) just creates the GitHub release for the version already
pushed, e.g. after that step failed.

If any check or the tests fail, nothing is committed and the version files are put back.
--dry-run does steps 1-3 and shows what it would do, changing nothing.
The relay's own protocol number (RELAY_VERSION in server/src/index.ts) is not touched.
"""
import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PKG = ROOT / "package.json"
LOCK = ROOT / "package-lock.json"
CHANGELOG = ROOT / "CHANGELOG.md"
SITE_VERSION = ROOT / "portal" / "site-version.json"
DOCKERFILE = ROOT / "Dockerfile"
SERVER = ROOT / "server"
BRANCH = "main"
ALLOWED_DIRTY = {"CHANGELOG.md"}          # the one file you edit before releasing
OK_CONCLUSIONS = {"success", "skipped", "neutral"}

_VERSION_RE = re.compile(r"^\d+\.\d+\.\d+$")
_HEAD_RE = re.compile(r"^##(?!#)\s+\[?v?(\d+\.\d+\.\d+)\]?")
_ARG_RE = re.compile(r'^ARG[ \t]+([A-Z][A-Z0-9_]*)_VERSION=["\']?([^\s"\']+)["\']?[ \t]*$', re.M)


class Stop(Exception):
    """A check failed: the message is shown and nothing is released."""


# ---- pure helpers (no git, no files) -------------------------------------------------

def bump(version, kind):
    if not _VERSION_RE.match(version or ""):
        raise Stop('package.json "version" is %r; expected something like 0.1.0.' % (version,))
    major, minor, patch = (int(x) for x in version.split("."))
    if kind == "major":
        return "%d.0.0" % (major + 1)
    if kind == "minor":
        return "%d.%d.0" % (major, minor + 1)
    return "%d.%d.%d" % (major, minor, patch + 1)


def changelog_entry(text, version):
    """The body under the `## [version]` heading, or None if there is no such heading."""
    lines = text.splitlines()
    start = None
    for i, line in enumerate(lines):
        m = _HEAD_RE.match(line)
        if m and m.group(1) == version:
            start = i + 1
            break
    if start is None:
        return None
    body = []
    for line in lines[start:]:
        if re.match(r"##(?!#)\s", line):
            break
        body.append(line)
    while body and (not body[-1].strip() or re.match(r"\[[^\]]+\]:\s", body[-1].strip())):
        body.pop()
    return "\n".join(body).strip("\n")


def stray_changes(porcelain):
    """Lines of `git status --porcelain` for anything other than the allowed files."""
    stray = []
    for line in porcelain.splitlines():
        if line.strip() and line[3:].strip().strip('"') not in ALLOWED_DIRTY:
            stray.append(line.rstrip())
    return stray


def with_version(obj, version, released=None):
    """Copy of dict `obj` with "version" (and "released", if given) right after "name"."""
    out = {}
    placed = False
    for key, value in obj.items():
        if key in ("version", "released"):
            continue
        out[key] = value
        if key == "name":
            out["version"] = version
            if released is not None:
                out["released"] = released
            placed = True
    if not placed:
        out = dict([("version", version)] + ([("released", released)] if released is not None else [])
                   + list(out.items()))
    return out


def dump_json(obj, raw):
    text = json.dumps(obj, indent=2, ensure_ascii=False) + "\n"
    if b"\r\n" in raw:
        text = text.replace("\n", "\r\n")
    return text.encode("utf-8")


def pinned_apps(dockerfile_text):
    """[(App name, version)] from the `ARG X_VERSION=...` lines of the Dockerfile."""
    apps = []
    for name, version in _ARG_RE.findall(dockerfile_text):
        words = []
        for w in name.lower().split("_"):
            if w.endswith("craft") and w != "craft":
                words.append(w[:-5].capitalize() + "Craft")
            else:
                words.append(w.capitalize())
        apps.append((" ".join(words), version))
    return apps


def release_notes(body, apps):
    parts = [body.strip()]
    if apps:
        rows = ["| App | Version |", "| --- | --- |"] + ["| %s | %s |" % a for a in apps]
        parts.append("## App versions in this release\n\n" + "\n".join(rows))
    return "\n\n".join(parts) + "\n"


# ---- running things ------------------------------------------------------------------

def run(cmd, cwd=None):
    cmd = [str(c) for c in cmd]
    print("> " + " ".join(cmd), flush=True)
    return subprocess.run(cmd, cwd=str(cwd or ROOT)).returncode


def out(cmd, cwd=None, strip=True):
    r = subprocess.run([str(c) for c in cmd], cwd=str(cwd or ROOT), capture_output=True,
                       text=True, encoding="utf-8", errors="replace")
    # git status lines start with a space (" M file"), so those callers pass strip=False
    return r.returncode, (r.stdout.strip() if strip else r.stdout.rstrip("\n")), r.stderr.strip()


# ---- the checks ----------------------------------------------------------------------

def preflight():
    if not shutil.which("git"):
        raise Stop("git isn't installed or isn't on PATH.")
    if not (ROOT / ".git").exists():
        raise Stop("this folder isn't a git clone.")
    if not shutil.which("node") or not shutil.which("npm"):
        raise Stop("Node.js (node and npm) isn't installed or isn't on PATH; the relay tests need it.")


def check_repo(new_tag):
    rc, branch, _ = out(["git", "rev-parse", "--abbrev-ref", "HEAD"])
    if rc != 0 or branch != BRANCH:
        raise Stop("you're on %r; releases are made from %r (git switch %s)." % (branch, BRANCH, BRANCH))
    for marker in ("MERGE_HEAD", "REBASE_HEAD", "CHERRY_PICK_HEAD", "rebase-merge", "rebase-apply"):
        if (ROOT / ".git" / marker).exists():
            raise Stop("a merge, rebase or cherry-pick is still in progress (%s). Finish or abort it first." % marker)
    rc, porcelain, err = out(["git", "status", "--porcelain", "-uall"], strip=False)
    if rc != 0:
        raise Stop("git status failed: " + err)
    stray = stray_changes(porcelain)
    if stray:
        raise Stop("there are changes besides CHANGELOG.md. Commit, stash or discard them first:\n  "
                   + "\n  ".join(stray))
    if run(["git", "fetch", "origin"]) != 0:
        raise Stop("couldn't fetch origin, so I can't tell whether you're up to date.")
    rc, behind, _ = out(["git", "rev-list", "--count", "HEAD..origin/" + BRANCH])
    if rc != 0:
        raise Stop("origin/%s wasn't found after fetching." % BRANCH)
    if int(behind or 0) > 0:
        raise Stop("you're %s commit(s) behind origin/%s. Pull first." % (behind, BRANCH))
    rc, ahead, _ = out(["git", "rev-list", "--count", "origin/%s..HEAD" % BRANCH])
    if int(ahead or 0) > 0:
        print("Note: %s commit(s) not yet pushed will be pushed with this release." % ahead)
    if out(["git", "tag", "-l", new_tag])[1]:
        raise Stop("the tag %s already exists." % new_tag)
    rc, remote_tag, _ = out(["git", "ls-remote", "--tags", "origin", "refs/tags/" + new_tag])
    if rc == 0 and remote_tag:
        raise Stop("the tag %s already exists on GitHub." % new_tag)


def run_tests():
    npm = shutil.which("npm")
    if not (SERVER / "node_modules").exists():
        if run([npm, "ci"], cwd=SERVER) != 0:
            raise Stop("npm ci failed in server/.")
    if run([npm, "test"], cwd=SERVER) != 0:
        raise Stop("the tests failed.")


def repo_slug():
    """owner/name of origin when it is a GitHub remote, so gh needn't have a default repo set."""
    rc, url, _ = out(["git", "remote", "get-url", "origin"])
    m = re.search(r"github\.com[:/]+([^/\s]+)/([^/\s]+?)(?:\.git)?/?$", url) if rc == 0 else None
    return "%s/%s" % m.groups() if m else None


def gh_ready():
    gh = shutil.which("gh")
    if gh and out([gh, "auth", "status"])[0] == 0:
        return gh
    return None


# ---- GitHub: wait for Actions, then publish the release ------------------------------

def wait_for_actions(gh, sha, wait_minutes, slug=None, appear_seconds=180):
    """True when every Actions run on `sha` finished green (or none ever started)."""
    started = time.time()
    last = None
    while True:
        rc, o, e = out([gh, "run", "list"] + (["-R", slug] if slug else []) +
                       ["--commit", sha, "--limit", "50",
                        "--json", "databaseId,workflowName,status,conclusion,url"])
        if rc != 0:
            print("Couldn't ask GitHub about Actions runs: " + e)
            return False
        runs = json.loads(o or "[]")
        if not runs:
            if time.time() - started > appear_seconds:
                print("No Actions run started for this commit (the workflows only run on some pushes). Continuing.")
                return True
        else:
            pending = [r for r in runs if r.get("status") != "completed"]
            if not pending:
                bad = [r for r in runs if r.get("conclusion") not in OK_CONCLUSIONS]
                if bad:
                    for r in bad:
                        print("Actions run failed: %s (%s) %s" % (r.get("workflowName"), r.get("conclusion"), r.get("url")))
                    return False
                print("Actions: %d run(s) finished green." % len(runs))
                return True
            state = ", ".join("%s: %s" % (r.get("workflowName"), r.get("status")) for r in pending)
            if state != last:
                print("Waiting for Actions - " + state, flush=True)
                last = state
        if time.time() - started > wait_minutes * 60:
            print("Gave up waiting for Actions after %d minutes." % wait_minutes)
            return False
        time.sleep(15)


def publish_release(gh, tag, sha, notes, slug=None):
    with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False, encoding="utf-8", newline="\n") as f:
        f.write(notes)
        path = f.name
    try:
        return run([gh, "release", "create", tag] + (["-R", slug] if slug else []) +
                   ["--target", sha, "--title", "Craft Suite " + tag, "--notes-file", path]) == 0
    finally:
        Path(path).unlink(missing_ok=True)


# ---- the whole thing -----------------------------------------------------------------

def github_only(args):
    """Publish the GitHub release for the version already in package.json (its commit is pushed)."""
    preflight()
    version = json.loads(PKG.read_bytes().decode("utf-8-sig")).get("version")
    if not _VERSION_RE.match(version or ""):
        raise Stop('package.json "version" is %r.' % (version,))
    tag = "v" + version
    gh = gh_ready()
    if not gh:
        raise Stop("gh isn't installed or isn't signed in (run `gh auth login`).")
    slug = repo_slug()
    sha = out(["git", "log", "-1", "--format=%H", "--grep=^Release " + tag + "$"])[1]
    if not sha:
        raise Stop('no commit named "Release %s" found. Run a normal release first.' % tag)
    if run(["git", "fetch", "origin"]) != 0:
        raise Stop("couldn't fetch origin.")
    if "origin/" + BRANCH not in out(["git", "branch", "-r", "--contains", sha])[1]:
        raise Stop("the %s commit isn't on origin/%s yet. Push it first." % (tag, BRANCH))
    if out([gh, "release", "view", tag] + (["-R", slug] if slug else []))[0] == 0:
        raise Stop("the GitHub release %s already exists." % tag)
    body = changelog_entry(CHANGELOG.read_text(encoding="utf-8"), version) if CHANGELOG.exists() else None
    if not body or not body.strip():
        raise Stop("CHANGELOG.md has no entry for %s." % version)
    apps = pinned_apps(DOCKERFILE.read_text(encoding="utf-8")) if DOCKERFILE.exists() else []
    print("Publishing the GitHub release %s for commit %s" % (tag, sha[:7]))
    if not wait_for_actions(gh, sha, args.wait_minutes, slug):
        raise Stop("Actions didn't finish green, so no release was made.")
    if not publish_release(gh, tag, sha, release_notes(body, apps), slug):
        raise Stop("creating the GitHub release failed.")
    print("\nDone: the GitHub release %s is published." % tag)
    return 0


def release(args):
    preflight()
    pkg, pkg_raw = json.loads(PKG.read_bytes().decode("utf-8-sig")), PKG.read_bytes()
    old = pkg.get("version")
    new = bump(old, args.kind)
    tag = "v" + new
    print("Releasing %s: %s -> %s" % (args.kind, old, new))

    check_repo(tag)

    if not CHANGELOG.exists():
        raise Stop("CHANGELOG.md doesn't exist.")
    body = changelog_entry(CHANGELOG.read_text(encoding="utf-8"), new)
    if body is None:
        raise Stop("CHANGELOG.md has no entry for %s. Add a heading like\n  ## [%s] - %s\n"
                   "with what changed under it, then run this again." % (new, new, datetime.now().date()))
    if not body.strip():
        raise Stop("the CHANGELOG.md entry for %s is empty. Say what changed." % new)

    run_tests()
    stray = stray_changes(out(["git", "status", "--porcelain", "-uall"], strip=False)[1])
    if stray:
        raise Stop("the tests left changes behind:\n  " + "\n  ".join(stray))

    apps = pinned_apps(DOCKERFILE.read_text(encoding="utf-8")) if DOCKERFILE.exists() else []
    notes = release_notes(body, apps)
    gh = None if args.no_github else gh_ready()
    stamp = datetime.now().astimezone().isoformat(timespec="seconds")

    if args.dry_run:
        print("\nDry run: checks and tests passed. Nothing was changed. A real run would:")
        print("  - set version %s and released %s in package.json%s" % (new, stamp, " and package-lock.json" if LOCK.exists() else ""))
        print("  - write them to portal/site-version.json, which republishes the site")
        print('  - commit "Release %s" and push to origin/%s' % (tag, BRANCH))
        if gh:
            print("  - wait for green Actions runs, then create the GitHub release %s with these notes:\n" % tag)
            print(notes)
        else:
            print("  - skip the GitHub release (%s)" % ("--no-github given" if args.no_github else "gh isn't installed or isn't signed in"))
        return 0

    originals = {PKG: pkg_raw}
    PKG.write_bytes(dump_json(with_version(pkg, new, stamp), pkg_raw))
    files = ["package.json", "CHANGELOG.md"]
    if LOCK.exists():
        lock_raw = LOCK.read_bytes()
        lock = json.loads(lock_raw.decode("utf-8-sig"))
        lock = with_version(lock, new)
        if isinstance(lock.get("packages"), dict) and isinstance(lock["packages"].get(""), dict):
            lock["packages"][""] = with_version(lock["packages"][""], new)
        originals[LOCK] = lock_raw
        LOCK.write_bytes(dump_json(lock, lock_raw))
        files.append("package-lock.json")
    site_raw = SITE_VERSION.read_bytes()
    originals[SITE_VERSION] = site_raw
    SITE_VERSION.write_bytes(dump_json({"version": new, "released": stamp}, site_raw))
    files.append("portal/site-version.json")
    print("Version set to %s, released %s" % (new, stamp))

    try:
        if run(["git", "add", "--"] + files) != 0:
            raise Stop("git add failed.")
        if run(["git", "commit", "-m", "Release " + tag]) != 0:
            raise Stop("git commit failed.")
    except BaseException:
        for path, raw in originals.items():
            path.write_bytes(raw)
        run(["git", "reset", "-q"])
        print("The version files were put back and nothing was committed.")
        raise

    if run(["git", "push"]) != 0:
        print("\nThe push failed. The release commit exists locally but wasn't pushed, and no GitHub release was made.")
        print("Fix the problem, run `git push`, then create the release for %s on github.com." % tag)
        return 1
    sha = out(["git", "rev-parse", "HEAD"])[1]
    print("\nPushed %s (%s)." % (tag, sha[:7]))

    if args.no_github:
        print("--no-github given: publish the %s release on github.com yourself." % tag)
        return 0
    if not gh:
        print("gh isn't installed or isn't signed in, so no GitHub release was made.")
        print("Publish %s on github.com (tag %s, notes from CHANGELOG.md), or install gh and run `gh auth login`." % (tag, tag))
        return 0
    if not wait_for_actions(gh, sha, args.wait_minutes, repo_slug()):
        print("\nNo GitHub release was made. The commit is already pushed. Once the Actions problem is sorted,")
        print("create the %s release on github.com (notes are in CHANGELOG.md)." % tag)
        return 1
    if not publish_release(gh, tag, sha, notes, repo_slug()):
        print("\nCreating the GitHub release failed. The commit is already pushed; create %s on github.com." % tag)
        return 1
    print("\nDone: %s is pushed and the GitHub release is published." % tag)
    return 0


def main(argv):
    ap = argparse.ArgumentParser(prog="release.py", description="One-command release for the Craft Suite.")
    ap.add_argument("kind", nargs="?", choices=["patch", "minor", "major"], help="which part of the version to bump")
    ap.add_argument("--github-only", action="store_true",
                    help="only create the GitHub release for the version already pushed (no bump, no commit)")
    ap.add_argument("--dry-run", action="store_true", help="run the checks and tests, change nothing")
    ap.add_argument("--no-github", action="store_true", help="skip the Actions wait and the GitHub release")
    ap.add_argument("--wait-minutes", type=int, default=45, help="how long to wait for Actions (default 45)")
    args = ap.parse_args(argv)
    if args.github_only:
        if args.kind:
            ap.error("--github-only takes no patch/minor/major")
    elif not args.kind:
        ap.error("say patch, minor or major")
    try:
        return github_only(args) if args.github_only else release(args)
    except Stop as e:
        print("\nSTOPPED: " + str(e))
        return 1
    except KeyboardInterrupt:
        print("\nInterrupted.")
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
