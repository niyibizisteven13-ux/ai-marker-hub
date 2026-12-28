import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { specOf, type SymbolId } from '@bwenge/data';
import { post } from '../lib/access.js';
import type { BotSetup, BotStatus, StopSettings, useBot } from '../lib/useBot.js';
import { brokerMoney, type useBroker } from '../lib/useBroker.js';
import { mdHm } from '../lib/tz.js';
import { Dialog } from './pro/Dialog.js';
import { Spark } from './Spark.js';
import '../access.css';
import '../trade.css';
import '../bot.css';

type Bot = ReturnType<typeof useBot>;
type Broker = ReturnType<typeof useBroker>;
interface Move { entry: 'market' | 'stops'; mode: 'paper' | 'real'; stops?: { pace: 'slow' | 'calm' | 'fast' } }

function Pick<T extends string>({ label, value, of, off, onPick }: { label: string; value: T; of: ReadonlyArray<readonly [T, string]>; off?: boolean; onPick: (v: T) => void }) {
  return <div className="be-pick" role="radiogroup" aria-label={label}>{of.map(([v, w]) => <button key={v} role="radio" aria-checked={v === value} className={v === value ? 'on' : ''} disabled={off} onClick={() => v !== value && onPick(v)}>{w}</button>)}</div>;
}

/** The two choices that decide everything: whose money, and how the bot gets in. Anything that touches waiting orders asks first. */
export function BotChoice({ bot, s, broker }: { bot: Bot; s: BotStatus; broker: Broker }) {
  const c = s.config, [want, setWant] = useState<Move | null>(null), off = !s.canControl || bot.busy, waiting = s.stops?.setups.reduce((n, x) => n + x.legs.filter((l) => WAITS.includes(l.state)).length, 0) ?? 0;
  const go = (m: Move) => { if (m.mode !== c.mode || (m.entry !== c.entry && waiting > 0)) setWant(m); else void bot.act('control', m); };
  return <div className="be-choice">
    <div className="be-row"><span>Account</span><Pick label="Account" value={c.mode} off={off} of={[['paper', 'Paper money'], ['real', 'Real money']]} onPick={(mode) => go({ entry: mode === 'real' ? 'stops' : c.entry, mode })} /></div>
    <div className="be-row"><span>Way in</span><Pick label="Way in" value={c.entry} off={off} of={[['market', 'AI market entry'], ['stops', 'Buy stop / Sell stop']]} onPick={(entry) => go({ entry, mode: entry === 'market' ? 'paper' : c.mode })} /></div>
    {c.entry === 'stops' && <div className="be-row"><span>Pace</span><Pick label="Pace" value={c.stops.pace ?? 'calm'} off={off} of={[['slow', 'Slow'], ['calm', 'Custom'], ['fast', 'Fast']]} onPick={(pace) => { const m: Move = { entry: 'stops', mode: c.mode, stops: { pace } }; if (pace === 'fast' && c.mode === 'real') setWant(m); else void bot.act('control', { stops: { pace } }); }} /></div>}
    {c.entry === 'stops' && c.stops.pace === 'slow' && <p className="be-why">Four-hour ranges and few trades. Replayed on six years of prices, it broke even until 2024 and gained in 2025 and 2026. A good sign, not proof.</p>}
    {c.entry === 'stops' && (c.stops.pace ?? 'calm') === 'calm' && c.stops.tf !== 'H4' && <p className="be-why">Your own settings. Short ranges lost to costs in the same replay. Slow did better.</p>}
    {c.entry === 'stops' && c.stops.pace === 'fast' && <p className="be-why">Tiny one-minute ranges, again and again, each at a quarter of your risk. A range smaller than its cost is skipped. On 90 days of Bitcoin prices it lost money after costs, so start on paper.</p>}
    {want && <Sure bot={bot} s={s} broker={broker} want={want} waiting={waiting} onClose={() => setWant(null)} />}
  </div>;
}

function Sure({ bot, s, broker, want, waiting, onClose }: { bot: Bot; s: BotStatus; broker: Broker; want: Move; waiting: number; onClose: () => void }) {
  const real = want.mode === 'real', moved = want.mode !== s.config.mode, list = [...(broker.view?.accounts ?? [])].sort((x, y) => Number(!!x.via) - Number(!!y.via)), [id, setId] = useState(''), a = list.find((x) => x.id === id) ?? list.find((x) => x.live && x.bot) ?? list[0], [read, setRead] = useState(false), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const open = (s.stops?.setups ?? []).reduce((n, x) => n + x.legs.filter((l) => l.state === 'open').length, 0), ready = !real || (!!a && a.live && !!a.trade && !!a.bot && (a.demo || (broker.view?.real && (broker.view.agreed || read))));
  const why = !real || !a ? null : a.via ? 'The bot works with MetaTrader 5 only for now.' : !a.live ? 'MetaTrader is not running.' : !a.knowsBot ? 'Download the add-on again. Yours cannot place waiting orders yet.' : !a.trade ? a.why || 'Turn trading on in the add-on.' : !a.bot ? a.botWhy || 'Set AllowBot to true in the add-on.' : !a.demo && !broker.view?.real ? 'Real accounts are not open on this server.' : null;
  const go = async () => {
    setBusy(true); setError(null); if (real && a && !a.demo && !broker.view?.agreed) { const y = await post('/api/broker/agree', { agree: true }); if (!y.ok) { setBusy(false); return setError(y.error); } void broker.reload(); }
    const e = await bot.act('control', { ...want, ...(real && a ? { account: a.id } : {}), confirm: true }); setBusy(false); if (e) setError(e); else onClose();
  };
  const fast = (want.stops?.pace ?? s.config.stops.pace) === 'fast', what = !moved ? want.stops ? 'Go fast with real money' : (want.entry === 'market' ? 'Switch to AI market entry' : 'Switch to buy stop / sell stop') : real ? (a?.demo ? 'Use demo account' : 'Use real money') : 'Use paper money';
  return createPortal(<Dialog title={what} onClose={onClose}><div className="tk" data-testid="botsure">
    {real && !a ? <p>Connect your account first, in MetaTrader 5.</p> : <>
      <p className="tk-say">{real ? <>The bot will place buy stops and sell stops by itself on <b>{a!.broker || a!.server}</b>, ending in {a!.login}, at up to <b>{s.config.riskPercent * (fast ? 0.25 : 1)}%</b> risk each.</> : moved ? 'New orders use virtual money only. Nothing is sent to your broker.' : 'The settings stay as they are.'}</p>
      {real && list.length > 1 && <label className="ax-field"><span>Account</span><select value={a!.id} onChange={(e) => setId(e.target.value)}>{list.map((x) => <option key={x.id} value={x.id}>{x.broker || x.server} ···{x.login}{x.demo ? ', demo' : ''}</option>)}</select></label>}
      <ul className="be-facts"><li>{waiting ? `${waiting} waiting order${waiting > 1 ? 's' : ''} will be cancelled.` : 'No order is waiting.'}</li>{real && fast && <li>Fast costs more in spread. On 90 days of Bitcoin prices, this rule lost money after costs.</li>}{open > 0 && <li>{open} open trade{open > 1 ? 's stay' : ' stays'} where {open > 1 ? 'they are' : 'it is'}, with stop and target.</li>}{moved && <li>Nothing moves to the other account. The next setup starts fresh.</li>}</ul>
      {why && <p className="tk-hint warn">{why}</p>}
      {real && a && !a.demo && !why && !broker.view?.agreed && <label className="tk-read"><input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} /><span>This is my own decision. I can lose this money, and Fidxtrade cannot give it back.</span></label>}</>}
    {error && <p className="aerr" role="alert">{error}</p>}
    <div className="tk-row"><button className="ax-alt" data-first onClick={onClose}>Cancel</button><button className="ax-go tk-main" disabled={busy || !ready || (real && !a)} onClick={() => void go()}>{busy ? 'Switching' : what}</button></div>
  </div></Dialog>, document.body);
}

const WAITS = ['sending', 'waiting', 'removing', 'unsure'];
const STATE: Record<string, string> = { sending: 'Sending', waiting: 'Waiting', removing: 'Taking off', open: 'Filled', closed: 'Closed', cancelled: 'Cancelled', expired: 'Expired', refused: 'Refused', unsure: 'Not known' };
const KIND = { last: 'Last candle', inside: 'Inside bar', range: 'Range' } as const;

function SetupCard({ x, cur }: { x: BotSetup; cur: string }) {
  const d = specOf(x.symbol as SymbolId).decimals, f = (n: number) => n.toFixed(d), live = x.legs.some((l) => WAITS.includes(l.state));
  return <article className="be-setup" data-testid="botsetup">
    <header><b>{specOf(x.symbol as SymbolId).name}</b><span>{KIND[x.ref.kind]}, {x.ref.bars > 1 ? `${x.ref.bars} candles of ${x.ref.tf}` : x.ref.tf}</span><time>{live ? `until ${mdHm(x.expires).slice(6)}` : mdHm(x.at)}</time></header>
    <dl className="be-ref"><div><dt>High</dt><dd>{f(x.ref.high)}</dd></div><div><dt>Low</dt><dd>{f(x.ref.low)}</dd></div>{x.account && <div><dt>{x.demo ? 'Demo' : 'Real'}</dt><dd>{x.account}</dd></div>}</dl>
    <table><thead><tr><th>Order</th><th>Price</th><th>Stop loss</th><th>Take profit</th><th>Size</th><th>Status</th></tr></thead><tbody>
      {x.legs.map((l) => { const pnl = l.state === 'open' ? l.now : l.state === 'closed' ? l.pnl ?? null : null; return <tr key={l.side} data-state={l.state}>
        <th scope="row"><i className={l.side === 'buy' ? 'up' : 'down'} />{l.side === 'buy' ? 'Buy stop' : 'Sell stop'}</th><td data-l="Price">{f(l.fill ?? l.entry)}</td><td data-l="Stop loss">{f(l.stop)}</td><td data-l="Take profit">{f(l.target)}</td><td data-l="Size">{l.lots}</td>
        <td data-l="Status" title={l.note}><em>{STATE[l.state]}</em>{pnl !== null && <b className={pnl >= 0 ? 'up' : 'down'}>{pnl > 0 ? '+' : ''}{brokerMoney(pnl, cur)}</b>}</td></tr>; })}
    </tbody></table>
    {x.legs.some((l) => l.state === 'refused' && l.note) && <p className="be-why warn">{x.legs.find((l) => l.state === 'refused')!.note}</p>}
    <p className="be-why">{x.why}</p>
  </article>;
}

/** What waits, what filled and what it made, for the account that is chosen. */
export function BotSetups({ bot, s }: { bot: Bot; s: BotStatus }) {
  const [said, setSaid] = useState<string | null>(null), [looking, setLooking] = useState(false), all = s.stops?.setups ?? [], live = all.filter((x) => x.legs.some((l) => WAITS.includes(l.state) || l.state === 'open')), old = all.filter((x) => !live.includes(x)), cur = s.config.mode === 'real' ? s.real?.score.currency ?? 'USD' : 'USD';
  const look = async () => { setLooking(true); setSaid(null); const r = await post<{ said: Record<string, string> }>('/api/bot/look', {}); setLooking(false); setSaid(r.ok ? s.markets.filter((m) => r.data.said[m] !== 'Placed.').map((m) => `${specOf(m as SymbolId).name}: ${r.data.said[m]}`).join(' ') || null : r.error); bot.reload(); };
  return <section className="be-live" aria-label="Orders">
    <div className="be-head"><h4>Orders</h4>{s.canControl && <div>{live.some((x) => x.legs.some((l) => WAITS.includes(l.state))) && <button className="ghost" disabled={bot.busy} onClick={() => void bot.act('drop')}>Take off</button>}<button className="ghost" disabled={looking || !s.config.on} onClick={() => void look()}>{looking ? <Spark size={12} /> : 'Look now'}</button></div>}</div>
    {live.map((x) => <SetupCard key={x.id} x={x} cur={cur} />)}
    {!live.length && <p className="be-none">{s.config.on ? 'No order is waiting. The bot looks at every closed candle.' : 'The bot is off.'}</p>}
    {said && <p className="be-why" role="status">{said}</p>}
    {old.length > 0 && <details className="be-old"><summary>Earlier</summary>{old.map((x) => <SetupCard key={x.id} x={x} cur={cur} />)}</details>}
  </section>;
}

function Num({ value, unit, label, off, step = 'any', onSet }: { value: number; unit?: string; label: string; off?: boolean; step?: string; onSet: (n: number) => void }) {
  const [t, setT] = useState(String(value)); useEffect(() => setT(String(value)), [value]); const done = () => { const n = Number(t.replace(',', '.')); if (!t.trim() || !Number.isFinite(n) || n <= 0) setT(String(value)); else if (n !== value) onSet(n); };
  return <span className="be-num"><input inputMode="decimal" step={step} aria-label={label} value={t} disabled={off} onChange={(e) => setT(e.target.value)} onBlur={done} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} />{unit && <i>{unit}</i>}</span>;
}
const Line = ({ name, children }: { name: string; children: ReactNode }) => <div className="be-line"><span>{name}</span><div>{children}</div></div>;

/** One set of settings for both accounts. Every change is saved at once and used from the next setup on. */
export function BotRules({ bot, s }: { bot: Bot; s: BotStatus }) {
  const c = s.config.stops, off = !s.canControl || bot.busy, set = (p: object) => void bot.act('control', { stops: p });
  const pick = <K extends keyof StopSettings>(k: K, label: string, of: ReadonlyArray<readonly [string, string]>) => <select aria-label={label} value={String(c[k])} disabled={off} onChange={(e) => set({ [k]: e.target.value })}>{of.map(([v, w]) => <option key={v} value={v}>{w}</option>)}</select>;
  const each = (key: 'lots' | 'maxSpread', label: string) => s.markets.map((m) => <Num key={m} label={`${label}, ${specOf(m as SymbolId).name}`} unit={specOf(m as SymbolId).short} value={c[key][m] ?? 0} off={off} onSet={(n) => set({ [key]: { [m]: n } })} />);
  const fixed = (key: 'buffer' | 'stop' | 'target', label: string) => s.markets.map((m) => <Num key={m} label={`${label}, ${specOf(m as SymbolId).name}`} unit={specOf(m as SymbolId).short} value={c.fixed[m]?.[key] ?? 0} off={off} onSet={(n) => set({ fixed: { [m]: { [key]: n } } })} />);
  const flip = (on: boolean, label: string, onSet: (v: boolean) => void) => <button role="switch" aria-checked={on} aria-label={label} className={`be-flip${on ? ' on' : ''}`} disabled={off} onClick={() => onSet(!on)}><i /></button>;
  const calm = (c.pace ?? 'calm') === 'calm';
  return <details className="be-rules" data-testid="botrules"><summary>Settings</summary>
    {calm && <><h5>Reference</h5>
    <Line name="Timeframe">{pick('tf', 'Reference timeframe', [['M1', '1 minute'], ['M5', '5 minutes'], ['M15', '15 minutes'], ['H1', '1 hour'], ['H4', '4 hours']])}</Line>
    <Line name="Candle">{pick('candle', 'Reference candle', [['ai', 'AI picks'], ['last', 'Last candle'], ['inside', 'Inside bar'], ['range', 'Range']])}{c.candle === 'range' && <Num label="Candles in the range" unit="candles" value={c.bars} off={off} onSet={(bars) => set({ bars })} />}</Line>
    </>}<h5>Orders</h5>
    <Line name="Place">{pick('sides', 'Orders to place', [['both', 'Buy stop and sell stop'], ['buy', 'Buy stop only'], ['sell', 'Sell stop only']])}</Line>
    {calm && <><Line name="Distance">{pick('buffer', 'Entry distance', [['atr', 'ATR'], ['fixed', 'Fixed']])}{c.buffer === 'atr' ? <Num label="Entry distance in ATR" unit="ATR" value={c.bufferAtr} off={off} onSet={(bufferAtr) => set({ bufferAtr })} /> : fixed('buffer', 'Entry distance')}</Line>
    <Line name="Stop loss">{pick('stop', 'Stop loss', [['range', 'Other side of the range'], ['atr', 'ATR'], ['fixed', 'Fixed']])}{c.stop === 'atr' ? <Num label="Stop loss in ATR" unit="ATR" value={c.stopAtr} off={off} onSet={(stopAtr) => set({ stopAtr })} /> : c.stop === 'fixed' ? fixed('stop', 'Stop loss') : null}</Line>
    <Line name="Take profit">{pick('target', 'Take profit', [['r', 'Times the risk'], ['atr', 'ATR'], ['fixed', 'Fixed']])}{c.target === 'r' ? <Num label="Take profit, times the risk" unit="R" value={c.targetR} off={off} onSet={(targetR) => set({ targetR })} /> : c.target === 'atr' ? <Num label="Take profit in ATR" unit="ATR" value={c.targetAtr} off={off} onSet={(targetAtr) => set({ targetAtr })} /> : fixed('target', 'Take profit')}</Line>
    <Line name="Expire after"><Num label="Expire after" unit="minutes" value={c.minutes} off={off} onSet={(minutes) => set({ minutes })} /></Line>
    <Line name="One fills, cancel the other">{flip(c.oco, 'One fills, cancel the other', (oco) => set({ oco }))}</Line></>}
    <h5>Size</h5>
    <Line name="Size by">{calm && pick('size', 'Size by', [['risk', 'Risk'], ['lots', 'Lots']])}{c.size === 'risk' || !calm ? <Num label="Risk per order" unit="%" value={s.config.riskPercent} off={off} onSet={(riskPercent) => void bot.act('control', { riskPercent })} /> : each('lots', 'Lots')}</Line>
    <h5>Limits</h5>
    <Line name="Widest spread">{each('maxSpread', 'Widest spread')}</Line>
    <Line name="Most waiting orders"><Num label="Most waiting orders" value={c.maxPending} off={off} onSet={(maxPending) => set({ maxPending })} /></Line>
    <Line name="Sessions"><div className="be-pick many">{([['asia', 'Asia'], ['london', 'London'], ['newyork', 'New York']] as const).map(([k, w]) => <button key={k} aria-pressed={c.sessions[k]} className={c.sessions[k] ? 'on' : ''} disabled={off} onClick={() => set({ sessions: { [k]: !c.sessions[k] } })}>{w}</button>)}</div></Line>
    <Line name="Stay out around big news">{flip(c.news, 'Stay out around big news', (news) => set({ news }))}</Line>
  </details>;
}
