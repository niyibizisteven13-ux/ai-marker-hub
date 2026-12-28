import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

const MAX_PIC = 1_600_000, MAX_PAGE = 400_000, KEEP = 40_000_000;
/** Addresses inside this machine or its network. A headline must never make the server read those. */
export function isPrivate(ip: string): boolean {
  const v4 = /^(?:::ffff:)?(\d+)\.(\d+)\.(\d+)\.(\d+)$/i.exec(ip); if (v4) { const [a, b] = [Number(v4[1]), Number(v4[2])]; return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b < 128) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b < 32) || (a === 192 && (b === 168 || b === 0)) || (a === 198 && (b === 18 || b === 19)); }
  return !/^[23]/.test(ip.toLowerCase()) || /^2001:db8/i.test(ip) || /^2002:/i.test(ip); // only public IPv6 starts with 2 or 3
}
export const kindOf = (b: Uint8Array): string | null => (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg' : b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? 'image/png' : b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 ? 'image/webp' : null);
const plain = (s: string) => s.replace(/&amp;/g, '&').replace(/&#x2F;/gi, '/').replace(/&quot;/g, '"');
/** The picture a page offers for sharing. */
export function sharedPicture(html: string, base: string): string | null {
  for (const m of html.matchAll(/<meta\s[^>]*>/gi)) { const t = m[0]; if (!/(?:property|name)\s*=\s*["']?(?:og:image(?::secure_url|:url)?|twitter:image(?::src)?)["'\s>]/i.test(t)) continue; const c = /content\s*=\s*(?:"([^"]+)"|'([^']+)')/i.exec(t); if (c) { try { return new URL(plain(c[1] ?? c[2]!), base).href; } catch { /* the next one */ } } }
  return null;
}
type Pic = { type: string; body: Buffer };
/** Pictures of the news, fetched by this server once and kept for a while, so a reader's browser never talks to the publisher until they open the story. */
export function createPictures(o: { /** The story's own picture or page, by its id. */ find: (id: string) => { pic?: string; page?: string } | null; fetcher?: typeof fetch; resolve?: (host: string) => Promise<string[]>; now?: () => number }) {
  const f = o.fetcher ?? fetch, now = o.now ?? Date.now, res = o.resolve ?? (async (h: string) => (await lookup(h, { all: true })).map((x) => x.address)), have = new Map<string, Pic>(), miss = new Map<string, number>(), going = new Map<string, Promise<Pic | null>>(); let size = 0, open = 0; const queue: Array<() => void> = [];
  const safe = async (u: string): Promise<URL | null> => { let x: URL; try { x = new URL(u); } catch { return null; } if (x.protocol !== 'https:' || x.username || (x.port && x.port !== '443')) return null; const h = x.hostname.replace(/^\[|\]$/g, ''), ips = isIP(h) ? [h] : await res(h).catch(() => [] as string[]); return ips.length && !ips.some(isPrivate) ? x : null; };
  /** Follows a few redirects by hand, checking each address before it is asked. */
  const get = async (u: string, accept: string, max: number, whole: boolean): Promise<{ url: string; body: Buffer } | null> => {
    let at = u; for (let i = 0; i < 4; i++) {
      const x = await safe(at); if (!x) return null; const r = await f(x.href, { redirect: 'manual', headers: { accept, 'user-agent': 'Mozilla/5.0 (compatible; Fidxtrade/1.0)' }, signal: AbortSignal.timeout(8_000) });
      if (r.status >= 300 && r.status < 400) { const to = r.headers.get('location'); await r.body?.cancel().catch(() => {}); if (!to) return null; at = new URL(to, x).href; continue; }
      if (!r.ok || !r.body || (whole && Number(r.headers.get('content-length')) > max)) { await r.body?.cancel().catch(() => {}); return null; }
      const parts: Buffer[] = []; let n = 0; const rd = r.body.getReader(); for (;;) { const { value, done } = await rd.read(); if (done) break; n += value.length; if (n > max) { await rd.cancel().catch(() => {}); if (whole) return null; break; } parts.push(Buffer.from(value)); } return { url: x.href, body: Buffer.concat(parts) };
    } return null;
  };
  const slot = async <T>(job: () => Promise<T>): Promise<T> => { if (open >= 6) await new Promise<void>((ok) => queue.push(ok)); open++; try { return await job(); } finally { open--; queue.shift()?.(); } };
  const load = async (id: string): Promise<Pic | null> => {
    const s = o.find(id); if (!s) return null; let pic = s.pic ?? null; if (!pic && s.page) { const p = await get(s.page, 'text/html', MAX_PAGE, false); pic = p ? sharedPicture(p.body.toString('utf8'), p.url) : null; } if (!pic) return null;
    const r = await get(pic, 'image/webp,image/jpeg,image/png', MAX_PIC, true), type = r && kindOf(r.body); return r && type ? { type, body: r.body } : null;
  };
  return {
    async get(id: string): Promise<Pic | null> {
      const hit = have.get(id); if (hit) { have.delete(id); have.set(id, hit); return hit; } if ((miss.get(id) ?? 0) > now()) return null; let p = going.get(id);
      if (!p) { p = slot(() => load(id)).catch(() => null).then((x) => { if (x) { have.set(id, x); size += x.body.length; for (const [k, v] of have) { if (size <= KEEP) break; have.delete(k); size -= v.body.length; } } else { if (miss.size > 2000) miss.clear(); miss.set(id, now() + 3_600_000); } return x; }).finally(() => { going.delete(id); }); going.set(id, p); } return p;
    },
    /** Tried, and there is none. */ none: (id: string) => (miss.get(id) ?? 0) > now(),
  };
}
export type Pictures = ReturnType<typeof createPictures>;
