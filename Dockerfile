# syntax=docker/dockerfile:1

# ---- Stage 1: fetch pinned upstream release artifacts ----
# Versions are bare semver (no "v"); release tags are v${VER} and assets are
# ${repo}-web-${VER}.zip per upstream packaging convention.
# Base images are pinned to digests (the exact image, not just the tag);
# Dependabot (.github/dependabot.yml) opens a pull request when a new one is out.
FROM alpine:3.25@sha256:deacde40308b959536d03736c06b3d40e090189155a25fe244ec5c606cf9dc2e AS fetch

ARG PHOTOCRAFT_VERSION=0.5.0-main4-nobrand
ARG LIGHTCRAFT_VERSION=0.23.0
ARG PDFCRAFT_VERSION=0.21.1
ARG VECTORCRAFT_VERSION=0.24.1
ARG FILMCRAFT_VERSION=0.21.1
ARG EFFECTCRAFT_VERSION=0.22.0
# Additional ArtCraft-launcher apps. All but Craft Anything have the in-page agent API
# (see the *_URL args below); Craft Anything has no control channel to drive.
ARG CADCRAFT_VERSION=0.21.0
ARG DECKCRAFT_VERSION=0.18.1
ARG GRIDCRAFT_VERSION=0.20.0
ARG SOUNDCRAFT_VERSION=0.21.0
ARG CRAFT_ANYTHING_VERSION=0.3.0
ARG DESIGNCRAFT_VERSION=0.17.0-main-agent-fonts-nobrand
ARG FIGCRAFT_VERSION=0.19.0
ARG MATERIALCRAFT_VERSION=0.1.3-main-agent-fonts-nobrand
ARG TEXTURECRAFT_VERSION=0.3.1-main-agent-fonts-nobrand
ARG WORDCRAFT_VERSION=0.19.1
# A community app by Tangency Labs (tangency-labs/solidcraft), not the ArtCraft team: its fetch
# line below names the owner. Its official release has window.solidcraft.
ARG SOLIDCRAFT_VERSION=0.70.0
# The PhotoCraft web build that ships the in-page agent API (window.photocraft) is built here
# from the ArtCraft team's public source (commit 0c72d95) plus docs/photocraft-agent-api.patch,
# with the ArtCraft name removed from the interface (a "patchfile" entry in
# .github/craft-web-builds.json). Until Nov 20, 2026 it was a copy of Derek Cheung's build.
# PdfCraft used to be such a build too (0.5.0-main2, with form.* commands); since Nov 13, 2026
# it is the official release, whose in-page API is opt-in with ?control (the bridge adds it).
# Upstream's own releases, unchanged, mirrored here by the build workflow ("mirror"
# entries in .github/craft-web-builds.json) because GitHub keeps answering Railway's
# builder with 504 for storytold's release assets. Keep each in step with its *_VERSION.
# GitHub's downloads are flaky at times, so each file is retried for ~10 minutes,
# switching between a mirror and the original upstream copy.
ARG LIGHTCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/lightcraft-web-0.23.0-v0.23.0/lightcraft-web-0.23.0.zip"
ARG VECTORCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/vectorcraft-web-0.24.1-v0.24.1/vectorcraft-web-0.24.1.zip"
ARG FILMCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/filmcraft-web-0.21.1-v0.21.1/filmcraft-web-0.21.1.zip"
ARG CRAFT_ANYTHING_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/craft-anything-web-0.3.0-v0.3.0/craft-anything-web-0.3.0.zip"
ARG GRIDCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/gridcraft-web-0.20.0-v0.20.0/gridcraft-web-0.20.0.zip"
ARG WORDCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/wordcraft-web-0.19.1-v0.19.1/wordcraft-web-0.19.1.zip"
ARG SOLIDCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/solidcraft-web-0.70.0-v0.70.0/solidcraft-web-0.70.0.zip"
ARG FIGCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/figcraft-web-0.19.0-v0.19.0/figcraft-web-0.19.0.zip"
ARG DECKCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/deckcraft-web-0.18.1-v0.18.1/deckcraft-web-0.18.1.zip"
ARG SOUNDCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/soundcraft-web-0.21.0-v0.21.0/soundcraft-web-0.21.0.zip"
ARG CADCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/cadcraft-web-0.21.0-v0.21.0/cadcraft-web-0.21.0.zip"
ARG EFFECTCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/effectcraft-web-0.22.0-v0.22.0/effectcraft-web-0.22.0.zip"
ARG PHOTOCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/photocraft-web-0.5.0-main4-nobrand-0c72d95/photocraft-web-0.5.0-main4-nobrand.zip"
ARG PDFCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/pdfcraft-web-0.21.1-v0.21.1/pdfcraft-web-0.21.1.zip"
# GridCraft, WordCraft, FigCraft, DeckCraft, CADCraft and (since 0.21.0) SoundCraft releases
# ship the in-page agent API (window.<app> from craft-web-api) themselves, so they are mirrored above.
# DesignCraft, MaterialCraft and TextureCraft releases don't yet: these are
# upstream main plus .github/craft-web-patches (the agent API, then debrand.py, which removes
# the ArtCraft name from the interface), built by .github/workflows/build-craft-web.yml.
ARG DESIGNCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/designcraft-web-0.17.0-main-agent-fonts-nobrand-49f6b85/designcraft-web-0.17.0-main-agent-fonts-nobrand.zip"
ARG MATERIALCRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/materialcraft-web-0.1.3-main-agent-fonts-nobrand-767dd65/materialcraft-web-0.1.3-main-agent-fonts-nobrand.zip"
ARG TEXTURECRAFT_URL="https://github.com/tedmelnick/craft-suite-railway/releases/download/texturecraft-web-0.3.1-main-agent-fonts-nobrand-4be75a2/texturecraft-web-0.3.1-main-agent-fonts-nobrand.zip"
# SHA-256 of each zip above (mirror and upstream copies are byte-identical).
# The build stops if a download doesn't match, so a replaced release asset can't
# reach the site. When you change an app's *_VERSION / *_URL, update its *_SHA256:
#   curl -fsSL <zip url> | sha256sum
ARG PHOTOCRAFT_SHA256=242f3bd624c759115cfa94cff7a95fd27d6c866d8fcf7b4a246b7627e949c89b
ARG LIGHTCRAFT_SHA256=faacfa9880e271130ddb2fa7f732a0fa5c9a10ce9cabe1b9aa8b193b4e60ed27
ARG PDFCRAFT_SHA256=fe9708d46af191aebb56f70eb32cf8b112b0b9452d17ae6ba3a8c4a8665fe748
ARG VECTORCRAFT_SHA256=de31befd175476f252e3563b4b1fdc6c887d5842b33fb7d1f5fdf007dc7633aa
ARG FILMCRAFT_SHA256=76ac2218397c3a1452dd3b9c7f434be1040820e9d4eff0d6c25f272276200854
ARG EFFECTCRAFT_SHA256=bdde079fd585adaca18cc456a3ce5577039894c99429b59a0375d64824ced554
ARG CADCRAFT_SHA256=196dcb94489b088079790378ee331765d7abf4738da262563ceb08019b408ee3
ARG DECKCRAFT_SHA256=3196e537fcfab538aaa2e88584bc74e29bb584459b916ab584ac22fbafe32db5
ARG GRIDCRAFT_SHA256=0ae1cc078775c692fcdb1f034367024d56f41cd143d9e47086f1b63796f07e4e
ARG SOUNDCRAFT_SHA256=ab702786b24d2fcfde729825b606500f7ff602bd5c41552599e052a82eadd4e7
ARG CRAFT_ANYTHING_SHA256=58af01db277a20444399df283f67c3c8ba8e8af64d36ebd1cdc6d57d2b8a0238
ARG DESIGNCRAFT_SHA256=0e722479ef585adf4f4ea9b5fe501a37886529c9f0b71b605e83c340a5e4c4ca
ARG FIGCRAFT_SHA256=db0ac66af79f44a65d6f797d9687b82f0318f1d8d0e82f0ed6902d4874658302
ARG MATERIALCRAFT_SHA256=21780181a35e036c14604a421a4420bb68c724bdc8ab260caba4123ee50f7db7
ARG TEXTURECRAFT_SHA256=ee20bcf556733cb3e677f04888ed6ffbff653c385172d9e8f8bf319842f5a3a3
ARG WORDCRAFT_SHA256=4124c4979e85619f00c12129b87164c841befeffafd752ab07cfe6ddc02a051a
ARG SOLIDCRAFT_SHA256=8169939c56a73eb402a2c26e2c24f401381677247ccf441db238fad8417b860d

RUN apk add --no-cache curl unzip gzip
WORKDIR /site

RUN set -eux; \
    fetch() { \
      repo="$1"; ver="$2"; override="${3:-}"; sha="${4:-}"; owner="${5:-storytold}"; \
      [ -n "$sha" ] || { echo "no SHA-256 pinned for ${repo}"; exit 1; }; \
      upstream="https://github.com/${owner}/${repo}/releases/download/v${ver}/${repo}-web-${ver}.zip"; \
      url="${override:-$upstream}"; alt="$url"; \
      case "$override" in */${repo}-web-${ver}-v${ver}/*) alt="$upstream";; esac; \
      n=0; \
      until echo "fetching ${url}" && curl -fsSL --connect-timeout 30 --max-time 600 -o /tmp/app.zip "${url}"; do \
        n=$((n+1)); [ "$n" -ge 40 ] && exit 1; \
        t="$url"; url="$alt"; alt="$t"; sleep 15; \
      done; \
      echo "${sha}  /tmp/app.zip" | sha256sum -c - || { echo "checksum mismatch for ${repo} ${ver}: refusing to build"; exit 1; }; \
      unzip -q /tmp/app.zip -d /tmp/app; \
      mv "/tmp/app/${repo}-web-${ver}" "/site/${repo}"; \
      rm -rf /tmp/app /tmp/app.zip; \
      printf '%s"%s":"v%s"' "${sep:-}" "$repo" "$ver" >> /tmp/versions.part; sep=","; \
    }; \
    fetch photocraft     "${PHOTOCRAFT_VERSION}" "${PHOTOCRAFT_URL}" "${PHOTOCRAFT_SHA256}"; \
    fetch lightcraft     "${LIGHTCRAFT_VERSION}" "${LIGHTCRAFT_URL}" "${LIGHTCRAFT_SHA256}"; \
    fetch pdfcraft       "${PDFCRAFT_VERSION}" "${PDFCRAFT_URL}" "${PDFCRAFT_SHA256}"; \
    fetch vectorcraft    "${VECTORCRAFT_VERSION}" "${VECTORCRAFT_URL}" "${VECTORCRAFT_SHA256}"; \
    fetch filmcraft      "${FILMCRAFT_VERSION}" "${FILMCRAFT_URL}" "${FILMCRAFT_SHA256}"; \
    fetch effectcraft    "${EFFECTCRAFT_VERSION}" "${EFFECTCRAFT_URL}" "${EFFECTCRAFT_SHA256}"; \
    fetch cadcraft       "${CADCRAFT_VERSION}" "${CADCRAFT_URL}" "${CADCRAFT_SHA256}"; \
    fetch deckcraft      "${DECKCRAFT_VERSION}" "${DECKCRAFT_URL}" "${DECKCRAFT_SHA256}"; \
    fetch gridcraft      "${GRIDCRAFT_VERSION}" "${GRIDCRAFT_URL}" "${GRIDCRAFT_SHA256}"; \
    fetch soundcraft     "${SOUNDCRAFT_VERSION}" "${SOUNDCRAFT_URL}" "${SOUNDCRAFT_SHA256}"; \
    fetch craft-anything "${CRAFT_ANYTHING_VERSION}" "${CRAFT_ANYTHING_URL}" "${CRAFT_ANYTHING_SHA256}"; \
    fetch designcraft    "${DESIGNCRAFT_VERSION}" "${DESIGNCRAFT_URL}" "${DESIGNCRAFT_SHA256}"; \
    fetch figcraft       "${FIGCRAFT_VERSION}" "${FIGCRAFT_URL}" "${FIGCRAFT_SHA256}"; \
    fetch materialcraft  "${MATERIALCRAFT_VERSION}" "${MATERIALCRAFT_URL}" "${MATERIALCRAFT_SHA256}"; \
    fetch texturecraft   "${TEXTURECRAFT_VERSION}" "${TEXTURECRAFT_URL}" "${TEXTURECRAFT_SHA256}"; \
    fetch wordcraft      "${WORDCRAFT_VERSION}" "${WORDCRAFT_URL}" "${WORDCRAFT_SHA256}"; \
    fetch solidcraft     "${SOLIDCRAFT_VERSION}" "${SOLIDCRAFT_URL}" "${SOLIDCRAFT_SHA256}" tangency-labs; \
    { printf '{'; cat /tmp/versions.part; printf '}\n'; } > /site/versions.json; \
    rm /tmp/versions.part

# Craft Relay bridge: static script served same-origin. Inject the script
# tags BEFORE precompressing, so index.html.gz matches the on-disk file.
# RELAY_URL may be absolute (https://relay.example) or relative ("/relay"),
# which resolves against the page origin through nginx's /relay/ proxy.
ARG RELAY_URL="/relay"
COPY bridge/ /site/bridge/
# SolidCraft's offline worker (sw.js, build.json) lists its files by SHA-256 and gives up when
# index.html isn't the listed one, so after the tags go in, both get the new hash and size, and
# the build a new name (cloudflare/build_site.py does the same).
RUN printf 'window.CRAFT_RELAY = { url: "%s" };\n' "$RELAY_URL" > /site/bridge/config.js && \
    old=$(sha256sum /site/solidcraft/index.html | cut -d' ' -f1) && osize=$(stat -c %s /site/solidcraft/index.html) && \
    for f in /site/*/index.html; do \
      grep -q 'bridge/loader.js' "$f" || \
      sed -i 's#</body>#<script src="/bridge/config.js"></script><script src="/bridge/adapters.js"></script><script src="/bridge/loader.js" defer></script></body>#' "$f"; \
    done && \
    cd /site/solidcraft && new=$(sha256sum index.html | cut -d' ' -f1) && nsize=$(stat -c %s index.html) && \
    ver=$(sed -n 's/.*"version":"\([^"]*\)".*/\1/p' build.json) && [ -n "$ver" ] && \
    for f in sw.js build.json; do \
      grep -q "\"sha256\":\"$old\",\"size\":$osize" "$f" && grep -q "\"$ver\"" "$f" || { echo "solidcraft/$f doesn't list index.html as expected"; exit 1; }; \
      sed -i "s/\"sha256\":\"$old\",\"size\":$osize/\"sha256\":\"$new\",\"size\":$nsize/; s/\"$ver\"/\"$ver-$(echo "$new" | cut -c1-8)\"/" "$f"; \
    done

# Precompress the heavy payloads once at build time; nginx serves the .gz
# copies via gzip_static instead of compressing on every request.
RUN find /site -type f \( -name '*.wasm' -o -name '*.js' -o -name '*.html' \) \
      -exec sh -c 'gzip -9 -c "$1" > "$1.gz"' _ {} \;

# ---- Stage 2: nginx serving the apps, portal, guide and bridge ----
FROM nginx:1.31.11-alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8

# Port nginx listens on, plus the relay proxy's upstream (host:port on
# Railway private networking — the platform injects PORT=8080 into the relay
# container) and the DNS resolver used to re-resolve it per request.
ENV PORT=8080
ARG RELAY_UPSTREAM="craft-relay.railway.internal:8080"
ENV RELAY_UPSTREAM=${RELAY_UPSTREAM}
ARG RESOLVER="[fd12::10]"
ENV RESOLVER=${RESOLVER}

COPY nginx/templates/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=fetch /site /usr/share/nginx/html
COPY portal/ /usr/share/nginx/html/

EXPOSE 8080
