// The moving parts behind tools/verify.mjs: a stand-in for Cloudflare, a local relay, a stand-in for Claude
// and a hidden browser. Nothing here decides what passes; verify.mjs does. Node only, no packages of its own
// (the stand-in for Claude uses the MCP client that server/ already installs for the relay).
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Made up, and used nowhere else. Never put a real one here.
export const TOKENS = { mcp: "verify-made-up-mcp-token-0123456789abcdef", bridge: "verify-made-up-bridge-token" };

export const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().once("error", reject).listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); });
});
// Only what a program needs to start. No token or account setting from this computer is passed on.
function bareEnv(extra) {
  const env = { ...extra };
  for (const [k, v] of Object.entries(process.env)) if (/^(path|systemroot|windir|temp|tmp|tmpdir|home)$/i.test(k)) env[k] = v;
  return env;
}

// ---- the relay: the real one, compiled by npm test, on this computer only ----

export async function startRelay(origin) {
  const port = await freePort();
  const offline = pathToFileURL(path.join(ROOT, "tools", "verify-offline.mjs")).href;
  const child = spawn(process.execPath, ["--import", offline, path.join(ROOT, "server", "dist", "index.js")], {
    cwd: path.join(ROOT, "server"), windowsHide: true,
    env: bareEnv({ PORT: String(port), MCP_TOKEN: TOKENS.mcp, BRIDGE_TOKEN: TOKENS.bridge, ALLOWED_ORIGINS: origin }),
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d)); child.stderr.on("data", (d) => (log += d));
  const relay = { port, url: `http://127.0.0.1:${port}`, log: () => log, running: () => child.exitCode === null,
    stop: async () => { if (child.exitCode === null) { const gone = new Promise((r) => child.once("exit", r)); child.kill(); await Promise.race([gone, sleep(5000)]); } } };
  for (let i = 0; i < 100 && child.exitCode === null; i++) {
    try { if ((await fetch(`${relay.url}/healthz`, { signal: AbortSignal.timeout(2000) })).ok) return relay; } catch { /* not up yet */ }
    await sleep(100);
  }
  await relay.stop();
  throw new Error(`the relay did not start: ${log.trim().split("\n").slice(-3).join(" | ")}`);
}

// ---- the site: the real build and the real worker.js; only Cloudflare's own part is a stand-in ----

const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript", css: "text/css", json: "application/json", png: "image/png", svg: "image/svg+xml", ttf: "font/ttf", woff2: "font/woff2", pdf: "application/pdf", wasm: "application/wasm", txt: "text/plain; charset=utf-8", webmanifest: "application/manifest+json" };

// Cloudflare's _headers file: every rule that matches adds its headers, "! Name" takes one away.
export function parseHeaders(text) {
  const rules = [];
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    if (!/^\s/.test(line)) { rules.push({ path: line.trim(), set: [], drop: [] }); continue; }
    const t = line.trim();
    if (t.startsWith("! ")) rules.at(-1).drop.push(t.slice(2).toLowerCase());
    else rules.at(-1).set.push([t.slice(0, t.indexOf(":")).toLowerCase(), t.slice(t.indexOf(":") + 1).trim()]);
  }
  return rules;
}
export function headersFor(rules, pathname) {
  const out = {};
  for (const r of rules) {
    if (!(r.path.endsWith("*") ? pathname.startsWith(r.path.slice(0, -1)) : pathname === r.path)) continue;
    for (const n of r.drop) delete out[n];
    for (const [n, v] of r.set) out[n] = n in out ? `${out[n]}, ${v}` : v;
  }
  return out;
}

const inside = (dir, key) => { const f = path.join(dir, key); return f.startsWith(dir + path.sep) && existsSync(f) && statSync(f).isFile() ? f : null; };

export async function startSite(siteDir, assetsDir) {
  const { default: worker } = await import(pathToFileURL(path.join(ROOT, "cloudflare", "worker.js")).href);
  const rules = parseHeaders(readFileSync(path.join(assetsDir, "_headers"), "utf8"));
  const port = await freePort();
  const base = `http://127.0.0.1:${port}`;
  const env = {
    RELAY_ORIGIN: "", // set to the local relay once it runs, never to the one in wrangler.toml
    SITE: {
      head: async (key) => (inside(siteDir, key) ? {} : null),
      get: async (key) => { const f = inside(siteDir, key); return f && { body: readFileSync(f), httpEtag: `"${statSync(f).size}-${Math.round(statSync(f).mtimeMs)}"` }; },
    },
  };

  // What Cloudflare does with static assets, before the Worker is asked.
  function asset(url) {
    let key;
    try { key = decodeURIComponent(url.pathname).slice(1); } catch { return null; }
    const go = (to) => ({ status: 307, headers: { location: to + url.search }, body: "" });
    if (key.endsWith("index.html") && inside(assetsDir, key)) return go(`/${key.slice(0, -10)}`);
    if (key && !key.endsWith("/") && inside(assetsDir, `${key}/index.html`)) return go(`/${key}/`);
    const f = key === "_headers" ? null : inside(assetsDir, key === "" || key.endsWith("/") ? `${key}index.html` : key);
    if (!f) return null;
    return { status: 200, headers: { "content-type": TYPES[path.extname(f).slice(1)] ?? "application/octet-stream", ...headersFor(rules, url.pathname) }, body: readFileSync(f) };
  }

  const errors = []; let stopping = false;
  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(base + req.url);
      const hit = (req.method === "GET" || req.method === "HEAD") && asset(url);
      if (hit) { res.writeHead(hit.status, hit.headers); res.end(req.method === "HEAD" ? "" : hit.body); return; }
      const chunks = []; for await (const c of req) chunks.push(c);
      const headers = new Headers();
      for (const [k, v] of Object.entries(req.headers)) if (!/^(host|connection|content-length|transfer-encoding)$/.test(k)) headers.set(k, String(v));
      const answer = await worker.fetch(new Request(url, { method: req.method, headers, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}), redirect: "manual" }), env);
      const out = Object.fromEntries([...answer.headers].filter(([k]) => !/^(content-length|transfer-encoding|connection)$/.test(k)));
      res.writeHead(answer.status, out);
      // Passed on as it arrives: the relay keeps one of Claude's connections open.
      if (answer.body) for await (const part of answer.body) { if (res.destroyed) break; res.write(part); }
      res.end();
    } catch (e) {
      // Reported at the end of the run, unless whoever asked simply left.
      if (!res.destroyed && !stopping) errors.push(`${req.method} ${req.url}: ${e.message}`);
      if (!res.headersSent) { res.writeHead(500); res.end(); } else res.destroy();
    }
  });
  // Node can't pass a WebSocket through fetch as Cloudflare does, so this one hop is the checker's own:
  // /relay/<path> to the local relay's /<path>, everything else as the browser sent it.
  server.on("upgrade", (req, socket, head) => {
    socket.on("error", () => {});
    if (!env.RELAY_ORIGIN || !req.url.startsWith("/relay/")) { socket.destroy(); return; }
    const to = net.connect(Number(new URL(env.RELAY_ORIGIN).port), "127.0.0.1", () => {
      to.write(`GET ${req.url.replace(/^\/relay\/+/, "/")} HTTP/1.1\r\n`);
      for (let i = 0; i < req.rawHeaders.length; i += 2) to.write(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}\r\n`);
      to.write("\r\n"); to.write(head); to.pipe(socket); socket.pipe(to);
    });
    to.on("error", () => socket.destroy()); socket.on("close", () => to.destroy());
  });
  await new Promise((r) => server.listen(port, "127.0.0.1", r));
  return { base, port, env, errors, stop: () => new Promise((r) => { stopping = true; server.closeAllConnections(); server.close(r); }) };
}

// ---- a stand-in for Claude: a real MCP client, with the checks written down instead of a model ----

export async function startClaude(url, token = TOKENS.mcp) {
  const sdk = (f) => import(pathToFileURL(path.join(ROOT, "server", "node_modules", "@modelcontextprotocol", "sdk", "dist", "esm", "client", f)).href);
  const [{ Client }, { StreamableHTTPClientTransport }] = [await sdk("index.js"), await sdk("streamableHttp.js")];
  const client = new Client({ name: "verify-stand-in", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(url), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  let last = 0;
  // Asks for one tool. Slower than the relay's limit of 10 calls a second, as Claude is.
  const ask = async (name, args = {}) => {
    await sleep(Math.max(0, last + 150 - Date.now())); last = Date.now();
    const r = await client.callTool({ name, arguments: args });
    const text = (r.content ?? []).filter((c) => c.type === "text").map((c) => c.text).join("\n");
    let json; try { json = JSON.parse(text); } catch { /* plain text */ }
    return { ok: !r.isError, text, json, image: (r.content ?? []).find((c) => c.type === "image"), file: (r.content ?? []).find((c) => c.type === "resource")?.resource };
  };
  return { ask, tools: async () => (await client.listTools()).tools.map((t) => t.name), stop: () => client.close().catch(() => {}) };
}

// ---- the browser ----

export function findBrowser() {
  const e = process.env, win = [e.PROGRAMFILES, e["PROGRAMFILES(X86)"], e.LOCALAPPDATA].filter(Boolean);
  return [
    ...win.map((d) => path.join(d, "Google", "Chrome", "Application", "chrome.exe")), ...win.map((d) => path.join(d, "Microsoft", "Edge", "Application", "msedge.exe")),
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    ...["google-chrome", "google-chrome-stable", "chromium", "chromium-browser"].map((n) => `/usr/bin/${n}`),
  ].find((f) => existsSync(f));
}

export async function startBrowser() {
  const exe = findBrowser();
  if (!exe) throw new Error("Chrome or Edge was not found");
  const profile = mkdtempSync(path.join(tmpdir(), "craft-verify-browser-"));
  const child = spawn(exe, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--disable-background-networking", "--disable-component-update", "--disable-sync", "--no-proxy-server", "--mute-audio", "--hide-scrollbars",
    // Drawn by the processor, the same way on every computer. Tabs keep drawing when another is in front.
    "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "--disable-background-timer-throttling",
    // No name but this computer's own can be looked up, so no page can reach the internet.
    "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE 127.0.0.1",
    ...(process.getuid?.() === 0 ? ["--no-sandbox"] : []), "about:blank"], { stdio: "ignore", windowsHide: true });
  const stop = async (ask = () => {}) => {
    const gone = new Promise((r) => (child.exitCode === null ? child.once("exit", r) : r()));
    ask(); await Promise.race([gone, sleep(5000)]);
    if (child.exitCode === null) { child.kill(); await Promise.race([gone, sleep(5000)]); }
    // Windows lets go of the profile's files a moment after the browser closes.
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }); } catch { /* left in the temp folder */ }
  };
  const portFile = path.join(profile, "DevToolsActivePort");
  for (let i = 0; i < 150 && !(existsSync(portFile) && readFileSync(portFile, "utf8").includes("\n")); i++) await sleep(100);
  if (!existsSync(portFile)) { child.kill(); await stop(); throw new Error("the browser did not start"); }
  const [port, where] = readFileSync(portFile, "utf8").trim().split("\n");
  const ws = new WebSocket(`ws://127.0.0.1:${port}${where}`);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error("could not talk to the browser")); });
  let id = 0; const waiting = new Map(), listeners = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { const w = waiting.get(m.id); waiting.delete(m.id); if (m.error) w?.reject(new Error(m.error.message)); else w?.resolve(m.result); } else listeners.get(m.sessionId)?.(m);
  };
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const n = ++id; waiting.set(n, { resolve, reject });
    setTimeout(() => { if (waiting.delete(n)) reject(new Error(`the browser did not answer ${method}`)); }, 60000).unref();
    ws.send(JSON.stringify({ id: n, method, params, sessionId }));
  });
  return { send, listen: (s, fn) => listeners.set(s, fn), stop: () => stop(() => { send("Browser.close").catch(() => {}); }) };
}

// A tab in its own window, so it counts as visible. Tabs share storage, as a person's do (the shelf needs it).
export async function openTab(browser, base, route, screen, outDir) {
  const { targetId } = await browser.send("Target.createTarget", { url: "about:blank", newWindow: true });
  const { sessionId } = await browser.send("Target.attachToTarget", { targetId, flatten: true });
  const send = (m, p) => browser.send(m, p, sessionId);
  const page = { route, screen, problems: [] };
  const note = (t) => { if (!page.problems.includes(t)) page.problems.push(t); };
  browser.listen(sessionId, ({ method, params: p }) => {
    if (method === "Runtime.exceptionThrown") note(`script error: ${(p.exceptionDetails.exception?.description || p.exceptionDetails.text).split("\n")[0]}`);
    if (method === "Runtime.consoleAPICalled" && p.type === "error") note(`console error: ${p.args.map((a) => a.value ?? a.description).join(" ").slice(0, 200)}`);
    if (method === "Log.entryAdded" && p.entry.level === "error") note(`browser error: ${p.entry.text.slice(0, 260)} ${String(p.entry.url || "").replace(base, "")}`);
    const to = method === "Network.requestWillBeSent" ? p.request.url : method === "Network.webSocketCreated" ? p.url : null;
    if (to && /^(https?|wss?):/.test(to) && new URL(to).host !== new URL(base).host) note(`it tried to contact ${new URL(to).host}`);
  });
  for (const d of ["Runtime", "Log", "Network", "Page"]) await send(`${d}.enable`);
  await send("Emulation.setDeviceMetricsOverride", { width: screen.width, height: screen.height, deviceScaleFactor: 1, mobile: screen.mobile });
  page.eval = async (expression) => {
    const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split("\n")[0] || r.exceptionDetails.text);
    return r.result.value;
  };
  page.until = async (expression, what, ms = 20000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { try { if (await page.eval(`!!(${expression})`)) return; } catch { /* loading */ } }
    await page.picture("stuck").catch(() => {});
    throw new Error(`waited ${ms / 1000} seconds for ${what} (see .verify/stuck.png)`);
  };
  page.press = async (x, y) => { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }); };
  // The apps draw their own buttons, and need to see the mouse arrive and the button held for a moment.
  page.point = async (x, y) => {
    const mouse = (type, o) => send("Input.dispatchMouseEvent", { type, x, y, ...o });
    await mouse("mouseMoved"); await sleep(700);
    await mouse("mousePressed", { button: "left", buttons: 1, clickCount: 1 }); await sleep(300);
    await mouse("mouseReleased", { button: "left", clickCount: 1 });
  };
  page.picture = async (name) => {
    const { data } = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(data, "base64"));
  };
  page.close = () => browser.send("Target.closeTarget", { targetId });
  await send("Page.navigate", { url: base + route });
  return page;
}
