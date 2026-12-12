import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseCsv, toCsv, type MarketDataProvider } from '@bwenge/data';
import { TF_MS, type Candle } from '@bwenge/engine';

export interface DownloadOptions {
  provider: MarketDataProvider; days: number; out: string; /** Candle size to download (default M5). */ timeframe?: 'M5' | 'M15' | 'H1'; chunk?: number; /** Pause between requests, so the free plan's per-minute limit is respected. */ pauseMs?: number;
  now?: () => number; sleep?: (ms: number) => Promise<void>; log?: (m: string) => void;
}
export interface DownloadResult { candles: number; added: number; requests: number; from: number | null; to: number | null }

/**
 * Downloads M5 gold history in chunks into one CSV file, ready for the backtester. It can be stopped and run again: it continues after the last
 * candle already in the file. It waits between requests and, if the data vendor says "too many requests", waits a minute and retries.
 */
export async function downloadHistory(o: DownloadOptions): Promise<DownloadResult> {
  const now = o.now ?? Date.now, sleep = o.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms))), log = o.log ?? (() => {}), tf = o.timeframe ?? 'M5', step = TF_MS[tf], chunk = o.chunk ?? 5000, pause = o.pauseMs ?? 9000;
  let have: Candle[] = existsSync(o.out) ? parseCsv(readFileSync(o.out, 'utf8')).candles : []; const before = have.length;
  const wanted = now() - o.days * 86_400_000; let cursor = have.length ? Math.max(have[have.length - 1]!.time + step, wanted) : wanted; let requests = 0;
  const save = () => { mkdirSync(dirname(o.out), { recursive: true }); const tmp = `${o.out}.tmp`; writeFileSync(tmp, toCsv(have)); renameSync(tmp, o.out); };
  while (cursor < now() - 2 * step) {
    let got: Candle[] | null = null;
    for (let attempt = 0; attempt < 5 && got === null; attempt++) {
      try { requests++; got = await o.provider.history({ symbol: 'XAUUSD', timeframe: tf, from: cursor, limit: chunk }); }
      catch (e) { const code = (e as { code?: string }).code; if (code === 'RATE_LIMIT') { log('The data vendor asked us to slow down; waiting a minute…'); await sleep(65_000); } else throw e; }
    }
    if (got === null) throw new Error('The data vendor kept refusing (rate limit). Run the command again in a few minutes; it continues where it stopped.');
    const fresh = got.filter((c) => c.time >= cursor); if (!fresh.length) break;
    const byTime = new Map(have.map((c) => [c.time, c] as const)); for (const c of fresh) byTime.set(c.time, c); have = [...byTime.values()].sort((a, b) => a.time - b.time); save();
    log(`${new Date(fresh[0]!.time).toISOString().slice(0, 10)} to ${new Date(fresh[fresh.length - 1]!.time).toISOString().slice(0, 10)}  (${have.length} candles saved)`);
    cursor = fresh[fresh.length - 1]!.time + step; if (fresh.length < chunk) break; await sleep(pause);
  }
  return { candles: have.length, added: have.length - before, requests, from: have[0]?.time ?? null, to: have[have.length - 1]?.time ?? null };
}

/** Reads KEY=value lines from a .env file without any library. Quotes are stripped; comments and blank lines are ignored. */
export function readDotEnv(file: string): Record<string, string> {
  const out: Record<string, string> = {}; if (!existsSync(file)) return out;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line); if (m && !line.trim().startsWith('#')) out[m[1]!] = m[2]!.replace(/^["']|["']$/g, ''); }
  return out;
}
