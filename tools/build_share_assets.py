#!/usr/bin/env python3
"""Rebuild the site's link-preview image and the guide PDF.

  portal/card.png                      <- tools/card.html   (1200x630, the og:image)
  portal/guide/Craft-Suite-Guide.pdf   <- portal/guide/index.html, printed with its @media print layout

Run it whenever the app list on the main page or the text of the guide changes, then commit
the two files. Needs: pip install playwright (and a Chrome, Edge or Chromium install).
Usage: python tools/build_share_assets.py
"""
import os
import shutil
import sys

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
URL = lambda *p: "file:///" + os.path.join(ROOT, *p).replace("\\", "/").lstrip("/")
FOOTER = ('<div style="font:8px system-ui;color:#777;width:100%;text-align:center">Craft Suite guide &middot; '
          'craft-suite.tedme.workers.dev/guide/ &middot; page <span class="pageNumber"></span> of '
          '<span class="totalPages"></span></div>')


def browser(p):
    for exe in (shutil.which("chrome"), shutil.which("google-chrome"), shutil.which("msedge"),
                r"C:\Program Files\Google\Chrome\Application\chrome.exe",
                r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"):
        if exe and os.path.exists(exe):
            return p.chromium.launch(executable_path=exe, args=["--allow-file-access-from-files"])
    return p.chromium.launch(args=["--allow-file-access-from-files"])  # Playwright's own Chromium


def main():
    with sync_playwright() as p:
        b = browser(p)
        page = b.new_page(viewport={"width": 1200, "height": 630})
        page.goto(URL("tools", "card.html"))
        page.wait_for_timeout(600)
        page.screenshot(path=os.path.join(ROOT, "portal", "card.png"))
        page = b.new_page()
        page.goto(URL("portal", "guide", "index.html"))
        page.wait_for_timeout(800)
        page.pdf(path=os.path.join(ROOT, "portal", "guide", "Craft-Suite-Guide.pdf"), format="Letter",
                 print_background=True, prefer_css_page_size=True, display_header_footer=True,
                 header_template="<span></span>", footer_template=FOOTER,
                 margin={"top": "16mm", "bottom": "18mm", "left": "15mm", "right": "15mm"})
        b.close()
    print("wrote portal/card.png and portal/guide/Craft-Suite-Guide.pdf")


if __name__ == "__main__":
    sys.exit(main())
