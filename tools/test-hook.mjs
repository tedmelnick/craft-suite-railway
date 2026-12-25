/* Tests the protected-file hook (.claude/hooks/protect-paths.mjs): node tools/test-hook.mjs
 * It lives here, not in server/test, because any change under server/ redeploys the relay.
 * No file it names is opened or needs to exist. */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { protectedReason } from "../.claude/hooks/protect-paths.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const HOOK = join(ROOT, ".claude", "hooks", "protect-paths.mjs");
let passed = 0, failed = 0;
function ok(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}
const why = (file, tool) => protectedReason(file, ROOT, tool);

const SECRETS = [".env", ".env.local", "server/.env", ".ENV", ".dev.vars", "cloudflare/.dev.vars.production",
  "relay.pem", "server/relay.key", ".relay-tokens", "../elsewhere/.env"];
for (const f of SECRETS) ok(`${f}: can't be read or edited`, why(f, "Read") && why(f, "Edit") && why(f, "Write"));

const MADE = ["package-lock.json", "server/package-lock.json", "server/dist/index.js", "cloudflare/public/index.html",
  "server/node_modules/ws/index.js", "portal/card.png", "portal/guide/Craft-Suite-Guide.pdf", "LICENSE-MIT", "LICENSE-APACHE"];
for (const f of MADE) ok(`${f}: can be read, not edited`, !why(f, "Read") && why(f, "Edit") && why(f, "Write"));

const OPEN = [".env.example", "package.json", "CHANGELOG.md", "Dockerfile", "server/src/index.ts", "server/src/tokens.ts",
  "bridge/adapters.js", "portal/portal.js", "portal/guide/index.html", "tools/card.html", "cloudflare/worker.js",
  "cloudflare/wrangler.toml", ".github/workflows/cloudflare.yml", "../other-app/package-lock.json"];
for (const f of OPEN) ok(`${f}: open`, !why(f, "Read") && !why(f, "Edit"));

// The same checks through the real command, the way Claude Code runs it.
function run(input) {
  return spawnSync(process.execPath, [HOOK], {
    input: typeof input === "string" ? input : JSON.stringify(input),
    env: { ...process.env, CLAUDE_PROJECT_DIR: ROOT }, encoding: "utf8",
  });
}
const blocked = run({ tool_name: "Read", tool_input: { file_path: join(ROOT, ".env") } });
ok("the command blocks with exit 2 and says why", blocked.status === 2 && /may hold secrets/.test(blocked.stderr), JSON.stringify(blocked));
ok("the command lets an ordinary edit through", run({ tool_name: "Edit", tool_input: { file_path: join(ROOT, "README.md") } }).status === 0);
ok("a notebook path is checked too", run({ tool_name: "NotebookEdit", tool_input: { notebook_path: join(ROOT, "server", "dist", "a.ipynb") } }).status === 2);
ok("unreadable input doesn't block", run("not json").status === 0);
ok("a call with no file doesn't block", run({ tool_name: "Read", tool_input: {} }).status === 0);

// Every tool the hook is written for must be wired up, or the rules never run.
const entry = JSON.parse(readFileSync(join(ROOT, ".claude", "settings.json"), "utf8")).hooks.PreToolUse
  .find((h) => h.hooks.some((c) => c.command.includes("protect-paths.mjs")));
ok("settings.json runs it for every file tool",
  ["Read", "Edit", "Write", "MultiEdit", "NotebookEdit"].every((t) => entry?.matcher.split("|").includes(t)));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
