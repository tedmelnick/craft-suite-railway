/* Relay security tests (Dec 2026 hardening). Spawns its own relay and checks:
 *  - the token is checked before a request body is read
 *  - compressed request bodies are refused
 *  - failed logins and failed bridge connections are rate-limited per client
 * Later sections are added by later fixes; each section says which.
 */
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";
import WebSocket from "ws";

const MCP_TOKEN = "test-mcp-token-0123456789abcdef0123456789abcdef";
const BRIDGE_TOKEN = "test-bridge-token-456789abcdef";
const PORT = 8093;
const BASE = `http://127.0.0.1:${PORT}`;
const ORIGIN = "http://localhost:8090";

let passed = 0, failed = 0;
function ok(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

export function startRelay(env = {}, port = PORT) {
  const child = spawn(process.execPath, ["dist/index.js"], {
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    env: { ...process.env, PORT: String(port), MCP_TOKEN, BRIDGE_TOKEN, ALLOWED_ORIGINS: ORIGIN, CALL_TIMEOUT_MS: "3000", ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.logs = "";
  child.stdout.on("data", (d) => { child.logs += d; if (process.env.VERBOSE) process.stdout.write(d); });
  child.stderr.on("data", (d) => { child.logs += d; if (process.env.VERBOSE) process.stderr.write(d); });
  return child;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const initBody = { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "test", version: "0" } } };
const auth = { authorization: `Bearer ${MCP_TOKEN}` };
const jsonHeaders = { "content-type": "application/json", accept: "application/json, text/event-stream" };

const relay = startRelay();
await sleep(1500);

try {
  // --- Fix 02: token checked before the body is read --------------------------
  // 13 MB is over the 12 MB body limit: before the fix the parser ran first and
  // answered 413; now the missing token is noticed first and the answer is 401.
  const big = "x".repeat(13 * 1024 * 1024);
  let r = await fetch(`${BASE}/mcp`, { method: "POST", headers: jsonHeaders, body: big });
  ok("oversized body without token gets 401, not 413", r.status === 401, `status ${r.status}`);
  r = await fetch(`${BASE}/mcp`, { method: "POST", headers: { ...jsonHeaders, authorization: "Bearer wrong-wrong-wrong-wrong-wrong-wrong" }, body: big });
  ok("oversized body with wrong token gets 401", r.status === 401, `status ${r.status}`);
  r = await fetch(`${BASE}/mcp`, { method: "POST", headers: { ...jsonHeaders, ...auth }, body: JSON.stringify(initBody) });
  ok("valid token still works", r.status === 200, `status ${r.status}`);
  r = await fetch(`${BASE}/mcp`, { method: "POST", headers: { ...jsonHeaders, ...auth, "content-encoding": "gzip" }, body: zlib.gzipSync(JSON.stringify(initBody)) });
  ok("gzip request body refused (415)", r.status === 415, `status ${r.status}`);
  r = await fetch(`${BASE}/mcp`, { method: "GET", headers: { accept: "text/event-stream" } });
  ok("GET /mcp without token gets 401", r.status === 401, `status ${r.status}`);
  ok("no X-Powered-By header", !r.headers.get("x-powered-by"), r.headers.get("x-powered-by") ?? "");

  // --- Fix 03: failed logins / bridge connections limited per client ----------
  const strict = startRelay({ AUTH_FAIL_LIMIT: "3" }, PORT + 1);
  await sleep(1200);
  try {
    const B2 = `http://127.0.0.1:${PORT + 1}`;
    const post = (headers) => fetch(`${B2}/mcp`, { method: "POST", headers: { ...jsonHeaders, ...headers }, body: JSON.stringify(initBody) });
    const bad = { authorization: "Bearer wrong-wrong-wrong-wrong-wrong-wrong", "x-forwarded-for": "203.0.113.7" };
    const codes = [];
    for (let i = 0; i < 4; i++) codes.push((await post(bad)).status);
    ok("3 failed logins get 401, the 4th gets 429", codes.join(",") === "401,401,401,429", codes.join(","));
    r = await post({ ...auth, "x-forwarded-for": "203.0.113.7" });
    ok("blocked client is refused even with the right token", r.status === 429, `status ${r.status}`);
    r = await post({ ...auth, "x-forwarded-for": "198.51.100.9" });
    ok("other clients are unaffected", r.status === 200, `status ${r.status}`);

    const wsStatus = (headers) => new Promise((res) => {
      const ws = new WebSocket(`${B2.replace("http", "ws")}/bridge?token=nope`, { origin: ORIGIN, headers });
      ws.on("unexpected-response", (_req, resp) => res(resp.statusCode));
      ws.on("open", () => { ws.close(); res("open"); });
      ws.on("error", () => res("error"));
      setTimeout(() => res("timeout"), 2000);
    });
    const wcodes = [];
    for (let i = 0; i < 4; i++) wcodes.push(await wsStatus({ "x-forwarded-for": "203.0.113.50" }));
    ok("3 failed bridge connections refused, the 4th gets 429", wcodes.slice(0, 3).every((c) => c === 403) && wcodes[3] === 429, wcodes.join(","));
  } finally {
    strict.kill("SIGTERM");
  }
} finally {
  relay.kill("SIGTERM");
  await sleep(300);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
