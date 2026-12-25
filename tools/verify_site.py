#!/usr/bin/env python3
"""Build the real site for tools/verify.mjs, with only some of its apps.

Runs cloudflare/build_site.py itself (the same downloads, SHA-256 checks, script tags and .gz
copies as a real publish), then cloudflare/split_assets.py. Two things differ: only the named
apps are included, and each app zip is kept in CACHE, so it is downloaded once, from this
repo's own GitHub releases. Nothing is uploaded.

Usage: python tools/verify_site.py SITE_DIR ASSETS_DIR CACHE_DIR app,app,...   (or: all)
"""
import hashlib
import os
import shutil
import sys
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "cloudflare"))
sys.dont_write_bytecode = True  # leave nothing behind in cloudflare/
import build_site  # noqa: E402
import split_assets  # noqa: E402


def main():
    site, assets, cache, wanted = sys.argv[1:5]
    apps, relay_url = build_site.apps_from_dockerfile()
    pinned = {}
    if wanted != "all":
        names = wanted.split(",")
        missing = set(names) - {a[0] for a in apps}
        if missing:
            sys.exit(f"not in the Dockerfile: {', '.join(sorted(missing))}")
        apps = [a for a in apps if a[0] in names]
    for app, ver, url, sha, owner in apps:
        pinned[f"{app}-web-{ver}.zip"] = sha
    os.makedirs(cache, exist_ok=True)

    def cached(urls, dest):
        name = urls[0].rsplit("/", 1)[-1]
        kept = os.path.join(cache, name)
        # A kept copy that no longer matches the Dockerfile is fetched again; build_site.py checks it after this.
        if not os.path.exists(kept) or hashlib.sha256(open(kept, "rb").read()).hexdigest() != pinned.get(name):
            for i, url in enumerate((urls * 3)[:3]):
                try:
                    with urllib.request.urlopen(url, timeout=120) as r, open(kept + ".part", "wb") as f:
                        shutil.copyfileobj(r, f)
                    os.replace(kept + ".part", kept)
                    break
                except OSError as e:
                    if i == 2:
                        sys.exit(f"could not download {url}: {e}")
        shutil.copyfile(kept, dest)

    build_site.apps_from_dockerfile = lambda: (apps, relay_url)
    build_site.download = cached
    sys.argv = ["build_site.py", site]
    build_site.main()
    sys.argv = ["split_assets.py", site, assets]
    split_assets.main()


if __name__ == "__main__":
    main()
