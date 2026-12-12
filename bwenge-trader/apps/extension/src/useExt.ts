import { useEffect, useState } from 'react';
import type { RunState, Settings } from '@bwenge/core';
import { DEFAULT_SETTINGS } from '@bwenge/core';
import * as store from './storage.js';

export interface ExtView { run: RunState | undefined; settings: Settings; status: { mode: 'demo' | 'live'; error: string | null; at: number } | undefined; loaded: boolean }
/** Reads the extension's stored state and keeps it up to date whenever the background worker saves something new. */
export function useExt(): ExtView {
  const [v, setV] = useState<ExtView>({ run: undefined, settings: DEFAULT_SETTINGS, status: undefined, loaded: false });
  useEffect(() => {
    let alive = true;
    const load = async () => { const [run, settings, status] = await Promise.all([store.loadRun(), store.loadSettings(), store.loadStatus()]); if (alive) setV({ run, settings, status, loaded: true }); };
    void load(); const on = (_c: unknown, area: string) => { if (area === 'local') void load(); };
    chrome.storage.onChanged.addListener(on); return () => { alive = false; chrome.storage.onChanged.removeListener(on); };
  }, []);
  return v;
}
