import { useEffect, useMemo, useRef, useState } from 'react';
import { analyze, TF_MS, type Analysis, type Candle, type Timeframe } from '@bwenge/engine';
import { marketOf, parseCsv, specOf, type SymbolId } from '@bwenge/data';
import { demoFeed, LiveFeed, ReplayFeed, type Feed, type FeedMode, type Snapshot, type StreamOpener } from './feed.js';
import { addSignals, advanceAll, type LoggedSignal } from '@bwenge/core';
import { scanHistory } from '@bwenge/core';
import { loadSettings, saveSettings, toEngine, type Settings } from '@bwenge/core';
import { readSaved, recall, recallNow, remember, writeSaved } from './device.js';
import { NO_NET, signedOut, useOnline } from './net.js';
import { loadStoredMode, pickInitialMode, saveMode, startingMode } from './mode.js';

export interface LoadedFile { name: string; candles: Candle[]; tf: Timeframe }

async function fetchHistory(tf: Timeframe, limit: number, symbol: SymbolId = 'XAUUSD'): Promise<Candle[]> {
  const r = await fetch(`/api/history?tf=${tf}&limit=${limit}${symbol === 'XAUUSD' ? '' : `&symbol=${symbol}`}`).catch(() => { throw new Error(NO_NET); }); const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || `Live data failed (${r.status})`); remember(symbol, tf, j.candles as Candle[]); return j.candles as Candle[];
}

/** The forming M5 candle, shared by the server between everyone watching. Null when the market is closed or the day's live budget is spent. */
async function fetchTick(symbol: SymbolId): Promise<{ candle: Candle; m1?: Candle; fast?: boolean } | null> {
  const r = await fetch(`/api/live${symbol === 'XAUUSD' ? '' : `?symbol=${symbol}`}`); if (!r.ok) return null; const j = await r.json().catch(() => null); return j?.candle && typeof j.candle.close === 'number' ? { candle: j.candle as Candle, m1: j.m1 && typeof j.m1.close === 'number' ? (j.m1 as Candle) : undefined, fast: !!j.fast } : null;
}

/** The server's live stream (gold or bitcoin): every tick is pushed as it happens. If it cannot open, the feed's polling carries on. */
const openStream = (symbol: SymbolId): StreamOpener => (onCandle, onState) => {
  if (typeof EventSource === 'undefined') return () => {}; const es = new EventSource(`/api/live/stream${symbol === 'XAUUSD' ? '' : `?symbol=${symbol}`}`);
  es.onmessage = (e) => { try { const j = JSON.parse(e.data); if (j?.candle && typeof j.candle.close === 'number') onCandle(j.candle as Candle, j.m1 && typeof j.m1.close === 'number' ? (j.m1 as Candle) : undefined); } catch { /* skip a bad frame */ } };
  es.onopen = () => onState(true); es.onerror = () => onState(false); return () => es.close();
};

/** The whole app state: settings, the data feed, the analysis of the latest closed candle, and the signal log that follows it. */
export function useBwenge(symbol: SymbolId = 'XAUUSD') {
  const spec = specOf(symbol), market = useMemo(() => marketOf(spec.id), [spec.id]);
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  // The engine's costs follow the market: a bitcoin spread is not a gold spread.
  const eff = useMemo<Settings>(() => (spec.id === 'XAUUSD' ? settings : { ...settings, spread: spec.spread }), [settings, spec.id, spec.spread]);
  useEffect(() => saveSettings(settings), [settings]);
  const [mode, setModeState] = useState<FeedMode>(() => startingMode(loadStoredMode()));
  const chosen = useRef(loadStoredMode() !== null);
  const setMode = (m: FeedMode) => { chosen.current = true; saveMode(m); setModeState(m); };
  const [file, setFile] = useState<LoadedFile | null>(null);
  const [liveAvailable, setLiveAvailable] = useState<boolean | null>(() => (readSaved<boolean>('live') === true ? true : null)); const online = useOnline();
  const [fileError, setFileError] = useState<string | null>(null);
  // Without a connection a server that had live prices still has them: the saved chart stays, and it asks again when the connection is back.
  useEffect(() => { fetch('/api/status').then((r) => { signedOut(r); return r.json(); }).then((j) => { if (typeof j.home === 'string' && j.home.startsWith('https://') && j.home !== location.origin) { location.replace(`${j.home}/`); return; } if (typeof j.live !== 'boolean') return; writeSaved('live', j.live); setLiveAvailable(j.live); setModeState((cur) => (cur === 'demo' || cur === 'live' ? pickInitialMode(loadStoredMode(), !!j.live) : cur)); }).catch(() => setLiveAvailable(readSaved<boolean>('live') === true)); }, [online]);

  const feed: Feed = useMemo(() => (mode === 'live' ? new LiveFeed((tf, limit) => fetchHistory(tf, limit, spec.id), undefined, undefined, undefined, spec.id, () => fetchTick(spec.id), undefined, openStream(spec.id)) : mode === 'file' && file ? new ReplayFeed('file', file.name, file.candles, file.tf, 0.6) : demoFeed(spec.demoScale, spec.name.toLowerCase())), [mode, file, spec.id]);
  const [snap, setSnap] = useState<Snapshot>(() => feed.snapshot());
  useEffect(() => { feed.want?.(settings.entryTf); }, [feed, settings.entryTf]);
  useEffect(() => { setSnap(feed.snapshot()); const off = feed.subscribe(() => setSnap(feed.snapshot())); if (feed instanceof LiveFeed) { feed.seed(recallNow(spec.id)); void recall(spec.id).then((k) => feed.seed(k)); } feed.start(); return () => { off(); feed.stop(); }; }, [feed]);
  useEffect(() => { if (!(feed instanceof LiveFeed)) return; const wake = () => { if (!document.hidden) feed.wake(); }; if (online) wake(); document.addEventListener('visibilitychange', wake); return () => document.removeEventListener('visibilitychange', wake); }, [feed, online]);

  const { config, news } = useMemo(() => toEngine(eff, market), [eff, market]);
  const cfgKey = useMemo(() => JSON.stringify({ config, news, spread: eff.spread }), [config, news, eff.spread]);
  const entry = snap.sets[settings.entryTf] ?? [], fresh = snap.fresh ?? snap.sets, sure = fresh[settings.entryTf] ?? [];
  /** The chart shows candles saved on this device; the real ones are on their way. They are only drawn: no zone and no signal comes from them. */
  const old = entry.length > 0 && !sure.length;

  const analysis: Analysis | null = useMemo(() => (sure.length >= 80 ? analyze({ candles: fresh, config, news, spread: eff.spread }) : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [snap.version, fresh, cfgKey]);

  const [log, setLog] = useState<LoggedSignal[]>([]);
  const proc = useRef<{ key: string; last: number }>({ key: '', last: 0 });
  useEffect(() => {
    if (sure.length < 80) { setLog([]); proc.current = { key: '', last: 0 }; return; }
    const key = `${feed.label}|${cfgKey}`; const lastTime = sure[sure.length - 1]!.time;
    if (proc.current.key !== key || lastTime < proc.current.last) { setLog(scanHistory(fresh, config, settings.entryTf, news, eff.spread, 400, Date.now())); proc.current = { key, last: lastTime }; return; }
    if (lastTime === proc.current.last) return;
    const closed = sure.filter((c) => c.time > proc.current.last); proc.current.last = lastTime;
    setLog((prev) => { let l = prev; for (const c of closed) l = advanceAll(l, c); return addSignals(l, analysis?.signals ?? [], 'live', Date.now()); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap.version, cfgKey, feed]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const loadFile = async (f: File) => {
    setFileError(null);
    try {
      const { candles, report } = parseCsv(await f.text());
      if (!report.timeframe || !['M1', 'M5', 'M15'].includes(report.timeframe)) throw new Error(`Could not use this file: expected M1, M5 or M15 candles, found ${report.timeframe ?? 'an unclear spacing'}.`);
      if (candles.length < 1500) throw new Error(`Only ${candles.length} candles: load at least a few weeks.`);
      setFile({ name: f.name, candles, tf: report.timeframe }); setMode('file');
    } catch (e) { setFileError(e instanceof Error ? e.message : 'Could not read this file.'); }
  };

  const lastEntry = entry[entry.length - 1];
  return { settings, setSettings, mode, setMode, file, loadFile, fileError, liveAvailable, feed, snap, entry, old, online, analysis, log, selectedId, setSelectedId, lastEntry, barMs: TF_MS[settings.entryTf] };
}
