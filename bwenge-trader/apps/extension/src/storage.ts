import { parseSettings, type RunState, type Settings } from '@bwenge/core';
import type { CandleSet, Timeframe } from '@bwenge/engine';

/** Everything the extension remembers lives in chrome.storage.local, on this computer only. The data key is stored here and nowhere else. */
export interface Stored { settings: Settings; apiKey: string; run: RunState | undefined; sets: CandleSet; fetchedAt: Partial<Record<Timeframe, number>>; notified: string[]; demoCursor: number }
const get = <T,>(key: string): Promise<T | undefined> => chrome.storage.local.get(key).then((r) => r[key] as T | undefined);
const set = (key: string, value: unknown) => chrome.storage.local.set({ [key]: value });

export const loadSettings = async (): Promise<Settings> => parseSettings(await get<Partial<Settings>>('settings'));
export const saveSettings = (s: Settings) => set('settings', s);
export const loadApiKey = async () => (await get<string>('apiKey')) ?? '';
export const saveApiKey = (k: string) => set('apiKey', k.trim());
export const loadRun = () => get<RunState>('run');
export const saveRun = (r: RunState) => set('run', r);
export const loadSets = async (): Promise<CandleSet> => (await get<CandleSet>('sets')) ?? {};
export const saveSets = (s: CandleSet) => set('sets', s);
export const loadFetchedAt = async () => (await get<Stored['fetchedAt']>('fetchedAt')) ?? {};
export const saveFetchedAt = (f: Stored['fetchedAt']) => set('fetchedAt', f);
export const loadNotified = async () => (await get<string[]>('notified')) ?? [];
export const saveNotified = (n: string[]) => set('notified', n.slice(-200));
export const loadDemoCursor = async () => (await get<number>('demoCursor')) ?? 0;
export const saveDemoCursor = (n: number) => set('demoCursor', n);
export const setStatus = (status: { mode: 'demo' | 'live'; error: string | null; at: number }) => set('status', status);
export const loadStatus = () => get<{ mode: 'demo' | 'live'; error: string | null; at: number }>('status');
