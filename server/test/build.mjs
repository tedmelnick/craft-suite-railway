/* Build hardening checks: every app zip has a pinned SHA-256, GitHub Actions
 * are pinned to commits, app builds use pinned tools and never run outside code
 * in a job that can write to the repo, both Dockerfiles pin their images, and
 * secrets files are ignored by git. */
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
const fetches = [...docker.matchAll(/^\s+fetch ([a-z-]+)\s+"\$\{(\w+)\}" "\$\{(\w+)\}"(?: "\$\{(\w+)\}")?(?: ([\w-]+))?;/gm)];
ok("Dockerfile fetches 17 apps", fetches.length === 17, String(fetches.length));
const unpinned = fetches.filter((m) => !m[4] || !/^[0-9a-f]{64}$/.test(args[m[4]] ?? "")).map((m) => m[1]);
ok("every app zip has a SHA-256 pinned", unpinned.length === 0, unpinned.join(", "));
const mirrors = JSON.parse(root(".github/craft-web-builds.json"));
ok("a community app names the same owner in the Dockerfile and in craft-web-builds.json",
  fetches.every((m) => (mirrors.find((b) => b.app === m[1])?.owner ?? "storytold") === (m[5] ?? "storytold")) && fetches.some((m) => m[5] === "tangency-labs"));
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
// Comments out, then one text per job.
const bcwCode = bcw.split("\n").filter((l) => !/^\s*#/.test(l)).join("\n");
const jobs = Object.fromEntries(bcwCode.split(/^jobs:\n/m)[1].split(/^(?=  [a-z][\w-]*:$)/m).filter((j) => j.trim()).map((j) => [j.match(/^  ([\w-]+):/)[1], j]));
const jobNames = (re) => Object.keys(jobs).filter((n) => re.test(jobs[n])).join(", ");
ok("build-craft-web: read-only by default, and only the publish job can write",
  /^permissions:\n  contents: read$/m.test(bcwCode) && jobNames(/: write\b|write-all/) === "publish", jobNames(/: write\b|write-all/));
// Everything that runs (or could run) code from outside this repo.
const OUTSIDE = /trunk build|cargo |rustup|repository: storytold|patch\.py|debrand\.py|unzip|curl /;
ok("build-craft-web: outside code only ever runs in the build job", jobNames(OUTSIDE) === "build", jobNames(OUTSIDE));
ok("build-craft-web: the build job is read-only, with no GitHub token, secrets or shared cache",
  /^    permissions:\n      contents: read$/m.test(jobs.build) && !/GH_TOKEN|GITHUB_TOKEN|github\.token|secrets\.|id-token|rust-cache|actions\/cache/.test(jobs.build));
const checkouts = [...bcwCode.matchAll(/uses: actions\/checkout@[\s\S]*?(?=\n\s*- |\n  [a-z]|$)/g)].map((m) => m[0]);
ok("build-craft-web: no checkout leaves a token on disk", checkouts.length >= 4 && checkouts.every((c) => /persist-credentials: false/.test(c)), `${checkouts.filter((c) => !/persist-credentials: false/.test(c)).length} do`);
ok("build-craft-web: the publish job checks nothing out, and is skipped on a test run",
  !!jobs.publish && !/actions\/checkout/.test(jobs.publish) && /^    if: .*!inputs\.test_app/m.test(jobs.publish));
ok("build-craft-web: Rust is an exact version", /^      RUST_VERSION: "\d+\.\d+\.\d+"$/m.test(bcwCode) && /toolchain install "\$RUST_VERSION"/.test(bcwCode) && /RUSTUP_TOOLCHAIN=\$RUST_VERSION/.test(bcwCode) && !/\b(stable|nightly|beta)\b/.test(bcwCode));
const trunkStep = bcwCode.match(/- name: Trunk\n[\s\S]*?(?=\n\s*- )/)?.[0] ?? "";
ok("build-craft-web: trunk is an exact version, checked against its SHA-256 before it is unpacked",
  /^      TRUNK_VERSION: "\d+\.\d+\.\d+"$/m.test(bcwCode) && /^      TRUNK_SHA256: "?[0-9a-f]{64}"?$/m.test(bcwCode) && !/latest\/download/.test(bcwCode) &&
  /download\/v\$\{TRUNK_VERSION\}\//.test(trunkStep) && trunkStep.indexOf("sha256sum -c") > trunkStep.indexOf("curl") && trunkStep.indexOf("tar -x") > trunkStep.indexOf("sha256sum -c"));

ok("server Dockerfile installs with npm ci (lockfile versions)", /RUN npm ci\b/.test(root("server/Dockerfile")) && !/npm install/.test(root("server/Dockerfile")));
const relayFroms = [...root("server/Dockerfile").matchAll(/^FROM\s+(\S+)/gm)].map((m) => m[1]);
ok("relay Dockerfile: one Node image, exact version and digest, in both stages",
  relayFroms.length === 2 && relayFroms[0] === relayFroms[1] && /^node:\d+\.\d+\.\d+-alpine@sha256:[0-9a-f]{64}$/.test(relayFroms[0]), relayFroms.join(", "));
ok("relay: the Railway site (it only redirects) isn't suggested as an allowed origin",
  ["server/src/index.ts", "README.md", ".railway/railway.ts"].every((f) => !/https:\/\/craft-suite-production/.test(root(f))));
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
ok("Dependabot leaves the relay on its Node line", /package-ecosystem: "docker"[\s\S]*ignore:\n\s+- dependency-name: "node"\n\s+update-types: \["version-update:semver-major"\]/.test(dep));
const gi = root(".gitignore").split(/\r?\n/);
ok(".gitignore covers .env files and keys", [".env", ".env.*", "*.pem", "*.key"].every((p) => gi.includes(p)));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
