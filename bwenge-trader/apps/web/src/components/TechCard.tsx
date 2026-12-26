import { useState } from 'react';
import type { TechRead, TfRead } from '@bwenge/engine';

const ARROW = { up: '▲', down: '▼', range: '◆' } as const;
/** The measured technical read: bias with its score, a row per timeframe, the numbers behind it in plain words, and a switch to draw its levels on the chart. */
export function TechCard({ tech, overlay, onOverlay, onAsk, digits = 2 }: { digits?: number; tech: TechRead | null; overlay: boolean; onOverlay: () => void; onAsk?: (q: string) => void }) {
  const [more, setMore] = useState(false);
  if (!tech) return <div className="card tech" data-testid="tech"><h4>Technical read</h4><p className="tiny">Needs more candles on two timeframes.</p></div>;
  const b = tech.bias, pos = (b.score + 100) / 2;
  const row = (r: TfRead) => <div key={r.tf} className="tfrow"><b>{r.tf}</b><span className={`tr ${r.trend}`}>{ARROW[r.trend]} {r.structure === 'mixed' ? 'mixed' : r.structure}</span><span title={`RSI ${r.rsi}`}>RSI {Math.round(r.rsi)}</span><span className={`adx ${r.adxState}`} title={`Trend strength. Volatility: ${r.volatility}, ATR ${r.atr}`}>{r.adxState === 'unknown' ? '–' : r.adxState}</span></div>;
  return (
    <div className="card tech" data-testid="tech">
      <h4>Technical read<button className={`ta-toggle ${overlay ? 'on' : ''}`} onClick={onOverlay} aria-pressed={overlay} title="Draw support, resistance and Fibonacci on the chart">{overlay ? 'On chart' : 'Show on chart'}</button></h4>
      <div className={`biasbar ${b.label}`}><div className="bb-top"><b>{b.label === 'bullish' ? 'Bullish' : b.label === 'bearish' ? 'Bearish' : 'Neutral'}</b><span>{b.score > 0 ? '+' : ''}{b.score}</span><em>{b.confidence}% · {tech.regime}</em></div><div className="bb-track"><i className="mid" /><i className="dot" style={{ left: `${pos}%` }} /></div></div>
      <div className="tfgrid">{tech.tfs.map(row)}</div>
      <p className="tplan">{tech.summary[tech.summary.length - 1]}</p>
      {more && <div className="tmore"><ul className="tsum">{tech.summary.slice(0, -1).map((l, i) => <li key={i}>{l}</li>)}</ul><div className="lvls">{tech.levels.map((l) => <span key={`${l.kind}${l.price}`} className="tag">{l.kind === 'support' ? 'S' : 'R'} <b>{l.price.toFixed(digits)}</b>{l.touches > 1 ? ` ×${l.touches}` : ''}</span>)}</div>{tech.fib && <div className="lvls">{tech.fib.levels.map((f) => <span key={f.ratio} className="tag">Fib {Math.round(f.ratio * 1000) / 10}% <b>{f.price.toFixed(digits)}</b></span>)}</div>}<p className="tiny">{tech.bias.reasons.join(' · ')}</p></div>}
      <div className="tactions"><button className="ghost" onClick={() => setMore(!more)}>{more ? 'Less' : 'Details'}</button>{onAsk && <button className="followbtn" onClick={() => onAsk('Explain this technical read in plain words: what is the market doing, what would a careful trader do, and what would change the picture? Draw the key levels.')}>Explain</button>}</div>
    </div>
  );
}
