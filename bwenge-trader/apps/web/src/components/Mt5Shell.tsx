import { useState, type ReactNode } from 'react';
import { Icon, type IconName } from '@bwenge/ui';
import type { PaperSnap } from '../lib/usePaper.js';
import type { SymbolId } from '@bwenge/data';
import { full } from '../lib/tz.js';
import '../mt5.css';

export type M5Tab = 'quotes' | 'chart' | 'trade' | 'history' | 'settings';
export type M5Sub = 'ai' | 'brief' | 'backtest' | 'strategy' | 'log' | 'stats' | 'signal' | 'paper' | 'runs' | 'order' | 'bot' | 'memory' | null;
export interface Quote { price: number | null; bid: string; ask: string; up: boolean; pct: number; time: string; high: number | null; low: number | null; spreadPts: number }
export interface Idea { id: string; dir: 'buy' | 'sell'; lots: number; entry: number; stop: number; target: number; rr: number; ai: boolean; price: number | null }
export interface Deal { id: string; dir: 'buy' | 'sell'; lots: number; entry: number; exit: number; r: number; time: number }
const TABS: Array<[M5Tab, IconName, string]> = [['quotes', 'list', 'Quotes'], ['chart', 'candle', 'Chart'], ['trade', 'scale', 'Trade'], ['history', 'clock', 'History'], ['settings', 'sliders', 'Settings']];
const SUB_TITLE: Record<Exclude<M5Sub, null>, string> = { ai: 'Bwenge AI', brief: 'Weekly brief', backtest: 'Backtest', strategy: 'Strategies and risk', log: 'Signal log', stats: 'Performance', signal: 'Signal', paper: 'Paper account', runs: 'Agent log', order: 'New order', bot: 'AI bot', memory: 'Chart memory' };
const money = (n: number) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/,/g, ' ');
const dt = full;

export interface Mt5Props {
  symbol: SymbolId; /** Paper orders and following ideas (gold and bitcoin). */ tradeEnabled: boolean; onSymbol: (s: SymbolId) => void; other: { id: SymbolId; price: number | null; pct: number | null };
  tab: M5Tab; setTab: (t: M5Tab) => void; sub: M5Sub; setSub: (s: M5Sub) => void; chartCol: ReactNode; quote: Quote; tf: string; tfs: readonly string[]; onTf: (t: string) => void;
  chartSrc: 'bwenge' | 'tv'; onChartSrc: (c: 'bwenge' | 'tv') => void; marketText: string | null; ohlc: string; ideas: Idea[]; deals: Deal[]; balance: number; email: string; hasAi: boolean;
  paper: PaperSnap | null; followed: Set<string>; onFollow: (id: string) => void; onCancel: (id: string) => void; pages: Record<Exclude<M5Sub, null>, ReactNode>; onOpenIdea: (id: string) => void; alerts: { supported: boolean; on: boolean; toggle: () => void }; onSkin: () => void; authOn: boolean;
}

export function Mt5Shell(p: Mt5Props) {
  const [tfOpen, setTfOpen] = useState(false); const q = p.quote;
  const rows: Array<[IconName, string, string, () => void]> = [
    ...(p.hasAi ? [['sparkle', 'Bwenge AI', 'Chat, agent, drawings', () => p.setSub('ai')] as [IconName, string, string, () => void]] : []),
    ['folder', 'Chart memory', 'Every order, failure and AI analysis, kept', () => p.setSub('memory')], ['bolt', 'AI bot', 'Demo money it trades by itself', () => p.setSub('bot')], ['scale', 'Paper account', 'Simulated money, scorecard: AI vs engine', () => p.setSub('paper')], ['list', 'Agent log', 'Every AI run, step by step', () => p.setSub('runs')],
    ['news', 'Weekly brief', 'News, key levels, what worked', () => p.setSub('brief')], ['candle', 'Backtest', 'Strategies on real history', () => p.setSub('backtest')], ['sliders', 'Strategies and risk', 'Account, risk, detectors, news filter', () => p.setSub('strategy')],
    ['list', 'Signal log', 'Every signal and its result', () => p.setSub('log')], ['chart', 'Performance', 'Win rate and R', () => p.setSub('stats')],
    ...(p.alerts.supported ? [['bell', p.alerts.on ? 'Alerts: on' : 'Alerts: off', 'Push alerts for new signals', p.alerts.toggle] as [IconName, string, string, () => void]] : []),
    ['layers', 'Style: MetaTrader', 'Tap to use the Bwenge style', p.onSkin],
  ];
  return (
    <div className="mt5" data-testid="mt5">
      <section className="mt5-page">
        {p.tab === 'quotes' && <div className="m5-quotes">
          <header className="m5-bar"><b>Quotes</b>{p.marketText && <span className="m5-chip">{p.marketText}</span>}</header>
          <button className="m5-qrow" onClick={() => p.setTab('chart')} aria-label={`Open ${p.symbol} chart`}>
            <div className="m5-qleft"><b>{p.symbol}</b><span>{q.time}</span><span className="m5-pct" data-up={q.pct >= 0}>{q.pct >= 0 ? '+' : ''}{q.pct.toFixed(2)}%</span></div>
            <div className="m5-qmid"><span>{q.spreadPts}</span></div>
            <div className="m5-qright"><div className="m5-bid" data-up={q.up}>{q.bid}</div><div className="m5-ask" data-up={q.up}>{q.ask}</div><span className="m5-hl">L: {q.low !== null ? q.low.toFixed(2) : '–'}  H: {q.high !== null ? q.high.toFixed(2) : '–'}</span></div>
          </button>
          <button className="m5-qrow other" onClick={() => { p.onSymbol(p.other.id); p.setTab('chart'); }} aria-label={`Switch to ${p.other.id}`}><div className="m5-qleft"><b>{p.other.id}</b><span>Tap to switch</span></div><div /><div className="m5-qright"><div className="m5-bid" data-up={(p.other.pct ?? 0) >= 0}>{p.other.price !== null ? p.other.price.toFixed(2) : '–'}</div>{p.other.pct !== null && <span className="m5-hl">{p.other.pct >= 0 ? '+' : ''}{p.other.pct.toFixed(2)}% 24h</span>}</div></button>
          <p className="m5-note">Tap a row to open its chart.</p>
        </div>}
        {p.tab === 'chart' && <div className="m5-chart">
          <header className="m5-chartbar">
            <div className="m5-sym"><b>{p.symbol}, {p.tf}</b><span>{p.ohlc}</span></div>
            <div className="m5-tools">
              <button className="m5-ic" onClick={() => setTfOpen(!tfOpen)} aria-label="Timeframe" aria-expanded={tfOpen}>{p.tf}</button>
              <button className="m5-ic" onClick={() => p.onChartSrc(p.chartSrc === 'bwenge' ? 'tv' : 'bwenge')} aria-label="Switch chart" title={p.chartSrc === 'bwenge' ? 'Switch to TradingView' : 'Switch to the Bwenge chart'}>{p.chartSrc === 'bwenge' ? 'TV' : <Icon name="layers" size={17} />}</button>
              <button className="m5-ic" onClick={() => p.setTab('trade')} aria-label="Trade"><Icon name="scale" size={17} /></button>
            </div>
            {tfOpen && <div className="m5-pop" role="menu">{p.tfs.map((t) => <button key={t} className={t === p.tf ? 'on' : ''} onClick={() => { p.onTf(t); setTfOpen(false); }}>{t}</button>)}</div>}
          </header>
          <div className="m5-chartbody">{p.chartCol}</div>
          {p.hasAi && <button className="m5-fab" onClick={() => p.setSub('ai')} aria-label="Open Bwenge AI"><Icon name="sparkle" size={22} /></button>}
        </div>}
        {p.tab === 'trade' && <div className="m5-trade">
          <header className="m5-bar"><b>Trade</b><span className="m5-sub">Demo account · analysis only</span></header>
          <dl className="m5-acct">{[['Balance', money(p.paper?.balance ?? p.balance)], ['Equity', money(p.paper?.equity ?? p.balance)], ['Margin', '0.00'], ['Free Margin', money(p.paper?.equity ?? p.balance)]].map(([k, v]) => <div key={k}><dt>{k}:</dt><i /><dd>{v}</dd></div>)}{p.paper && p.paper.open.length > 0 && <div><dt>Profit:</dt><i /><dd className={p.paper.floating >= 0 ? 'up' : 'down'}>{money(p.paper.floating)}</dd></div>}</dl>
          {p.tradeEnabled ? <button className="m5-cta" style={{ margin: '12px 16px 4px' }} onClick={() => p.setSub('order')}><Icon name="dollar" size={16} /> New order</button> : <p className="m5-empty">Paper trading is for gold for now.</p>}
          <div className="m5-sec"><span>Positions</span><em>{p.paper?.open.length ?? 0}</em></div>
          {(p.paper?.open.length ?? 0) === 0 && <p className="m5-empty">No open trades. Follow an idea below to paper trade it.</p>}
          {p.paper?.open.map((o) => <div key={o.id} className="m5-pos static"><div className="m5-l1"><b>{p.symbol}, <span className={o.signal.direction === 'long' ? 'buy' : 'sell'}>{o.signal.direction === 'long' ? 'buy' : 'sell'}</span> {o.lots.toFixed(2)}{o.source === 'ai' && <em>AI</em>}</b><span className={`m5-profit ${(o.floatingPnl ?? 0) >= 0 ? 'up' : 'down'}`}>{o.status === 'pending' ? 'pending' : money(o.floatingPnl ?? 0)}</span></div><div className="m5-l2">{o.signal.entryPrice.toFixed(2)} → {p.quote.price !== null ? p.quote.price.toFixed(2) : '–'}</div><div className="m5-l3">S/L: {o.signal.stopLoss.toFixed(2)}   T/P: {o.signal.takeProfits[0]!.toFixed(2)}   <button className="m5-x" onClick={() => p.onCancel(o.id)}>Close</button></div></div>)}
          <div className="m5-sec"><span>Ideas</span><em>{p.ideas.length}</em></div>
          {p.ideas.length === 0 && <p className="m5-empty">No ideas. The engine is waiting for a setup.</p>}
          {p.ideas.map((i) => <div key={i.id} className="m5-pos static">
            <div className="m5-l1"><b>{p.symbol}, <span className={i.dir}>{i.dir === 'buy' ? 'buy' : 'sell'}</span> {i.lots.toFixed(2)}{i.ai && <em>AI</em>}</b><span className="m5-profit">RR {i.rr.toFixed(1)}</span></div>
            <div className="m5-l2">{i.entry.toFixed(2)} → {i.price !== null ? i.price.toFixed(2) : '–'}</div>
            <div className="m5-l3">S/L: {i.stop.toFixed(2)}   T/P: {i.target.toFixed(2)}   {!p.tradeEnabled ? null : p.followed.has(i.id) ? <span className="m5-fl">Following</span> : <button className="m5-x" onClick={() => p.onFollow(i.id)}>Follow</button>} <button className="m5-x" onClick={() => p.onOpenIdea(i.id)}>Details</button></div>
          </div>)}
          {p.hasAi && <button className="m5-cta" onClick={() => p.setSub('ai')}><Icon name="sparkle" size={16} /> Ask Bwenge AI for a plan</button>}
        </div>}
        {p.tab === 'history' && <div className="m5-history">
          <header className="m5-bar"><b>History</b><span className="m5-sub">Signals, in R</span></header>
          {p.paper && p.paper.closed.length > 0 ? <><dl className="m5-acct"><div><dt>Profit:</dt><i /><dd className={p.paper.balance - p.paper.start >= 0 ? 'up' : 'down'}>{money(p.paper.balance - p.paper.start)}</dd></div><div><dt>Deals:</dt><i /><dd>{p.paper.score.all.trades}</dd></div><div><dt>Win rate:</dt><i /><dd>{Math.round(p.paper.score.all.winRate * 100)}%</dd></div></dl>{p.paper.closed.map((o) => <div key={o.id} className="m5-pos static"><div className="m5-l1"><b>{p.symbol}, <span className={o.signal.direction === 'long' ? 'buy' : 'sell'}>{o.signal.direction === 'long' ? 'buy' : 'sell'}</span> {o.lots.toFixed(2)}{o.source === 'ai' && <em>AI</em>}</b><span className={`m5-profit ${(o.pnl ?? 0) >= 0 ? 'up' : 'down'}`}>{money(o.pnl ?? 0)}</span></div><div className="m5-l2">{o.signal.entryPrice.toFixed(2)} → {(o.outcome === 'tp' ? o.signal.takeProfits[0]! : o.outcome === 'sl' ? o.signal.stopLoss : o.signal.entryPrice).toFixed(2)}</div><div className="m5-l3">{o.outcome === 'tp' ? 'Target' : o.outcome === 'sl' ? 'Stop' : o.outcome === 'expired' ? 'Not triggered' : 'Cancelled'} · {o.closedAt ? dt(o.closedAt) : ''}</div></div>)}</> : <>
          <dl className="m5-acct"><div><dt>Profit:</dt><i /><dd className={p.deals.reduce((a, d) => a + d.r, 0) >= 0 ? 'up' : 'down'}>{p.deals.reduce((a, d) => a + d.r, 0).toFixed(2)} R</dd></div><div><dt>Deals:</dt><i /><dd>{p.deals.length}</dd></div><div><dt>Win rate:</dt><i /><dd>{p.deals.length ? Math.round((p.deals.filter((d) => d.r > 0).length / p.deals.length) * 100) : 0}%</dd></div></dl>
          {p.deals.length === 0 && <p className="m5-empty">No finished signals yet.</p>}
          {p.deals.map((d) => <div key={d.id} className="m5-pos static"><div className="m5-l1"><b>{p.symbol}, <span className={d.dir}>{d.dir}</span> {d.lots.toFixed(2)}</b><span className={`m5-profit ${d.r >= 0 ? 'up' : 'down'}`}>{d.r >= 0 ? '+' : ''}{d.r.toFixed(2)} R</span></div><div className="m5-l2">{d.entry.toFixed(2)} → {d.exit.toFixed(2)}</div><div className="m5-l3">{dt(d.time)}</div></div>)}</>}
        </div>}
        {p.tab === 'settings' && <div className="m5-settings">
          <header className="m5-bar"><b>Settings</b></header>
          <div className="m5-acc"><span className="avatar big">{(p.email[0] ?? 'B').toUpperCase()}</span><div><b>{p.email || 'Bwenge'}</b><small>Demo account · XAUUSD</small></div></div>
          {rows.map(([ic, t, d, fn]) => <button key={t} className="m5-row" onClick={fn}><Icon name={ic} size={20} /><div><b>{t}</b><span>{d}</span></div><Icon name="chevron" size={16} /></button>)}
          {p.authOn && <form method="post" action="/logout"><button className="m5-row danger" type="submit"><Icon name="stop" size={20} /><div><b>Sign out</b></div></button></form>}
          <p className="m5-note">Analysis only. No orders are ever placed.</p>
        </div>}
      </section>
      {p.sub && <section className="m5-subpage" role="dialog" aria-label={SUB_TITLE[p.sub]}>
        <header className="m5-bar"><button className="m5-back" onClick={() => p.setSub(null)} aria-label="Back"><Icon name="chevron" size={20} /></button><b>{SUB_TITLE[p.sub]}</b></header>
        <div className="m5-subbody">{p.pages[p.sub]}</div>
      </section>}
      <nav className="mt5-nav" aria-label="Sections">{TABS.map(([k, ic, label]) => <button key={k} className={p.tab === k && !p.sub ? 'on' : ''} aria-label={label} aria-pressed={p.tab === k && !p.sub} onClick={() => { p.setSub(null); p.setTab(k); }}><Icon name={ic} size={22} /><span>{label}</span></button>)}</nav>
    </div>
  );
}
