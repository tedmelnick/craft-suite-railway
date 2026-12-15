/* send_file / put_file URL rules, checked in two places:
 *  - the relay (src/urlpolicy.ts, built to dist/urlpolicy.js)
 *  - the page (bridge/loader.js urlProblem), the second line of defence
 * Both must refuse the same local/private/plain-http addresses. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { checkTransferUrl, parseAllowHosts } from "../dist/urlpolicy.js";

let passed = 0, failed = 0;
function ok(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

// Pull urlProblem out of the bridge source and evaluate it on its own.
const loader = readFileSync(fileURLToPath(new URL("../../bridge/loader.js", import.meta.url)), "utf8").replace(/\r\n/g, "\n");
const src = loader.match(/function urlProblem\(raw\) \{[\s\S]*?\n  \}\n/);
if (!src) { console.log("  ✗ urlProblem not found in bridge/loader.js"); process.exit(1); }
const urlProblem = new Function(`${src[0]}; return urlProblem;`)();

const refused = [
  "http://example.com/a.png",            // plain http
  "ftp://example.com/a.png",
  "https://localhost:8080/x",
  "https://127.0.0.1/x",
  "https://192.168.1.1/admin",
  "https://10.0.0.5/x",
  "https://172.20.1.1/x",
  "https://169.254.169.254/latest/meta-data",
  "https://100.100.1.1/x",               // carrier-grade NAT / Tailscale
  "https://0.0.0.0/x",
  "https://3232235777/x",                // 192.168.1.1 written as a number
  "https://0xc0a80101/x",                // 192.168.1.1 in hex
  "https://router.local/x",
  "https://nas.lan/x",
  "https://printer/x",                   // single-label name
  "https://user:pw@example.com/x",
];
for (const u of refused) {
  const relay = checkTransferUrl(u);
  ok(`relay refuses ${u}`, !relay.ok, JSON.stringify(relay));
  if (!u.startsWith("ftp")) ok(`page refuses ${u}`, urlProblem(u) !== null);
}
for (const u of ["https://[::1]/x", "https://[fd00::1]/x", "https://[fe80::1]/x", "https://[::ffff:192.168.1.1]/x"]) {
  ok(`relay refuses ${u}`, !checkTransferUrl(u).ok);
  ok(`page refuses ${u}`, urlProblem(u) !== null);
}

const allowed = [
  "https://example.com/a.png",
  "https://bucket.s3.amazonaws.com/up.png?X-Amz-Signature=abc",
  "https://8.8.8.8/x",
];
for (const u of allowed) {
  const r = checkTransferUrl(u);
  ok(`relay allows ${u}`, r.ok && !r.allowListed, JSON.stringify(r));
  ok(`page allows ${u}`, urlProblem(u) === null, urlProblem(u) ?? "");
}
const shelf = checkTransferUrl("https://shelf/clip.mp4");
ok("relay allows the shared shelf", shelf.ok && shelf.shelf);

// URL_ALLOW_HOSTS: a deliberate local receiver, http included.
const hosts = parseAllowHosts(" localhost:8765 , NAS.lan ");
ok("allow-list parsing trims and lower-cases", hosts.join(",") === "localhost:8765,nas.lan", hosts.join(","));
let r = checkTransferUrl("http://localhost:8765/upload", hosts);
ok("allow-listed host:port passes, marked allowListed", r.ok && r.allowListed, JSON.stringify(r));
r = checkTransferUrl("http://localhost:9999/upload", hosts);
ok("same host on another port is still refused", !r.ok);
r = checkTransferUrl("https://nas.lan/share", hosts);
ok("allow-listed host name passes", r.ok && r.allowListed);
r = checkTransferUrl("file:///etc/passwd", ["localhost"]);
ok("allow-list never allows non-http schemes", !r.ok);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
