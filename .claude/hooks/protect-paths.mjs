// Claude Code PreToolUse hook: keeps Claude's file tools away from secrets, and from files that a
// tool writes or that shouldn't change by accident (CLAUDE.md, Rules).
// Exit 2 = blocked (the reason on stderr goes to Claude); exit 0 = allowed. Only Claude's file tools
// pass through here: shell commands, the release tool, npm and the workflows never do.
// Tested by tools/test-hook.mjs. Node only, no packages.
import { basename, isAbsolute, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Why Claude may not use this path, or null if it may. Pure: reads no files.
// tool: "Read" checks secrets only; every other file tool checks both lists.
export function protectedReason(file, root, tool = "Edit") {
  // Lower case because Windows ignores case; forward slashes so one rule fits every system.
  const rel = relative(root, resolve(root, file)).replace(/\\/g, "/").toLowerCase();
  const name = basename(rel);

  // Secrets: checked by name wherever the file is, inside the repo or not.
  // Templates such as .env.example hold placeholders, so they stay open.
  const template = /\.(example|sample|template)$/.test(name);
  if (!template && (/^\.(env|dev\.vars)(\.|$)/.test(name) || /\.(pem|key)$/.test(name) || name === ".relay-tokens")) {
    return "it may hold secrets (relay tokens or keys)";
  }
  if (tool === "Read") return null;

  // The rest is about this repo's own files only.
  if (rel.startsWith("../") || isAbsolute(rel)) return null;
  if (name === "package-lock.json") return "npm and tools/release.py write it";
  if (/^(server\/dist|cloudflare\/public)\//.test(rel) || /(^|\/)node_modules\//.test(rel)) {
    return "it is build output; change the source instead";
  }
  if (rel === "portal/card.png" || rel === "portal/guide/craft-suite-guide.pdf") {
    return "tools/build_share_assets.py makes it from tools/card.html and portal/guide/index.html";
  }
  if (/^license-(mit|apache)$/.test(rel)) return "it is a licence, with the agreed copyright credit";
  return null;
}

async function main() {
  let raw = "";
  for await (const chunk of process.stdin) raw += chunk;
  let input;
  try { input = JSON.parse(raw); } catch { return 0; } // unreadable input: don't block every file tool
  const file = input?.tool_input?.file_path ?? input?.tool_input?.notebook_path;
  if (typeof file !== "string" || !file) return 0;
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const why = protectedReason(file, root, input.tool_name);
  if (!why) return 0;
  process.stderr.write(`Blocked: ${file} is protected because ${why}. ` +
    "Change what produces it, or ask the user to open or edit it themselves.\n");
  return 2;
}

// Run only as a hook, not when the test imports this file.
// Compared in lower case because Windows may spell the drive letter either way.
if (process.argv[1] && resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase()) {
  process.exitCode = await main();
}
