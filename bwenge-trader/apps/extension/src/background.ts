import { neededTimeframes, dueForRefresh, stepRun, BIAS_FOR, type Settings } from '@bwenge/core';
import { HyperliquidProvider, buildAllTimeframes, generateSyntheticGold } from '@bwenge/data';
import { TF_MS, type CandleSet, type Signal, type Timeframe } from '@bwenge/engine';
import * as store from './storage.js';

const WINDOW_DAYS = 45;
let busy = false;

/** One refresh: get candles (live from the public feed, or the built-in demo), run the engine, store the result, alert on new signals. */
export async function refresh(): Promise<void> {
  if (busy) return; busy = true;
  try {
    const settings = await store.loadSettings(), live = !(await store.loadDemo()), now = Date.now();
    const sets = live ? await liveSets(settings, now) : await demoSets(settings);
    const { state, fresh } = stepRun(await store.loadRun(), sets, settings, now);
    await store.saveRun(state); await store.setStatus({ mode: live ? 'live' : 'demo', error: null, at: now });
    await alertFor(fresh, live); await updateBadge(state.log.map((l) => l.signal));
  } catch (e) {
    await store.setStatus({ mode: (await store.loadDemo()) ? 'demo' : 'live', error: e instanceof Error ? e.message : 'Refresh failed', at: Date.now() });
  } finally { busy = false; }
}

async function liveSets(settings: Settings, now: number): Promise<CandleSet> {
  const provider = new HyperliquidProvider(); const sets = await store.loadSets(); const fetchedAt = await store.loadFetchedAt();
  for (const tf of neededTimeframes(settings.entryTf, BIAS_FOR[settings.entryTf])) {
    if (!dueForRefresh(tf, fetchedAt[tf], now) && sets[tf]?.length) continue;
    sets[tf] = await provider.history({ symbol: 'XAUUSD', timeframe: tf, limit: 450 }); fetchedAt[tf] = now;
    await store.saveSets(sets); await store.saveFetchedAt(fetchedAt);
  }
  return sets;
}

/** With demo on, the extension runs on a synthetic gold chart that advances one 15-minute candle per refresh, so every part can be tried. */
async function demoSets(settings: Settings): Promise<CandleSet> {
  const base = generateSyntheticGold({ days: 120, seed: 21 }); let cursor = await store.loadDemoCursor();
  cursor = cursor < 100 || cursor >= base.length ? Math.floor(base.length * 0.75) : cursor + 3; await store.saveDemoCursor(cursor);
  const win = Math.ceil((WINDOW_DAYS * 86_400_000) / TF_MS.M5);
  const all = buildAllTimeframes(base.slice(Math.max(0, cursor - win), cursor), 'M5'); void settings; return all;
}

async function alertFor(fresh: Signal[], live: boolean) {
  const seen = await store.loadNotified(); const todo = fresh.filter((s) => !seen.includes(s.id)); if (!todo.length) return;
  for (const s of todo) {
    chrome.notifications.create(s.id, { type: 'basic', iconUrl: 'icons/128.png', priority: 2, title: `${live ? '' : 'Demo · '}${s.direction === 'long' ? '▲ BUY' : '▼ SELL'} XAUUSD ${s.entryPrice.toFixed(2)}`, message: `SL ${s.stopLoss.toFixed(2)}   TP ${s.takeProfits.map((t) => t.toFixed(2)).join(' / ')}\nRR 1:${s.riskReward.toFixed(1)} · confidence ${s.confidence}` });
  }
  await store.saveNotified([...seen, ...todo.map((s) => s.id)]);
}

async function updateBadge(signals: Signal[]) {
  const active = [...signals].reverse().find((s) => s.status === 'pending' || s.status === 'triggered');
  await chrome.action.setBadgeText({ text: active ? (active.direction === 'long' ? 'BUY' : 'SELL') : '' });
  if (active) await chrome.action.setBadgeBackgroundColor({ color: active.direction === 'long' ? '#3ecf8e' : '#ff6b6b' });
}

chrome.runtime.onInstalled.addListener(() => { chrome.alarms.create('tick', { periodInMinutes: 1 }); void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {}); void refresh(); });
chrome.runtime.onStartup.addListener(() => { chrome.alarms.create('tick', { periodInMinutes: 1 }); void refresh(); });
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'tick') void refresh(); });
chrome.runtime.onMessage.addListener((msg: { type?: string }, sender, reply) => {
  if (msg?.type === 'refresh') { void refresh().then(() => reply({ ok: true })); return true; }
  if (msg?.type === 'open-panel' && sender.tab?.id !== undefined) { chrome.sidePanel.open({ tabId: sender.tab.id }).then(() => reply({ ok: true })).catch(() => reply({ ok: false })); return true; }
  return false;
});
chrome.storage.onChanged.addListener((changes, area) => { if (area !== 'local') return; if (changes.demo) void chrome.storage.local.remove(['sets', 'fetchedAt', 'run']).then(() => refresh()); else if (changes.settings) void refresh(); });
export type { Timeframe };
