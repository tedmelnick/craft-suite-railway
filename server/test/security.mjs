/* Relay security tests (Dec 2026 hardening). Spawns its own relay and checks:
 *  - the token is checked before a request body is read
 *  - compressed request bodies are refused
 *  - failed logins and failed bridge connections are rate-limited per client
 *  - file names and upload URLs are not written to the relay's log
 *  - errors never show stack traces, even without NODE_ENV=production
 *  - send_file / put_file refuse local, private and plain-http URLs
 *  - the relay won't start without ALLOWED_ORIGINS
 *  - the bridge token travels in the hello message, not the URL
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

const mcpCall = async (id, name, args, base = BASE) => {
  const res = await fetch(`${base}/mcp`, { method: "POST", headers: { ...jsonHeaders, ...auth }, body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } }) });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { const m = text.match(/^data: (.+)$/m); if (m) json = JSON.parse(m[1]); }
  return { status: res.status, json, text };
};

/** A fake app tab that answers every request with `answer(request)`. */
export async function fakeTab(base, answer, connect = (u) => new WebSocket(`${u}/bridge`, { origin: ORIGIN })) {
  const ws = connect(base.replace("http", "ws"));
  const seen = [];
  ws.on("message", (raw) => {
    const m = JSON.parse(String(raw));
    if (m.type === "request") { seen.push(m); ws.send(JSON.stringify({ type: "response", id: m.id, ok: true, result: answer(m) })); }
  });
  await new Promise((res, rej) => { ws.on("open", res); ws.on("error", rej); setTimeout(() => rej(new Error("ws open timeout")), 3000); });
  ws.send(JSON.stringify({ type: "hello", app: "pdfcraft", version: "v0.21.1", tabId: "sec-tab", token: BRIDGE_TOKEN }));
  await sleep(300);
  return { ws, seen };
}

const relay = startRelay({ NODE_ENV: "", URL_ALLOW_HOSTS: "localhost:8765" });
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

  // --- Fix 05: no stack traces or error details --------------------------------
  r = await fetch(`${BASE}/mcp`, { method: "POST", headers: { ...jsonHeaders, ...auth }, body: "{not json" });
  let text = await r.text();
  ok("malformed JSON gets 400", r.status === 400, `status ${r.status}`);
  ok("error body has no stack trace or file paths", !/\bat \S+ \(|node_modules|SyntaxError|\/app\//.test(text), text.slice(0, 200));
  ok("error body is JSON-RPC shaped", (() => { try { return JSON.parse(text).error?.message === "malformed request body"; } catch { return false; } })(), text.slice(0, 120));
  r = await fetch(`${BASE}/nope`);
  text = await r.text();
  ok("unknown path gets a plain 404", r.status === 404 && text === "not found", `${r.status} ${text.slice(0, 80)}`);

  // --- Fix 04: no file names or upload URLs in the log -------------------------
  const tab = await fakeTab(BASE, (m) => m.tool === "get_file" ? { base64: Buffer.from("hi").toString("base64") } : { ok: true, status: 200, bytes: 2 });
  await mcpCall(20, "get_file", { path: "/Smith-John-medical-form.pdf" });
  await mcpCall(21, "put_file", { url: "https://bucket.example/up.png?X-Amz-Signature=SECRETSIG123" });
  await mcpCall(22, "send_file", { path: "/Smith-John-medical-form.pdf", url: "https://bucket.example/put?sig=SECRETSIG456" });
  await sleep(200);
  ok("calls reached the tab", tab.seen.length === 3, String(tab.seen.length));
  ok("log has no file names", !relay.logs.includes("Smith-John"));
  ok("log has no URL signatures or query strings", !/SECRETSIG|X-Amz|sig=/.test(relay.logs));
  ok("log still records the calls", (relay.logs.match(/"ev":"tool"/g) ?? []).length >= 3);

  // --- Fix 06: URL rules for send_file / put_file -------------------------------
  const before = tab.seen.length;
  r = await mcpCall(30, "put_file", { url: "https://192.168.1.1/router-backup.cfg" });
  ok("put_file to a private address refused by the relay", r.json?.result?.isError === true && r.json.result.content[0].text.includes("private-network"), r.text.slice(0, 160));
  r = await mcpCall(31, "send_file", { path: "/a.pdf", url: "http://example.com/upload" });
  ok("send_file to plain http refused", r.json?.result?.isError === true && r.json.result.content[0].text.includes("https"), r.text.slice(0, 160));
  ok("refused calls never reached the tab", tab.seen.length === before, `${tab.seen.length} vs ${before}`);
  r = await mcpCall(32, "send_file", { path: "/a.pdf", url: "http://localhost:8765/in" });
  await sleep(100);
  const last = tab.seen[tab.seen.length - 1];
  ok("allow-listed local receiver goes through, flagged for the page", r.json?.result?.isError !== true && last?.tool === "send_file" && last.args.allowListed === true, JSON.stringify(last?.args ?? {}));
  r = await mcpCall(33, "put_file", { url: "https://shelf/clip.mp4" });
  await sleep(100);
  ok("shared shelf still works", tab.seen[tab.seen.length - 1]?.args?.url === "https://shelf/clip.mp4");
  tab.ws.close();
  await sleep(1100); // let the 10 calls/second bucket refill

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

  // --- Fix 08: token in the hello message ---------------------------------------
  const helloTry = (hello, { query = "", wait = 1500 } = {}) => new Promise((res) => {
    const w = new WebSocket(`${BASE.replace("http", "ws")}/bridge${query}`, { origin: ORIGIN });
    const got = [];
    w.on("message", (raw) => got.push(JSON.parse(String(raw))));
    w.on("open", () => { if (hello) w.send(JSON.stringify(hello)); });
    w.on("close", (code, reason) => res({ code, reason: String(reason), got }));
    w.on("unexpected-response", (_q, resp) => res({ code: resp.statusCode, got }));
    w.on("error", () => {});
    setTimeout(() => { res({ code: "open", got }); w.close(); }, wait);
  });
  const base = { type: "hello", app: "pdfcraft", version: "v0.21.1", tabId: "t" };
  let h = await helloTry({ ...base, token: BRIDGE_TOKEN });
  ok("token in hello: welcome", h.got.some((m) => m.type === "welcome"), JSON.stringify(h));
  h = await helloTry({ ...base });
  ok("hello without token: closed 1008", h.code === 1008 && !h.got.some((m) => m.type === "welcome"), JSON.stringify(h));
  h = await helloTry({ ...base, token: "wrong-wrong-wrong-wrong" });
  ok("hello with wrong token: closed 1008 with a message", h.code === 1008 && h.got.some((m) => m.type === "error"), JSON.stringify(h));
  h = await helloTry(null, { wait: 7000 });
  ok("no hello within 5 s: closed", h.code === 1008 && h.reason === "no hello", JSON.stringify(h));
  h = await helloTry({ ...base }, { query: `?token=${BRIDGE_TOKEN}` });
  ok("old bridges (token in URL) still connect", h.got.some((m) => m.type === "welcome"), JSON.stringify(h));
  h = await helloTry({ ...base, token: BRIDGE_TOKEN }, { query: "?token=wrong" });
  ok("a wrong token in the URL is refused before upgrading", h.code === 403, JSON.stringify(h));
  ok("relay log marks legacy connections", relay.logs.includes('"legacyToken":true') && relay.logs.includes('"legacyToken":false'));
  ok("bridge token never appears in the log", !relay.logs.includes(BRIDGE_TOKEN));

  // --- Fix 07: ALLOWED_ORIGINS is required --------------------------------------
  const noOrigins = startRelay({ ALLOWED_ORIGINS: "" }, PORT + 2);
  const code = await new Promise((res) => { noOrigins.on("exit", (c) => res(c)); setTimeout(() => { noOrigins.kill(); res("still running"); }, 2500); });
  ok("relay refuses to start without ALLOWED_ORIGINS", code === 1 && noOrigins.logs.includes("ALLOWED_ORIGINS must be set"), `exit ${code}`);
  const trailing = startRelay({ ALLOWED_ORIGINS: ORIGIN + "/" }, PORT + 3);
  await sleep(1200);
  try {
    const st = await new Promise((res) => {
      const w = new WebSocket(`ws://127.0.0.1:${PORT + 3}/bridge?token=${BRIDGE_TOKEN}`, { origin: ORIGIN });
      w.on("open", () => { w.close(); res("open"); });
      w.on("unexpected-response", (_q, resp) => res(resp.statusCode));
      w.on("error", () => res("error"));
      setTimeout(() => res("timeout"), 2000);
    });
    ok("an origin written with a trailing slash still matches", st === "open", String(st));
  } finally { trailing.kill("SIGTERM"); }
} finally {
  relay.kill("SIGTERM");
  await sleep(300);
}
console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
