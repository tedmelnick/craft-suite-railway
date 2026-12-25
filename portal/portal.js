// Craft Suite main page: app cards. Was an inline <script> in index.html; moved
// out so the page can run under a Content-Security-Policy without 'unsafe-inline'.
const APPS = [
  { slug: "photocraft",  like: "Photoshop",   desc: "Raster image editor: layers, masks, adjustments, PSD import, GPU compositing." },
  { slug: "lightcraft",  like: "Lightroom",   desc: "Photo library and RAW developer: catalog, non-destructive edits, batch export." },
  { slug: "pdfcraft",    like: "Acrobat",     desc: "PDF viewer and toolkit: combine, split, annotate, fill forms, encrypt." },
  { slug: "vectorcraft", like: "Illustrator", desc: "Vector graphics editor: paths, typography, effects, SVG and PDF export." },
  { slug: "filmcraft",   like: "Premiere",    desc: "Non-linear video editor: timeline, color grading, effects, in-house codecs." },
  { slug: "effectcraft", like: "After Effects", desc: "Motion graphics and compositing: layers, keyframes, expressions, render queue." },
  { slug: "designcraft", like: "InDesign",    desc: "Page layout: spreads, threaded text frames, styles, fine typography, IDML and PDF/X export." },
  { slug: "figcraft",    like: "Figma",       desc: "Interface design: frames, auto layout, components, variants, prototypes." },
  { slug: "wordcraft",   like: "Word",        desc: "Word processor: styles, tables, track changes, mail merge, .docx." },
  { slug: "gridcraft",   like: "Excel",       desc: "Spreadsheets: 500+ functions, dynamic arrays, charts, pivot tables, conditional formatting, .xlsx." },
  { slug: "deckcraft",   like: "PowerPoint",  desc: "Slide decks: themes, layouts, charts, transitions, .pptx, full-screen presenting." },
  { slug: "soundcraft",  name: "SoundCraft", like: "a DAW", likeNote: "(Digital Audio Workstation)", desc: "Multitrack editing and mixing: plugins, automation, MIDI and notation, video sync, surround up to 9.1.6." },
  { slug: "cadcraft",    name: "CADCraft", like: "AutoCAD", desc: "CAD drafting: command line, object snaps, layers, dimensions, hatches, DXF." },
  { slug: "solidcraft", like: "Fusion", by: "Tangency Labs", desc: "Parametric 3D CAD: sketches, solids, sheet metal, assemblies, drawings, STEP and STL. A large first download (about 100 MB)." },
  { slug: "materialcraft", like: "Substance Designer", desc: "Node-graph PBR material builder with live 2D/3D preview and map export." },
  { slug: "texturecraft",  like: "Substance Painter",  desc: "3D texture painting: PBR layers, masks, baked mesh maps, smart materials." },
  // No browser release yet: shown as a "coming soon" card until upstream ships a web build.
  { slug: "anicraft", name: "AniCraft", like: "Animate", soon: true, repo: "https://github.com/storytold/anicraft",
    desc: "2D vector animation: timeline, layers, keyframes, classic and shape tweens, onion skinning." },
  { slug: "stencilcraft", name: "StencilCraft", like: "", soon: true, repo: "https://github.com/storytold/stencilcraft",
    desc: "Stencil and cutting prep for laser, vinyl and blade cutters: kerf compensation, sheet tiling, cut layers." },
  { slug: "loopcraft", like: "", soon: true, repo: "https://github.com/storytold/loopcraft",
    desc: "Pattern-based music workstation: step sequencer, playlist, mixer and built-in synths." },
  { slug: "craft-anything", name: "Craft Anything", like: "", desc: "Studies a target, has a coding agent build a new project, and refines it against the original." },
];
// The page groups the apps into these categories, in this order; an app left
// out of every category still shows, under "More", so none can go missing.
const catIcon = (viewBox, paths) => '<svg viewBox="' + viewBox + '" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
const CATEGORIES = [
  { title: "Photo", apps: ["photocraft", "lightcraft"],
    icon: catIcon("0 0 24 24", '<path d="M4 8h3l1.6-2.2h6.8L17 8h3v11H4z"/><circle cx="12" cy="13.2" r="3.4"/>') },
  { title: "Graphics & Design", apps: ["vectorcraft", "figcraft", "designcraft", "stencilcraft"],
    icon: catIcon("0 0 24 24", '<path d="M12 3l5.5 7.5L12 21 6.5 10.5z"/><path d="M12 21v-7.5"/><circle cx="12" cy="11.6" r="1.6"/>') },
  { title: "Video & Audio", apps: ["filmcraft", "effectcraft", "soundcraft", "anicraft", "loopcraft"],
    icon: catIcon("0 0 30 24", '<path d="M2.5 5.5l9.5 6.5-9.5 6.5z"/><path d="M15.5 16v-4a6 6 0 0 1 12 0v4"/><path d="M15.5 12.8h3v5.7h-3zM24.5 12.8h3v5.7h-3z"/>') },
  { title: "Documents & Office", apps: ["wordcraft", "gridcraft", "deckcraft", "pdfcraft"],
    icon: catIcon("0 0 24 24", '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/><path d="M9 12h6M9 15.5h6M9 9h3"/>') },
  { title: "3D & CAD", apps: ["cadcraft", "solidcraft", "materialcraft", "texturecraft"],
    icon: catIcon("0 0 24 24", '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>') },
  { title: "Experimental", apps: ["craft-anything"],
    icon: catIcon("0 0 24 24", '<path d="M9.5 3h5M10.5 3v6L5 19.5a1 1 0 0 0 .9 1.5h12.2a1 1 0 0 0 .9-1.5L13.5 9V3"/><path d="M7.4 15h9.2"/>') },
];
// Each app's colour for "Craft" in its name: the ArtCraft launcher's dark-theme ink
// (craft-launcher crates/core/src/catalog.rs).
const INK = {
  photocraft: "#7FB0FF", lightcraft: "#FFC14D", vectorcraft: "#FF8A70", figcraft: "#4FE8B6",
  designcraft: "#A6E04A", filmcraft: "#B69CFF", effectcraft: "#FF7AB8", soundcraft: "#5FD0EE",
  wordcraft: "#8EA2FF", gridcraft: "#4FD68A", deckcraft: "#FFA060", pdfcraft: "#F23A62",
  cadcraft: "#7CC8FF", materialcraft: "#63C5D3", texturecraft: "#E58A4E", "craft-anything": "#74AAFF",
  anicraft: "#E9D44A", // not in the launcher yet: the yellow of AniCraft's own icon, lightened
  stencilcraft: "#CF8AE6", // the purple of StencilCraft's own icon, lightened
  loopcraft: "#B794F6", // the purple of LoopCraft's own icon, lightened
  solidcraft: "#8FC9A3", // Craft Suite's own choice, not a SolidCraft brand colour
};
// Craft Anything's raven icon is an ArtCraft brand asset (not open source), so it isn't
// bundled here; its card shows the letter badge. SolidCraft's icon is under its own brand licence
// (LICENSE-BRAND in tangency-labs/solidcraft): using it outside the app needs written permission.
const NO_ICON = new Set(["craft-anything", "solidcraft"]);
// Letter badges that match the app's "Craft" colour, with a dark letter so it reads on a light colour.
// Other badges are white on the site's accent.
const BADGE_INK = new Set(["solidcraft"]);
// Apps Claude can drive through the relay (bridge/adapters.js): all but Craft Anything.
const NO_AGENT = new Set(["craft-anything"]);
const AGENT_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3v5M15 3v5"/><path d="M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/></svg>';
// The same plug, struck through: an app Claude can't drive.
const AGENT_ICON_OFF = AGENT_ICON.replace('</svg>', '<path d="M4 4l16 16"/></svg>');
document.querySelectorAll("[data-agent-icon]").forEach(s => { s.innerHTML = AGENT_ICON; });
const placed = new Set(CATEGORIES.flatMap(c => c.apps));
const leftover = APPS.filter(a => !placed.has(a.slug)).map(a => a.slug);
if (leftover.length) CATEGORIES.push({ title: "More", apps: leftover });
const bySlug = Object.fromEntries(APPS.map(a => [a.slug, a]));

// Every app ships an icon (portal/icons/<slug>.png, from its repo's
// assets/app-icon/hicolor/128x128). A missing one falls back to the badge.
const main = document.getElementById("apps");
for (const cat of CATEGORIES) {
  const section = document.createElement("section");
  section.className = "category";
  const h2 = document.createElement("h2");
  h2.innerHTML = '<span class="cat-icon">' + (cat.icon || "") + '</span>';
  h2.appendChild(document.createTextNode(cat.title));
  const el = document.createElement("div");
  el.className = "grid";
  section.append(h2, el);
  main.appendChild(section);
  for (const slug of cat.apps) {
  const a = bySlug[slug];
  if (!a) continue;
  const card = document.createElement(a.soon ? "div" : "a");
  card.className = a.soon ? "card soon" : "card";
  if (!a.soon) card.href = a.slug + "/";
  const name = a.name || (a.slug.charAt(0).toUpperCase() + a.slug.slice(1).replace(/craft$/, "Craft"));
  // A letter badge stands in if the icon fails to load.
  const badge = '<span class="icon" style="display:inline-flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:8px;background:' + (BADGE_INK.has(a.slug) ? INK[a.slug] + ';color:#14151a' : 'var(--accent,#7c5cff);color:#fff') + ';font-weight:700">' + name.charAt(0) + '</span>';
  const icon = NO_ICON.has(a.slug) ? badge : '<img class="icon" src="icons/' + a.slug + '.png" alt="" width="30" height="30" loading="lazy"' +
    ' data-badge="' + badge.replace(/"/g, '&quot;') + '">';
  // "PhotoCraft" → "Photo" + "Craft" (in the app's colour); a name not ending in Craft stays whole.
  const prefix = name.endsWith("Craft") ? name.slice(0, -5) : name;
  const wordmark = '<span class="wordmark">' + prefix +
    (prefix !== name ? '<span style="color:' + (INK[a.slug] || "var(--accent)") + '">Craft</span>' : '') + '</span>';
  card.innerHTML =
    '<div class="name">' + icon + wordmark +
    (a.soon ? '<span class="ver soon-tag">Coming soon</span>' : '<span class="ver" data-ver="' + a.slug + '"></span>') +
    '</div>' +
    (a.like ? '<div class="like">like ' + a.like + (a.likeNote ? ' <span class="note">' + a.likeNote + '</span>' : '') + '</div>' : '') +
    (a.by ? '<div class="like">by ' + a.by + ' <span class="note">(community app)</span></div>' : '') +
    '<div class="desc">' + a.desc + '</div>' +
    (a.soon ? '<div class="soon-note">Browser version on the way &middot; <a href="' + a.repo + '" rel="noopener">desktop app</a></div>' : '') +
    (NO_AGENT.has(a.slug) ? '<div class="no-agent"><span class="agent off" aria-hidden="true">' + AGENT_ICON_OFF + '</span>Not available to Claude</div>' : '');
  // A missing icon falls back to the letter badge (a listener, not an inline
  // onerror, so the page works under a Content-Security-Policy).
  const iconImg = card.querySelector("img.icon");
  if (iconImg) iconImg.addEventListener("error", () => { iconImg.outerHTML = iconImg.dataset.badge; }, { once: true });
  el.appendChild(card);
  }
}
fetch("versions.json").then(r => r.json()).then(v => {
  // "v0.17.0-main-agent-fonts" → "v0.17.0" over "main-agent-fonts".
  document.querySelectorAll("[data-ver]").forEach(s => {
    const full = v[s.dataset.ver] || "";
    const m = full.match(/^(v?\d+(?:\.\d+)*)(?:-(.+))?$/);
    s.textContent = "";
    if (!full) return;
    const num = document.createElement("span");
    num.textContent = m ? m[1] : full;
    s.appendChild(num);
    if (m && m[2]) {
      const tag = document.createElement("span");
      tag.className = "tag";
      tag.textContent = m[2];
      s.appendChild(tag);
    }
  });
  document.getElementById("versions").textContent =
    Object.entries(v).map(([k, x]) => k + " " + x).join(" · ");
}).catch(() => {});

// The Versions toggle says what a click will do.
const versionsToggle = document.querySelector("footer details.versions");
if (versionsToggle) versionsToggle.addEventListener("toggle", () => {
  versionsToggle.querySelector("summary").textContent = versionsToggle.open ? "Hide versions" : "Show versions";
});

// The dot at the end of the footer: press for this site's version and release time (US Eastern),
// press again to hide it. site-version.json is written by tools/release.py.
const versionDot = document.querySelector("footer .site-version");
const releaseText = info => {
  const part = {};
  new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })
    .formatToParts(new Date(info.released)).forEach(p => { part[p.type] = p.value; });
  return info.version + " · " + part.month + " " + part.day + ", " + part.hour + ":" + part.minute + " " + part.dayPeriod;
};
const showVersion = text => {
  versionDot.textContent = text;
  versionDot.setAttribute("aria-expanded", text ? "true" : "false");
  // With the version showing, the text itself is what a screen reader reads.
  if (text) versionDot.removeAttribute("aria-label");
  else versionDot.setAttribute("aria-label", "Show site version");
};
if (versionDot) versionDot.addEventListener("click", () => {
  if (versionDot.textContent) { showVersion(""); return; }
  fetch("site-version.json", { cache: "no-store" }).then(r => r.json()).then(info => showVersion(releaseText(info))).catch(() => {});
});

// Setup guide: the connector URL is this deployment's own /relay/mcp (the
// same-origin proxy nginx ships with the suite), and copy buttons for chips.
document.getElementById("mcp-url").textContent = location.origin + "/relay/mcp";
document.querySelectorAll("[data-copy]").forEach(b => {
  b.addEventListener("click", () => {
    const t = document.getElementById(b.dataset.copy).textContent;
    navigator.clipboard.writeText(t).then(() => {
      b.textContent = "Copied";
      setTimeout(() => (b.textContent = "Copy"), 1500);
    }).catch(() => {});
  });
});
document.querySelectorAll("[data-copy-self]").forEach(b => {
  b.addEventListener("click", () => {
    navigator.clipboard.writeText(b.previousElementSibling.textContent).then(() => {
      b.textContent = "Copied";
      setTimeout(() => (b.textContent = "Copy"), 1500);
    }).catch(() => {});
  });
});
