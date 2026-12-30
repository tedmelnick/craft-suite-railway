/* The Cloudflare side of the site: worker.js run with a fake bucket and relay,
 * split_assets.py run on a small fake site. Checks that no answer goes out
 * without the security headers and that every app page enforces a
 * Content-Security-Policy allowing just the inline scripts it has. */
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import worker from "../../cloudflare/worker.js";

let passed = 0, failed = 0;
function ok(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}
const here = (p) => fileURLToPath(new URL(`../../${p}`, import.meta.url));

// ---------- worker.js ----------
const SECURITY = ["X-Frame-Options", "Referrer-Policy", "Strict-Transport-Security", "X-Content-Type-Options",
  "Cross-Origin-Opener-Policy", "Cross-Origin-Embedder-Policy", "Content-Security-Policy-Report-Only"];
const missing = (res) => SECURITY.filter((h) => !res.headers.get(h));
const files = { "photocraft/index.html": "<p>app</p>", "photocraft/index.html.gz": "gz", "photocraft/a_bg.wasm": "wasm", "index.html": "<p>main</p>",
  "solidcraft/solidcraft-web-115cee24b000d1af_bg.wasm": "wasm", "solidcraft/sw.js": "sw", "solidcraft/compute-worker.js": "cw" };
const SITE = {
  get: async (k) => (k in files ? { body: files[k], httpEtag: '"e"' } : null),
  head: async (k) => (k in files ? {} : null),
};
const env = { SITE, RELAY_ORIGIN: "https://relay.example" };
const ask = (path, init) => worker.fetch(new Request("https://suite.example" + path, init), env);

let r = await ask("/healthz");
ok("/healthz: ok, with every security header", r.status === 200 && (await r.text()) === "ok\n" && !missing(r).length, missing(r).join(", "));

const realFetch = globalThis.fetch;
let asked;
globalThis.fetch = async (req) => { asked = req.url; return new Response('{"a":1}', { status: 401, headers: { "Content-Type": "application/json", "X-Relay": "kept" } }); };
r = await ask("/relay/mcp?x=1");
ok("/relay/: forwarded to the relay", asked === "https://relay.example/mcp?x=1", asked);
ok("/relay/: every security header added", !missing(r).length, missing(r).join(", "));
ok("/relay/: status, body and the relay's own headers unchanged",
  r.status === 401 && r.headers.get("X-Relay") === "kept" && r.headers.get("Content-Type") === "application/json" && (await r.text()) === '{"a":1}');
for (const trick of ["/relay//evil.example/x", "/relay/\\evil.example/x", "/relay///evil.example/x", "/relay/https://evil.example/x"]) {
  asked = null; await ask(trick);
  ok(`${trick}: only ever reaches the relay`, !asked || new URL(asked).host === "relay.example", asked);
}
const socket = { status: 101, webSocket: {}, headers: new Headers() };
globalThis.fetch = async () => socket;
r = await ask("/relay/bridge");
ok("/relay/: a WebSocket answer is passed through untouched", r === socket);
globalThis.fetch = realFetch;

for (const [what, path, init, status] of [["405", "/x", { method: "POST" }, 405], ["404", "/nope", {}, 404], ["the .wasm files", "/photocraft/a_bg.wasm", {}, 200], ["folder redirects", "/photocraft", {}, 301]]) {
  r = await ask(path, init);
  ok(`${what}: every security header`, r.status === status && !missing(r).length, `${r.status} ${missing(r).join(", ")}`);
}
// Pages are static assets with an enforced policy; the Worker must not hand out a copy without it.
for (const odd of ["/photocraft/index%2Ehtml", "//photocraft/", "/photocraft/index.htm%6C?agent=1"]) {
  r = await ask(odd);
  ok(`${odd}: sent to the real page, not served`, r.status === 301 && r.headers.get("Location")?.startsWith("https://suite.example/photocraft/") && !r.headers.get("Location").includes("index"), `${r.status} ${r.headers.get("Location")}`);
}
r = await ask("/photocraft/");
ok("the real page's address never loops through the Worker", r.status === 404, String(r.status));

// ---------- split_assets.py ----------
const python = ["python3", "python", "py"].find((p) => { const t = spawnSync(p, ["-c", "print('ok')"], { encoding: "utf8" }); return t.status === 0 && t.stdout.trim() === "ok"; });
ok("Python is installed", !!python);
const tmp = mkdtempSync(join(tmpdir(), "craft-split-"));
/** Runs split_assets.py on a site with one app page (and any extra ones); returns its _headers rules by path. */
function split(html, extra = {}) {
  const site = join(tmp, "site"), out = join(tmp, "out");
  rmSync(site, { recursive: true, force: true });
  for (const d of ["photocraft", "guide"]) mkdirSync(join(site, d), { recursive: true });
  writeFileSync(join(site, "index.html"), "<p>main</p>");
  writeFileSync(join(site, "guide", "index.html"), "<p>guide</p>");
  writeFileSync(join(site, "photocraft", "index.html"), html);
  for (const [name, text] of Object.entries(extra)) {
    const f = join(site, "photocraft", name);
    mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, text);
  }
  const run = spawnSync(python, ["-I", here("cloudflare/split_assets.py"), site, out], { encoding: "utf8" });
  if (run.status !== 0) return { error: run.stderr };
  const rules = {};
  for (const block of readFileSync(join(out, "_headers"), "utf8").replace(/\r\n/g, "\n").split("\n\n")) {
    const [path, ...lines] = block.trim().split("\n");
    rules[path] = lines.map((l) => l.trim());
  }
  return { rules };
}
const cached = async (p) => (await ask(p)).headers.get("Cache-Control");
ok("SolidCraft: only its content-hashed files are cached for a year, never its offline worker",
  /immutable/.test(await cached("/solidcraft/solidcraft-web-115cee24b000d1af_bg.wasm")) && (await cached("/solidcraft/sw.js")) === "no-cache" && (await cached("/solidcraft/compute-worker.js")) === "no-cache");
// Upstream asks for this: the page refuses an old plug-in worker, and plug-ins then stop working.
const VECTOR = { hashed: ["vectorcraft-web-f7e54b34a5fef7fa.js", "vectorcraft-web-f7e54b34a5fef7fa_bg.wasm", "snippets/eframe-d31a8450ea12dfc1/inline0.js"], plain: ["vectorcraft-plugin-worker.js", "vectorcraft-plugin-worker_loader.js", "vectorcraft-plugin-worker_bg.wasm"] };
for (const n of [...VECTOR.hashed, ...VECTOR.plain]) files[`vectorcraft/${n}`] = "x";
const each = async (names, want) => { for (const n of names) if (!want(await cached(`/vectorcraft/${n}`))) return n; return ""; };
let wrong = await each(VECTOR.hashed, (c) => /immutable/.test(c)) || await each(VECTOR.plain, (c) => c === "no-cache");
ok("VectorCraft: its hashed files are cached for a year, its plug-in worker is checked each time", !wrong, wrong);
const long = readFileSync(here("nginx/templates/default.conf.template"), "utf8").match(/location ~ (\S+) \{\s*add_header Cache-Control "public, max-age=31536000, immutable"/)?.[1];
wrong = VECTOR.hashed.find((n) => !new RegExp(long).test(`/vectorcraft/${n}`)) || VECTOR.plain.find((n) => new RegExp(long).test(`/vectorcraft/${n}`));
ok("... nginx agrees", !!long && !wrong, wrong || long);
const sha = (s) => `'sha256-${createHash("sha256").update(s).digest("base64")}'`;
const A = "\n  import x from './a.js';\n  if (1 < 2 && '</p>') x();\n", B = " window.two = 'é'; ";
const page = (a = A) => `<!doctype html><html><head><script type="module">${a}</script></head><body><p>hi</p><script>${B}</script><script src="/bridge/loader.js" defer></script></body></html>`;

let s = split(page());
const vector = split(page(), Object.fromEntries([...VECTOR.hashed, ...VECTOR.plain].map((n) => [`../vectorcraft/${n}`, "x"]))).rules ?? {};
wrong = VECTOR.hashed.find((n) => !vector[`/vectorcraft/${n}`]) || VECTOR.plain.find((n) => vector[`/vectorcraft/${n}`]);
ok("... and so does _headers", !wrong, wrong);
const csp = (path) => s.rules?.[path]?.find((l) => l.startsWith("Content-Security-Policy: ")) ?? "";
ok("app page: an enforced policy on /app/ and /app/index.html", !!csp("/photocraft/") && csp("/photocraft/") === csp("/photocraft/index.html"), s.error);
ok("app page: the report-only policy is taken off", s.rules?.["/photocraft/"]?.includes("! Content-Security-Policy-Report-Only"));
const scriptSrc = csp("/photocraft/").match(/script-src ([^;]*);/)?.[1] ?? "";
ok("app page: allows exactly its two inline scripts", scriptSrc === `'self' 'wasm-unsafe-eval' ${sha(A)} ${sha(B)}`, scriptSrc);
ok("app page: a relay on the visitor's own PC still works", ["http://localhost:*", "ws://localhost:*", "http://127.0.0.1:*", "ws://127.0.0.1:*"].every((h) => csp("/photocraft/").match(/connect-src ([^;]*);/)?.[1].split(" ").includes(h)));
ok("main page and guide keep their stricter policy", ["/", "/guide/*"].every((p) => /script-src 'self';/.test(s.rules?.[p]?.join(" ") ?? "")));
const lf = csp("/photocraft/");
s = split(page().replace(/\n/g, "\r\n"));
ok("Windows line endings give the same hashes (browsers hash the LF form)", !!lf && csp("/photocraft/") === lf);
s = split(page(A + "// new version"));
ok("a changed script gets a new hash by itself", !!csp("/photocraft/") && csp("/photocraft/") !== lf);
for (const [what, html] of [["an inline onclick=", page().replace("<p>", '<p onclick="x()">')], ["a script from another site", page().replace("/bridge/loader.js", "https://cdn.example/x.js")]]) {
  s = split(html);
  ok(`${what} stops the build (the policy would break it)`, /would block/.test(s.error ?? ""), s.error);
}
// Cloudflare serves about.html at /photocraft/about, so that address needs the policy too.
s = split(page(), { "about.html": page(A + "// about") });
ok("another app page: the enforced policy covers its address with and without .html",
  !!csp("/photocraft/about") && csp("/photocraft/about") === csp("/photocraft/about.html") && csp("/photocraft/about") !== csp("/photocraft/") &&
  ["/photocraft/about", "/photocraft/about.html"].every((p) => s.rules?.[p]?.includes("! Content-Security-Policy-Report-Only")), s.error);
s = split(page(), { "about us.html": page() });
ok("a page name _headers can't match for sure stops the build", /rename it/.test(s.error ?? ""), s.error);
rmSync(tmp, { recursive: true, force: true });

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
