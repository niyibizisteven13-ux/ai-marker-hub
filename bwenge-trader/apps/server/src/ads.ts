import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** app: the line in Markets and News. email: the line at the end of an alert. broker: the partner shown to people who have no broker yet. */
export const PLACES = ['app', 'email', 'broker'] as const;
export type Place = (typeof PLACES)[number];
/** One sponsor's line. No outside script, picture or tracker ever loads. asked: someone wants it. agreed: waiting for their money. on: it runs. */
export interface Ad { id: string; place: Place; state: 'asked' | 'agreed' | 'on'; by: string; line: string; url: string; /** The last day it runs, or null. */ until: number | null; shown: number; clicks: number; at: number; contact?: string; weeks?: number; /** What it costs in all, RWF. */ price?: number }
export type AdInput = { place: Place; by: string; line: string; url: string; until: number | null };
export type AdAsk = Omit<AdInput, 'until'> & { contact: string; weeks: number };
export interface AdDesk { ads: Array<Ad & { on: boolean }>; rates: Record<Place, number>; /** How a sponsor pays, in the owner's words. */ pay: string; earned: { month: number; all: number } }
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
export const FIRST_RATES: Record<Place, number> = { app: 25_000, email: 15_000, broker: 40_000 };
export function createAds(o: { file: string; now?: () => number }) {
  const now = o.now ?? Date.now, turn: Record<string, number> = {}; let ads: Ad[] = [], rates = { ...FIRST_RATES }, pay = '', income: Array<{ at: number; by: string; rwf: number }> = [], late: ReturnType<typeof setTimeout> | null = null;
  try {
    const j = JSON.parse(readFileSync(o.file, 'utf8')) as any, list = Array.isArray(j) ? j : j?.ads; // the first version kept only the list
    if (Array.isArray(list)) ads = list.filter((a) => a && typeof a.id === 'string' && /^https:\/\//.test(a.url)).map((a) => ({ ...a, place: placeOf(a.place), state: ['asked', 'agreed'].includes(a.state) ? a.state : 'on', at: a.at ?? 0 }));
    if (!Array.isArray(j)) { for (const p of PLACES) if (Number.isFinite(j?.rates?.[p])) rates[p] = j.rates[p]; pay = clean(j?.pay, 200); if (Array.isArray(j?.income)) income = j.income; }
  } catch { /* none yet */ }
  const save = () => { if (late) clearTimeout(late); late = null; try { mkdirSync(dirname(o.file), { recursive: true }); writeFileSync(`${o.file}.tmp`, JSON.stringify({ ads, rates, pay, income }, null, 1), { mode: 0o600 }); renameSync(`${o.file}.tmp`, o.file); } catch { /* read only */ } }, soon = () => { late ??= setTimeout(save, 10_000); late.unref?.(); };
  const on = (a: Ad) => a.state === 'on' && (a.until === null || a.until > now()), get = (id: string) => ads.find((a) => a.id === id);
  return {
    /** The next sponsor in turn for a place, or null when it is not sold. */
    next(place: Place = 'app'): (Pick<Ad, 'id' | 'by' | 'line'> & { host: string }) | null { const l = ads.filter((a) => a.place === place && on(a)); if (!l.length) return null; const n = turn[place] ?? 0, a = l[n % l.length]!; turn[place] = n + 1; a.shown++; soon(); return { id: a.id, by: a.by, line: a.line, host: new URL(a.url).hostname.replace(/^www\./, '') }; },
    click(id: string): string | null { const a = get(id); if (!a || a.state !== 'on') return null; a.clicks++; soon(); return a.url; },
    desk(): AdDesk { const m = new Date(now()).toISOString().slice(0, 7); return { ads: ads.map((a) => ({ ...a, on: on(a) })), rates, pay, earned: { month: income.filter((i) => new Date(i.at).toISOString().startsWith(m)).reduce((n, i) => n + i.rwf, 0), all: income.reduce((n, i) => n + i.rwf, 0) } }; },
    rates: () => ({ ...rates }),
    add(x: AdInput): boolean { if (ads.filter((a) => a.state === 'on').length >= 30) return false; ads.push({ id: randomBytes(6).toString('hex'), ...x, state: 'on', at: now(), shown: 0, clicks: 0 }); save(); return true; },
    /** A request from the public page. It shows nowhere until the owner agrees and has the money. */
    ask(x: AdAsk): Ad | null { if (ads.filter((a) => a.state === 'asked').length >= 60) return null; const a: Ad = { id: randomBytes(6).toString('hex'), ...x, state: 'asked', until: null, at: now(), shown: 0, clicks: 0, price: rates[x.place] * x.weeks }; ads.push(a); save(); return a; },
    agree(id: string): Ad | string { const a = get(id); if (!a || a.state !== 'asked') return 'That request is gone.'; if (!pay) return 'First write how sponsors pay you.'; a.state = 'agreed'; save(); return a; },
    /** The money came: the weeks start now. */
    start(id: string): Ad | string { const a = get(id); if (!a || a.state !== 'agreed') return 'That request is gone.'; a.state = 'on'; a.until = now() + (a.weeks ?? 1) * WEEK; income.push({ at: now(), by: a.by, rwf: a.price ?? 0 }); save(); return a; },
    setup(x: any): string | null { const next = { ...rates }; for (const p of PLACES) { const n = Math.round(Number(x?.rates?.[p])); if (!(n >= 0 && n <= 100_000_000)) return 'Prices are whole numbers in RWF.'; next[p] = n; } rates = next; pay = clean(x?.pay, 200); save(); return null; },
    remove(id: string) { ads = ads.filter((a) => a.id !== id); save(); },
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const rwf = (n: number) => `${n.toLocaleString('en-US')} RWF`;
const PLACE_TEXT: Record<Place, [string, string]> = { app: ['In the app', 'One line in Markets and News.'], email: ['In alert emails', 'One line at the end of an alert.'], broker: ['For new traders', 'Shown to people about to connect a broker.'] };
/** The public page where a sponsor books. Plain HTML: it works without the app and without signing in. */
export function adPage(rates: Record<Place, number>, o: { error?: string; done?: boolean; was?: Record<string, string> } = {}): string {
  const w = o.was ?? {}, v = (k: string) => esc(w[k] ?? ''), pick = placeOf(w.place);
  const body = o.done ? '<h1>Request sent</h1><p class="lead">We read each one and answer by email. You pay only after we say yes.</p><a class="go" href="/advertise">Send another</a>' : `<h1>Advertise on Fidxtrade</h1><p class="lead">One line of text, clearly marked, in front of people who follow the markets.</p>
<form method="post" action="/advertise"><fieldset><legend>Where</legend>${PLACES.map((p) => `<label class="place"><input type="radio" name="place" value="${p}"${p === pick ? ' checked' : ''}><span><b>${PLACE_TEXT[p][0]}</b><small>${PLACE_TEXT[p][1]}</small></span><em>${rwf(rates[p])}<small>a week</small></em></label>`).join('')}</fieldset>
<div class="look" aria-hidden="true"><small>Ad</small><span><b>Your name</b> Your line, up to 80 letters</span></div>
<label>Name<input name="by" maxlength="30" required value="${v('by')}"></label><label>Your line<input name="line" maxlength="80" required value="${v('line')}"></label><label>Link<input name="url" type="url" placeholder="https://" required value="${v('url')}"></label>
<div class="two"><label>Weeks<input name="weeks" type="number" min="1" max="52" required value="${v('weeks') || '4'}"></label><label>Your email<input name="contact" type="email" required value="${v('contact')}"></label></div>
<label class="trap" aria-hidden="true">Website<input name="website" tabindex="-1" autocomplete="off"></label>${o.error ? `<p class="err" role="alert">${esc(o.error)}</p>` : ''}
<button class="go" type="submit">Send request</button><p class="fine">You pay after we say yes. We refuse promised profits, loans, betting and copied brands.</p></form>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#000000"><title>Advertise on Fidxtrade</title><style>
*{box-sizing:border-box}body{margin:0;background:#000;color:#fff;font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}main{width:min(480px,100%);margin:0 auto;padding:40px 22px 64px}svg{display:block;margin-bottom:44px}h1{margin:0;font-size:34px;line-height:1.1;font-weight:600;letter-spacing:-.03em}.lead{margin:12px 0 32px;color:#a3a3a3;font-size:16px}
form{display:grid;gap:18px}fieldset{margin:0;padding:0;border:0}legend{padding:0 0 6px;color:#a3a3a3;font-size:13px}label{display:grid;gap:7px;color:#a3a3a3;font-size:13px}input:not([type=radio]){width:100%;height:48px;padding:0 15px;border:1px solid #2c2c2c;border-radius:12px;background:#000;color:#fff;font:inherit;font-size:16px;color-scheme:dark}input:focus{outline:0;border-color:#fff}
.place{display:flex;align-items:center;gap:14px;padding:14px 0;border-top:1px solid #222;color:#fff;font-size:15px;cursor:pointer}.place input{width:18px;height:18px;margin:0;accent-color:#fff}.place input:focus-visible{outline:2px solid #fff;outline-offset:3px}.place span{flex:1}.place b{display:block;font-weight:600}.place small{display:block;color:#a3a3a3;font-size:13px}.place em{font-style:normal;font-weight:600;text-align:right;font-variant-numeric:tabular-nums}.place em small{font-weight:400}
.look{display:flex;align-items:center;gap:10px;padding:12px 14px;border:1px solid #2c2c2c;border-radius:12px;font-size:14px;color:#cfcfcf}.look small{padding:0 5px;border:1px solid #555;border-radius:4px;color:#a3a3a3;font-size:11px}.look b{margin-right:4px;color:#fff;font-weight:600}.two{display:grid;grid-template-columns:110px 1fr;gap:14px}.trap{position:absolute;left:-9999px}
.go{display:inline-grid;place-items:center;height:50px;padding:0 26px;border:0;border-radius:25px;background:#fff;color:#000;font:inherit;font-weight:600;text-decoration:none;cursor:pointer}.go:hover{background:#e2e2e2}.go:focus-visible{outline:2px solid #fff;outline-offset:3px}.err{margin:0;color:#ff6b6b;font-size:14px}.fine{margin:0;color:#a3a3a3;font-size:13px}</style></head><body><main>
<svg width="40" height="40" viewBox="0 0 100 100" fill="#fff" aria-hidden="true"><path d="M27 2H43V16H90L74 40H12V16H27Z M12 53H67L51 77H43V98H27V77H12Z"/></svg>${body}</main></body></html>`;
}
