import { specOf } from '@bwenge/data';
import type { TrendStatus } from '../lib/useBot.js';
import { px } from '../lib/markets.js';

const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`, sign = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${usd(Math.abs(n))}`, pc = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n * 100).toFixed(1)}%`, /** Less than half a tenth of a percent is nothing. */ flat = (n: number) => (Math.abs(n) < 0.0005 ? 0 : n), tone = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
/** The brain's money and simply holding the same coins, on one scale. */
function Lines({ t }: { t: TrendStatus }) {
  const W = 600, H = 96, c = t.curve, v = c.flatMap((p) => [p.equity, p.hold]), lo = Math.min(...v, t.start), hi = Math.max(...v, t.start), span = hi - lo || 1, x = (i: number) => (i / (c.length - 1)) * W, y = (n: number) => H - 6 - ((n - lo) / span) * (H - 12), path = (k: 'equity' | 'hold') => c.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p[k]).toFixed(1)}`).join(' ');
  return <figure className="tr-fig"><svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="The trend brain next to holding the same coins"><path d={path('hold')} className="tr-hold" /><path d={path('equity')} className="tr-own" /></svg><figcaption><span><i className="tr-own" />Trend</span><span><i className="tr-hold" />Just holding</span></figcaption></figure>;
}
const WAY = (v: number) => (v >= 1 ? 'Up' : v > 0 ? 'Mostly up' : v > -1 ? 'Mostly down' : 'Down');
/** The trend brain: what it holds, how it does next to holding, and how far each coin may move in a week. */
export function TrendCard({ t, on, can, set }: { t: TrendStatus; on: boolean; can: boolean; set: (on: boolean) => void }) {
  const gain = t.equity === null ? null : flat(t.equity / t.start - 1), held = t.hold === null ? null : flat(t.hold / t.start - 1), rows = [...t.coins].sort((a, b) => (b.value ?? 0) - (a.value ?? 0) || b.vote - a.vote);
  return <section className="tr" data-testid="trend">
    <div className="be-row"><h4>Trend</h4><button type="button" role="switch" className={`be-flip${on ? ' on' : ''}`} aria-checked={on} aria-label="Trend brain" disabled={!can} onClick={() => set(!on)}><i /></button></div>
    <div className="tr-sum"><div><span>Paper money</span><b>{t.equity === null ? '–' : usd(t.equity)}</b></div><div><span>Result</span><b className={gain === null ? '' : tone(gain)}>{gain === null ? '–' : pc(gain)}</b></div><div><span>Just holding</span><b>{held === null ? '–' : pc(held)}</b></div></div>
    {t.curve.length > 1 && <Lines t={t} />}
    {rows.length ? <table><thead><tr><th scope="col">Coin</th><th scope="col">Trend</th><th scope="col">Next week</th><th scope="col">Holds</th><th scope="col">Result</th></tr></thead><tbody>{rows.map((c) => <tr key={c.symbol} title={c.stop ? `Emergency stop ${px(c.symbol, c.stop)}` : undefined}><th scope="row">{specOf(c.symbol).name}</th><td>{WAY(c.vote)}</td><td>{c.week === null ? '–' : `±${(c.week * 100).toFixed(0)}%`}</td><td>{c.value ? usd(c.value) : '–'}</td><td className={c.pnl ? tone(c.pnl) : ''}>{c.pnl === undefined || c.pnl === null ? '–' : sign(c.pnl)}</td></tr>)}</tbody></table> : <p className="tiny">{t.on ? 'Reading the coins.' : 'Off.'}</p>}
    <p className="be-why">{t.days < 90 ? `Day ${t.days}. Give it 90 before you judge it.` : `${t.days} days. ${t.won} of ${t.trades} trades won.`}{t.model.better ? ` Improved itself ${t.model.better} times.` : ''}</p>
  </section>;
}
