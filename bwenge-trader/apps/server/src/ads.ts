import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { usd } from './pay.js';
import { kindOf } from './pictures.js';
import { esc, page } from './pages.js';

/** app: the line in Markets and News. email: the line at the end of an alert. broker: the partner shown to people who have no broker yet. */
export const PLACES = ['app', 'email', 'broker'] as const;
export type Place = (typeof PLACES)[number];
/** One sponsor. Its picture, if any, is kept and served by this server; no outside script or tracker ever loads. asked: someone wants it. agreed: waiting for their money. on: it runs. */
export interface Ad { id: string; place: Place; state: 'asked' | 'agreed' | 'on'; by: string; line: string; url: string; /** The last day it runs, or null. */ until: number | null; shown: number; clicks: number; at: number; contact?: string; weeks?: number; /** What it costs in all, US dollars. */ price?: number; /** Has a picture: when it was put there. */ pic?: number; /** Paused by the admin. */ held?: boolean }
export type AdInput = { place: Place; by: string; line: string; url: string; until: number | null };
export type AdAsk = Omit<AdInput, 'until'> & { contact: string; weeks: number };
export interface AdDesk { ads: Array<Ad & { on: boolean }>; rates: Record<Place, number>; earned: { month: number; all: number }; /** Income by month. */ months: Record<string, number> }
export type Ads = ReturnType<typeof createAds>;
const WEEK = 7 * 86_400_000, clean = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max), placeOf = (v: unknown): Place => (PLACES.includes(v as Place) ? (v as Place) : 'app');
function basics(x: any): Omit<AdInput, 'until'> | string {
  const by = clean(x?.by, 30), line = clean(x?.line, 80); if (by.length < 2) return 'Give the sponsor’s name.'; if (line.length < 4) return 'Write one line of text.';
  let url: URL; try { url = new URL(String(x?.url ?? '')); } catch { return 'Give a full link, starting with https.'; } if (url.protocol !== 'https:' || url.username) return 'Give a full link, starting with https.';
  return { place: placeOf(x?.place), by, line, url: url.href.slice(0, 500) };
}
/** Checks what the owner typed. Returns the ad, or what is wrong with it. */
export function readAd(x: any, now: number): AdInput | string {
  const b = basics(x); if (typeof b === 'string') return b;
  const until = x?.until ? Date.parse(`${String(x.until).slice(0, 10)}T23:59:59Z`) : null; if (until !== null && (!Number.isFinite(until) || until < now)) return 'The last day has already passed.';
  return { ...b, until };
}
/** Checks what a sponsor typed on the public page. */
export function readAsk(x: any): AdAsk | string {
  const b = basics(x); if (typeof b === 'string') return b; const contact = clean(x?.contact, 120).toLowerCase(), weeks = Math.round(Number(x?.weeks));
  if (!/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(contact)) return 'Give your email, so we can answer.'; if (!(weeks >= 1 && weeks <= 52)) return 'Pick from 1 to 52 weeks.'; return { ...b, contact, weeks };
}
/** Only a first price: the owner sets their own. */
export const FIRST_RATES: Record<Place, number> = { app: 20, email: 12, broker: 30 };
/** The first version counted in Rwandan francs. */
const FRANCS = 1450;
export function createAds(o: { file: string; now?: () => number }) {
  const now = o.now ?? Date.now, turn: Record<string, number> = {}; let ads: Ad[] = [], rates = { ...FIRST_RATES }, income: Array<{ at: number; by: string; usd: number }> = [], late: ReturnType<typeof setTimeout> | null = null;
  try {
    const j = JSON.parse(readFileSync(o.file, 'utf8')) as any, list = Array.isArray(j) ? j : j?.ads; // the first version kept only the list
    if (Array.isArray(list)) ads = list.filter((a) => a && typeof a.id === 'string' && /^https:\/\//.test(a.url)).map((a) => ({ ...a, place: placeOf(a.place), state: ['asked', 'agreed'].includes(a.state) ? a.state : 'on', at: a.at ?? 0 }));
    const dollars = j?.money === 'usd', money = (n: number) => (dollars ? n : Math.round(n / FRANCS)); if (!dollars) for (const a of ads) if (a.price) a.price = money(a.price);
    if (!Array.isArray(j)) { for (const p of PLACES) if (Number.isFinite(j?.rates?.[p])) rates[p] = money(j.rates[p]); if (Array.isArray(j?.income)) income = j.income.map((i: any) => ({ at: Number(i.at) || 0, by: String(i.by ?? ''), usd: dollars ? Number(i.usd) || 0 : money(Number(i.rwf) || 0) })); }
  } catch { /* none yet */ }
  const save = () => { if (late) clearTimeout(late); late = null; try { mkdirSync(dirname(o.file), { recursive: true }); writeFileSync(`${o.file}.tmp`, JSON.stringify({ money: 'usd', ads, rates, income }, null, 1), { mode: 0o600 }); renameSync(`${o.file}.tmp`, o.file); } catch { /* read only */ } }, soon = () => { late ??= setTimeout(save, 10_000); late.unref?.(); };
  const on = (a: Ad) => a.state === 'on' && !a.held && (a.until === null || a.until > now()), get = (id: string) => ads.find((a) => a.id === id), picFile = (id: string) => join(dirname(o.file), 'ad-pictures', id);
  return {
    /** The next sponsor in turn for a place, or null when it is not sold. */
    next(place: Place = 'app'): (Pick<Ad, 'id' | 'by' | 'line'> & { host: string; pic?: string }) | null { const l = ads.filter((a) => a.place === place && on(a)); if (!l.length) return null; const n = turn[place] ?? 0, a = l[n % l.length]!; turn[place] = n + 1; a.shown++; soon(); return { id: a.id, by: a.by, line: a.line, host: new URL(a.url).hostname.replace(/^www\./, ''), ...(a.pic ? { pic: `/api/ads/pic/${a.id}?v=${a.pic}` } : {}) }; },
    click(id: string): string | null { const a = get(id); if (!a || a.state !== 'on') return null; a.clicks++; soon(); return a.url; },
    desk(): AdDesk { const m = new Date(now()).toISOString().slice(0, 7); return { ads: ads.map((a) => ({ ...a, on: on(a) })), rates, earned: { month: income.filter((i) => new Date(i.at).toISOString().startsWith(m)).reduce((n, i) => n + i.usd, 0), all: income.reduce((n, i) => n + i.usd, 0) }, months: income.reduce<Record<string, number>>((o, i) => { const k = new Date(i.at).toISOString().slice(0, 7); o[k] = (o[k] ?? 0) + i.usd; return o; }, {}) }; },
    rates: () => ({ ...rates }),
    get: (id: string) => get(id) ?? null,
    /** The sponsor's picture, checked by its first bytes, or taken away with null. */
    setPic(id: string, body: Buffer | null): string | null { const a = get(id); if (!a) return 'That ad is gone.'; if (!body) { delete a.pic; try { rmSync(picFile(id), { force: true }); } catch { /* gone */ } save(); return null; } if (body.length > 300_000 || !kindOf(body)) return 'Use a JPG, PNG or WebP picture.'; try { mkdirSync(dirname(picFile(id)), { recursive: true }); writeFileSync(picFile(id), body, { mode: 0o600 }); } catch { return 'The picture could not be saved.'; } a.pic = now(); save(); return null; },
    pic(id: string): { type: string; body: Buffer } | null { const a = get(id); if (!a?.pic) return null; try { const body = readFileSync(picFile(id)), type = kindOf(body); return type ? { type, body } : null; } catch { return null; } },
    add(x: AdInput): string | null { if (ads.filter((a) => a.state === 'on').length >= 30) return null; const id = randomBytes(6).toString('hex'); ads.push({ id, ...x, state: 'on', at: now(), shown: 0, clicks: 0 }); save(); return id; },
    /** A request from the public page. It shows nowhere until the owner agrees and has the money. */
    ask(x: AdAsk): Ad | null { if (ads.filter((a) => a.state === 'asked').length >= 60) return null; const a: Ad = { id: randomBytes(12).toString('hex'), ...x, state: 'asked', until: null, at: now(), shown: 0, clicks: 0, price: rates[x.place] * x.weeks }; ads.push(a); save(); return a; },
    agree(id: string): Ad | string { const a = get(id); if (!a || a.state !== 'asked') return 'That request is gone.'; a.state = 'agreed'; save(); return a; },
    /** The money came: the weeks start now. */
    start(id: string): Ad | string { const a = get(id); if (!a || a.state !== 'agreed') return 'That request is gone.'; a.state = 'on'; a.until = now() + (a.weeks ?? 1) * WEEK; income.push({ at: now(), by: a.by, usd: a.price ?? 0 }); save(); return a; },
    setup(x: any): string | null { const next = { ...rates }; for (const p of PLACES) { const n = Math.round(Number(x?.rates?.[p]) * 100) / 100; if (!(n >= 1 && n <= 100_000)) return 'An ad costs from $1 a week.'; next[p] = n; } rates = next; save(); return null; },
    /** Stops showing an ad, or shows it again. Its last day does not move. */
    hold(id: string, held: boolean): string | null { const a = get(id); if (!a || a.state !== 'on') return 'That ad is not running.'; if (held) a.held = true; else delete a.held; save(); return null; },
    /** New words, link, place or last day. What it was paid stays, and an ad that has ended starts again only with a new last day. */
    edit(id: string, x: AdInput): string | null { const a = get(id); if (!a) return 'That ad is gone.'; const over = a.until !== null && a.until <= now(); Object.assign(a, a.state === 'on' ? { ...x, until: x.until ?? (over ? a.until : null) } : { ...x, until: a.until }); save(); return null; },
    /** The money went back: the ad stops and the income is taken off. */
    refund(id: string, usd: number, by: string) { const a = get(id); if (a) a.held = true; income.push({ at: now(), by, usd: -usd }); save(); },
    income: () => income.map((i) => ({ ...i })),
    remove(id: string) { try { rmSync(picFile(id), { force: true }); } catch { /* none */ } ads = ads.filter((a) => a.id !== id); save(); },
  };
}

export const PLACE_TEXT: Record<Place, [string, string]> = { app: ['In the app', 'A card in Markets and News, with your picture.'], email: ['In alert emails', 'One line at the end of an alert.'], broker: ['For new traders', 'Shown to people about to connect a broker.'] };
/** The public page where a sponsor books. Plain HTML: it works without the app and without signing in. */
export function adPage(rates: Record<Place, number>, o: { error?: string; done?: boolean; was?: Record<string, string> } = {}): string {
  const w = o.was ?? {}, v = (k: string) => esc(w[k] ?? ''), pick = placeOf(w.place);
  const body = o.done ? '<h1>Request sent</h1><p class="lead">We read each one and answer by email. You pay only after we say yes.</p><a class="go" href="/advertise">Send another</a>' : `<h1>Advertise on Fidxtrade</h1><p class="lead">Clearly marked, never moving, in front of people who follow the markets.</p>
<form method="post" action="/advertise"><fieldset><legend>Where</legend>${PLACES.map((p) => `<label class="place"><input type="radio" name="place" value="${p}"${p === pick ? ' checked' : ''}><span><b>${PLACE_TEXT[p][0]}</b><small>${PLACE_TEXT[p][1]}</small></span><em>${usd(rates[p])}<small>a week</small></em></label>`).join('')}</fieldset>
<div class="look" aria-hidden="true"><small>Ad</small><span><b>Your name</b> Your line, up to 80 letters</span></div>
<label>Name<input name="by" maxlength="30" required value="${v('by')}"></label><label>Your line<input name="line" maxlength="80" required value="${v('line')}"></label><label>Link<input name="url" type="url" placeholder="https://" required value="${v('url')}"></label>
<div class="two"><label>Weeks<input name="weeks" type="number" min="1" max="52" required value="${v('weeks') || '4'}"></label><label>Your email<input name="contact" type="email" required value="${v('contact')}"></label></div>
<label class="trap" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>${o.error ? `<p class="err" role="alert">${esc(o.error)}</p>` : ''}
<button class="go" type="submit">Send request</button><p class="fine">You pay after we say yes. We refuse promised profits, loans, betting and copied brands.</p></form>`;
  return page('Advertise', body, { css: AD_CSS });
}
const AD_CSS = `fieldset{margin:0;padding:0;border:0}legend{padding:0 0 6px;color:#a3a3a3;font-size:13px}.place{display:flex;align-items:center;gap:14px;padding:14px 0;border-top:1px solid #222;color:#fff;font-size:15px;cursor:pointer}.place input{width:18px;height:18px;margin:0;accent-color:#fff}.place input:focus-visible{outline:2px solid #fff;outline-offset:3px}.place span{flex:1}.place b{display:block;font-weight:600}.place small{display:block;color:#a3a3a3;font-size:13px}.place em{font-style:normal;font-weight:600;text-align:right;font-variant-numeric:tabular-nums}.place em small{font-weight:400}
.look{display:flex;align-items:center;gap:10px;padding:12px 14px;border:1px solid #2c2c2c;border-radius:12px;font-size:14px;color:#cfcfcf}.look small{padding:0 5px;border:1px solid #555;border-radius:4px;color:#a3a3a3;font-size:11px}.look b{margin-right:4px;color:#fff;font-weight:600}.two{display:grid;grid-template-columns:110px 1fr;gap:14px}`;
