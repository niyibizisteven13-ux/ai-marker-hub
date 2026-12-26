import { useCallback, useState } from 'react';
import type { Candle } from '@bwenge/engine';
import { parseStudies, type Study } from './studies.js';
import { isSymbolId, type SymbolId } from '@bwenge/data';

/** Small named things a person keeps in this browser. */
export function useKept<T>(key: string, read: (x: unknown) => T[]): [T[], (f: (l: T[]) => T[]) => void] {
  const [l, set] = useState<T[]>(() => { try { return read(JSON.parse(localStorage.getItem(key) ?? '[]')); } catch { return []; } });
  return [l, useCallback((f) => set((old) => { const next = f(old).slice(0, 40); try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* kept for this visit */ } return next; }), [key])];
}
const list = (x: unknown): Array<Record<string, unknown>> => (Array.isArray(x) ? x.filter((q) => q && typeof q === 'object' && typeof (q as { name?: unknown }).name === 'string') : []);
export interface WatchList { name: string; ids: SymbolId[] } export interface Template { name: string; studies: Study[] } export interface SavedScript { name: string; code: string }
export const readLists = (x: unknown): WatchList[] => list(x).map((q) => ({ name: String(q.name).slice(0, 24), ids: Array.isArray(q.ids) ? q.ids.filter(isSymbolId) : [] }));
export const readTemplates = (x: unknown): Template[] => list(x).map((q) => ({ name: String(q.name).slice(0, 30), studies: parseStudies(q.studies) }));
export const readScripts = (x: unknown): SavedScript[] => list(x).filter((q) => typeof q.code === 'string').map((q) => ({ name: String(q.name).slice(0, 40), code: String(q.code).slice(0, 60_000) }));

const download = (blob: Blob, name: string) => { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); };
export const csv = (c: Candle[]) => ['time,open,high,low,close,volume', ...c.map((x) => [new Date(x.time).toISOString(), x.open, x.high, x.low, x.close, x.volume ?? ''].join(','))].join('\n');
export const saveCsv = (c: Candle[], name: string) => download(new Blob([csv(c)], { type: 'text/csv' }), `${name}.csv`);
/** The chart as a picture, with its name on top. */
export async function picture(shot: HTMLCanvasElement, title: string, side: string): Promise<Blob | null> {
  const k = window.devicePixelRatio || 1, h = Math.round(44 * k), out = document.createElement('canvas'); out.width = shot.width; out.height = shot.height + h; const x = out.getContext('2d'); if (!x) return null; x.fillStyle = '#000'; x.fillRect(0, 0, out.width, out.height); x.drawImage(shot, 0, h);
  x.textBaseline = 'middle'; x.fillStyle = '#fff'; x.font = `600 ${15 * k}px 'Geist Variable', sans-serif`; x.fillText(title, 14 * k, h / 2); const w = x.measureText(title).width; x.fillStyle = '#a3a3a3'; x.font = `500 ${13 * k}px 'Geist Variable', sans-serif`; x.fillText(side, 24 * k + w, h / 2); x.textAlign = 'right'; x.fillStyle = '#fff'; x.fillText('fidxtrade', out.width - 14 * k, h / 2);
  return new Promise((r) => out.toBlob(r, 'image/png'));
}
export const savePicture = (b: Blob, name: string) => download(b, `${name}.png`);
