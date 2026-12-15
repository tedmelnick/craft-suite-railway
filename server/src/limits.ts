/** Sliding-window counters keyed by client (IP) for failed logins and bridge
 *  connection attempts. A client that goes over the limit is refused with 429
 *  BEFORE its token is checked, so guessing and flooding are cut off while
 *  everyone else keeps working. Memory stays bounded: old entries are pruned
 *  and the map never grows past maxKeys. */
export class WindowLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly maxKeys = 10_000,
  ) {}

  private recent(key: string, now: number): number[] {
    const list = (this.hits.get(key) ?? []).filter((t) => now - t < this.windowMs);
    if (list.length) this.hits.set(key, list); else this.hits.delete(key);
    return list;
  }

  /** True when the key has used up its allowance in the current window. */
  blocked(key: string, now = Date.now()): boolean {
    return this.recent(key, now).length >= this.limit;
  }

  /** Count one event for the key. */
  record(key: string, now = Date.now()): void {
    const list = this.recent(key, now);
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > this.maxKeys) this.prune(now);
  }

  /** Drop expired entries; if still too many keys, drop the oldest. */
  prune(now = Date.now()): void {
    for (const key of [...this.hits.keys()]) this.recent(key, now);
    while (this.hits.size > this.maxKeys) {
      const first = this.hits.keys().next().value;
      if (first === undefined) break;
      this.hits.delete(first);
    }
  }

  size(): number { return this.hits.size; }
}

/** The client's address for rate limiting. Behind Railway's proxy, nginx or the
 *  Cloudflare Worker the socket address is the proxy's, so the first
 *  X-Forwarded-For entry is used when present. A client can forge that header,
 *  which only lets it pick its own bucket; it can't lift the per-token limits. */
export function clientKey(headers: Record<string, string | string[] | undefined>, remote?: string): string {
  const raw = headers["cf-connecting-ip"] ?? headers["x-forwarded-for"];
  const value = Array.isArray(raw) ? raw[0] : raw;
  const first = value?.split(",")[0]?.trim();
  return (first || remote || "unknown").slice(0, 64);
}
