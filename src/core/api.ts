/**
 * Thin read-only client for the Content Hub REST API.
 *
 * Inside Content Hub the component runs on the same origin as the API, so the
 * signed-in user's session is used and the simulator only sees what that user may see.
 * In local development, Vite proxies /api to an instance (see vite.config.ts).
 */

export type Getter = (path: string) => Promise<any>;

export interface ChEntity {
  id: number;
  identifier: string;
  properties: Record<string, any>;
  relations: Record<string, { href: string }>;
  renditions?: Record<string, { href: string }[]>;
  public_link?: string;
  entitydefinition?: { href: string };
  modified_on?: string;
}

/** Strip the origin so absolute hrefs from the API work through any proxy. */
export const toPath = (href: string) => href.replace(/^https?:\/\/[^/]+/, '');
export const idOf = (href: string) => Number(href.split('/').pop());

export function fetchGetter(base = ''): Getter {
  return async (path) => {
    // Content Hub rate-limits bursts with 429, so back off and retry a few times.
    for (let attempt = 0; ; attempt++) {
      const res = await fetch(base + toPath(path), {
        credentials: 'include',
        headers: { Accept: 'application/json' },
      });
      if ((res.status === 429 || res.status === 503) && attempt < 5) {
        const wait = Number(res.headers.get('Retry-After')) * 1000 || 600 * 2 ** attempt;
        await new Promise((z) => setTimeout(z, wait));
        continue;
      }
      if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${toPath(path)}`);
      return res.json();
    }
  };
}

/** Use the pre-authenticated client Content Hub hands to external components, if it has a raw GET. */
export function clientGetter(client: any): Getter | null {
  const raw = client?.raw;
  if (!raw || typeof raw.getAsync !== 'function') return null;
  return async (path) => {
    const r = await raw.getAsync(toPath(path));
    return r?.content ?? r;
  };
}

/** Small concurrency limiter so a big campaign does not flood the API. */
export function limit(n: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  const next = () => {
    if (active >= n || !queue.length) return;
    active++;
    queue.shift()!();
  };
  return <T,>(fn: () => Promise<T>) =>
    new Promise<T>((ok, ko) => {
      queue.push(() =>
        fn()
          .then(ok, ko)
          .finally(() => {
            active--;
            next();
          }),
      );
      next();
    });
}

export class ChApi {
  private cache = new Map<string, Promise<any>>();
  private run = limit(4);
  private get: Getter;
  constructor(get: Getter) {
    this.get = get;
  }

  json(path: string, fresh = false): Promise<any> {
    const p = toPath(path);
    if (fresh || !this.cache.has(p)) {
      const req = this.run(() => this.get(p));
      req.catch(() => this.cache.delete(p));
      this.cache.set(p, req);
    }
    return this.cache.get(p)!;
  }

  entity(id: number, fresh = false): Promise<ChEntity> {
    return this.json(`/api/entities/${id}`, fresh);
  }

  /** Ids on the other side of a relation, whichever role this entity plays. */
  async related(id: number, relation: string, fresh = false): Promise<number[]> {
    try {
      const r = await this.json(`/api/entities/${id}/relations/${relation}`, fresh);
      const list = r.children ?? r.parents ?? (r.parent ? [r.parent] : r.child ? [r.child] : []);
      return list.map((x: { href: string }) => idOf(x.href));
    } catch {
      return [];
    }
  }

  async query(q: string, take = 100): Promise<ChEntity[]> {
    const out: ChEntity[] = [];
    for (let skip = 0; ; skip += take) {
      const r = await this.json(`/api/entities/query?query=${encodeURIComponent(q)}&take=${take}&skip=${skip}`, true);
      out.push(...(r.items ?? []));
      if (!r.items?.length || out.length >= (r.total_items ?? 0) || skip > 2000) break;
    }
    return out;
  }

  clear() {
    this.cache.clear();
  }
}
