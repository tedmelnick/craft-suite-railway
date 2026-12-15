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
 *  Limit: a public name that resolves to a private address is not caught here
 *  (the relay never resolves it); Chrome's Private Network Access rules are the
 *  next layer for that case. */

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
  if (!host.startsWith("[")) return false;
  const h = host.slice(1, -1).toLowerCase();
  if (h === "::" || h === "::1") return true;
  if (/^f[cd][0-9a-f]{2}:/.test(h)) return true;       // unique local fc00::/7
  if (/^fe[89ab][0-9a-f]:/.test(h)) return true;       // link-local fe80::/10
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
  const host = url.hostname.toLowerCase();
  if (url.protocol === "https:" && host === "shelf") return { ok: true, url, allowListed: false, shelf: true };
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
