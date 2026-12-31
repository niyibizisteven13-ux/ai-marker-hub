import { useEffect, useRef, useState, type ReactNode, type UIEvent } from 'react';
import { AiMark, Icon, type IconName } from '@bwenge/ui';
import { openWall, useAccess } from '../lib/access.js';
import { keyText, SiteNote } from './Access.js';
import type { PaperSnap } from '../lib/usePaper.js';
import { ended, useLiveSnap } from '../lib/liveMoney.js';
import { priceText, specOf, type SymbolId } from '@bwenge/data';
import { full } from '../lib/tz.js';
import { px } from '../lib/markets.js';
import { TF_LABEL } from '../lib/tfLabel.js';
import { Sheet, type Detent } from './Sheet.js';
import '../mt5.css';

export type M5Tab = 'quotes' | 'chart' | 'trade' | 'history' | 'settings';
export type M5Sub = 'ai' | 'brief' | 'backtest' | 'strategy' | 'log' | 'stats' | 'signal' | 'paper' | 'broker' | 'runs' | 'order' | 'bot' | 'memory' | 'news' | 'mail' | null;
export interface Quote { price: number | null; bid: string; ask: string; up: boolean; pct: number; time: string; high: number | null; low: number | null; spreadPts: number }
export interface Idea { id: string; dir: 'buy' | 'sell'; lots: number; entry: number; stop: number; target: number; rr: number; ai: boolean; price: number | null }
export interface Deal { id: string; dir: 'buy' | 'sell'; lots: number; entry: number; exit: number; r: number; time: number }
const TABS: Array<[M5Tab, IconName, string]> = [['quotes', 'list', 'Markets'], ['chart', 'candle', 'Chart'], ['trade', 'scale', 'Trade'], ['settings', 'sliders', 'Settings']];
const SUB_TITLE: Record<Exclude<M5Sub, null>, string> = { ai: 'AI', brief: 'Weekly brief', backtest: 'Backtest', strategy: 'Strategies and risk', log: 'Signal log', stats: 'Performance', signal: 'Signal', paper: 'Paper account', broker: 'Broker', runs: 'Agent log', order: 'New order', bot: 'AI bot', memory: 'Chart memory', news: 'News', mail: 'Emails' };
const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dt = full;

export interface Mt5Props {
  symbol: SymbolId; /** Paper orders and following ideas (any market). */ tradeEnabled: boolean; /** Price decimals of this market. */ digits: number; quotes: ReactNode; /** Every live signal in one line, at the top of Markets. */ strip: ReactNode; /** How many there are, on the Markets tab. */ live: number; /** The signal on this market now, if there is one. */ call: { long: boolean; open: () => void } | null; /** A live signal this person has not opened. */ onLocked?: () => void; onSearch: () => void;
  tab: M5Tab; setTab: (t: M5Tab) => void; sub: M5Sub; setSub: (s: M5Sub) => void; chartCol: ReactNode; quote: Quote; tf: string; tfs: readonly string[]; onTf: (t: string) => void;
  marketText: string | null; ohlc: string; ideas: Idea[]; deals: Deal[]; balance: number; email: string; hasAi: boolean;
  /** 'On' while the person's own MetaTrader answers. */ brokerState?: string; paper: PaperSnap | null; followed: Set<string>; onFollow: (id: string) => void; onCancel: (id: string) => Promise<string | null>; pages: Record<Exclude<M5Sub, null>, ReactNode>; onOpenIdea: (id: string) => void; alerts: { supported: boolean; on: boolean; toggle: () => void }; onSkin: () => void; authOn: boolean;
  /** Today's change in percent. */ pct: number | null; /** To the market before or after this one. */ onStep: (by: 1 | -1) => void; /** An AI call on the chart, at once. */ onAnalyse: () => void; aiBusy: boolean;
}

/** What the account is worth, moving with the market. */
function Money({ s, balance }: { s: PaperSnap | null; balance: number }) {
  const a = useLiveSnap(s), some = !!a?.open.length;
  return <div className="m5-acct ph-bal"><small>{some ? 'Equity' : 'Balance'}, demo</small><b data-testid="equity">{money(some ? a!.equity : a?.balance ?? balance)}</b>{a && some && <span className={a.floating >= 0 ? 'up' : 'down'}>{a.floating >= 0 ? '+' : '−'}{money(Math.abs(a.floating))}<small>Balance {money(a.balance)}</small></span>}</div>;
}
/** Every open and waiting trade, each at its own market's price of this moment. */
function Positions({ s, onCancel }: { s: PaperSnap | null; onCancel: (id: string) => Promise<string | null> }) {
  const a = useLiveSnap(s), [no, setNo] = useState<string | null>(null), open = a?.open ?? [], of = (x: string | undefined, n: number) => priceText(specOf(x).id, n);
  return <><div className="m5-sec"><span>Positions</span><em>{open.length}</em></div>
    {!open.length && <p className="m5-empty">No open trades</p>}
    {no && <p className="m5-empty" role="alert">{no}</p>}
    {open.map((o) => { const wait = o.status === 'pending', pnl = o.floatingPnl ?? null, y = o.signal, long = y.direction === 'long'; return <div key={o.id} className="m5-pos static" data-testid="position"><div className="m5-l1"><b>{specOf(y.symbol).id}, <span className={long ? 'buy' : 'sell'}>{long ? 'buy' : 'sell'}</span> {Number(o.lots.toFixed(6))}{o.source === 'ai' && <em>AI</em>}</b><span className={`m5-profit ${wait || pnl === null ? '' : pnl >= 0 ? 'up' : 'down'}`}>{wait ? 'pending' : pnl === null ? '–' : `${pnl < 0 ? '−' : ''}${money(Math.abs(pnl))}`}</span></div><div className="m5-l2">{of(y.symbol, y.entryPrice)} → {o.mark?.price ? of(y.symbol, o.mark.price) : '–'}</div><div className="m5-l3">S/L: {of(y.symbol, y.stopLoss)}   T/P: {of(y.symbol, y.takeProfits[0]!)}   <button className="m5-x" onClick={() => void onCancel(o.id).then(setNo)}>{wait ? 'Cancel' : 'Close'}</button></div></div>; })}</>;
}

export function Mt5Shell(p: Mt5Props) {
  const n2 = (n: number) => n.toFixed(p.digits), of = (s: string | undefined, n: number) => priceText(specOf(s).id, n), [detent, setDetent] = useState<Detent>('half'), [way, setWay] = useState<1 | -1>(1);
  // Over the chart a page opens halfway, so the chart stays in sight; elsewhere it opens in full.
  const onChart = p.tab === 'chart', half = p.sub === 'ai' || p.sub === 'signal' || p.sub === 'order'; useEffect(() => { if (p.sub) setDetent(onChart && half ? 'half' : 'full'); }, [p.sub]); // eslint-disable-line react-hooks/exhaustive-deps
  const strip = useRef<HTMLElement>(null); useEffect(() => { const el = strip.current?.querySelector<HTMLElement>('.on'); if (el && strip.current) strip.current.scrollTo({ left: el.offsetLeft - strip.current.clientWidth / 2 + el.offsetWidth / 2, behavior: 'smooth' }); }, [p.tf, p.tab]);
  // Swipe across the name: the next market. Hold the AI button: a call on this chart without a word typed.
  const x0 = useRef<number | null>(null), swiped = useRef(false), hold = useRef<ReturnType<typeof setTimeout> | null>(null), held = useRef(false);
  const step = (by: 1 | -1) => { setWay(by); p.onStep(by); }, endHold = () => { if (hold.current) clearTimeout(hold.current); hold.current = null; };
  // The bar steps aside while a list is read downwards and returns on the first move back up, at the top, and on every change of page.
  const [away, setAway] = useState(false), last = useRef<{ el: EventTarget | null; y: number }>({ el: null, y: 0 }); useEffect(() => { setAway(false); last.current = { el: null, y: 0 }; }, [p.tab, p.sub]);
  const onScroll = (e: UIEvent) => { const el = e.target as HTMLElement, l = last.current, y = el.scrollTop, room = el.scrollHeight - el.clientHeight; if (room < 80) return; if (l.el !== el) { last.current = { el, y }; return; } if (y < 24) { l.y = y; setAway(false); return; } if (y > room - 2) { l.y = room; return; } const by = y - l.y; if (Math.abs(by) < 10) return; l.y = y; setAway(by > 0); };
  type Item = [IconName, string, () => void, string?];
  const a = useAccess(), groups: Item[][] = [
    ...(a ? [[...(a.plan ? [['bolt', 'Plan', () => openWall('plans'), a.plan] as Item] : []), ['lock', 'AI keys', () => openWall('key'), keyText(a)] as Item, ...(a.admin ? [['chart', 'Admin', () => window.location.assign('/admin')] as Item] : [])]] : []),
    [...(p.hasAi ? [['ai', 'Ask AI', () => p.setSub('ai')] as Item] : []), ['target', 'Decision', () => p.setSub('signal')], ['bolt', 'AI bot', () => p.setSub('bot')], ['folder', 'Chart memory', () => p.setSub('memory')], ['list', 'Agent log', () => p.setSub('runs')]],
    [['news', 'News', () => p.setSub('news')], ['calendar', 'Weekly brief', () => p.setSub('brief')], ['candle', 'Backtest', () => p.setSub('backtest')], ['clock', 'Signal log', () => p.setSub('log')], ['chart', 'Performance', () => p.setSub('stats')]],
    [['live', 'Broker', () => p.setSub('broker'), p.brokerState], ['dollar', 'Paper account', () => p.setSub('paper')], ['sliders', 'Strategies and risk', () => p.setSub('strategy')], ['news', 'Emails', () => p.setSub('mail')], ...(p.alerts.supported ? [['bell', 'Alerts', p.alerts.toggle, p.alerts.on ? 'On' : 'Off'] as Item] : []), ['layers', 'Classic layout', p.onSkin]],
  ];
  const tradeHead = <header className="m5-bar"><b>Trade</b><span className="ph-seg" role="group" aria-label="Show">{([['trade', 'Open'], ['history', 'History']] as Array<[M5Tab, string]>).map(([k, l]) => <button key={k} className={p.tab === k ? 'on' : ''} aria-pressed={p.tab === k} onClick={() => p.setTab(k)}>{l}</button>)}</span></header>;
  return (
    <div className={`mt5${onChart ? ' at-chart' : ''}${p.sub && detent === 'half' ? ' half' : ''}${away ? ' away' : ''}`} data-testid="mt5" onScrollCapture={onScroll}>
      <SiteNote />
      <section className="mt5-page">
        {p.tab === 'quotes' && <div className="m5-quotes">
          <header className="m5-bar"><b>Markets</b>{p.marketText && <span className="m5-chip">{p.marketText}</span>}<button className="iconbtn" onClick={() => p.setSub('news')} aria-label="News"><Icon name="news" size={20} /></button></header>
          {p.strip}{p.quotes}
        </div>}
        {p.tab === 'chart' && <div className="m5-chart">
          <header className="ph-head" onPointerDown={(e) => { x0.current = e.clientX; swiped.current = false; }} onPointerCancel={() => { x0.current = null; }} onPointerUp={(e) => { const dx = x0.current === null ? 0 : e.clientX - x0.current; x0.current = null; if (Math.abs(dx) > 44) { swiped.current = true; step(dx < 0 ? 1 : -1); } }}>
            <button className="m5-sym" key={p.symbol} data-way={way} onClick={() => { if (!swiped.current) p.onSearch(); swiped.current = false; }} aria-label="Search markets"><b>{specOf(p.symbol).name}<Icon name="chevron" size={13} /></b></button>
            {p.marketText ? <span className="ph-state" title={p.marketText}>{p.marketText.split(' · ')[0]}</span> : <i className="ph-live" role="img" aria-label="Live" title="Live" />}
            {!p.call && p.onLocked && <button className="ph-call" onClick={p.onLocked} aria-label="Locked signal, open it"><Icon name="lock" size={13} /></button>}
            {p.call && <button className={`ph-call ${p.call.long ? 'up' : 'down'}`} onClick={p.call.open} aria-label={`${p.call.long ? 'Buy' : 'Sell'} signal, open it`}>{p.call.long ? 'Buy' : 'Sell'}</button>}
            <div className="ph-px" data-testid="price"><b>{p.quote.price !== null ? px(p.symbol, p.quote.price) : '–'}</b>{p.pct !== null && <span className={p.pct >= 0 ? 'up' : 'down'}>{p.pct >= 0 ? '+' : '−'}{Math.abs(p.pct).toFixed(2)}%</span>}</div>
          </header>
          <nav className="ph-tfs" aria-label="Timeframe" ref={strip}>{p.tfs.map((t) => <button key={t} className={t === p.tf ? 'on' : ''} aria-label={t} aria-pressed={t === p.tf} onClick={() => p.onTf(t)}>{TF_LABEL[t] ?? t}</button>)}</nav>
          <div className="m5-chartbody">{p.chartCol}</div>
        </div>}
        {p.tab === 'trade' && <div className="m5-trade">
          {tradeHead}
          <Money s={p.paper} balance={p.balance} />
          {p.tradeEnabled ? <button className="m5-cta ph-cta" onClick={() => p.setSub('order')}>New order</button> : <p className="m5-empty">Paper trading is off.</p>}
          <Positions s={p.paper} onCancel={p.onCancel} />
          <div className="m5-sec"><span>Ideas</span><em>{p.ideas.length}</em></div>
          {p.ideas.length === 0 && <p className="m5-empty">Nothing worth taking right now</p>}
          {p.ideas.map((i) => <div key={i.id} className="m5-pos static">
            <div className="m5-l1"><b>{p.symbol}, <span className={i.dir}>{i.dir === 'buy' ? 'buy' : 'sell'}</span> {Number(i.lots.toFixed(6))}{i.ai && <em>AI</em>}</b><span className="m5-profit">RR {i.rr.toFixed(1)}</span></div>
            <div className="m5-l2">{n2(i.entry)} → {i.price !== null ? n2(i.price) : '–'}</div>
            <div className="m5-l3">S/L: {n2(i.stop)}   T/P: {n2(i.target)}   {!p.tradeEnabled ? null : p.followed.has(i.id) ? <span className="m5-fl">Following</span> : <button className="m5-x" onClick={() => p.onFollow(i.id)}>Follow</button>} <button className="m5-x" onClick={() => p.onOpenIdea(i.id)}>Details</button></div>
          </div>)}
          {p.hasAi && <button className="m5-cta" onClick={() => p.setSub('ai')}><Icon name="ai" size={16} /> Ask for a plan</button>}
        </div>}
        {p.tab === 'history' && <div className="m5-history">
          {tradeHead}
          {p.paper && p.paper.closed.length > 0 ? <><dl className="m5-acct"><div><dt>Profit:</dt><i /><dd className={p.paper.balance - p.paper.start >= 0 ? 'up' : 'down'}>{money(p.paper.balance - p.paper.start)}</dd></div><div><dt>Deals:</dt><i /><dd>{p.paper.score.all.trades}</dd></div><div><dt>Win rate:</dt><i /><dd>{Math.round(p.paper.score.all.winRate * 100)}%</dd></div></dl>{p.paper.closed.map((o) => { const x = ended(o), y = o.signal, long = y.direction === 'long'; return <div key={o.id} className="m5-pos static" data-testid="ended"><div className="m5-l1"><b>{specOf(y.symbol).id}, <span className={long ? 'buy' : 'sell'}>{long ? 'buy' : 'sell'}</span> {Number(o.lots.toFixed(6))}{o.source === 'ai' && <em>AI</em>}</b><span className={`m5-profit ${!x.opened ? '' : (o.pnl ?? 0) >= 0 ? 'up' : 'down'}`}>{x.opened ? `${(o.pnl ?? 0) < 0 ? '−' : ''}${money(Math.abs(o.pnl ?? 0))}` : '–'}</span></div><div className="m5-l2">{of(y.symbol, y.entryPrice)}{x.exit !== null && ` → ${of(y.symbol, x.exit)}`}</div><div className="m5-l3">{x.word} · {o.closedAt ? dt(o.closedAt) : ''}</div></div>; })}</> : <>
          <dl className="m5-acct"><div><dt>Profit:</dt><i /><dd className={p.deals.reduce((a, d) => a + d.r, 0) >= 0 ? 'up' : 'down'}>{p.deals.reduce((a, d) => a + d.r, 0).toFixed(2)} R</dd></div><div><dt>Deals:</dt><i /><dd>{p.deals.length}</dd></div><div><dt>Win rate:</dt><i /><dd>{p.deals.length ? Math.round((p.deals.filter((d) => d.r > 0).length / p.deals.length) * 100) : 0}%</dd></div></dl>
          {p.deals.length === 0 && <p className="m5-empty">No finished signals yet.</p>}
          {p.deals.map((d) => <div key={d.id} className="m5-pos static"><div className="m5-l1"><b>{p.symbol}, <span className={d.dir}>{d.dir}</span> {Number(d.lots.toFixed(6))}</b><span className={`m5-profit ${d.r >= 0 ? 'up' : 'down'}`}>{d.r >= 0 ? '+' : ''}{d.r.toFixed(2)} R</span></div><div className="m5-l2">{n2(d.entry)} → {n2(d.exit)}</div><div className="m5-l3">{dt(d.time)}</div></div>)}</>}
        </div>}
        {p.tab === 'settings' && <div className="m5-settings">
          <header className="m5-bar"><b>Settings</b></header>
          <div className="m5-acc"><span className="avatar big">{(p.email[0] ?? 'F').toUpperCase()}</span><div><b>{p.email || 'Account'}</b><small>Demo account</small></div></div>
          {groups.map((g, i) => <div key={i} className="ph-group">{g.map(([ic, t, fn, state]) => <button key={t} className="m5-row" onClick={fn}><Icon name={ic} size={20} /><b>{t}</b>{state && <span>{state}</span>}<Icon name="chevron" size={14} /></button>)}</div>)}
          {p.authOn && <form method="post" action="/logout" className="ph-group"><button className="m5-row danger" type="submit"><Icon name="stop" size={20} /><b>Sign out</b></button></form>}
          <p className="m5-note">Not financial advice. Trading can lose money.</p>
        </div>}
      </section>
      {p.sub && <Sheet key={p.sub} title={SUB_TITLE[p.sub]} detent={detent} onDetent={setDetent} onClose={() => p.setSub(null)}>{p.pages[p.sub]}</Sheet>}
      <nav className="mt5-nav" aria-label="Sections">
        <div className="ph-pill">{TABS.map(([k, ic, label]) => { const on = p.tab === k || (k === 'trade' && p.tab === 'history'); return <button key={k} className={on ? 'on' : ''} aria-label={label} aria-pressed={on && !p.sub} onClick={() => { p.setSub(null); p.setTab(k); }}><Icon name={ic} size={22} />{k === 'quotes' && p.live > 0 && <em title={`${p.live} live signals`}>{p.live}</em>}<span>{label}</span></button>; })}</div>
        {p.hasAi && <button className="ph-ai" aria-label="Ask AI" title="Hold for a call on this chart" onContextMenu={(e) => e.preventDefault()} onPointerDown={() => { held.current = false; endHold(); hold.current = setTimeout(() => { held.current = true; navigator.vibrate?.(12); p.setTab('chart'); p.setSub(null); p.onAnalyse(); }, 480); }} onPointerUp={endHold} onPointerLeave={endHold} onPointerCancel={endHold} onClick={() => { if (held.current) { held.current = false; return; } p.setSub('ai'); }}><AiMark size={26} busy={p.aiBusy} /></button>}
      </nav>
    </div>
  );
}
