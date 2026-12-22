/* send_file / put_file URL rules, checked in two places:
 *  - the relay (src/urlpolicy.ts, built to dist/urlpolicy.js)
 *  - the page (bridge/loader.js urlProblem), the second line of defence
 * Both must refuse the same local/private/plain-http addresses. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as policy from "../dist/urlpolicy.js";

const { checkTransferUrl, parseAllowHosts, checkResolved, sendAllowed } = policy;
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
  "https://localhost./x",                // a trailing dot is the same name
  "https://nas.local./x",
  "https://printer./x",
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

// send_file: only listed sites, nothing by default.
const may = (u, csv) => sendAllowed?.(new URL(u), parseAllowHosts(csv));
ok("send_file: nothing is allowed by default", may("https://example.com/x", "") === false);
ok("send_file: a listed host is allowed", may("https://up.example.com/x", "up.example.com") === true);
ok("send_file: a listed host doesn't allow its neighbours", may("https://evil-example.com/x", "example.com, *.example.com") === false && may("https://a.example.com/x", "example.com") === false);
ok("send_file: *.example.com covers subdomains", may("https://a.b.example.com/x", "*.example.com") === true);
ok("send_file: another port must be listed", may("https://example.com:8443/x", "example.com") === false && may("https://example.com:8443/x", "example.com:8443") === true);
ok("send_file: * allows any public host", may("https://example.com/x", "*") === true);

// Public names that point at private addresses (the lookup is faked here).
const resolved = (addrs, ms) => checkResolved?.(new URL("https://files.example.com/x"), async () => { if (addrs instanceof Error) throw addrs; if (ms) await new Promise((res) => setTimeout(res, ms)); return addrs; }, 100);
ok("a name with public addresses passes", (await resolved(["93.184.216.34", "2606:2800:220:1::1"])) === null);
for (const a of ["192.168.1.10", "127.0.0.1", "100.100.1.1", "::1", "fd00::5", "fe80::1", "::ffff:10.0.0.1", "64:ff9b::a00:1"]) {
  const p = await resolved(["93.184.216.34", a]);
  ok(`a name that also points to ${a} is refused`, typeof p === "string", String(p));
}
ok("a name that can't be looked up is refused", typeof (await resolved(new Error("ENOTFOUND"))) === "string");
ok("a lookup that hangs is refused", typeof (await resolved(["93.184.216.34"], 400)) === "string");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
