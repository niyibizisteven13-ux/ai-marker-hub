import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { technicalRead, TF_MS, type Candle, type CandleSet, type Timeframe } from '@bwenge/engine';
import { marketOf, specOf, type SymbolId } from '@bwenge/data';
import { DEFAULT_SETTINGS, stepRun, type Frame, type Thesis } from '@bwenge/core';
import type { AiOptions } from './ai.js';
import { FORECAST_MODELS } from './forecastModels.js';
import { createMarketMind } from './marketMind.js';
import { METHODS } from './methods.js';
import { factsOf, type Facts } from './marketFacts.js';
import { createStanding } from './standing.js';
import { choose, forChart, think } from './thesis.js';

/**
 * Real prices as they stood at one moment, to try the assistant on: Silver on the morning it rallied inside a downtrend, a market in a range, a real
 * breakout, a big move without any news, and prices that stopped. The gold and euro ones come from tokens that follow them. For tests only.
 */
export const CASES = ['rally', 'range', 'breakout', 'waiting', 'nonews', 'stale'] as const;
export type CaseName = (typeof CASES)[number];
export interface Snapshot { name: CaseName; symbol: SymbolId; now: number; price: number; priceAt: number; source: string; sets: Partial<Record<Timeframe, Candle[]>>; decide: (frame?: Frame) => Thesis; near: (chart: Timeframe) => Thesis }
const HOUR = 3_600_000;
export function snapshot(name: CaseName, folder = new URL('./fixtures/ask/', import.meta.url).pathname): Snapshot {
  const raw = JSON.parse(gunzipSync(readFileSync(join(folder, `${name === 'stale' ? 'range' : name}.json.gz`))).toString()) as { symbol: SymbolId; now: number; price: number; source: string; sets: Record<string, number[][]> };
  const always = specOf(raw.symbol).hours === 'always', sets = Object.fromEntries(Object.entries(raw.sets).map(([tf, rows]) => [tf, rows.map(([time, open, high, low, close, volume]) => ({ time: time!, open: open!, high: high!, low: low!, close: close!, volume: volume! })).filter((c) => always || ![0, 6].includes(new Date(c.time).getUTCDay()))])) as Partial<Record<Timeframe, Candle[]>>;
  const now = raw.now + (name === 'stale' ? 3 * HOUR : 0), priceAt = sets.M5!.at(-1)!.time + TF_MS.M5, problem = now - priceAt > HOUR ? 'The newest price is too old' : undefined;
  const decide1 = (frame: Frame) => think({ symbol: raw.symbol, now, price: raw.price, open: true, sets, methods: METHODS, frame, ...(problem ? { problem } : {}) }), all = { D1: decide1('D1'), H4: decide1('H4'), H1: decide1('H1') };
  return { name, symbol: raw.symbol, now, price: raw.price, priceAt, source: raw.source, sets, decide: (f) => (f ? all[f] : choose(all)), near: (chart) => forChart(all, chart) };
}
/** Everything the assistant had before the facts, on this snapshot: the rules engine, the technical read, the own watch, the state and the decision. */
export async function around(s: Snapshot): Promise<AiOptions> {
  const sets = { M15: s.sets.M15, H1: s.sets.H1, H4: s.sets.H4, D1: s.sets.D1 } as CandleSet, sp = specOf(s.symbol), at = s.sets.M15!.at(-1)!.time + TF_MS.M15, run = stepRun(undefined, sets, { ...DEFAULT_SETTINGS, spread: sp.spread }, at, marketOf(s.symbol)).state, folder = mkdtempSync(join(tmpdir(), 'ask-')), read = technicalRead(sets, s.now, sp.decimals);
  const own = createStanding({ file: join(folder, 'own.json'), ids: () => [s.symbol], sets: () => sets, days: async () => s.sets.D1!, open: () => true, now: () => s.priceAt }); await own.tick();
  const mind = createMarketMind({ file: join(folder, 'mind.json'), models: FORECAST_MODELS, open: () => true, name: () => sp.name, digits: () => sp.decimals, now: () => s.now, sets: async () => s.sets });
  const why = `**${sp.name}**: +2% in 24 hours. No unusually big move in the last two days. No story stands out. Small moves are mostly ordinary buying and selling.`;
  return {
    apiKey: 'none', now: () => s.now, multiMarket: true, getRun: () => run, getPrice: () => (s.name === 'stale' ? undefined : s.price), getCandles: (tf) => s.sets[tf] ?? [], getBars: async (_id, tf) => s.sets[tf] ?? [], ensureData: async () => {},
    getTechnical: () => read?.text, getTechLine: () => (read ? `TECH: bias ${read.bias.label} (${read.bias.score}), regime ${read.regime}${read.invalidation !== null ? `, invalidation ${read.invalidation}` : ''}.` : undefined),
    getWatch: (id, p) => own.told(id, p), getState: () => mind.told(s.symbol), getDecision: async (_id, _u, frame) => ({ thesis: s.decide(frame), waiting: false }), getWhy: async () => ({ say: why, fact: why }), lookup: async () => ({ say: 'I found nothing.', fact: 'Nothing.' }),
  } as AiOptions;
}
/** The facts of a snapshot, put together the way the server does it. */
export const factsAt = (s: Snapshot, chart: Timeframe): Facts => {
  const t = s.near(chart); return factsOf({ symbol: s.symbol, now: s.now, open: true, price: s.price, priceAt: s.priceAt, sets: s.sets, chart, source: s.source, tested: { decision: t.decision, frame: t.frame, why: t.why, legs: t.legs, passed: t.methods.some((m) => m.status === 'trial') } });
};
