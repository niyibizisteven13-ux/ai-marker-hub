import type { FeedMode } from './feed.js';

const KEY = 'bwenge.mode.v1';

/** Before the server has answered, the page starts on live data, so the real candles are already loading. */
export const startingMode = (_stored: string | null): FeedMode => 'live';
/** Real prices whenever the server has them. Generated demo prices only on a server where live data was turned off. A file is never restored (it is gone after a reload). */
export const pickInitialMode = (_stored: string | null, liveAvailable: boolean | null): FeedMode => (liveAvailable ? 'live' : 'demo');
export const loadStoredMode = (s: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined) => { try { return s?.getItem(KEY) ?? null; } catch { return null; } };
export const saveMode = (m: FeedMode, s: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined) => { try { if (m !== 'file') s?.setItem(KEY, m); } catch { /* ignore */ } };

const FOCUS_KEY = 'bwenge.focus.v1';
export const loadFocus = (s: Pick<Storage, 'getItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined) => { try { return s?.getItem(FOCUS_KEY) === '1'; } catch { return false; } };
export const saveFocus = (on: boolean, s: Pick<Storage, 'setItem'> | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined) => { try { s?.setItem(FOCUS_KEY, on ? '1' : '0'); } catch { /* ignore */ } };

