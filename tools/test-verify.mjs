/* Tests the parts of tools/verify.mjs that only read text: node tools/test-verify.mjs
 * They must catch a planted problem, or a PASS from /verify would mean nothing. */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { outOfStep, pageProblems, privateText, unknownHosts } from "./verify.mjs";
import { headersFor, parseHeaders } from "./verify-kit.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
let passed = 0, failed = 0;
function ok(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

// Built from pieces, so this file doesn't hold anything shaped like a secret itself.
const secret = { "a GitHub token": "ghp_" + "a1B2".repeat(9), "an AI key": "sk-" + "or-v1-" + "0a1b".repeat(8),
  "a filled-in relay token": "MCP_TOKEN" + "=" + "Zk39".repeat(10), "a project ID": ["1b2c3d4e", "aaaa", "4bbb", "8ccc", "123456789abc"].join("-"),
  "an email address": "someone" + "@" + "gmail.com", "a personal folder": "C:" + "\\Users\\" + "someone\\x.txt", "a private key": "-----BEGIN " + "PRIVATE KEY-----" };
for (const [what, text] of Object.entries(secret)) ok(`${what} is caught`, privateText(`x ${text} y`).length === 1, JSON.stringify(privateText(text)));
ok("placeholders and made-up values are fine", privateText('MCP_TOKEN=<your token> BRIDGE_TOKEN: ${secrets.X} MCP_TOKEN = "test-mcp-token-0123456789" me@example.com').length === 0);

ok("a new web address is caught", unknownHosts('fetch("https://tracker.evil-stats.net/x")').join() === "tracker.evil-stats.net");
ok("an address dressed up as a known one is caught", unknownHosts("https://github.com.evil.net/ https://constructor.io").length === 2);
ok("known addresses and examples are fine", unknownHosts("https://github.com/x http://127.0.0.1:80 https://uploads.example.com wss://relay.example").length === 0);

const names = ["Dockerfile", ".github/craft-web-builds.json", "bridge/adapters.js", "bridge/loader.js", "portal/portal.js", "portal/index.html",
  "portal/guide/index.html", "portal/site-version.json", "server/src/index.ts", "README.md", "CHANGELOG.md", "package.json", "package-lock.json"];
const files = Object.fromEntries(names.map((f) => [f, readFileSync(join(ROOT, f), "utf8").replace(/\r\n/g, "\n")]));
ok("the repo as it is agrees with itself", outOfStep(files).length === 0, outOfStep(files).join("; "));
const change = (name, f, from, to, want) => {
  const text = files[f].replace(from, to);
  const found = outOfStep({ ...files, [f]: text });
  ok(name, text !== files[f] && found.some((p) => want.test(p)), found.join("; ") || "nothing was found");
};
change("a relay version raised in one place is caught", "server/src/index.ts", /RELAY_VERSION = \d+/, "RELAY_VERSION = 999", /relay says/);
change("an app updated only in the Dockerfile is caught", "Dockerfile", /GRIDCRAFT_VERSION=.*/, "GRIDCRAFT_VERSION=9.9.9", /gridcraft is 9\.9\.9/);
change("an app its adapter doesn't accept is caught", "bridge/adapters.js", '"0.16.0-main", "0.19", "0.20"', '"0.19"', /gridcraft: its adapter/);
change("a SolidCraft version its adapter doesn't accept is caught", "bridge/adapters.js", 'versions: ["0.70", "0.77"]', 'versions: ["0.60"]', /solidcraft: its adapter/);
change("an app without a card is caught", "portal/portal.js", 'slug: "gridcraft"', 'slug: "gridcraftt"', /gridcraft has no card/);
change("a wrong app count is caught", "portal/index.html", "Seventeen", "Sixteen", /portal\/index\.html doesn't say/);
change("a version dot left behind is caught", "portal/site-version.json", /"version": "[^"]+"/, '"version": "0.0.1"', /site-version/);
change("a version without release notes is caught", "CHANGELOG.md", `## [${JSON.parse(files["package.json"]).version}]`, "## [0.0.1]", /CHANGELOG/);

const page = "Independent project. Created by Derek Cheung. " + "words ".repeat(60);
ok("a good page passes", pageProblems({ text: page, scrollWidth: 390, width: 390 }).length === 0);
ok("sideways scrolling, broken text and a lost credit are caught", pageProblems({ text: page.replace("Derek Cheung", "undefined"), scrollWidth: 500, width: 390 }).length === 3);

const rules = parseHeaders("/*\n  X-A: 1\n  X-B: 2\n\n/app/\n  ! X-B\n  X-C: 3\n");
ok("the stand-in reads Cloudflare's _headers file", JSON.stringify(headersFor(rules, "/app/")) === '{"x-a":"1","x-c":"3"}' && JSON.stringify(headersFor(rules, "/z")) === '{"x-a":"1","x-b":"2"}');

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
