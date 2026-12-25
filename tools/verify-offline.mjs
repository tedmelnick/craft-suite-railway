// Loaded before the relay by tools/verify.mjs (node --import). It keeps the test relay off the internet: a
// connection or name lookup to anywhere but this computer is refused and reported, so a check can never reach
// Railway, Cloudflare, someone's relay or an upload site. Connections coming in still work.
import dns from "node:dns";
import net from "node:net";

const LOCAL = new Set(["localhost", "127.0.0.1", "::1"]);
const refuse = (where) => {
  console.error(`VERIFY-OUTSIDE ${where}`);
  return Object.assign(new Error(`blocked by tools/verify.mjs: ${where}`), { code: "ENOTFOUND" });
};
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const o = Array.isArray(args[0]) ? args[0][0] : args[0];
  const host = typeof o === "object" && o ? (o.path ? "localhost" : o.host ?? "localhost") : typeof args[1] === "string" ? args[1] : "localhost";
  if (!LOCAL.has(host)) { this.destroy(refuse(host)); return this; }
  return connect.apply(this, args);
};
const lookup = dns.lookup;
dns.lookup = (host, ...rest) => (LOCAL.has(host) ? lookup(host, ...rest) : rest.at(-1)(refuse(host)));
const lookupAsync = dns.promises.lookup;
dns.promises.lookup = async (host, ...rest) => { if (!LOCAL.has(host)) throw refuse(host); return lookupAsync(host, ...rest); };
