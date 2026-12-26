import type { DeepPartial, EngineConfig, NewsEvent, Timeframe } from '@bwenge/engine';

export type Detector = keyof EngineConfig['detectors'];
export interface UserNews { time: number; title: string }
export interface Settings {
  accountSize: number; riskPercent: number;
  minRR: number; minConfidence: number;
  /** Assumed spread in dollars per ounce when the feed has no live spread. */
  spread: number;
  detectors: Record<Detector, boolean>;
  /** Which signal sources run: the zone rules (smc) and the Swift trend strategy. */
  strategies: { smc: boolean; swift: boolean };
  sessions: { asia: boolean; london: boolean; newyork: boolean };
  newsFilter: boolean; newsWindowMin: number; news: UserNews[];
  entryTf: Timeframe; showEma: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  accountSize: 10_000, riskPercent: 1, minRR: 2, minConfidence: 55, spread: 0.3,
  detectors: { structure: true, zones: true, orderBlocks: true, fvg: true, liquidity: true, levels: true, patterns: true },
  strategies: { smc: true, swift: true },
  sessions: { asia: false, london: true, newyork: true },
  newsFilter: true, newsWindowMin: 30, news: [], entryTf: 'M15', showEma: true,
};

/** Each chart timeframe's bias timeframe: the next one up (the highest bias is the daily itself). */
export const BIAS_FOR: Record<Timeframe, Timeframe> = { M1: 'M15', M2: 'M15', M3: 'M15', M5: 'H1', M10: 'H1', M15: 'H1', M30: 'H4', M45: 'H4', H1: 'H4', H2: 'D1', H3: 'D1', H4: 'D1', H6: 'D1', H12: 'D1', D1: 'D1', W1: 'W1' };
export const CHART_TIMEFRAMES: Timeframe[] = ['M1', 'M2', 'M3', 'M5', 'M10', 'M15', 'M30', 'M45', 'H1', 'H2', 'H3', 'H4', 'H6', 'H12', 'D1', 'W1'];

/** Turns the person's settings into the engine's configuration and news list. */
export interface Market { symbol: string; /** True for a market that never closes (bitcoin): the gold trading-session and news filters do not apply. */ always: boolean; /** The market's own spread limit for the engine, in price units. */ maxSpread?: number; /** Decimals in its prices, when not two. */ digits?: number }
export function toEngine(s: Settings, market?: Market): { config: DeepPartial<EngineConfig>; news: NewsEvent[] } {
  const allowed = market?.always ? [] : (['asia', 'london', 'newyork'] as const).filter((k) => s.sessions[k]);
  return {
    config: { ...(market ? { symbol: market.symbol, ...(market.digits !== undefined ? { digits: market.digits } : {}) } : {}), entryTimeframe: s.entryTf, biasTimeframe: BIAS_FOR[s.entryTf], risk: { minRR: s.minRR, minConfidence: s.minConfidence, ...(market?.maxSpread ? { maxSpreadPrice: market.maxSpread } : {}) }, allowedSessions: allowed, news: { windowBeforeMin: s.newsWindowMin, windowAfterMin: s.newsWindowMin }, detectors: s.detectors, strategies: s.strategies },
    news: s.newsFilter && !market?.always ? s.news.map((n) => ({ time: n.time, title: n.title, impact: 'high' as const })) : [],
  };
}

const KEY = 'bwenge.settings.v1';
/** Cleans anything that was stored (or typed) into a valid Settings object: wrong types fall back to defaults, numbers are clamped. */
export function parseSettings(p: Partial<Settings> | null | undefined): Settings {
  if (!p || typeof p !== 'object') return structuredClone(DEFAULT_SETTINGS);
  const num = (v: unknown, d: number, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  const d = DEFAULT_SETTINGS;
  return {
    accountSize: num(p.accountSize, d.accountSize, 100, 1e9), riskPercent: num(p.riskPercent, d.riskPercent, 0.05, 10), minRR: num(p.minRR, d.minRR, 1, 10), minConfidence: num(p.minConfidence, d.minConfidence, 0, 100), spread: num(p.spread, d.spread, 0, 10),
    detectors: { ...d.detectors, ...(p.detectors ?? {}) }, strategies: { smc: typeof p.strategies?.smc === 'boolean' ? p.strategies.smc : d.strategies.smc, swift: typeof p.strategies?.swift === 'boolean' ? p.strategies.swift : d.strategies.swift }, sessions: { ...d.sessions, ...(p.sessions ?? {}) },
    newsFilter: typeof p.newsFilter === 'boolean' ? p.newsFilter : d.newsFilter, newsWindowMin: num(p.newsWindowMin, d.newsWindowMin, 0, 240),
    news: Array.isArray(p.news) ? p.news.filter((n) => n && Number.isFinite(n.time) && typeof n.title === 'string').slice(0, 200).map((n) => ({ time: n.time, title: n.title.slice(0, 60) })) : [],
    entryTf: (CHART_TIMEFRAMES as string[]).includes(p.entryTf as string) ? (p.entryTf as Timeframe) : d.entryTf, showEma: typeof p.showEma === 'boolean' ? p.showEma : d.showEma,
  };
}
export function loadSettings(storage: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): Settings {
  try { const raw = storage?.getItem(KEY); return raw ? parseSettings(JSON.parse(raw)) : structuredClone(DEFAULT_SETTINGS); } catch { return structuredClone(DEFAULT_SETTINGS); }
}
export function saveSettings(s: Settings, storage: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined) { try { storage?.setItem(KEY, JSON.stringify(s)); } catch { /* storage full or blocked */ } }
