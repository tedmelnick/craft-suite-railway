/** Counts failed logins and failed bridge connections per client in a sliding
 *  window. It never decides about a correct token: callers check the token
 *  FIRST and only consult this for failures, so nobody can use up someone
 *  else's allowance and lock them out (visitors who come through the same proxy
 *  share an address). Memory stays bounded: old entries are pruned and the map
 *  never grows past maxKeys. */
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

  /** Count one failure. Returns true when the key was already over its limit. */
  fail(key: string, now = Date.now()): boolean {
    const list = this.recent(key, now);
    if (list.length >= this.limit) return true;
    list.push(now);
    this.hits.set(key, list);
    if (this.hits.size > this.maxKeys) this.prune(now);
    return false;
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

/** Sockets that are open but haven't proved they hold the bridge token yet.
 *  When the pool is full the newcomer is let in and an old one is dropped: the
 *  oldest socket of whichever client holds the most. A real tab sends its token
 *  the moment it opens, so a flood pushes out its own sockets, not the tab. */
export class PendingPool {
  private items = new Set<{ key: string; drop: () => void }>();

  constructor(private readonly max: number) {}

  /** Returns a function that takes the socket out of the pool. */
  add(key: string, drop: () => void): () => void {
    if (this.items.size >= this.max) this.evict();
    const item = { key, drop };
    this.items.add(item);
    return () => { this.items.delete(item); };
  }

  private evict(): void {
    const counts = new Map<string, number>();
    for (const i of this.items) counts.set(i.key, (counts.get(i.key) ?? 0) + 1);
    const most = Math.max(...counts.values());
    for (const i of this.items) {
      if (counts.get(i.key) === most) { this.items.delete(i); i.drop(); return; }
    }
  }

  size(): number { return this.items.size; }
}

/** The client's address for counting failures. Railway's public edge overwrites
 *  X-Real-IP on every request, so a caller can't forge it there; anywhere else
 *  it is just a header, so it is used only when trustRealIp is set. The other
 *  forwarding headers (X-Forwarded-For, CF-Connecting-IP) are never used: anyone
 *  who calls the relay directly can put what they like in them. */
export function clientKey(headers: Record<string, string | string[] | undefined>, remote: string | undefined, trustRealIp: boolean): string {
  const raw = trustRealIp ? headers["x-real-ip"] : undefined;
  const value = (Array.isArray(raw) ? raw[0] : raw)?.trim();
  return (value || remote || "unknown").slice(0, 64);
}
