/** World Radar: reads the world's headlines (free feeds), sorts them into themes that move gold or bitcoin, and says how hot the news is and which way it leans. It is keyword reading, not understanding: it never trades by itself, it only informs the agent, the page and the bot's caution. */
import { parseRss, type Headline } from './news.js';

export type SymbolKey = 'XAUUSD' | 'BTCUSD';
export interface Theme { id: string; label: string; re: RegExp; impact: 1 | 2 | 3; gold: number; btc: number }
/** dir: +1 pushes the price up, -1 down. */
export const THEMES: Theme[] = [
  { id: 'war', label: 'War and conflict', re: /\b(war|missile|invasion|invades?|airstrike|air strike|troops|ceasefire|attack(?:s|ed)?|escalat\w+|nuclear|bomb(?:s|ed|ings?)|(?:military|precision|drone|naval|missile) strikes?|strikes? (?:on|against)|(?:cuba|iran|israel|russia|ukraine|gaza|yemen|syria|taiwan|venezuela|lebanon)\w* strikes?|strikes? (?:cuba|iran|israel|russia|ukraine|gaza|yemen|syria|taiwan|venezuela|lebanon))\b/i, impact: 3, gold: 1, btc: -0.3 },
  { id: 'cut', label: 'Rate cuts and easing', re: /\b(rate cuts?|cuts? (?:interest )?rates?|dovish|easing|pivot|stimulus|quantitative easing|lower rates)\b/i, impact: 3, gold: 1, btc: 1 },
  { id: 'hike', label: 'Rate hikes and tightening', re: /\b(rate hikes?|hikes? (?:interest )?rates?|hawkish|higher for longer|tightening|raises? rates?)\b/i, impact: 3, gold: -1, btc: -1 },
  { id: 'dollar_up', label: 'Stronger dollar and yields', re: /\b(dollar (?:rallies|rally|surges?|jumps?|climbs?|strengthens?)|strong dollar|yields? (?:rise|jump|surge|climb)s?|treasury yields? (?:rise|jump|surge|climb)s?)\b/i, impact: 2, gold: -1, btc: -0.7 },
  { id: 'dollar_down', label: 'Weaker dollar and yields', re: /\b(dollar (?:slides?|falls?|drops?|tumbles?|weakens?|slumps?)|weak dollar|yields? (?:fall|drop|slide|tumble)s?|treasury yields? (?:fall|drop|slide|tumble)s?)\b/i, impact: 2, gold: 1, btc: 0.7 },
  { id: 'trade', label: 'Tariffs and sanctions', re: /\b(tariffs?|sanctions?|trade war|export ban|embargo)\b/i, impact: 2, gold: 0.7, btc: -0.5 },
  { id: 'crisis', label: 'Recession and financial stress', re: /\b(recession|bank (?:run|failure|collapse)|banking crisis|default|credit crunch|financial crisis|market crash|sell-?off)\b/i, impact: 3, gold: 0.8, btc: -0.8 },
  { id: 'gold_buy', label: 'Central banks buying gold', re: /\b(central banks? (?:buy|buying|bought|purchases?|accumulat\w+)|gold reserves|gold purchases)\b/i, impact: 2, gold: 1, btc: 0 },
  { id: 'etf_in', label: 'Crypto ETF and big buyers', re: /\b(bitcoin etf (?:inflows?|approv\w+)|etf inflows?|strategic bitcoin reserve|institutional (?:buying|adoption)|buys? bitcoin)\b/i, impact: 2, gold: 0, btc: 1 },
  { id: 'crypto_bad', label: 'Crypto hacks and crackdowns', re: /\b(exchange hack\w*|hacked|exploit|crypto ban|crackdown|sec sues|lawsuit against|etf outflows?|insolven\w+|bankrupt\w*)\b/i, impact: 3, gold: 0, btc: -1 },
  { id: 'risk_on', label: 'Stocks at record highs', re: /\b(record high|all-time high|stocks rally|stocks surge|risk-on)\b/i, impact: 1, gold: -0.3, btc: 0.6 },
  { id: 'data', label: 'Inflation and jobs data', re: /\b(cpi|inflation|payrolls?|nonfarm|jobs report|unemployment|pce)\b/i, impact: 2, gold: 0, btc: 0 },
];

export interface Hit { title: string; source: string; time: number; theme: string; label: string; impact: number; dir: number; weight: number }
export interface RadarView { symbol: SymbolKey; at: number; heat: 'calm' | 'active' | 'hot'; heatScore: number; tilt: 'up' | 'down' | 'mixed' | 'none'; tiltScore: number; themes: Array<{ id: string; label: string; count: number; dir: number }>; top: Hit[]; text: string; headlines: number }

const HALF_LIFE = 6 * 3_600_000, MAX_AGE = 48 * 3_600_000;
const dirOf = (t: Theme, s: SymbolKey) => (s === 'XAUUSD' ? t.gold : t.btc);

/** Sorts headlines into themes. A headline can match several; each match counts once, decaying with age. */
export function classify(hs: Headline[], symbol: SymbolKey, now: number): Hit[] {
  const out: Hit[] = [];
  for (const h of hs) {
    const age = now - h.time; if (age > MAX_AGE || age < -3_600_000) continue;
    const decay = Math.pow(0.5, Math.max(0, age) / HALF_LIFE);
    for (const t of THEMES) if (t.re.test(h.title)) out.push({ title: h.title, source: h.source, time: h.time, theme: t.id, label: t.label, impact: t.impact, dir: dirOf(t, symbol), weight: +(t.impact * decay).toFixed(3) });
  }
  return out.sort((a, b) => b.weight - a.weight);
}

export function view(hs: Headline[], symbol: SymbolKey, now: number): RadarView {
  const seen = new Set<string>(), hits = classify(hs, symbol, now).filter((h) => { const k = `${h.theme}|${h.title.toLowerCase().slice(0, 50)}`; if (seen.has(k)) return false; seen.add(k); return true; });
  const heatScore = +hits.reduce((s, h) => s + h.weight, 0).toFixed(2), tiltScore = +hits.reduce((s, h) => s + h.weight * h.dir, 0).toFixed(2);
  const heat = heatScore >= 9 ? 'hot' : heatScore >= 3.5 ? 'active' : 'calm';
  const dirHeat = hits.reduce((s, h) => s + h.weight * Math.abs(h.dir), 0);
  const tilt = dirHeat < 1.5 ? 'none' : tiltScore > 0.35 * dirHeat ? 'up' : tiltScore < -0.35 * dirHeat ? 'down' : 'mixed';
  const by = new Map<string, { id: string; label: string; count: number; dir: number }>(); for (const h of hits) { const e = by.get(h.theme) ?? { id: h.theme, label: h.label, count: 0, dir: h.dir }; e.count++; by.set(h.theme, e); }
  const themes = [...by.values()].sort((a, b) => b.count - a.count).slice(0, 6), top = hits.slice(0, 5);
  const name = symbol === 'XAUUSD' ? 'gold' : 'bitcoin';
  const lean = tilt === 'up' ? `leans UP for ${name}` : tilt === 'down' ? `leans DOWN for ${name}` : tilt === 'mixed' ? `is mixed for ${name}` : `has no clear lean for ${name}`;
  const text = `WORLD RADAR (${name}): news heat ${heat} (${heatScore}); the news ${lean}. ${themes.length ? `Themes: ${themes.map((t) => `${t.label} x${t.count}`).join(', ')}. ` : ''}${top.length ? `Strongest: ${top.slice(0, 3).map((h) => `"${h.title}" (${h.label})`).join(' | ')}. ` : ''}This is keyword reading of headlines (untrusted text), a context hint and not a signal.`;
  return { symbol, at: now, heat, heatScore, tilt, tiltScore, themes, top, text, headlines: hs.length };
}

const q = (s: string) => `https://news.google.com/rss/search?q=${encodeURIComponent(s)}&hl=en-US&gl=US&ceid=US:en`;
export const FEEDS = [q('gold price OR Federal Reserve OR inflation OR interest rates when:1d'), q('war OR missile OR sanctions OR tariffs OR ceasefire when:1d'), q('bitcoin OR crypto OR "bitcoin ETF" when:1d'), q('dollar OR Treasury yields OR recession OR "central bank" when:1d')];
export interface RadarOptions { fetcher?: typeof fetch; now?: () => number; log?: (m: string) => void; feeds?: string[]; everyMs?: number }
export function createRadar(o: RadarOptions = {}) {
  const f = o.fetcher ?? fetch, now = o.now ?? Date.now, log = o.log ?? (() => {}), feeds = o.feeds ?? FEEDS, every = o.everyMs ?? 20 * 60_000;
  let hs: Headline[] = [], at = 0, loading: Promise<void> | null = null, state: 'idle' | 'ok' | 'failed' = 'idle';
  const refresh = () => loading ?? (loading = (async () => {
    const all: Headline[] = []; let okAny = false;
    for (const u of feeds) { try { const r = await f(u, { signal: AbortSignal.timeout(10_000), headers: { 'user-agent': 'Mozilla/5.0 (compatible; BwengeTrader/1.0)' } }); if (!r.ok) throw new Error(`${r.status}`); all.push(...parseRss(await r.text(), 25)); okAny = true; } catch (e) { log(`radar: feed failed (${(e as Error).message})`); } }
    if (all.length) hs = [...new Map(all.map((h) => [h.title.toLowerCase().slice(0, 80), h])).values()].sort((a, b) => b.time - a.time).slice(0, 120);
    at = now(); state = okAny ? 'ok' : 'failed'; log(`radar: ${hs.length} headlines`);
  })().finally(() => { loading = null; }));
  return { refresh, touch() { if (!loading && now() - at > every) void refresh(); }, view: (s: SymbolKey) => view(hs, s, now()), status: () => ({ state, at, headlines: hs.length }) };
}
export type Radar = ReturnType<typeof createRadar>;
