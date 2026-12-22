/* Build hardening checks: every app zip has a pinned SHA-256, GitHub Actions
 * are pinned to commits, and secrets files are ignored by git. */
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

// CRLF → LF: on Windows, git checks files out with CRLF line endings.
const root = (p) => readFileSync(fileURLToPath(new URL(`../../${p}`, import.meta.url)), "utf8").replace(/\r\n/g, "\n");
let passed = 0, failed = 0;
function ok(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

const docker = root("Dockerfile");
const args = Object.fromEntries([...docker.matchAll(/^ARG ([A-Z0-9_]+)="?([^"\n]*)"?$/gm)].map((m) => [m[1], m[2]]));
const fetches = [...docker.matchAll(/^\s+fetch ([a-z-]+)\s+"\$\{(\w+)\}" "\$\{(\w+)\}"(?: "\$\{(\w+)\}")?/gm)];
ok("Dockerfile fetches 16 apps", fetches.length === 16, String(fetches.length));
const unpinned = fetches.filter((m) => !m[4] || !/^[0-9a-f]{64}$/.test(args[m[4]] ?? "")).map((m) => m[1]);
ok("every app zip has a SHA-256 pinned", unpinned.length === 0, unpinned.join(", "));
ok("the fetch step checks the SHA-256", /sha256sum -c -/.test(docker) && /no SHA-256 pinned/.test(docker));

const wfDir = fileURLToPath(new URL("../../.github/workflows/", import.meta.url));
const loose = [];
for (const f of readdirSync(wfDir).filter((f) => f.endsWith(".yml"))) {
  for (const m of readFileSync(wfDir + f, "utf8").replace(/\r\n/g, "\n").matchAll(/uses:\s*([^\s#]+)/g)) {
    if (!/@[0-9a-f]{40}$/.test(m[1])) loose.push(`${f}: ${m[1]}`);
  }
}
ok("GitHub Actions are pinned to full commit SHAs", loose.length === 0, loose.join("; "));
const bcw = root(".github/workflows/build-craft-web.yml");
ok("build-craft-web: read-only by default, write only in the build job",
  /^permissions:\n  contents: read$/m.test(bcw) && /^  build:\n(?:.*\n){0,3}    permissions:\n      contents: write$/m.test(bcw));

ok("server Dockerfile installs with npm ci (lockfile versions)", /RUN npm ci\b/.test(root("server/Dockerfile")) && !/npm install/.test(root("server/Dockerfile")));
const froms = [...docker.matchAll(/^FROM\s+(\S+)/gm)].map((m) => m[1]);
ok("site Dockerfile: every base image pinned to a digest", froms.length >= 2 && froms.every((f) => /@sha256:[0-9a-f]{64}$/.test(f)), froms.join(", "));
// 1.31.11 and 1.30.9 are the first with every fix listed on nginx.org on Dec 22, 2026.
const ng = (docker.match(/^FROM nginx:(\d+)\.(\d+)\.(\d+)-alpine@/m) ?? []).slice(1).map(Number);
ok("site Dockerfile: nginx names its exact version, 1.31.11 or newer (or 1.30.9+)",
  ng.length === 3 && (ng[0] > 1 || ng[1] > 31 || (ng[1] === 31 && ng[2] >= 11) || (ng[1] === 30 && ng[2] >= 9)), ng.join("."));
ok("Cloudflare: old versions have no public preview address", /^preview_urls = false$/m.test(root("cloudflare/wrangler.toml").split(/^\[/m)[0]));
const dep = root(".github/dependabot.yml");
ok("Dependabot covers the relay's npm, the root npm, Actions and both Dockerfiles",
  /package-ecosystem: "npm"\n\s+directory: "\/server"/.test(dep) && /package-ecosystem: "npm"\n\s+directory: "\/"/.test(dep) &&
  /package-ecosystem: "github-actions"/.test(dep) && /package-ecosystem: "docker"\n\s+directories: \["\/", "\/server"\]/.test(dep));
const gi = root(".gitignore").split(/\r?\n/);
ok(".gitignore covers .env files and keys", [".env", ".env.*", "*.pem", "*.key"].every((p) => gi.includes(p)));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
