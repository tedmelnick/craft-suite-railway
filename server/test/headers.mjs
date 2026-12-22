/* The site's security headers live in three places (nginx on Railway, the
 * Cloudflare Worker, and the Cloudflare static-asset _headers file written by
 * split_assets.py). This checks they are all present and identical, that the
 * main page and guide enforce their CSP everywhere, that the app pages enforce
 * theirs on Cloudflare (Railway only redirects those, so it stays report-only
 * there), and that the main page has no inline script. worker.mjs runs the
 * Cloudflare code itself. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

// CRLF → LF: on Windows, git checks files out with CRLF line endings.
const root = (p) => readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), "utf8").replace(/\r\n/g, "\n");
let passed = 0, failed = 0;
function ok(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

const COMMON = ["X-Frame-Options", "Referrer-Policy", "Strict-Transport-Security",
  "X-Content-Type-Options", "Cross-Origin-Opener-Policy", "Cross-Origin-Embedder-Policy"];
// The main page and guide have their own nginx block with an ENFORCED CSP;
// every other site location keeps the report-only one.
const PORTAL_LOCATION = "~ ^/(guide/)?(index\\.html)?$";

// nginx: every location that sets headers must set all of them, same values.
const nginx = root("nginx/templates/default.conf.template");
const blocks = [...nginx.matchAll(/location\s+([^{]+)\{([\s\S]*?)\n    \}/g)];
const values = {};
let complete = true;
let portalCsp = null, portalSeen = false, enforcedElsewhere = [];
for (const [, where, body] of blocks) {
  const hdrs = Object.fromEntries([...body.matchAll(/add_header\s+([\w-]+)\s+"([^"]*)"\s+always;/g)].map((m) => [m[1], m[2]]));
  if (!Object.keys(hdrs).length || where.trim() === "/relay/") continue;
  const isPortal = where.trim() === PORTAL_LOCATION;
  if (isPortal) { portalSeen = true; portalCsp = hdrs["Content-Security-Policy"] ?? null; }
  else if ("Content-Security-Policy" in hdrs) enforcedElsewhere.push(where.trim());
  const want = isPortal ? COMMON : [...COMMON, "Content-Security-Policy-Report-Only"];
  for (const h of want) {
    if (!(h in hdrs)) { complete = false; console.log(`    missing ${h} in location ${where.trim()}`); continue; }
    if (values[h] !== undefined && values[h] !== hdrs[h]) { complete = false; console.log(`    ${h} differs in ${where.trim()}`); }
    values[h] = hdrs[h];
  }
}
ok("nginx: every site location sends all security headers, same values", complete && blocks.length >= 5, `${blocks.length} blocks`);
ok("nginx: server_tokens off", /server_tokens off;/.test(nginx));
ok("nginx: the main page and guide have their own block with an enforced CSP", portalSeen && !!portalCsp, String(portalCsp));
ok("nginx: that block comes before the index.html and directory-root blocks (regex order decides)",
  nginx.indexOf(PORTAL_LOCATION) > -1 && nginx.indexOf(PORTAL_LOCATION) < nginx.indexOf("location ~ (^|/)index\\.html$") && nginx.indexOf(PORTAL_LOCATION) < nginx.indexOf("location ~ /$"));
ok("nginx: no app location has an enforced CSP (they only redirect)", enforcedElsewhere.length === 0, enforcedElsewhere.join(", "));
ok("main-page CSP allows no inline script and no outside hosts", !!portalCsp && /script-src 'self';/.test(portalCsp) && !/unsafe-eval|https:|\*/.test(portalCsp));
// The regex must match exactly the four main-page paths and no app path.
const portalRe = /^\/(guide\/)?(index\.html)?$/;
ok("main-page block matches /, /index.html, /guide/, /guide/index.html and nothing else",
  ["/", "/index.html", "/guide/", "/guide/index.html"].every((p) => portalRe.test(p)) &&
  !["/pdfcraft/", "/pdfcraft/index.html", "/portal.js", "/guide/x.png", "/relay/mcp"].some((p) => portalRe.test(p)));
ok("nginx template has no $ in header values (envsubst would mangle it)", !Object.values(values).some((v) => v.includes("$")));

// Worker
const worker = root("cloudflare/worker.js");
const workerCsp = worker.match(/const CSP_REPORT_ONLY = "([^"]+)"/)?.[1];
ok("worker: CSP matches nginx", workerCsp === values["Content-Security-Policy-Report-Only"], workerCsp);
for (const h of ["X-Frame-Options", "Referrer-Policy", "Strict-Transport-Security"]) {
  const v = worker.match(new RegExp(`h\\.set\\("${h}", "([^"]+)"\\)`))?.[1];
  ok(`worker: ${h} matches nginx`, v === values[h], v);
}
ok("worker: CSP header is report-only", /h\.set\("Content-Security-Policy-Report-Only", CSP_REPORT_ONLY\)/.test(worker) && !/"Content-Security-Policy",/.test(worker));

// split_assets.py (_headers for static assets)
const split = root("cloudflare/split_assets.py");
const splitCsp = [...split.match(/CSP_REPORT_ONLY = \(([\s\S]*?)\)\n/)[1].matchAll(/"([^"]*)"/g)].map((m) => m[1]).join("");
ok("_headers: CSP matches nginx", splitCsp === values["Content-Security-Policy-Report-Only"], splitCsp);
const splitPortal = [...split.match(/CSP_PORTAL = \(([\s\S]*?)\)\n/)[1].matchAll(/"([^"]*)"/g)].map((m) => m[1]).join("");
ok("_headers: main-page CSP matches nginx's", splitPortal === portalCsp, splitPortal);
ok("_headers: the main page and guide have their own enforced CSP", /PORTAL_PATHS = \("\/", "\/index\.html", "\/guide\/\*"\)/.test(split));
for (const h of ["X-Frame-Options", "Referrer-Policy", "Strict-Transport-Security"]) {
  const v = split.match(new RegExp(`"  ${h}: ([^\\\\"]+)\\\\n"`))?.[1];
  ok(`_headers: ${h} matches nginx`, v === values[h], v);
}

const splitApp = [...(split.match(/CSP_APP = \(([\s\S]*?)\)\n/)?.[1] ?? "").matchAll(/"([^"]*)"/g)].map((m) => m[1]).join("");
ok("_headers: the apps' enforced CSP is the report-only one plus script hashes and a local relay",
  splitApp.replace("{hashes}", "").replace(" http://localhost:* ws://localhost:* http://127.0.0.1:* ws://127.0.0.1:*", "") === splitCsp && splitApp.includes("{hashes}"), splitApp);
ok("_headers: the apps' enforced CSP allows no unlisted inline script and no eval", !!splitApp && !/script-src[^;]*('unsafe-inline'|'unsafe-eval')/.test(splitApp));

// Main page: no inline script or inline event handlers (they would break once CSP is enforced).
const portal = root("portal/index.html");
ok("main page: no inline <script> blocks", !/<script(?![^>]*\bsrc=)[^>]*>/.test(portal));
ok("main page: no inline on…= handlers", !/\son[a-z]+=["']/.test(portal) && !/\son[a-z]+=\\?"/.test(root("portal/portal.js")));
ok("guide: no inline <script> blocks", !/<script(?![^>]*\bsrc=)[^>]*>/.test(root("portal/guide/index.html")));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
