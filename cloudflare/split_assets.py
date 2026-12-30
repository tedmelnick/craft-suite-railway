#!/usr/bin/env python3
"""Copy the built site's small files into a Workers static-assets folder.

Requests for static assets are free and unlimited on Cloudflare and never run
the Worker, so they don't count toward the free plan's 100,000 Worker requests
a day. Static assets are capped at 25 MiB a file, so the ~10 big .wasm files
stay out of this folder: those requests fall through to the Worker, which
serves them from R2 (R2 still holds the whole site).

Also left out: the precompressed .gz copies (Cloudflare compresses static
assets itself) and files a visitor never needs (the apps' own _headers,
.htaccess, .trunk-lock). Writes a root _headers file with the headers the apps
need (COOP/COEP/CORP, nosniff) and a year's caching for the content-hashed
.wasm/.js files, the same rules worker.js applies.

App pages get an ENFORCED Content-Security-Policy that allows exactly the inline
scripts found in that page (by SHA-256), so a new app version needs no edit here.
The build stops if a page has something that policy would break.

Usage: python3 cloudflare/split_assets.py SITE_DIR ASSETS_DIR
"""
import base64
import hashlib
import os
import re
import shutil
import sys
from html.parser import HTMLParser

MAX = 25 * 1024 * 1024
HIDDEN = re.compile(r"(^|/)(\.htaccess|_headers|_redirects|_manifest\.json|[^/]*\.trunk-lock)$")
# Keep these two in step with worker.js.
UNHASHED = re.compile(r"^(lightcraft|effectcraft|filmcraft)/")
HASHED = re.compile(r"^((photocraft|pdfcraft|cadcraft|deckcraft|gridcraft|soundcraft|craft-anything"
                    r"|designcraft|figcraft|materialcraft|texturecraft|wordcraft)/.*"
                    r"|vectorcraft/(vectorcraft-web-[0-9a-f]+(_bg)?|snippets/.+)"
                    r"|solidcraft/solidcraft-web-[0-9a-f]+(_bg)?)\.(wasm|js)$")
# Report-only, for everything that isn't a page (scripts, images, .wasm): browsers log
# what this would block, nothing is blocked. Pages get an enforced policy instead.
CSP_REPORT_ONLY = ("default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https: wss: blob: data:; worker-src 'self' blob:; media-src 'self' blob: data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'")
# Enforced on the main page and guide (no inline scripts there). Keep in step
# with the nginx template's main-page block.
CSP_PORTAL = ("default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'")
PORTAL_PATHS = ("/", "/index.html", "/guide/*")
# Enforced on each app page; {hashes} is filled in per page. Compared with the
# report-only one it also allows a relay running on the visitor's own PC.
CSP_APP = ("default-src 'self'; script-src 'self' 'wasm-unsafe-eval'{hashes}; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' https: wss: blob: data: http://localhost:* ws://localhost:* http://127.0.0.1:* ws://127.0.0.1:*; worker-src 'self' blob:; media-src 'self' blob: data:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'")
MAX_LINE = 2000  # Cloudflare's limit for one line of _headers
BASE = ("/*\n"
        "  Cross-Origin-Opener-Policy: same-origin\n"
        "  Cross-Origin-Embedder-Policy: require-corp\n"
        "  Cross-Origin-Resource-Policy: same-origin\n"
        "  X-Content-Type-Options: nosniff\n"
        # Security headers: keep in step with worker.js and the nginx template.
        "  X-Frame-Options: SAMEORIGIN\n"
        "  Referrer-Policy: strict-origin-when-cross-origin\n"
        "  Strict-Transport-Security: max-age=31536000\n"
        f"  Content-Security-Policy-Report-Only: {CSP_REPORT_ONLY}\n")


class PageScripts(HTMLParser):
    """Collects a page's inline scripts, and anything the enforced policy would block."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.inline, self.problems, self._buf = [], [], None

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if name.startswith("on"):
                self.problems.append(f"inline handler {name}= on <{tag}>")
            elif name in ("href", "src", "action") and re.match(r"\s*javascript:", value or "", re.I):
                self.problems.append(f"javascript: address on <{tag}>")
        if tag == "script":
            src = dict(attrs).get("src")
            if src is None:
                self._buf = []
            elif re.match(r"\s*([a-z][a-z0-9+.-]*:|//)", src, re.I):
                self.problems.append(f"script from outside the site: {src}")

    def handle_data(self, data):
        if self._buf is not None:
            self._buf.append(data)

    def handle_endtag(self, tag):
        if tag == "script" and self._buf is not None:
            self.inline.append("".join(self._buf))
            self._buf = None


def app_csp(path):
    """The enforced policy for one app page, allowing just the inline scripts it has now."""
    with open(path, encoding="utf-8", newline="") as f:
        # Browsers turn CRLF into LF before they hash a script.
        html = f.read().replace("\r\n", "\n").replace("\r", "\n")
    page = PageScripts()
    page.feed(html)
    page.close()
    if page.problems:
        sys.exit(f"{path}: the enforced Content-Security-Policy would block: {'; '.join(page.problems)}")
    hashes = [base64.b64encode(hashlib.sha256(s.encode("utf-8")).digest()).decode() for s in page.inline]
    return CSP_APP.format(hashes="".join(f" 'sha256-{h}'" for h in dict.fromkeys(hashes)))


def app_rules(key, path):
    """_headers rules for one app page, under every address Cloudflare serves it at:
    its file name, plus the folder (index.html) or the name without .html (any other page)."""
    if not re.fullmatch(r"[A-Za-z0-9._/-]+", key):
        sys.exit(f"{key}: _headers can't name this page reliably; rename it")
    line = f"  Content-Security-Policy: {app_csp(path)}"
    if len(line) > MAX_LINE:
        sys.exit(f"{key}: its Content-Security-Policy line is {len(line)} characters; Cloudflare allows {MAX_LINE}")
    paths = ["/" + key]
    if key.endswith("/index.html"):
        paths.insert(0, "/" + key[:-len("index.html")])
    elif key.endswith(".html"):
        paths.insert(0, "/" + key[:-len(".html")])
    return [f"{p}\n  ! Content-Security-Policy-Report-Only\n{line}\n" for p in paths]


def main():
    site, out = (os.path.abspath(a) for a in sys.argv[1:3])
    if os.path.exists(out):
        shutil.rmtree(out)
    kept, big, immutable, pages = 0, [], [], []
    for dirpath, _, names in os.walk(site):
        for n in names:
            src = os.path.join(dirpath, n)
            key = os.path.relpath(src, site).replace(os.sep, "/")
            if key.endswith(".gz") or HIDDEN.search(key):
                continue
            if os.path.getsize(src) > MAX:
                big.append(key)
                continue
            dst = os.path.join(out, key)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            shutil.copy2(src, dst)
            kept += 1
            if HASHED.match(key) and not UNHASHED.match(key):
                immutable.append(key)
            if key.endswith((".html", ".htm")) and key != "index.html" and not key.startswith("guide/"):
                pages.append(key)
    # site-version.json changes with every release: a browser must ask again each time.
    rules = [BASE, "/site-version.json\n  Cache-Control: no-cache\n"] + [f"{p}\n  Content-Security-Policy: {CSP_PORTAL}\n" for p in PORTAL_PATHS] \
        + [r for k in sorted(pages) for r in app_rules(k, os.path.join(site, k))] \
        + [f"/{k}\n  Cache-Control: public, max-age=31536000, immutable\n" for k in sorted(immutable)]
    if len(rules) > 100:
        sys.exit(f"_headers would have {len(rules)} rules; Cloudflare allows 100")
    with open(os.path.join(out, "_headers"), "w") as f:
        f.write("\n".join(rules))
    print(f"{kept} files as static assets ({len(immutable)} cached for a year, "
          f"{len(pages)} app pages with an enforced Content-Security-Policy); "
          f"{len(big)} served by the Worker from R2: {', '.join(sorted(big))}")


if __name__ == "__main__":
    main()
