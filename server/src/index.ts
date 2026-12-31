import crypto from "node:crypto";
import express from "express";
import { WebSocketServer, WebSocket } from "ws";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { TabRegistry } from "./registry.js";
import { Denylist } from "./denylist.js";
import { buildServer } from "./tools.js";
import { PendingPool, WindowLimiter, clientKey } from "./limits.js";
import { parseAllowHosts } from "./urlpolicy.js";

// ---------- configuration ----------
const PORT = parseInt(process.env.PORT ?? "8080", 10);
// The relay's version, sent to each tab in its welcome. The bridge (served by the
// site, so always current) compares it with the version it expects and tells the
// user when their relay needs updating (bridge/loader.js, RELAY_LATEST / RELAY_REQUIRED).
// Bump it whenever this server changes; relays before it existed send none (= 1).
const RELAY_VERSION = 10;

const MCP_TOKEN = process.env.MCP_TOKEN ?? "";
const BRIDGE_TOKEN = process.env.BRIDGE_TOKEN ?? "";
// Sites allowed to open bridge connections (comma-separated origins, e.g.
// "https://craft-suite.tedme.workers.dev"). List only sites whose app pages you use: one that
// just redirects elsewhere, like this repo's Railway site, doesn't belong here.
// Required: without it any web page holding the bridge token could connect.
// "*" still turns the check off, but only when set on purpose.
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",").map((s) => s.trim().toLowerCase().replace(/\/+$/, "")).filter(Boolean);
const CALL_TIMEOUT_MS = parseInt(process.env.CALL_TIMEOUT_MS ?? "20000", 10);
// Most browser tabs the relay will connect at once (env MAX_TABS, default 20).
const MAX_TABS = Math.max(1, parseInt(process.env.MAX_TABS ?? "20", 10) || 20);
const DENYLIST_EXTRA = process.env.DENYLIST ?? "";
// Hosts send_file / put_file may use even though they are local or plain http
// (comma-separated host or host:port), e.g. a local receiver. Empty by default.
const URL_ALLOW_HOSTS = parseAllowHosts(process.env.URL_ALLOW_HOSTS ?? "");
// Public https hosts send_file may upload to (comma-separated; "*.example.com"
// covers its subdomains, "*" any public host). Empty by default: only the shared
// shelf and URL_ALLOW_HOSTS work until the owner lists a site.
const SEND_ALLOW_HOSTS = parseAllowHosts(process.env.SEND_ALLOW_HOSTS ?? "");
// Failed logins (/mcp) and failed bridge connections counted per client per
// minute; past that, further failures get 429 and aren't logged. A correct token
// always works, whatever the count.
const AUTH_FAIL_LIMIT = Math.max(1, parseInt(process.env.AUTH_FAIL_LIMIT ?? "20", 10) || 20);

// On Railway the public edge sets X-Real-IP itself, so it can be believed there.
// Behind another proxy that does the same, set TRUST_X_REAL_IP=1.
const TRUST_REAL_IP = process.env.TRUST_X_REAL_IP === "1" || !!process.env.RAILWAY_PROJECT_ID;

if (!MCP_TOKEN || MCP_TOKEN.length < 32) {
  console.error("MCP_TOKEN must be set to at least 32 random bytes (e.g. `openssl rand -base64 32`)");
  process.exit(1);
}
if (!BRIDGE_TOKEN || BRIDGE_TOKEN.length < 16) {
  console.error("BRIDGE_TOKEN must be set to at least 16 characters");
  process.exit(1);
}
if (ALLOWED_ORIGINS.length === 0) {
  console.error("ALLOWED_ORIGINS must be set to the Craft Suite site address(es) that may connect, e.g. https://craft-suite.tedme.workers.dev (comma-separated for more than one; \"*\" allows any site)");
  process.exit(1);
}
if (ALLOWED_ORIGINS.includes("*")) {
  console.error("warning: ALLOWED_ORIGINS is \"*\": any web page with the bridge token can connect");
}

function log(ev: string, fields: Record<string, unknown> = {}) {
  // Structured log. Never log params, results or image bytes.
  console.log(JSON.stringify({ ts: new Date().toISOString(), ev, ...fields }));
}

// ---------- constant-time token compare ----------
function tokensMatch(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

// ---------- rate limiting: 10 tool calls per second per token ----------
const buckets = new Map<string, { tokens: number; last: number }>();
function rateLimit(key: string, perSecond = 10, burst = 10): boolean {
  const now = Date.now();
  const b = buckets.get(key) ?? { tokens: burst, last: now };
  b.tokens = Math.min(burst, b.tokens + ((now - b.last) / 1000) * perSecond);
  b.last = now;
  if (b.tokens < 1) { buckets.set(key, b); return false; }
  b.tokens -= 1;
  buckets.set(key, b);
  return true;
}

// ---------- registry ----------
const registry = new TabRegistry(MAX_TABS, CALL_TIMEOUT_MS);
const denylist = new Denylist(DENYLIST_EXTRA);
const mcpFailures = new WindowLimiter(AUTH_FAIL_LIMIT, 60_000);
const bridgeFailures = new WindowLimiter(AUTH_FAIL_LIMIT, 60_000);
setInterval(() => { mcpFailures.prune(); bridgeFailures.prune(); }, 60_000).unref();

// ---------- HTTP app ----------
const app = express();
app.disable("x-powered-by");

app.get("/healthz", (_req, res) => {
  res.type("text/plain").send("ok");
});

// MCP endpoint: bearer auth (Authorization: Bearer <token> or X-Relay-Token)
function mcpAuth(req: express.Request): boolean {
  const header = req.get("authorization");
  const supplied = header?.startsWith("Bearer ") ? header.slice(7) : req.get("x-relay-token") ?? "";
  return supplied.length > 0 && tokensMatch(supplied, MCP_TOKEN);
}

// The token is checked BEFORE the request body is read, so a caller without
// the token can't make the relay buffer or parse a large body.
function requireMcpAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (!mcpAuth(req)) {
    if (mcpFailures.fail(clientKey(req.headers, req.socket.remoteAddress, TRUST_REAL_IP))) {
      res.status(429).json({ jsonrpc: "2.0", error: { code: -32002, message: "too many failed logins; try again in a minute" }, id: null });
      return;
    }
    log("auth_rejected", { path: "/mcp" });
    res.status(401).json({ jsonrpc: "2.0", error: { code: -32001, message: "unauthorized: missing or wrong bearer token" }, id: null });
    return;
  }
  next();
}

// put_file carries base64 payloads (capped at PUT_FILE_MAX in tools); 12 MB
// leaves headroom over the tool's own limit. MCP clients don't compress
// request bodies, so compressed bodies are refused (inflate: false).
const mcpJson = express.json({ limit: "12mb", inflate: false });

async function handleMcp(req: express.Request, res: express.Response) {
  if (!rateLimit(`mcp:${MCP_TOKEN.length}`)) {
    res.status(429).json({ jsonrpc: "2.0", error: { code: -32002, message: "rate limit: 10 calls/second" }, id: null });
    return;
  }
  // Stateless Streamable HTTP: a fresh server+transport per request.
  const server = buildServer(registry, denylist, log, URL_ALLOW_HOSTS, SEND_ALLOW_HOSTS);
  try {
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { void transport.close(); void server.close(); });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  } catch (e) {
    log("mcp_error", { err: String((e as Error).message ?? e).slice(0, 200) });
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: "2.0", error: { code: -32603, message: "internal error" }, id: null });
    }
  }
}

app.post("/mcp", requireMcpAuth, mcpJson, handleMcp);
app.get("/mcp", requireMcpAuth, handleMcp);    // stateless: SSE stream GET is not supported; SDK answers 400
app.delete("/mcp", requireMcpAuth, handleMcp); // stateless: SDK answers 405

// Anything else: plain 404, and a JSON error handler that never sends stack
// traces or error details (Express's default handler shows them unless
// NODE_ENV=production).
app.use((_req, res) => {
  res.status(404).type("text/plain").send("not found");
});
app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const status = typeof err?.status === "number" && err.status >= 400 && err.status < 600 ? err.status : 500;
  log("http_error", { status, type: String(err?.type ?? "error").slice(0, 60) });
  if (res.headersSent) return;
  const message = status === 413 ? "request body too large"
    : status === 415 ? "unsupported content encoding"
    : status === 400 ? "malformed request body"
    : "internal error";
  res.status(status).json({ jsonrpc: "2.0", error: { code: status === 400 ? -32700 : status === 500 ? -32603 : -32600, message }, id: null });
});

// ---------- HTTP server + bridge WebSocket ----------
const httpServer = app.listen(PORT, () => {
  log("relay_up", { port: PORT, origins: ALLOWED_ORIGINS.length || 0, timeoutMs: CALL_TIMEOUT_MS });
});

const wss = new WebSocketServer({ noServer: true, maxPayload: 2 * 1024 * 1024 });

// The bridge token arrives in the tab's first ("hello") message, never in the
// URL, where proxy and edge logs could keep it. A connection with ?token= is
// refused without looking at the token (relays before version 5 accepted it).
const HELLO_TIMEOUT_MS = 5_000;
// Sockets that are open but haven't sent a valid hello yet, capped so they
// can't pile up (see PendingPool for who is dropped when it is full).
const pending = new PendingPool(50);

function rejectUpgrade(socket: import("node:stream").Duplex, status: string) {
  socket.write(`HTTP/1.1 ${status}\r\nConnection: close\r\n\r\n`);
  socket.destroy();
}

httpServer.on("upgrade", (req, socket, head) => {
  // Without these two, a reset connection or a path like "//" would be an
  // uncaught error and take the whole relay down.
  socket.on("error", () => { /* close follows */ });
  let url: URL;
  try { url = new URL(req.url ?? "/", "http://localhost"); } catch { socket.destroy(); return; }
  if (url.pathname !== "/bridge") {
    socket.destroy();
    return;
  }
  const key = clientKey(req.headers, req.socket.remoteAddress, TRUST_REAL_IP);
  // Origin allowlist: a rogue page must not open a bridge socket.
  const origin = (req.headers.origin ?? "").toLowerCase().replace(/\/+$/, "");
  const originOk = ALLOWED_ORIGINS.includes("*") || (origin !== "" && ALLOWED_ORIGINS.includes(origin));
  /** Count a failure; log it unless this client is already over its limit. */
  const failed = (reason: string): boolean => {
    const over = bridgeFailures.fail(key);
    if (!over) log("bridge_rejected", { origin: origin.slice(0, 120), reason });
    return over;
  };
  if (!originOk || url.searchParams.has("token")) {
    rejectUpgrade(socket, failed(originOk ? "token in url" : "origin") ? "429 Too Many Requests" : "403 Forbidden");
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    ws.on("error", () => { /* bad frame or reset: close follows */ });
    const release = pending.add(key, () => { clearTimeout(helloTimer); failed("dropped: too many waiting"); ws.terminate(); });
    const helloTimer = setTimeout(() => {
      release();
      failed("no hello");
      ws.close(1008, "no hello");
    }, HELLO_TIMEOUT_MS);
    ws.once("close", () => { clearTimeout(helloTimer); release(); });

    ws.once("message", (raw) => {
      clearTimeout(helloTimer);
      release();
      let msg: any;
      try { msg = JSON.parse(String(raw)); } catch { failed("bad json"); ws.close(1003, "bad json"); return; }
      if (msg?.type !== "hello" || typeof msg.app !== "string") {
        failed("not a hello");
        ws.close(1003, "expected hello first");
        return;
      }
      if (!(typeof msg.token === "string" && msg.token.length > 0 && tokensMatch(msg.token, BRIDGE_TOKEN))) {
        failed("token");
        try { ws.send(JSON.stringify({ type: "error", message: "wrong bridge token" })); } catch { /* closing */ }
        ws.close(1008, "wrong bridge token");
        return;
      }
      let sessionId: string;
      try {
        sessionId = registry.register(ws, String(msg.app), String(msg.version ?? "?"), String(msg.tabId ?? "?"));
      } catch (e) {
        ws.send(JSON.stringify({ type: "error", message: String((e as Error).message ?? e) }));
        ws.close(1013, "too many tabs");
        return;
      }
      log("tab_connected", { session: sessionId, app: String(msg.app).slice(0, 40), version: String(msg.version ?? "?").slice(0, 40), tab: String(msg.tabId ?? "?").slice(0, 40) });
      ws.send(JSON.stringify({ type: "welcome", sessionId, relayVersion: RELAY_VERSION }));

      ws.on("message", (raw) => {
        let m: any;
        try { m = JSON.parse(String(raw)); } catch { return; }
        if (m?.type === "response" && typeof m.id === "string") {
          const ms = registry.handleResponse(m.id, m.ok !== false, m.result ?? m.error);
          registry.touchSeen(sessionId);
          if (ms !== null) log("call_done", { session: sessionId, ms });
        } else if (m?.type === "activity") {
          registry.touchSeen(sessionId);
        }
      });
      ws.on("pong", () => registry.markAlive(sessionId));
      ws.on("close", () => {
        registry.drop(sessionId);
        log("tab_disconnected", { session: sessionId });
      });
    });
  });
});

// Heartbeat: ping every 15 s; two missed rounds (30 s) drop a dead tab so
// hidden tabs keep their socket alive while truly dead ones are reaped.
setInterval(() => {
  for (const dropped of registry.sweepDeadTabs()) log("tab_dead", { session: dropped });
}, 15_000);

process.on("SIGTERM", () => {
  log("relay_sigterm");
  httpServer.close(() => process.exit(0));
});
