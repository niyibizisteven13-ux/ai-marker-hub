import { useMemo, useState } from 'react';
import type { Candle } from '@bwenge/engine';
import { Dialog } from './Dialog.js';
import { EXAMPLE, runScript, ScriptError } from '../../lib/script.js';
import { makeScript, type Study } from '../../lib/studies.js';
import { readScripts, useKept } from '../../lib/kept.js';
import type { StudyCtl } from '../../lib/useStudyList.js';

const HELP = 'open high low close volume hl2 hlc3 ohlc4 · sma ema wma hma rma vwma rsi atr stdev highest lowest change roc stoch crossover crossunder adx supertrend · plot hline plotshape buy sell indicator · and or not ? : close[1]';
/** Writes an indicator, checks it on the chart's candles as it is typed, and shows how its buy and sell would have gone. */
export function ScriptDialog({ s, studies, candles, onAsk, onClose }: { s: Study | null; studies: StudyCtl; candles: Candle[]; onAsk?: (q: string) => void; onClose: () => void }) {
  const [code, setCode] = useState(s?.code ?? EXAMPLE), [kept, keep] = useKept('bwenge.scripts.v1', readScripts), sample = useMemo(() => candles.slice(-1500), [candles.length > 0]); // eslint-disable-line react-hooks/exhaustive-deps
  const res = useMemo(() => { try { return { ok: runScript(code, sample) }; } catch (e) { return { err: e instanceof ScriptError ? e.message : 'This does not run.' }; } }, [code, sample]), t = res.ok?.test;
  const name = /indicator\(\s*(?:title\s*=\s*)?["']([^"']+)/.exec(code)?.[1] ?? s?.name ?? 'Script';
  const use = () => { if (res.err) return; const label = name !== 'Script' ? name : window.prompt('Name', `Script ${kept.length + 1}`)?.trim(); if (!label) return; studies.put({ ...makeScript(code, label.slice(0, 40), s?.own === true, s?.uid), ...(s?.hidden ? { hidden: true } : {}) }); keep((l) => [{ name: label.slice(0, 40), code }, ...l.filter((x) => x.name !== label)]); onClose(); };
  return <Dialog title={s ? s.name ?? 'Script' : 'New script'} wide onClose={onClose} side={kept.length > 0 && <select aria-label="Open a saved script" value="" onChange={(e) => { const k = kept[Number(e.target.value)]; if (k) setCode(k.code); }}><option value="" disabled>Open</option>{kept.map((k, i) => <option key={k.name} value={i}>{k.name}</option>)}</select>}
    foot={<>{s && <button className="ghost danger" onClick={() => { studies.remove(s.uid); onClose(); }}>Remove</button>}{onAsk && <button className="ghost" onClick={() => { onAsk(`Help me with this Fidxtrade chart script.${res.err ? ` It says: ${res.err}` : ''}\n\n${code}\n\nIt can only use: ${HELP}`); onClose(); }}>Ask AI</button>}<span style={{ flex: 1 }} /><button className="ghost" onClick={onClose}>Cancel</button><button className="primary" disabled={!!res.err} onClick={use}>{s ? 'Update' : 'Add to chart'}</button></>}>
    <textarea data-first className="code" value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false} autoCapitalize="off" autoCorrect="off" aria-label="Script" maxLength={8000} rows={14} />
    <p className={`cstat${res.err ? ' bad' : ''}`} role="status">{res.err ?? (t ? `${t.trades} trades on this chart, ${t.trades ? Math.round((100 * t.wins) / t.trades) : 0}% won, ${t.pct >= 0 ? '+' : '−'}${Math.abs(t.pct).toFixed(1)}% before costs. The past, not a promise.` : `${res.ok!.plots.length} line${res.ok!.plots.length === 1 ? '' : 's'}`)}</p>
    <p className="chelp">{HELP}</p>
  </Dialog>;
}
