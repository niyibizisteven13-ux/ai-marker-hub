import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** One sponsor's line, sold and written by the owner. No outside script, picture or tracker ever loads. */
export interface Ad { id: string; by: string; line: string; url: string; /** The last day it runs, or null. */ until: number | null; shown: number; clicks: number }
export type AdInput = { by: string; line: string; url: string; until: number | null };
export type Ads = ReturnType<typeof createAds>;
const clean = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
/** Checks what the owner typed. Returns the ad, or what is wrong with it. */
export function readAd(x: any, now: number): AdInput | string {
  const by = clean(x?.by, 30), line = clean(x?.line, 80); if (by.length < 2) return 'Give the sponsor’s name.'; if (line.length < 4) return 'Write one line of text.';
  let url: URL; try { url = new URL(String(x?.url ?? '')); } catch { return 'Give a full link, starting with https.'; } if (url.protocol !== 'https:' || url.username) return 'Give a full link, starting with https.';
  const until = x?.until ? Date.parse(`${String(x.until).slice(0, 10)}T23:59:59Z`) : null; if (until !== null && (!Number.isFinite(until) || until < now)) return 'The last day has already passed.';
  return { by, line, url: url.href.slice(0, 500), until };
}
export function createAds(o: { file: string; now?: () => number }) {
  const now = o.now ?? Date.now; let ads: Ad[] = [], turn = 0, late: ReturnType<typeof setTimeout> | null = null;
  try { const j = JSON.parse(readFileSync(o.file, 'utf8')) as Ad[]; if (Array.isArray(j)) ads = j.filter((a) => a && typeof a.id === 'string' && /^https:\/\//.test(a.url)); } catch { /* none yet */ }
  const save = () => { if (late) clearTimeout(late); late = null; try { mkdirSync(dirname(o.file), { recursive: true }); writeFileSync(`${o.file}.tmp`, JSON.stringify(ads, null, 1)); renameSync(`${o.file}.tmp`, o.file); } catch { /* read only */ } }, soon = () => { late ??= setTimeout(save, 10_000); late.unref?.(); };
  return {
    /** The next sponsor in turn, or null when the space is not sold. */
    next(): Pick<Ad, 'id' | 'by' | 'line'> & { host: string } | null { const on = ads.filter((a) => a.until === null || a.until > now()); if (!on.length) return null; const a = on[turn++ % on.length]!; a.shown++; soon(); return { id: a.id, by: a.by, line: a.line, host: new URL(a.url).hostname.replace(/^www\./, '') }; },
    click(id: string): string | null { const a = ads.find((x) => x.id === id); if (!a) return null; a.clicks++; soon(); return a.url; },
    all: () => ads.map((a) => ({ ...a, on: a.until === null || a.until > now() })),
    add(x: AdInput): boolean { if (ads.length >= 20) return false; ads.push({ id: randomBytes(6).toString('hex'), ...x, shown: 0, clicks: 0 }); save(); return true; },
    remove(id: string) { ads = ads.filter((a) => a.id !== id); save(); },
  };
}
