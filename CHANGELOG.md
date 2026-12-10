# Changelog

All notable changes to the Craft Suite are recorded here, newest first.

`Release.bat` won't release a version unless this file has a `## [X.Y.Z]` entry for it, and it
uses that entry as the notes of the GitHub release. Write the entry, then run
`Release.bat patch`, `minor` or `major`.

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
