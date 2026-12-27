import type { SeriesId } from '@bwenge/data';
import { readWhole, writeWhole } from './file.js';

/** US jobs and prices from the Bureau of Labor Statistics itself: public figures, free, no key. Its open service answers 25 questions a day, so one question asks for everything and it is asked rarely. */
const URL_V1 = 'https://api.bls.gov/publicAPI/v1/timeseries/data/';
const SOURCE: Record<SeriesId, { id: string; how: 'change' | 'mm' | 'yy' | 'plain' }> = {
  nfp: { id: 'CES0000000001', how: 'change' }, cpi_mm: { id: 'CUSR0000SA0', how: 'mm' }, cpi_yy: { id: 'CUUR0000SA0', how: 'yy' }, core_cpi_mm: { id: 'CUSR0000SA0L1E', how: 'mm' }, core_cpi_yy: { id: 'CUUR0000SA0L1E', how: 'yy' }, jobless: { id: 'LNS14000000', how: 'plain' }, earnings_mm: { id: 'CES0500000003', how: 'mm' },
};
export interface Point { /** The month it is about: 2026-11. */ month: string; value: number }
export type Figures = Partial<Record<SeriesId, Point[]>>;
const back = (month: string, n: number) => { const [y, m] = month.split('-').map(Number) as [number, number], d = new Date(Date.UTC(y, m - 1 - n, 1)); return d.toISOString().slice(0, 7); };
const one = (n: number) => Math.round(n * 10) / 10 + 0;
/** The numbers people quote, from the index levels the bureau publishes. A month it could not measure is left out, and so is everything that needs it. */
export function figuresFrom(json: any): Figures {
  const level = new Map<string, Map<string, number>>(); for (const s of Array.isArray(json?.Results?.series) ? json.Results.series : []) level.set(String(s?.seriesID), new Map((Array.isArray(s?.data) ? s.data : []).flatMap((d: any) => { const v = Number(String(d?.value ?? '').replace(/,/g, '')), m = /^M(0[1-9]|1[0-2])$/.exec(String(d?.period)); return m && String(d.value).trim() !== '' && Number.isFinite(v) ? [[`${d.year}-${m[1]}`, v] as [string, number]] : []; })));
  const out: Figures = {};
  for (const [k, { id, how }] of Object.entries(SOURCE) as Array<[SeriesId, (typeof SOURCE)[SeriesId]]>) {
    const l = level.get(id); if (!l?.size) continue; const pts = [...l].sort(([a], [b]) => a.localeCompare(b)).flatMap(([month, v]) => { if (how === 'plain') return [{ month, value: one(v) }]; const was = l.get(back(month, how === 'yy' ? 12 : 1)); return was === undefined ? [] : [{ month, value: how === 'change' ? Math.round(v - was) : one((v / was - 1) * 100) }]; });
    if (pts.length) out[k] = pts.slice(-13);
  }
  return out;
}
export function createMacro(o: { file: string; fetcher?: typeof fetch; now?: () => number; log?: (m: string) => void; /** The releases these figures answer. */ due?: () => Array<{ at: number; id: SeriesId }> }) {
  const now = o.now ?? Date.now, log = o.log ?? (() => {}), f = o.fetcher ?? fetch; let saved = readWhole<{ at: number; figures: Figures }>(o.file, log) ?? { at: 0, figures: {} }, asked: number[] = [], going: Promise<void> | null = null;
  const refresh = () => going ?? (going = (async () => {
    const t = now(), year = new Date(t).getUTCFullYear(); asked = [...asked.filter((x) => t - x < 86_400_000), t];
    try { const r = await f(URL_V1, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ seriesid: [...new Set(Object.values(SOURCE).map((s) => s.id))], startyear: String(year - 2), endyear: String(year) }), signal: AbortSignal.timeout(20_000) }), j = (await r.json()) as any; if (j?.status !== 'REQUEST_SUCCEEDED') throw new Error(String(j?.message?.[0] ?? r.status).slice(0, 120)); const figures = figuresFrom(j); if (!Object.keys(figures).length) throw new Error('no figures'); saved = { at: t, figures }; writeWhole(o.file, JSON.stringify(saved)); log(`figures: ${Object.keys(figures).length} series from the BLS`); }
    catch (e) { log(`figures: the BLS did not answer (${(e as Error).message})`); }
  })().finally(() => { going = null; }));
  return {
    refresh, figures: () => saved.figures, at: () => saved.at,
    /** Called often; asks only when there may be something new: twice a day, and right after a release until the new month is there. */
    touch() {
      const t = now(), last = asked.at(-1) ?? saved.at, today = asked.filter((x) => t - x < 86_400_000).length; if (going || today >= 20) return;
      const wait = (o.due?.() ?? []).filter((x) => x.at <= t && t - x.at < 3 * 3_600_000 && saved.figures[x.id]?.at(-1)?.month !== back(new Date(x.at).toISOString().slice(0, 7), 1)).sort((a, b) => b.at - a.at)[0];
      if (t - last > 12 * 3_600_000 || (wait && t - last > (t - wait.at < 10 * 60_000 ? 90_000 : 20 * 60_000))) void refresh();
    },
    /** The number a release brought, once it is out. Releases are about the month before. */
    actual(id: SeriesId, at: number): Point | null { const p = saved.figures[id]?.at(-1); return p && at <= now() && p.month === back(new Date(at).toISOString().slice(0, 7), 1) ? p : null; },
  };
}
export type Macro = ReturnType<typeof createMacro>;
