import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseCsv, toCsv, type MarketDataProvider } from '@bwenge/data';
import { TF_MS, type Candle } from '@bwenge/engine';

export interface DownloadOptions {
  provider: MarketDataProvider; days: number; out: string; /** Market to download (default gold). */ symbol?: 'XAUUSD' | 'BTCUSD'; /** Candle size to download (default M5). */ timeframe?: 'M5' | 'M15' | 'H1'; chunk?: number; /** Pause between requests, so the free plan's per-minute limit is respected. */ pauseMs?: number;
  now?: () => number; sleep?: (ms: number) => Promise<void>; log?: (m: string) => void;
}
export interface DownloadResult { candles: number; added: number; requests: number; from: number | null; to: number | null }

/**
 * Downloads gold history into one CSV file, ready for the backtester. Twelve Data answers "the NEWEST `limit` candles up to the end date" no matter
 * what the start date is, so history is collected backwards: the newest chunk first, then one chunk further back each time until `days` are covered.
 * A file that already exists is topped up with everything newer, then extended backwards if it is too short. It can be stopped and run again.
 * It waits between requests and, if the vendor says "too many requests", waits a minute and retries.
 */
export async function downloadHistory(o: DownloadOptions): Promise<DownloadResult> {
  const now = o.now ?? Date.now, sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))), log = o.log ?? (() => {}), tf = o.timeframe ?? 'M5', step = TF_MS[tf], chunk = o.chunk ?? 5000, pause = o.pauseMs ?? 9000;
  let have: Candle[] = existsSync(o.out) ? parseCsv(readFileSync(o.out, 'utf8')).candles : []; const before = have.length; let requests = 0;
  const wanted = now() - o.days * 86_400_000;
  const save = () => { mkdirSync(dirname(o.out), { recursive: true }); const tmp = `${o.out}.tmp`; writeFileSync(tmp, toCsv(have)); renameSync(tmp, o.out); };
  const fetchChunk = async (req: { from?: number; to?: number }): Promise<Candle[]> => {
    for (let attempt = 0; attempt < 5; attempt++) {
      try { requests++; return await o.provider.history({ symbol: o.symbol ?? 'XAUUSD', timeframe: tf, limit: chunk, ...req }); }
      catch (e) { const code = (e as { code?: string }).code; if (code === 'RATE_LIMIT') { log('The data vendor asked us to slow down; waiting a minute…'); await sleep(65_000); } else throw e; }
    }
    throw new Error('The data vendor kept refusing (rate limit). Run the command again in a few minutes; it continues where it stopped.');
  };
  const merge = (fresh: Candle[]) => { const byTime = new Map(have.map((c) => [c.time, c] as const)); for (const c of fresh) byTime.set(c.time, c); have = [...byTime.values()].sort((a, b) => a.time - b.time); save(); log(`${new Date(have[0]!.time).toISOString().slice(0, 10)} to ${new Date(have[have.length - 1]!.time).toISOString().slice(0, 10)}  (${have.length} candles saved)`); };
  // 1. Newer candles (or, for a new file, the newest chunk).
  if (have.length) { const got = await fetchChunk({ from: have[have.length - 1]!.time + step }); const fresh = got.filter((c) => c.time > have[have.length - 1]!.time); if (fresh.length) merge(fresh); }
  else { const got = await fetchChunk({}); if (got.length) merge(got); }
  // 2. Further back, one chunk at a time, until the wanted start is covered.
  while (have.length && have[0]!.time > wanted + step) {
    await sleep(pause); const first = have[0]!.time, got = await fetchChunk({ to: first - step }); const fresh = got.filter((c) => c.time < first);
    if (!fresh.length) break; merge(fresh); if (got.length < chunk) break;
  }
  return { candles: have.length, added: have.length - before, requests, from: have[0]?.time ?? null, to: have[have.length - 1]?.time ?? null };
}

/** Reads KEY=value lines from a .env file without any library. Quotes are stripped; comments and blank lines are ignored. */
export function readDotEnv(file: string): Record<string, string> {
  const out: Record<string, string> = {}; if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line); if (m && !line.trim().startsWith('#')) out[m[1]!] = m[2]!.replace(/^["']|["']$/g, ''); }
  return out;
}
