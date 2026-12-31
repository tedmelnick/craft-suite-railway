/* The page side of the connection (bridge/loader.js), run with a small fake
 * page: the bridge token must never go into a URL unless the user clicks
 * "Connect the old way", and the choice must not outlive its use. */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

let passed = 0, failed = 0;
function ok(name, cond, extra = "") {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}
const read = (p) => readFileSync(fileURLToPath(new URL(`../../bridge/${p}`, import.meta.url)), "utf8");
const loader = read("loader.js"), adapters = read("adapters.js");
const TOKEN = "secret-bridge-token-123";
const tick = (ms = 15) => new Promise((r) => setTimeout(r, ms));

class El {
  constructor(tag) { this.tagName = tag; this.children = []; this.style = {}; this.attrs = {}; this.on = {}; this.value = ""; this._text = ""; this.classList = { toggle() {} }; }
  set textContent(t) { this._text = String(t); this.children = []; }
  get textContent() { return this._text + this.children.map((c) => c.textContent).join(""); }
  get firstChild() { return this.children[0]; }
  setAttribute(k, v) { this.attrs[k] = v; if (k === "value") this.value = v; }
  hasAttribute(k) { return k in this.attrs; }
  addEventListener(k, f) { this.on[k] = f; }
  appendChild(c) { this.children.push(c); return c; }
  attachShadow() { return this.appendChild(new El("shadow")); }
  remove() {}
  find(f) { if (f(this)) return this; for (const c of this.children) { const r = c.find?.(f); if (r) return r; } return null; }
}
function store(init = {}) { const m = new Map(Object.entries(init)); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; }

/** A page with one LightCraft tab. relay(url) says how the relay answers:
 *  "refuse" (closed before opening), "full" (opens, then closed), "wrong" (opens, then
 *  "wrong bridge token"; "wrong-quiet" loses the close reason, as some proxies do)
 *  or a relayVersion to welcome with. waits collects the reconnect delays asked for. */
async function openPage(relay, { local = {}, session = {}, elements = {}, app = "lightcraft", api = { command: async () => "{}" } } = {}) {
  const urls = [], sockets = [], waits = [];
  class WS {
    constructor(url) {
      this.url = url; this.readyState = 0; this.sent = []; urls.push(url); sockets.push(this);
      const a = relay(url);
      setTimeout(() => {
        if (a === "refuse") { this.readyState = 3; this.onclose?.({ code: 1006, reason: "" }); return; }
        this.readyState = 1; this.onopen?.();
        if (a === "full") { this.readyState = 3; this.onclose?.({ code: 1013, reason: "too many tabs" }); return; }
        if (a === "wrong" || a === "wrong-quiet") {
          this.onmessage?.({ data: JSON.stringify({ type: "error", message: "wrong bridge token" }) });
          this.readyState = 3; this.onclose?.(a === "wrong" ? { code: 1008, reason: "wrong bridge token" } : { code: 1006, reason: "" });
          return;
        }
        this.onmessage?.({ data: JSON.stringify({ type: "welcome", sessionId: "s1", ...(a >= 2 ? { relayVersion: a } : {}) }) });
        if (a === 4000) { this.readyState = 3; this.onclose?.({ code: 4000, reason: "replaced" }); }
      }, 1);
    }
    send(x) { this.sent.push(JSON.parse(x)); }
    close() { this.readyState = 3; setTimeout(() => this.onclose?.({ code: 1000, reason: "" }), 0); }
  }
  const body = new El("body");
  const document = { body, hidden: false, createElement: (t) => new El(t), createTextNode: (t) => { const e = new El("#text"); e._text = t; return e; }, addEventListener() {}, querySelector: () => null, getElementById: (id) => elements[id] ?? null };
  const location = { pathname: `/${app}/`, search: "", hash: "", origin: "https://suite.example", host: "suite.example" };
  const window = { addEventListener() {}, [app]: api, [`${app}Load`]: { readyMs: 1 }, CRAFT_RELAY: { url: "/relay" } };
  const localStorage = store(local), sessionStorage = store(session);
  // Reconnects normally wait a second or more; shorten long waits so several fit in a test.
  const quick = (f, ms) => { if (ms >= 1000) waits.push(ms); return setTimeout(f, ms >= 1000 ? 5 : ms); };
  vm.runInNewContext(adapters + "\n" + loader, { window, document, location, localStorage, sessionStorage, WebSocket: WS, setTimeout: quick, clearTimeout, setInterval: () => 0, clearInterval() {},
    fetch: async () => ({ json: async () => ({ lightcraft: "v0.22.0", effectcraft: "v0.27.0", filmcraft: "v0.21.1" }) }), console: { log() {} }, performance, URL, URLSearchParams, atob, btoa, TextEncoder, Blob, HTMLAnchorElement: class {},
    indexedDB: { open: () => ({}) }, BroadcastChannel: class { postMessage() {} }, encodeURIComponent, decodeURIComponent });
  await tick();
  const btn = (t) => body.find((e) => e.tagName === "button" && e._text === t);
  const connect = async (url, wait = 60) => {
    body.find((e) => e.attrs?.type === "text").value = url;
    body.find((e) => e.attrs?.type === "password").value = TOKEN;
    btn("Connect agent").on.click();
    await tick(wait);
  };
  return { urls, sockets, waits, btn, connect, body, localStorage, sessionStorage, leaked: () => urls.filter((u) => u.includes("token")).length };
}
const oldRelay = (u) => (u.includes("?token=") ? 3 : "refuse");   // before Dec 15, 2026: token in the URL only
const THEIRS = "https://their-relay.example";

let p = await openPage(() => "refuse");
await p.connect("/relay");
ok("own relay down: keeps retrying", p.urls.length >= 3, String(p.urls.length));
ok("own relay down: the token never goes into a URL", p.leaked() === 0, p.urls.join(" "));
ok("own relay down: the old way isn't offered", !p.btn("Connect the old way"));
await p.connect("https://suite.example/relay");
ok("own relay written out in full: same", p.leaked() === 0 && !p.btn("Connect the old way"));

p = await openPage(() => 5);
await p.connect(THEIRS);
ok("current relay: connects with the token in the first message", p.leaked() === 0 && p.sockets[0].sent[0]?.token === TOKEN, JSON.stringify(p.sockets[0].sent));
let up = false, q = await openPage(() => (up ? 5 : "refuse"), { local: { craftRelayNewWay: p.localStorage.getItem("craftRelayNewWay") ?? "[]" } });
await q.connect(THEIRS);
ok("a relay that took the new way before: down now, no leak and no offer", q.leaked() === 0 && !q.btn("Connect the old way"), q.urls.join(" "));
up = true; await tick(40);
ok("... and it reconnects by itself when it's back", q.sockets.at(-1).sent[0]?.token === TOKEN);

p = await openPage(oldRelay);
await p.connect(THEIRS);
ok("older relay: nothing leaks by itself", p.leaked() === 0, p.urls.join(" "));
ok("older relay: the old way is offered, with a warning", !!p.btn("Connect the old way") && /logs may keep it/.test(p.body.textContent));
p.btn("Connect the old way")?.on.click(); await tick(40);
ok("older relay: one click connects", p.leaked() === 1 && /agent connected/.test(p.body.textContent), p.urls.join(" "));
ok("... without sending the token twice", p.sockets.at(-1).sent[0]?.token === undefined);
ok("... and the offer goes away", !p.btn("Connect the old way"));

// The relay is updated while the tab is open: it now refuses tokens in URLs.
let updated = false;
p = await openPage((u) => (updated ? (u.includes("token") ? "refuse" : 5) : oldRelay(u)));
await p.connect(THEIRS); p.btn("Connect the old way")?.on.click(); await tick(40);
updated = true; const before = p.leaked();
p.sockets.at(-1).readyState = 3; p.sockets.at(-1).onclose({ code: 1006, reason: "" }); await tick(60);
ok("after the relay is updated: at most one more old-way try, then the new way", p.leaked() - before <= 1 && p.sockets.at(-1).sent[0]?.token === TOKEN, p.urls.join(" "));

// A wrong token can't become right by trying again: stop, forget it, ask.
for (const how of ["wrong", "wrong-quiet"]) {
  let answer = how;
  p = await openPage(() => answer);
  await p.connect("/relay", 120);
  ok(`${how}: tried once, not over and over`, p.urls.length === 1, String(p.urls.length));
  ok(`${how}: the panel asks for the right token`, /Wrong bridge token\. Paste the current one/.test(p.body.textContent) && /not connected/.test(p.body.textContent), p.body.textContent.slice(0, 200));
  ok(`${how}: the wrong token is forgotten`, p.sessionStorage.getItem("craftRelayToken") === null && p.body.find((e) => e.attrs?.type === "password").value === "");
  answer = 5;
  await p.connect("/relay");
  ok(`${how}: the right token then connects`, p.urls.length === 2 && /agent connected/.test(p.body.textContent), String(p.urls.length));
}
p = await openPage(() => "full");
await p.connect("/relay", 120);
ok("opened but turned away: keeps trying, waiting longer each time", p.waits.length >= 4 && p.waits[0] === 1000 && p.waits[1] === 2000 && p.waits[2] === 4000, p.waits.slice(0, 5).join(","));

// Uploads must not follow a redirect to somewhere that wasn't approved.
let init = null; const w2 = {};
vm.runInNewContext(adapters, { window: w2, location: { pathname: "/", search: "" }, document: { addEventListener() {} }, console, atob, TextEncoder, URLSearchParams, fetch: async (_u, i) => { init = i; return { ok: true, status: 200 }; } });
w2.photocraft = { readFile: async () => new Uint8Array([1]) };
vm.runInNewContext("0", {});
await w2.CraftRelayAdapters.photocraft.sendFile("/a.png", "https://up.example/x", "PUT");
ok("send_file doesn't follow redirects", init?.redirect === "error", JSON.stringify(init));

// The relay handed this tab's slot to a newer connection with the same tab id.
p = await openPage(() => 4000);
const firstId = p.sessionStorage.getItem("craftRelayTabId");
await p.connect("/relay");
ok("replaced tab: stops instead of fighting for the slot", p.urls.length === 1, String(p.urls.length));
ok("replaced tab: takes a new tab id", p.sessionStorage.getItem("craftRelayTabId") !== firstId);
ok("replaced tab: says why", /another tab took over/.test(p.body.textContent));

// LightCraft already open in another tab: the copy shows a notice and never answers.
const NOTICE = { textContent: "LightCraft is already open in another tab or window of this browser.\n\nSwitch to that tab, or close it and reload this page." };
p = await openPage(() => 5, { elements: { lightcraft_blocking: NOTICE }, session: { craftRelayTabId: "copied" } });
await p.connect("/relay");
ok("blocked copy: never opens a connection, so it can't take the other tab's slot", p.urls.length === 0, p.urls.join(" "));
ok("blocked copy: says why", /already open in another tab or window of this browser\. This tab was not connected/.test(p.body.textContent), p.body.textContent.slice(0, 200));

const page = {};
p = await openPage(() => 5, { elements: page });
await p.connect("/relay");
page.lightcraft_blocking = NOTICE;
p.sockets[0].onmessage({ data: JSON.stringify({ type: "request", id: "c1", tool: "inspect", args: {} }) });
await tick(60);
const answer = p.sockets[0].sent.find((m) => m.type === "response");
ok("blocked after connecting: answers at once with the reason", answer?.ok === false && /already open/.test(answer.error), JSON.stringify(answer));
ok("blocked after connecting: disconnects and stays disconnected", p.sockets[0].readyState === 3 && p.urls.length === 1 && /not connected/.test(p.body.textContent));

// A relay that doesn't know the rules (old, or misbehaving) passes on what would replace EffectCraft's open project.
const ran = [], given = [];
p = await openPage(() => 7, { app: "effectcraft", api: { execute: async (c) => { ran.push(c); }, addFile: async (f, n) => { given.push(n); } } });
await p.connect("/relay");
const tell = async (id, tool, args) => { p.sockets[0].onmessage({ data: JSON.stringify({ type: "request", id, tool, args }) }); await tick(40); return p.sockets[0].sent.find((m) => m.type === "response" && m.id === id); };
let said = await tell("e1", "put_file", { name: "a.ecproj", base64: "YQ==", url: null });
ok("the page itself refuses an .ecproj", said?.ok === false && /replaces the open project/.test(said.error) && !given.length, JSON.stringify(said));
said = await tell("e2", "put_file", { name: null, base64: null, url: "https://shelf/a.ecproj" });
ok("... from the shelf too", said?.ok === false && /replaces the open project/.test(said.error), JSON.stringify(said));
said = await tell("e2b", "put_file", { name: null, base64: null, url: "https://shelf/a.ecp\troj" });
ok("... and under an address that only reads as one once it is parsed", said?.ok === false && /replaces the open project/.test(said.error), JSON.stringify(said));
await tell("e2c", "put_file", { name: null, base64: null, url: "https://x.example/clips/a%20b.png?sig=/c.ecproj2" });
ok("... while other files arrive under their own name", given.join() === "a b.png", given.join());
await tell("e2d", "put_file", { name: null, base64: null, url: "https://x.example/100%.png" });
await tell("e2e", "put_file", { name: null, base64: null, url: "https://x.example/" });
ok("... a stray % in it is kept, and an address without one gives a plain name", given.slice(1).join() === "100%.png,download", given.join());
said = await tell("e3", "run_batch", { commands: [{ command: "comp.new" }, { command: "file.open", params: { path: "/a.ecproj" } }] });
ok("... and a batch that opens a project, before any of it runs", said?.ok === false && /denylist/.test(said.error) && !ran.length, JSON.stringify(said));

// The same for FilmCraft, whose page used to open an .fcproj itself.
const film = [];
p = await openPage(() => 8, { app: "filmcraft", api: { execute: async (c) => { film.push(c); }, openProject: async () => { film.push("openProject"); }, importFiles: async (f) => { film.push("importFiles"); }, importUrl: async () => { film.push("importUrl"); } } });
await p.connect("/relay");
for (const [id, args] of [["f1", { name: "a.fcproj", base64: "YQ==", url: null }], ["f2", { name: null, base64: null, url: "https://shelf/a.fcproj" }]]) {
  said = await tell(id, "put_file", args);
  ok(`the page itself refuses an .fcproj ${args.url ? "from the shelf" : "file"}`, said?.ok === false && /replaces the open project/.test(said.error) && !film.length, JSON.stringify([said, film]));
}
said = await tell("f3", "run_command", { command: "file.import", params: { paths: ["/a.png"], replace: true } });
ok("... and an import with replace", said?.ok === false && /denylist/.test(said.error) && !film.length, JSON.stringify([said, film]));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
