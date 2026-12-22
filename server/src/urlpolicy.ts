/** Which URLs send_file / put_file may use. The app tab fetches or uploads
 *  from the user's own browser, so without limits a tool call could reach the
 *  user's home network (router, NAS) or upload to a plain-http address.
 *
 *  Allowed: https URLs to public host names, and the suite's shared shelf
 *  (https://shelf/<name>). Refused: http, other schemes, credentials in the
 *  URL, IP addresses in private/loopback/link-local ranges, and local-only
 *  names (localhost, *.local, *.lan, *.internal, *.home.arpa ...).
 *  Hosts listed in URL_ALLOW_HOSTS (e.g. "localhost:8765,nas.lan") are let
 *  through as-is, http included, for a deliberate local receiver.
 *
 *  checkTransferUrl looks at the address as written; checkResolved then looks
 *  the name up and refuses it if any answer is a private address. send_file is
 *  narrower still: only hosts in SEND_ALLOW_HOSTS (sendAllowed).
 *
 *  Limit: the page looks the name up again when it connects, so a name whose
 *  owner changes the answer in between can still slip past checkResolved; the
 *  browser's own private-network rules are the next layer. */
import dns from "node:dns/promises";

const LOCAL_SUFFIXES = [".localhost", ".local", ".lan", ".internal", ".intranet", ".home", ".home.arpa", ".corp", ".private"];

function ipv4Private(host: string): boolean {
  const m = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (!m) return false;
  const [a, b] = [Number(m[1]), Number(m[2])];
  return a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||   // carrier-grade NAT
    (a === 169 && b === 254) ||             // link-local
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0) ||
    (a === 198 && (b === 18 || b === 19));  // benchmarking
}

function ipv6Private(host: string): boolean {
  if (!host.includes(":")) return false;
  const h = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (h === "::" || h === "::1") return true;
  if (/^f[cd][0-9a-f]{2}:/.test(h)) return true;       // unique local fc00::/7
  if (/^fe[89ab][0-9a-f]:/.test(h)) return true;       // link-local fe80::/10
  if (/^ff[0-9a-f]{2}:/.test(h)) return true;          // multicast
  if (/^64:ff9b:/.test(h)) return true;                // NAT64: an IPv4 address in disguise
  const mapped = h.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return ipv4Private(mapped[1]);
  const mappedHex = h.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);
  if (mappedHex) {
    const hi = parseInt(mappedHex[1], 16), lo = parseInt(mappedHex[2], 16);
    return ipv4Private(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  return false;
}

export function parseAllowHosts(csv: string): string[] {
  return csv.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
}

export type UrlCheck = { ok: true; url: URL; allowListed: boolean; shelf: boolean } | { ok: false; error: string };

export function checkTransferUrl(raw: string, allowHosts: string[] = []): UrlCheck {
  let url: URL;
  try { url = new URL(raw); } catch { return { ok: false, error: "url is not a valid absolute URL" }; }
  // "nas.local." is the same name as "nas.local": the dot must not hide it.
  const written = url.hostname.toLowerCase();
  const host = written.replace(/\.+$/, "");
  if (url.protocol === "https:" && written === "shelf") return { ok: true, url, allowListed: false, shelf: true };
  if (allowHosts.includes(url.host.toLowerCase()) || allowHosts.includes(host)) {
    if (url.protocol !== "https:" && url.protocol !== "http:") return { ok: false, error: "only http(s) urls are allowed" };
    return { ok: true, url, allowListed: true, shelf: false };
  }
  if (url.protocol !== "https:") return { ok: false, error: "only https urls are allowed (or https://shelf/<name>); add the host to URL_ALLOW_HOSTS for a local receiver" };
  if (url.username || url.password) return { ok: false, error: "urls with a user name or password are not allowed" };
  if (host === "localhost" || !host.includes(".") || LOCAL_SUFFIXES.some((s) => host.endsWith(s)) || ipv4Private(host) || ipv6Private(host)) {
    return { ok: false, error: `"${host}" is a local or private-network address; refused (add it to URL_ALLOW_HOSTS to allow it on purpose)` };
  }
  return { ok: true, url, allowListed: false, shelf: false };
}

/** May send_file upload here? Exact host, "*.example.com" for subdomains, or "*". */
export function sendAllowed(url: URL, sendHosts: string[]): boolean {
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  const withPort = url.port ? `${host}:${url.port}` : host;
  return sendHosts.some((h) => h === "*" || h === withPort || (h.startsWith("*.") && !url.port && host.endsWith(h.slice(1))));
}

export type Lookup = (host: string) => Promise<string[]>;
const systemLookup: Lookup = async (host) => (await dns.lookup(host, { all: true })).map((a) => a.address);

/** Look a public name up and refuse it if any answer is a private address, or
 *  if it can't be looked up at all. Returns a problem or null. */
export async function checkResolved(url: URL, lookup: Lookup = systemLookup, timeoutMs = 4_000): Promise<string | null> {
  const host = url.hostname.toLowerCase().replace(/\.+$/, "");
  if (host.startsWith("[") || /^[\d.]+$/.test(host)) return null; // already an address, checked as written
  let timer: NodeJS.Timeout | undefined;
  try {
    const late = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("timeout")), timeoutMs); });
    const found = await Promise.race([lookup(host), late]);
    if (found.length === 0) return `"${host}" could not be looked up; refused`;
    if (found.some((a) => ipv4Private(a) || ipv6Private(a))) return `"${host}" points to a private-network address; refused (add it to URL_ALLOW_HOSTS to allow it on purpose)`;
    return null;
  } catch {
    return `"${host}" could not be looked up; refused`;
  } finally {
    clearTimeout(timer);
  }
}
