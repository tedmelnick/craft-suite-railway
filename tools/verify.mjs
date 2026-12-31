// Checks that the Craft Suite really works:  node tools/verify.mjs [--quick | --all]
//
//   1. the relay, page, header and build tests pass, and so does the hook's
//   2. nothing private is in git, and the code names no unknown web address or package
//   3. the numbers that must match do (app versions, relay version, app counts)
//   4. the real site is built by the real publish scripts, and every page answers with its security headers
//   5. the real relay refuses wrong tokens, wrong sites and old-style connections
//   6. in a hidden browser: the main page and guide on a computer and a phone, then real apps connected to the
//      relay and given a small job by a stand-in for Claude
//
// By default 4 and 6 use three of the apps (about 40 MB, downloaded once from this repo's GitHub releases and
// kept in .verify/cache). --all opens every app (about 480 MB the first time). --quick stops after 3.
//
// Everything runs on this computer with made-up tokens. It never signs in to, uploads to or deploys to
// Cloudflare or Railway, never contacts the live site or anyone's relay, and never commits or pushes. The relay
// and the browser can't reach the internet at all. Pictures are saved in .verify/.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ROOT, TOKENS, findBrowser, openTab, sleep, startBrowser, startClaude, startRelay, startSite } from "./verify-kit.mjs";

const OUT = path.join(ROOT, ".verify");
const read = (...p) => readFileSync(path.join(ROOT, ...p), "utf8").replace(/\r\n/g, "\n");
const COMPUTER = { name: "computer", width: 1920, height: 1080, mobile: false };
const PHONE = { name: "phone", width: 390, height: 844, mobile: true };
const WINDOW = { name: "app", width: 1280, height: 800, mobile: false };
const APPS = ["photocraft", "gridcraft", "figcraft"]; // one built here, two official; they have a job below
const NO_CLAUDE = new Set(["craft-anything"]);

// ---- checks that only read files ----

// Every outside host the site's and the relay's own code may name, and why. A new one needs a reason here, and
// the maintainer's yes.
export const KNOWN_HOSTS = {
  "craft-suite.tedme.workers.dev": "the site itself",
  "craft-relay-production-6d92.up.railway.app": "the relay the site forwards /relay/ to",
  "github.com": "source links, and the app downloads",
  "railway.com": "the relay setup links in the guide",
  "claude.ai": "the connector setup links in the guide",
  "www.youtube.com": "the link to Derek Cheung's channel",
  "www.w3.org": "the name of the SVG format, never contacted",
};
// Names the code uses without contacting them: examples, the shelf, this computer, Railway's inside network.
const NOT_OUTSIDE = /^(your-relay\.|127\.|10\.|192\.168\.|169\.254\.)|(^|\.)(example(\.com|\.org)?|test|invalid|localhost|local|internal|nas)$/;
export function unknownHosts(text) {
  const hosts = [...text.matchAll(/\b(?:https?|wss?):\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)/gi)].map((m) => m[1].toLowerCase());
  return [...new Set(hosts)].filter((h) => !Object.hasOwn(KNOWN_HOSTS, h) && !NOT_OUTSIDE.test(h)).sort();
}

export const KNOWN_PACKAGES = {
  "package.json": ["railway"],
  "server/package.json": ["@modelcontextprotocol/sdk", "express", "ws", "zod", "@types/express", "@types/node", "@types/ws", "typescript"],
};

// Text that must never be in this public repository. Returns kinds only, never the text itself.
export function privateText(text) {
  const out = [];
  if (/-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text)) out.push("a private key");
  if (/\b(?:ghp_|gho_|github_pat_)[A-Za-z0-9_]{20,}/.test(text)) out.push("a GitHub token");
  if (/\bsk-(?:ant|or|proj)-[A-Za-z0-9_-]{16,}/.test(text)) out.push("an AI service key");
  // A filled-in setting. Placeholders (<...>, ${...}) and the tests' obviously made-up values are fine.
  for (const m of text.matchAll(/\b(?:MCP_TOKEN|BRIDGE_TOKEN|RAILWAY_(?:API_)?TOKEN|CLOUDFLARE_API_TOKEN|CLOUDFLARE_ACCOUNT_ID)\b["'`]?\s*[:=]\s*["'`]?([A-Za-z0-9+/_=-]{16,})/g)) {
    if (!/test|made-up|example|process|secrets/i.test(m[1])) { out.push("what looks like a real token or account ID"); break; }
  }
  if (/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i.test(text)) out.push("a long ID, such as a Railway project's");
  const mails = text.match(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[a-z]{2,}\b/g) || [];
  if (mails.some((m) => !/@(example\.(com|org)|users\.noreply\.github\.com)$/i.test(m) && !/\.(png|jpe?g|js|mjs|css|git)$/i.test(m))) out.push("an email address");
  if (/[A-Z]:\\+(Users|Dropbox|OneDrive)\\/i.test(text)) out.push("a personal folder on someone's computer");
  return out;
}

// The settings that several files must agree on. `files` maps a path to its text.
export function outOfStep(files) {
  const out = [], docker = files["Dockerfile"], adapters = files["bridge/adapters.js"], portal = files["portal/portal.js"];
  const relay = files["server/src/index.ts"].match(/RELAY_VERSION = (\d+)/)?.[1], latest = files["bridge/loader.js"].match(/RELAY_LATEST = (\d+)/)?.[1];
  if (!relay || relay !== latest) out.push(`the relay says it is version ${relay}, but bridge/loader.js expects ${latest}`);

  const args = Object.fromEntries([...docker.matchAll(/^ARG ([A-Z0-9_]+)="?([^"\n]*)"?$/gm)].map((m) => [m[1], m[2]]));
  const apps = [...docker.matchAll(/^\s+fetch ([a-z-]+)\s+"\$\{(\w+)\}" "\$\{(\w+)\}"/gm)].map((m) => ({ app: m[1], version: args[m[2]], url: args[m[3]] }));
  if (!apps.length) out.push("no apps were found in the Dockerfile");
  const builds = JSON.parse(files[".github/craft-web-builds.json"]);
  for (const { app, version, url } of apps) {
    const label = builds.find((b) => b.app === app)?.label;
    if (label !== version) out.push(`${app} is ${version} in the Dockerfile but ${label ?? "missing"} in craft-web-builds.json`);
    if (!url?.endsWith(`/${app}-web-${version}.zip`)) out.push(`${app}: the download address isn't for version ${version}`);
    if (!new RegExp(`slug: "${app}"`).test(portal)) out.push(`${app} has no card in portal/portal.js`);
    if (NO_CLAUDE.has(app)) continue;
    const list = adapters.match(new RegExp(`(?:adapters\\.${app} = |\\n    ${app}: )\\{[\\s\\S]*?versions: \\[([^\\]]*)\\]`))?.[1] ?? "";
    if (![...list.matchAll(/"([^"]+)"/g)].some((m) => version.startsWith(m[1]))) out.push(`${app}: its adapter doesn't accept version ${version}, so Claude couldn't use it`);
  }
  const working = [...portal.matchAll(/\{ slug: "([a-z-]+)"([^\n]*)/g)].filter((m) => !/soon: true/.test(m[2])).map((m) => m[1]);
  for (const s of working) if (!apps.some((a) => a.app === s)) out.push(`${s} has a card but isn't in the Dockerfile`);
  const n = apps.length, words = { 15: "fifteen", 16: "sixteen", 17: "seventeen", 18: "eighteen", 19: "nineteen", 20: "twenty" };
  if (!files["README.md"].startsWith(`# Craft Suite: ${n} `)) out.push(`README.md's title doesn't say ${n} apps`);
  for (const f of ["portal/index.html", "portal/guide/index.html"]) {
    const said = files[f].toLowerCase().match(/\b(fifteen|sixteen|seventeen|eighteen|nineteen|twenty)\b/g) ?? [];
    if (!said.length || said.some((w) => w !== words[n])) out.push(`${f} doesn't say ${words[n] ?? n} apps everywhere`);
  }
  const v = JSON.parse(files["package.json"]).version, top = files["CHANGELOG.md"].match(/^## \[(\d+\.\d+\.\d+)\]/m)?.[1];
  const shown = JSON.parse(files["portal/site-version.json"]).version;
  if (shown !== v) out.push(`portal/site-version.json says ${shown}, but package.json says ${v}`);
  if (JSON.parse(files["package-lock.json"]).version !== v) out.push("package.json and package-lock.json have different versions");
  if (!files["CHANGELOG.md"].includes(`## [${v}]`) || !top) out.push(`CHANGELOG.md has no entry for ${v}`);
  return out;
}

// What is wrong with a page as a person sees it.
export function pageProblems({ text = "", scrollWidth = 0, width = 0 }) {
  const out = [];
  if (text.trim().length < 200) out.push("the page is (almost) empty");
  const odd = text.match(/\bundefined\b|\bNaN\b|\[object Object\]/);
  if (odd) out.push(`the page shows "${odd[0]}"`);
  if (!/independent/i.test(text) || !/Derek Cheung/.test(text)) out.push("the page lost its independence notice or the credit to Derek Cheung");
  if (scrollWidth > width + 1) out.push(`the whole page scrolls sideways (${scrollWidth} px wide on a ${width} px screen)`);
  return out;
}

const git = (...args) => {
  const r = spawnSync("git", args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 28 });
  if (r.error || r.status !== 0) throw new Error(`git ${args[0]} failed: ${r.error?.message ?? r.stderr.trim()}`);
  return r.stdout;
};
const gitFiles = (...args) => git("ls-files", "-z", ...args).split("\0").filter(Boolean);
const textFiles = (...where) => gitFiles("--cached", "--others", "--exclude-standard", ...where)
  .filter((f) => !/\.(png|pdf|ttf|patch)$/.test(f) && existsSync(path.join(ROOT, f)));

function checkFiles(step) {
  return (async () => {
    await step("nothing private in git", async () => ({ problems: [
      ...gitFiles("--cached", "--ignored", "--exclude-standard").map((f) => `${f} is in git but .gitignore says it is private`),
      ...textFiles().flatMap((f) => privateText(read(f)).map((what) => `${f} holds ${what}`)),
    ] }));
    await step("only known web addresses and packages", async () => ({ problems: [
      ...textFiles("portal", "bridge", "server/src", "cloudflare", "nginx").filter((f) => !f.endsWith(".md") && !/OFL/.test(f)).flatMap((f) => unknownHosts(read(f)).map((h) => `${f} names ${h}`)),
      ...Object.entries(KNOWN_PACKAGES).flatMap(([f, known]) => {
        const p = JSON.parse(read(f));
        return ["dependencies", "devDependencies", "optionalDependencies"].flatMap((k) => Object.keys(p[k] || {})).filter((n) => !known.includes(n)).map((n) => `${f} has a new package, ${n}`);
      }),
    ] }));
    await step("versions and app counts match everywhere", async () => ({ problems: outOfStep(Object.fromEntries(
      ["Dockerfile", ".github/craft-web-builds.json", "bridge/adapters.js", "bridge/loader.js", "portal/portal.js", "portal/index.html", "portal/guide/index.html", "portal/site-version.json", "server/src/index.ts", "README.md", "CHANGELOG.md", "package.json", "package-lock.json"].map((f) => [f, read(f)]))) }));
  })();
}

// The footer's version dot: pressed with the mouse (so nothing can be lying over it), it shows
// package.json's version with a date and time, and pressed again it goes back to a dot.
async function checkVersionDot(page) {
  const version = JSON.parse(read("package.json")).version, dot = 'document.querySelector("footer .site-version")';
  const press = async () => {
    const { x, y, width, height } = await page.eval(`(() => { const d = ${dot}; d.scrollIntoView({ block: "center" }); const b = d.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2, width: b.width, height: b.height }; })()`);
    await page.press(x, y);
    return { width, height };
  };
  const problems = [];
  if (await page.eval(`${dot}.textContent`)) problems.push("the version shows before the dot is pressed");
  if (!await page.eval(`${dot}.getAttribute("aria-label")`)) problems.push("the version dot has no label for screen readers");
  const size = await press();
  if (size.width < 44 || size.height < 44) problems.push(`the version dot is too small to tap (${size.width} x ${size.height})`);
  await page.until(`${dot}.textContent`, "the version dot to show the version", 5000);
  const said = await page.eval(`${dot}.textContent`);
  if (!new RegExp(`^${version.replace(/\./g, "\\.")} · [A-Z][a-z]{2} \\d{1,2}, \\d{1,2}:\\d{2} [AP]M$`).test(said)) problems.push(`the version dot says "${said}", not ${version} and its release time`);
  await press();
  if (await page.eval(`${dot}.textContent`)) problems.push("pressing the version again didn't hide it");
  return problems;
}

// How far up from the bottom SolidCraft's usage statistics notice reaches (bridge/loader.js).
const SOLID_NOTICE = 222;
// The middle of the notice's OK on the start page, in a window the size of WINDOW.
const OK_BUTTON = { x: 1237, y: 763 };
// The ⦿ button stays above that notice until it is answered, then drops to the corner.
async function checkSolidButton(page) {
  const gap = () => inPanel(page, 'return window.innerHeight - r.querySelector(".fab").getBoundingClientRect().bottom');
  const problems = [], covers = async (when) => { const g = await gap(); if (g < SOLID_NOTICE) problems.push(`${when}, the ⦿ button is ${g}px up and covers SolidCraft's notice`); };
  await covers("Before the notice appears");
  await page.until('JSON.parse(localStorage.getItem("usage_statistics"))?.notice_ok === false', "SolidCraft's usage statistics notice", 120000);
  await sleep(2000);
  await covers("With the notice showing");
  await page.picture("app-solidcraft-notice");
  // Press the notice's own OK with the mouse, so nothing, seen or unseen, can be lying over it.
  await page.point(OK_BUTTON.x, OK_BUTTON.y);
  await page.until('JSON.parse(localStorage.getItem("usage_statistics"))?.notice_ok === true', "SolidCraft to record that OK was pressed", 45000);
  await sleep(2500);
  if (await gap() > 40) problems.push("the ⦿ button didn't drop to the corner once the notice was answered");
  return problems;
}

// SolidCraft's "Try again" button, which only shows when its files don't arrive, still reloads the page under
// the enforced page policy (cloudflare/build_site.py and bridge/loader.js see to it).
async function checkSolidRetry(browser, site) {
  const page = await openTab(browser, site.base, "/solidcraft/", WINDOW, OUT);
  try {
    await page.until('window.__craftRelayLoaded && document.getElementById("solidcraft_retry")', "SolidCraft's loading screen");
    await page.eval('window.beforeRetry = true; document.getElementById("solidcraft_retry").click()');
    await page.until('!window.beforeRetry && document.getElementById("solidcraft_canvas")', "SolidCraft's Try again button to reload the page");
    return page.problems.filter((p) => !BROWSER_ASKS.test(p));
  } finally { await page.close(); }
}

// ---- the site and the relay, asked directly ----

const python = () => ["python3", "python", "py"].find((p) => { const t = spawnSync(p, ["-c", "print('ok')"], { encoding: "utf8" }); return t.status === 0 && t.stdout.trim() === "ok"; });

function buildSite(dir, apps) {
  const py = python();
  if (!py) throw new Error("Python was not found");
  const r = spawnSync(py, [path.join(ROOT, "tools", "verify_site.py"), path.join(dir, "site"), path.join(dir, "assets"), path.join(OUT, "cache"), apps.join(",")],
    { cwd: dir, encoding: "utf8", maxBuffer: 1 << 28, env: { ...process.env, PYTHONUTF8: "1" } });
  if (r.status !== 0) throw new Error(`the site didn't build: ${(r.stderr || r.stdout || r.error?.message || "").trim().split("\n").slice(-2).join(" | ")}`);
  return r.stdout.trim().split("\n").at(-1);
}

// Asks to open a bridge connection the way a page would, and reports the relay's answer.
const knock = (site, { origin = site.base, query = "" } = {}) => new Promise((resolve) => {
  const req = http.request({ host: "127.0.0.1", port: site.port, path: `/relay/bridge${query}`, headers: { origin, connection: "Upgrade", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": Buffer.from("verify-made-up-k").toString("base64") } });
  req.on("upgrade", (r, s) => { s.destroy(); resolve(101); });
  req.on("response", (r) => { r.resume(); resolve(r.statusCode); });
  req.on("error", () => resolve(0));
  req.setTimeout(10000, () => { req.destroy(); resolve(0); }); // no answer at all
  req.end();
});

async function checkAnswers(step, site, apps) {
  const get = (p, o) => fetch(site.base + p, { redirect: "manual", signal: AbortSignal.timeout(20000), ...o });
  await step("every page has its security headers", async () => {
    const problems = [];
    for (const p of ["/", "/guide/", ...apps.map((a) => `/${a}/`)]) {
      const r = await get(p), h = (n) => r.headers.get(n) ?? "", csp = h("content-security-policy"), scripts = csp.match(/script-src[^;]*/)?.[0] ?? "";
      if (r.status !== 200) { problems.push(`${p} answered ${r.status}`); continue; }
      if (!scripts.includes("'self'") || /'unsafe-inline'|'unsafe-eval'|\*/.test(scripts)) problems.push(`${p} doesn't limit which scripts may run`);
      if (h("x-frame-options") !== "SAMEORIGIN" || h("x-content-type-options") !== "nosniff" || !h("strict-transport-security") || !h("referrer-policy")) problems.push(`${p} is missing a security header`);
      if (h("cross-origin-opener-policy") !== "same-origin" || h("cross-origin-embedder-policy") !== "require-corp") problems.push(`${p} isn't isolated, which the apps need`);
    }
    return { problems };
  });
  await step("odd addresses give nothing away", async () => {
    const problems = [], want = async (p, status, o) => { const r = await get(p, o); if (r.status !== status) problems.push(`${o?.method ?? "GET"} ${p} answered ${r.status}, not ${status}`); return r; };
    await want("/healthz", 200);
    await want("/_headers", 404);
    // Every app zip has files like these; a visitor never needs them, and the site has them only by accident.
    await want("/gridcraft/_headers", 404); await want("/figcraft/.htaccess", 404);
    await want("/no-such-page", 404);
    await want("/..%2f..%2fpackage.json", 404);
    await want("/", 405, { method: "POST" });
    // Once showed another website as if it were this one (fixed in v0.8.0).
    const other = await want("/relay//example.com/", 404);
    if (!/^not found$/.test((await other.text()).trim())) problems.push("/relay//example.com/ wasn't answered by our own relay");
    return { problems };
  });
  await step("the relay refuses strangers", async () => {
    const problems = [], mcp = (headers) => get("/relay/mcp", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' });
    if ((await mcp({})).status !== 401) problems.push("Claude's side opened with no token");
    if ((await mcp({ authorization: `Bearer ${TOKENS.bridge}` })).status !== 401) problems.push("Claude's side opened with the page's token");
    if (await knock(site, { origin: "https://other-site.example" }) !== 403) problems.push("a page on another site could open a connection");
    if (await knock(site, { query: `?token=${TOKENS.bridge}` }) !== 403) problems.push("a token in the web address was accepted");
    if (await knock(site) !== 101) problems.push("the site's own page can't reach the relay");
    return { problems };
  });
}

// ---- the browser ----

async function checkPages(step, browser, site) {
  const cards = [...read("portal/portal.js").matchAll(/\{ slug: "/g)].length;
  for (const [route, name] of [["/", "main page"], ["/guide/", "guide"]]) for (const screen of [COMPUTER, PHONE]) {
    await step(`the ${name} on a ${screen.name}`, async () => {
      const page = await openTab(browser, site.base, route, screen, OUT), problems = [];
      try {
        await page.until('document.readyState === "complete" && document.fonts.status === "loaded"', "the page to load");
        if (route === "/") await page.until('document.querySelector("[data-ver]")?.textContent', "the app versions to show");
        problems.push(...pageProblems(await page.eval("({ text: document.body.innerText, scrollWidth: document.documentElement.scrollWidth, width: document.documentElement.clientWidth })")));
        const broken = await page.eval('[...document.images].filter((i) => { i.loading = "eager"; return i.complete && !i.naturalWidth; }).map((i) => i.getAttribute("src"))');
        problems.push(...broken.map((s) => `the picture ${s} didn't load`));
        if (route === "/") { const n = await page.eval('document.querySelectorAll(".card").length'); if (n !== cards) problems.push(`${n} app cards show, not ${cards}`); }
        // Links to other pages and files of the site. Apps that aren't in this build are left out.
        const links = await page.eval('[...new Set([...document.querySelectorAll("a[href]")].map((a) => new URL(a.href)).filter((u) => u.origin === location.origin).map((u) => u.pathname))]');
        const known = new Set([...read("portal/portal.js").matchAll(/slug: "([a-z-]+)"/g)].map((m) => `/${m[1]}/`));
        for (const l of links) if (!known.has(l) && (await fetch(site.base + l, { signal: AbortSignal.timeout(20000) })).status !== 200) problems.push(`the link to ${l} is broken`);
        await page.picture(`${screen.name}-${route === "/" ? "main" : "guide"}`);
        if (route === "/") problems.push(...await checkVersionDot(page));
        return { problems: [...problems, ...page.problems.filter((p) => !BROWSER_ASKS.test(p))] };
      } finally { await page.close(); }
    });
  }
}

// Files the browser or an app asks for that no version of the site has. Harmless, and the browser logs them.
const BROWSER_ASKS = /status of 404 \(Not Found\) (\/favicon\.ico|\/[a-z]+\/fonts\/manifest\.txt|\/effectcraft\/effectcraft-config\.json)$/;
const PANEL = '[...document.body.children].map((e) => e.shadowRoot).find((r) => r?.querySelector(".fab"))';
const inPanel = (page, code) => page.eval(`((r) => { ${code} })(${PANEL})`);
const panelSays = (page) => inPanel(page, 'return r.querySelector(".status").textContent + " " + r.querySelector(".note").textContent');

async function openApp(browser, site, app, wait = 60000) {
  const page = await openTab(browser, site.base, `/${app}/`, WINDOW, OUT);
  await page.until(PANEL, `${app} to start and show the ⦿ button`, wait);
  return page;
}
// As a person does it: press ⦿ with the mouse (so it can't be hidden under something), paste the token, Connect.
async function connect(page, token) {
  const open = await inPanel(page, 'return getComputedStyle(r.querySelector(".panel")).display !== "none"');
  if (!open) { const { x, y } = await inPanel(page, 'const b = r.querySelector(".fab").getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }'); await page.press(x, y); }
  await page.until(`getComputedStyle((${PANEL}).querySelector(".panel")).display !== "none"`, "the ⦿ panel to open", 5000);
  await inPanel(page, `r.querySelector("input[type=password]").value = ${JSON.stringify(token)}; [...r.querySelectorAll("button")].find((b) => b.textContent === "Connect agent").click();`);
}
const connected = (page) => page.until(`/connected/.test((${PANEL}).querySelector(".status").textContent) && /session/.test((${PANEL}).querySelector(".note").textContent)`, "the app to connect to the relay");

async function checkApps(step, browser, site, relay) {
  const tabs = {}, seen = {};
  const claude = await startClaude(`${site.base}/relay/mcp`);
  // Asks a tool in one app's tab.
  const ask = async (app, tool, args = {}) => {
    if (!seen[app]) throw new Error(`${app} never connected, so this couldn't be checked`);
    return claude.ask(tool, { ...args, session: seen[app] });
  };
  const run = async (app, command, params = {}) => { const r = await ask(app, "run_command", { command, params }); if (!r.ok) throw new Error(`${app} couldn't run ${command}: ${r.text.slice(0, 200)}`); return r.json; };
  const until = async (fn, what) => { for (const end = Date.now() + 15000; Date.now() < end; await sleep(400)) { const v = await fn(); if (v) return v; } throw new Error(`waited 15 seconds for ${what}`); };
  try {
    await step("a wrong bridge token is refused, and the page stops trying", async () => {
      const page = tabs.photocraft = await openApp(browser, site, "photocraft"), problems = [];
      await connect(page, "verify-wrong-token");
      await page.until(`/Wrong bridge token/.test((${PANEL}).querySelector(".note").textContent)`, "the page to say the token is wrong");
      await sleep(2500);
      const tries = relay.log().split("\n").filter((l) => /"reason":"token"/.test(l)).length;
      if (tries !== 1) problems.push(`it tried ${tries} times`);
      if (await inPanel(page, 'return r.querySelector("input[type=password]").value')) problems.push("the wrong token was left in the box");
      if ((await claude.ask("list_sessions")).json) problems.push("the relay lists a tab that was refused");
      await page.picture("wrong-token");
      return { problems };
    });
    await step("real apps start and connect to the relay", async () => {
      const problems = [];
      for (const app of APPS) {
        const page = tabs[app] ??= await openApp(browser, site, app);
        await connect(page, TOKENS.bridge); await connected(page);
        seen[app] = (await claude.ask("list_sessions")).json?.find((s) => s.app === app)?.sessionId;
        if (!seen[app]) { problems.push(`Claude can't see ${app}`); continue; }
        const says = await panelSays(page);
        if (/mismatch/.test(says)) problems.push(`${app}: ${says}`);
        const list = await ask(app, "list_commands", { filter: "file.new" });
        if (!list.ok || !/file\.new/.test(list.text)) problems.push(`${app} didn't list its commands`);
      }
      return { problems, info: APPS.join(", ") };
    });
    await step("Claude's job in GridCraft: open a file, add a total, read it back", async () => {
      const put = await ask("gridcraft", "put_file", { name: "verify.csv", base64: Buffer.from("Item,Qty\nApples,2\nPears,3\n").toString("base64") });
      if (!put.ok) return { problems: [put.text] };
      await until(async () => /Pears/.test((await ask("gridcraft", "run_command", { command: "sheet.read", params: { range: "A1:B4" } })).text), "the file to open");
      await run("gridcraft", "cell.set", { cell: "B4", value: "=SUM(B2:B3)" });
      const total = (await run("gridcraft", "sheet.read", { range: "A1:B4" })).values?.[3]?.[1], problems = total === 5 ? [] : [`2 + 3 came back as ${total}`];
      const shot = await ask("gridcraft", "get_image");
      if (!shot.image) problems.push(`no picture came back: ${shot.text.slice(0, 200)}`); else writeFileSync(path.join(OUT, "claude-gridcraft.png"), Buffer.from(shot.image.data, "base64"));
      return { problems };
    });
    await step("Claude's job across apps: draw in FigCraft, pass it over the shelf, change it in PhotoCraft", async () => {
      const problems = [];
      await run("figcraft", "file.new"); await run("figcraft", "node.create", { type: "rectangle", x: 0, y: 0, width: 240, height: 120, name: "Verify" });
      const out = await ask("figcraft", "send_file", { path: "verify-shape.png", url: "https://shelf/verify-shape.png" });
      if (!out.ok) return { problems: [`FigCraft: ${out.text}`] };
      const into = await ask("photocraft", "put_file", { url: "https://shelf/verify-shape.png" });
      if (!into.ok) return { problems: [`PhotoCraft: ${into.text}`] };
      const doc = await until(async () => (await ask("photocraft", "inspect")).json?.document, "PhotoCraft to open the picture");
      if (!/\b240\b/.test(JSON.stringify(doc)) || !/\b120\b/.test(JSON.stringify(doc))) problems.push("the picture isn't the size that was drawn");
      const before = await ask("photocraft", "get_image");
      await run("photocraft", "image.adjustments.invert");
      const after = await ask("photocraft", "get_image");
      if (!before.image || !after.image) problems.push(`no picture came back: ${(before.image ? after : before).text.slice(0, 200)}`);
      else { if (before.image.data === after.image.data) problems.push("inverting the colors changed nothing"); writeFileSync(path.join(OUT, "claude-photocraft.jpg"), Buffer.from(after.image.data, "base64")); }
      return { problems };
    });
    await step("what Claude must not do is refused", async () => {
      const problems = [], no = async (what, app, tool, args, why) => { const r = await ask(app, tool, args); if (r.ok || !why.test(r.text)) problems.push(`${what} wasn't refused as it should be: ${r.text.slice(0, 160)}`); };
      await no("quitting an app", "gridcraft", "run_command", { command: "app.quit" }, /denylist/);
      await no("quitting inside a batch", "figcraft", "run_command", { command: "command.batch", params: { commands: [{ id: "app.quit" }] } }, /denylist/);
      await no("fetching from a home network", "gridcraft", "put_file", { url: "https://192.168.1.1/a.csv" }, /private-network/);
      await no("uploading to an unlisted site", "figcraft", "send_file", { path: "verify-shape.png", url: "https://uploads.example.com/a" }, /not allowed/);
      // The page keeps its own copy of the rules, in case a relay is old or misbehaves.
      if (!await tabs.gridcraft.eval('!!window.CraftRelayDenied("app.quit", {}, "gridcraft")')) problems.push("the page's own copy of the rules lets quitting through");
      return { problems };
    });
    await step("read-only mode and Disconnect work", async () => {
      const problems = [], page = tabs.gridcraft;
      await inPanel(page, '[...r.querySelectorAll("label")].find((l) => /read-only/.test(l.textContent)).querySelector("input").click()');
      const edit = await ask("gridcraft", "run_command", { command: "cell.set", params: { cell: "A9", value: "no" } });
      if (edit.ok || !/read-only/.test(edit.text)) problems.push("an edit got through read-only mode");
      const put = await ask("gridcraft", "put_file", { name: "no.csv", base64: "YQ==" });
      if (put.ok || !/read-only/.test(put.text)) problems.push("a file got through read-only mode");
      if (!(await ask("gridcraft", "inspect")).ok) problems.push("looking is blocked too");
      await page.picture("app-gridcraft");
      await inPanel(page, '[...r.querySelectorAll("button")].find((b) => b.textContent === "Disconnect").click()');
      await until(async () => !(await claude.ask("list_sessions")).json?.some((s) => s.app === "gridcraft"), "the relay to let the tab go");
      const gone = await ask("gridcraft", "inspect").catch((e) => ({ ok: false, text: e.message }));
      if (gone.ok) problems.push("Claude could still use the tab");
      if (await page.eval('sessionStorage.getItem("craftRelayToken")')) problems.push("the token was kept after Disconnect");
      return { problems };
    });
    await step("the apps' pages had no errors and contacted nobody", async () => {
      for (const app of ["photocraft", "figcraft"]) await tabs[app]?.picture(`app-${app}`);
      return { problems: Object.entries(tabs).flatMap(([app, t]) => t.problems.filter((p) => !BROWSER_ASKS.test(p)).map((p) => `${app}: ${p}`)) };
    });
  } finally {
    await claude.stop();
    for (const t of Object.values(tabs)) await t.close().catch(() => {});
  }
}

// VectorCraft checks and runs plug-ins in a worker, whose files keep their names from version to version: a
// browser has to ask for them each time. The worker answers once its .wasm runs, so the page policy allows it.
async function checkPluginWorker(page) {
  const said = await page.eval(`(async () => {
    for (const f of ["vectorcraft-plugin-worker_loader.js", "vectorcraft-plugin-worker.js", "vectorcraft-plugin-worker_bg.wasm"]) {
      const r = await fetch(f, { method: "HEAD" });
      if (!r.ok || /immutable|max-age=[1-9]/.test(r.headers.get("cache-control") || "")) return f + ": " + r.status + ", " + r.headers.get("cache-control");
    }
    return await new Promise((done) => {
      const w = new Worker("vectorcraft-plugin-worker_loader.js");
      const end = (t) => { w.terminate(); done(t); };
      w.onmessage = () => end(""); w.onerror = (e) => end("it failed: " + (e.message || "blocked"));
      setTimeout(() => end("it didn't answer in 20 seconds"), 20000);
    });
  })()`);
  return said ? [`the plug-in worker: ${said}`] : [];
}

// EffectCraft holds one project. Opening another, by any way Claude has, would lose it for good.
async function checkProjectKept(claude, page, session) {
  const problems = [], run = (command, params = {}) => claude.ask("run_command", { command, params, session });
  const made = await run("comp.new", { name: "Verify keep", width: 320, height: 240, duration: 1, frameRate: 24 });
  if (!made.ok) return [`it couldn't make a composition: ${made.text.slice(0, 200)}`];
  const saved = await run("file.saveCopy", { path: "/verify.ecproj" });
  if (!saved.ok) problems.push(`it couldn't save a copy: ${saved.text.slice(0, 200)}`);
  for (const [command, params] of [["file.open", { path: "/verify.ecproj" }], ["file.openRecent", { index: 0 }], ["file.openDemoProject", {}], ["templates.create", { id: "lower-third" }], ["script.run", { code: "app.newProject()" }]]) {
    const r = await run(command, params);
    if (r.ok || !/denylist/.test(r.text)) problems.push(`${command} wasn't refused: ${r.text.slice(0, 160)}`);
  }
  const put = await claude.ask("put_file", { name: "verify.ecproj", base64: "YQ==", session });
  if (put.ok || !/replaces the open project/.test(put.text)) problems.push(`put_file of an .ecproj wasn't refused: ${put.text.slice(0, 160)}`);
  if (!await page.eval('!!window.CraftRelayDeniedImport("a.ecproj", null, "effectcraft")')) problems.push("the page's own copy of the rules lets an .ecproj in");
  if (!/Verify keep/.test((await run("project.summary")).text)) problems.push("the open project was lost");
  // The way that is left has to work: it adds to the open project.
  const added = await run("file.importProject", { path: "/verify.ecproj" });
  if (!added.ok) problems.push(`file.importProject doesn't work: ${added.text.slice(0, 200)}`);
  return problems;
}

// The other apps where a command could lose the open project or package for good, or crash the app with it.
// [make something, look for it, commands that must be refused, one that must work]
const KEEPS = {
  filmcraft: [["file.newBin", { name: "Verify keep" }], ["project.inspect"], [["file.newProject", { name: "x" }], ["file.open", { path: "/verify.fcproj" }], ["file.openDemoProject"], ["file.newProjectFromTemplate", { template: "/x", force: true }], ["file.import", { paths: ["/x"], replace: true }]], ["file.save", { path: "/verify.fcproj" }]],
  texturecraft: [["layer.add.paint", { name: "Verify keep" }], ["session.inspect"], [["project.sample"], ["ui.menu.invoke", { id: "project.sample" }]], null],
  materialcraft: [["file.new", { name: "Verify keep" }], ["session.inspect"], [["file.newAtomicSample"], ["ui.menu.invoke", { id: "file.newAtomicSample" }]], null],
  soundcraft: [["track.new", { name: "Verify keep" }], ["session.inspect", { detail: "full" }], [["file.export_sibelius"], ["file.send_to_sibelius"], ["file.print_score"], ["ui.menu.invoke", { path: "File > Send To... > Sibelius" }]], ["file.export_sibelius", { path: "/verify.musicxml" }]],
};
async function checkWorkKept(claude, page, session, app) {
  const problems = [], [make, look, refuse, works] = KEEPS[app], run = ([command, params = {}]) => claude.ask("run_command", { command, params, session });
  const made = await run(make);
  if (!made.ok) return [`${make[0]} doesn't work: ${made.text.slice(0, 200)}`];
  for (const c of refuse) {
    const r = await run(c);
    if (r.ok || !/denylist/.test(r.text)) problems.push(`${c[0]} wasn't refused: ${r.text.slice(0, 160)}`);
    if (!await page.eval(`!!window.CraftRelayDenied(${JSON.stringify(c[0])}, ${JSON.stringify(c[1] ?? {})}, "${app}")`)) problems.push(`the page's own copy of the rules lets ${c[0]} through`);
  }
  if (app === "filmcraft") {
    const put = await claude.ask("put_file", { name: "verify.fcproj", base64: "YQ==", session });
    if (put.ok || !/replaces the open project/.test(put.text)) problems.push(`put_file of an .fcproj wasn't refused: ${put.text.slice(0, 160)}`);
  }
  const did = works && await run(works);
  if (did && !did.ok) problems.push(`${works[0]} doesn't work: ${did.text.slice(0, 200)}`);
  if (!/Verify keep/.test((await run(look)).text)) problems.push("the open work was lost");
  return problems;
}

// --all: every other app opens, connects and lists its commands. One at a time, because some are large.
async function checkEveryApp(step, browser, site, apps) {
  const claude = await startClaude(`${site.base}/relay/mcp`);
  try {
    for (const app of apps.filter((a) => !APPS.includes(a))) await step(`${app} opens${NO_CLAUDE.has(app) ? "" : " and answers Claude"}`, async () => {
      const problems = app === "solidcraft" ? await checkSolidRetry(browser, site) : [];
      const page = NO_CLAUDE.has(app) ? await openTab(browser, site.base, `/${app}/`, WINDOW, OUT) : await openApp(browser, site, app, 120000);
      try {
        if (NO_CLAUDE.has(app)) await sleep(8000);
        else {
          if (app === "solidcraft") problems.push(...await checkSolidButton(page));
          await connect(page, TOKENS.bridge); await connected(page);
          const session = (await claude.ask("list_sessions")).json?.find((s) => s.app === app)?.sessionId;
          let list = { ok: false, text: "the relay doesn't list it" };
          // EffectCraft shows the button long before it can answer: up to a few minutes when the processor draws.
          if (session) for (const end = Date.now() + 240000; Date.now() < end; await sleep(3000)) { list = await claude.ask("list_commands", { session }); if (list.ok || !/still loading|not running yet|not ready/i.test(list.text)) break; }
          if (!list.ok || list.text.length < 200) problems.push(`no command list: ${list.text.slice(0, 200)}`);
          else if (app === "effectcraft") problems.push(...await checkProjectKept(claude, page, session));
          else if (app === "vectorcraft") problems.push(...await checkPluginWorker(page));
          else if (KEEPS[app]) problems.push(...await checkWorkKept(claude, page, session, app));
          await inPanel(page, 'r.querySelector(".fab").click()');
        }
        await page.picture(`app-${app}`);
        return { problems: [...problems, ...page.problems.filter((p) => !BROWSER_ASKS.test(p))] };
      } finally { await page.close(); }
    });
  } finally { await claude.stop(); }
}

// ---- putting it together ----

async function main(argv) {
  const odd = argv.filter((a) => !["--quick", "--all"].includes(a));
  if (odd.length) { console.log(`unknown option ${odd[0]}. Usage: node tools/verify.mjs [--quick | --all]`); return 2; }
  const results = [];
  const step = async (name, fn) => {
    let problems, info = "";
    try { ({ problems, info = "" } = await fn()); } catch (e) { problems = [e.message]; }
    results.push(!problems.length);
    console.log(`${problems.length ? "FAIL" : "PASS"}  ${name}${info ? ` (${info})` : ""}`);
    for (const p of [...new Set(problems)].slice(0, 15)) console.log(`        ${p}`);
    return !problems.length;
  };
  mkdirSync(OUT, { recursive: true });
  for (const f of readdirSync(OUT)) if (f !== "cache") rmSync(path.join(OUT, f), { recursive: true, force: true });
  const before = git("status", "--porcelain");

  const tested = await step("relay, page, header and build tests", async () => {
    if (!existsSync(path.join(ROOT, "server", "node_modules"))) return { problems: ["the relay's packages aren't installed: run  npm ci --ignore-scripts  in server/ first"] };
    const r = spawnSync("npm test", { cwd: path.join(ROOT, "server"), shell: true, encoding: "utf8", maxBuffer: 1 << 28, timeout: 300000 });
    const passed = [...(r.stdout ?? "").matchAll(/^(\d+) passed/gm)].reduce((n, m) => n + Number(m[1]), 0);
    return { problems: r.status === 0 ? [] : [...r.stdout.split("\n").filter((l) => /✗|error TS/.test(l)).map((l) => l.trim()), r.error ? "the tests didn't finish in 5 minutes" : "run  npm test  in server/ for the details"], info: `${passed} passed` };
  });
  await step("the tests of the hook and of this check", async () => {
    const problems = [];
    for (const f of ["test-hook.mjs", "test-verify.mjs"]) {
      const r = spawnSync(process.execPath, [path.join(ROOT, "tools", f)], { cwd: ROOT, encoding: "utf8" });
      if (r.status !== 0) problems.push(...r.stdout.split("\n").filter((l) => /✗/.test(l)).map((l) => l.trim()), `run  node tools/${f}  for the details`);
    }
    return { problems };
  });
  await checkFiles(step);

  if (argv.includes("--quick")) console.log("SKIP  the real site, relay and apps (--quick)");
  else if (!tested) console.log("SKIP  the real site, relay and apps (the relay has to pass its tests first)");
  else {
    let site, relay, browser;
    const dir = mkdtempSync(path.join(tmpdir(), "craft-verify-"));
    const every = [...read("Dockerfile").matchAll(/^\s+fetch ([a-z-]+)\s/gm)].map((m) => m[1]), apps = argv.includes("--all") ? every : APPS;
    // From here on this program itself may only talk to this computer (the build above it runs on its own).
    const realFetch = globalThis.fetch, outside = [];
    globalThis.fetch = (to, o) => { const u = new URL(to?.url ?? to); if (u.hostname !== "127.0.0.1") { outside.push(u.host); throw new Error(`blocked by tools/verify.mjs: ${u.host}`); } return realFetch(to, o); };
    try {
      const built = await step("the site builds with the real publish scripts", async () => { buildSite(dir, apps); return { problems: [], info: `${apps.length} of ${every.length} apps` }; });
      if (built) {
        site = await startSite(path.join(dir, "site"), path.join(dir, "assets"));
        relay = await startRelay(site.base); site.env.RELAY_ORIGIN = relay.url;
        await checkAnswers(step, site, apps);
        if (await step("Chrome or Edge is installed", async () => ({ problems: findBrowser() ? [] : ["neither was found, so nothing was checked in a browser"] }))) {
          browser = await startBrowser();
          await checkPages(step, browser, site);
          await checkApps(step, browser, site, relay);
          if (argv.includes("--all")) await checkEveryApp(step, browser, site, apps);
        }
        await step("the relay kept secrets out of its log and contacted nobody", async () => {
          const log = relay.log(), problems = [];
          if (Object.values(TOKENS).some((t) => log.includes(t)) || log.includes("verify-wrong-token")) problems.push("a token is in the log");
          if (/verify-shape|verify\.csv|Apples|SUM\(/.test(log)) problems.push("a file name or its contents are in the log");
          if (!relay.running()) problems.push("the relay stopped by itself");
          problems.push(...log.split("\n").filter((l) => /VERIFY-OUTSIDE/.test(l)).map((l) => `it tried to reach ${l.replace("VERIFY-OUTSIDE ", "")}`), ...outside.map((h) => `the site tried to reach ${h}`));
          return { problems };
        });
      }
    } catch (e) { await step("the site and relay start", async () => ({ problems: [e.message] })); } finally {
      globalThis.fetch = realFetch;
      await browser?.stop(); await relay?.stop(); await site?.stop();
      rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    }
  }
  await step("your own files are untouched", async () => ({ problems: git("status", "--porcelain") === before ? [] : ["something in the repo changed while this ran"] }));

  if (!argv.includes("--quick")) console.log("\nPictures: .verify/");
  const failed = results.filter((ok) => !ok).length;
  console.log(failed ? `\n${failed} check(s) failed.` : "\nEverything checked passed.");
  return failed ? 1 : 0;
}

const same = (a, b) => realpathSync(a).toLowerCase() === realpathSync(b).toLowerCase();
if (process.argv[1] && same(process.argv[1], fileURLToPath(import.meta.url))) process.exit(await main(process.argv.slice(2)));
