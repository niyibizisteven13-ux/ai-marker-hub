import { useEffect, useRef, useState } from 'react';
import { specOf, type SymbolId } from '@bwenge/data';
import { openTicket } from '../lib/trade.js';
import { useAccess } from '../lib/access.js';
import { useMarkets } from '../lib/markets.js';
import '../trade.css';
import { Icon } from '@bwenge/ui';
import { brokerOf, BROKERS, keepPick, savedPick, type Pick } from '../lib/brokers.js';
import { BrokerConnect, BrokerList, BrokerLogo } from './BrokerConnect.js';
import { brokerMoney, programOf, reviewText, type BrokerAccount, type BrokerTrade, type useBroker } from '../lib/useBroker.js';
import { px } from '../lib/markets.js';
import { mdHm } from '../lib/tz.js';
import { Curve } from './PaperPanel.js';
import { Skeleton } from './Skeleton.js';

const signed = (n: number, cur: string) => `${n > 0 ? '+' : ''}${brokerMoney(n, cur)}`, tone = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
const Side = ({ long }: { long: boolean }) => <span className={`dir ${long ? 'buy' : 'sell'}`}>{long ? 'BUY' : 'SELL'}</span>;

/** A broker for someone who has none yet. Always marked, and gone on a paid plan. */
function Partner() {
  const a = useAccess(), [ad, setAd] = useState<{ id: string; by: string; line: string; host: string } | null>(null);
  useEffect(() => { if (!a?.ads) return; let on = true; fetch('/api/ads?place=broker').then((r) => (r.ok ? r.json() : null)).then((j) => { if (on) setAd(j?.ad ?? null); }).catch(() => {}); return () => { on = false; }; }, [a?.ads]);
  return a?.ads && ad ? <a className="bkpart" data-testid="partner" href={`/go/ad/${ad.id}`} target="_blank" rel="sponsored noopener noreferrer"><small>Ad. No broker yet?</small><b>{ad.by}</b><span>{ad.line}</span><small>Fidxtrade is paid for this. Most people lose money trading with leverage.</small></a> : null;
}

function Trade({ p, cur, onPick, account }: { p: BrokerTrade; cur: string; onPick: (id: string) => void; /** Set when this trade can be changed from here. */ account?: string }) {
  const fmt = (n: number) => (p.symbol ? px(p.symbol, n) : String(n)), body = <><Side long={p.side === 'long'} />
    <span className="pmid"><b>{p.name}</b><small>{p.lots} at {fmt(p.entry)}</small><small>{p.sl ? `S/L ${fmt(p.sl)}` : <em className="bkwarn">No stop</em>}{p.tp ? ` · T/P ${fmt(p.tp)}` : ''}</small></span>
    <span className="pres"><b className={tone(p.profit)}>{signed(p.profit, cur)}</b><small>{fmt(p.price)}</small></span></>;
  const row = p.symbol ? <button className="prow bkrow" onClick={() => onPick(p.symbol!)} title="Open its chart">{body}</button> : <div className="prow bkrow">{body}</div>, act = (what: 'close' | 'change') => openTicket({ symbol: p.symbol ?? 'XAUUSD', trade: { account: account!, now: p, do: what } });
  return account ? <div className="bktrade">{row}<div className="bkacts"><button onClick={() => act('close')} aria-label={`Close ${p.name}`}>Close</button>{p.symbol && <button onClick={() => act('change')} aria-label={`Change ${p.name}`}>Change</button>}</div></div> : row;
}

function Account({ a, symbol, onPick, onAsk, onSize, size }: { a: BrokerAccount; symbol: SymbolId; onPick: (id: string) => void; onAsk?: (q: string) => void; onSize: (balance: number) => void; size: number }) {
  const row = useMarkets(true)?.find((r) => r.id === symbol), sig = row?.signal, cur = a.currency, known = brokerOf(`${a.broker} ${a.server}`), floating = a.equity - a.balance, s = a.stats;
  return (
    <>
      <div className="card paperhead" data-testid="bk-account">
        <div className="bkwho">{known && <BrokerLogo id={known.id} name={known.name} />}<i className={a.live ? 'on' : ''} /><b>{a.via && known ? known.name : a.broker || a.server}</b><span>{a.demo ? 'Demo' : 'Real'} · …{a.login}</span></div>
        <div className="pbal"><span>Balance</span><b>{brokerMoney(a.balance, cur)}</b><em className={tone(floating)}>{signed(floating, cur)} open</em></div>
        <dl className="bknums"><div><dt>Equity</dt><dd>{brokerMoney(a.equity, cur)}</dd></div><div><dt>Free margin</dt><dd>{brokerMoney(a.free, cur)}</dd></div><div><dt>Today</dt><dd className={tone(a.today)}>{signed(a.today, cur)}</dd></div></dl>
        {!a.live && <p className="tiny" role="status">{a.via ? 'Not connected to cTrader right now.' : `${programOf(a)} is not running.`} Last seen {mdHm(a.at)}.</p>}
        {a.live && (a.trade ? <button className="bknew" onClick={() => openTicket({ symbol, ...(sig ? { plan: { long: sig.direction === 'long', stop: sig.stop, target: sig.targets[0]!, ref: row!.price } } : {}) })}>Trade {specOf(symbol).name}</button> : a.why && <p className="tiny">{a.why}</p>)}
        {(onAsk && s.trades > 0) || (cur === 'USD' && a.balance > 0) ? <div className="ptoggles">{onAsk && s.trades > 0 && <button className="modechip" onClick={() => onAsk(reviewText(a))}>Review with AI</button>}{cur === 'USD' && a.balance > 0 && (Math.abs(size - a.balance) < 1 ? <span className="tiny">Sizes use this balance</span> : <button className="modechip" onClick={() => onSize(Math.round(a.balance))}>Size signals from this</button>)}</div> : null}
      </div>
      <div className="card"><h4><Icon name="bolt" size={14} />Open ({a.open.length})</h4>{a.open.length ? a.open.map((p) => <Trade key={p.id} p={p} cur={cur} onPick={onPick} account={a.live && a.trade ? a.id : undefined} />) : <p className="tiny">Nothing open.</p>}</div>
      <div className="card"><h4><Icon name="scale" size={14} />Your results</h4>
        {s.trades === 0 ? <p className="tiny">No finished trades in the last year.</p> : <>
          <dl className="bknums"><div><dt>Net</dt><dd className={tone(s.net)}>{signed(s.net, cur)}</dd></div><div><dt>Won</dt><dd>{s.wins} of {s.trades}</dd></div><div><dt>Worst drop</dt><dd>{brokerMoney(s.worstDrop, cur)}</dd></div><div><dt>Average win</dt><dd>{brokerMoney(s.avgWin, cur)}</dd></div><div><dt>Average loss</dt><dd>{brokerMoney(s.avgLoss, cur)}</dd></div><div><dt>Profit factor</dt><dd>{s.profitFactor ?? '–'}</dd></div></dl>
          <Curve pts={s.curve} />{!s.reliable && <p className="tiny">Under 30 trades: too few to judge.</p>}
          {s.bySymbol.length > 1 && <ul className="bkby">{s.bySymbol.map((b) => <li key={b.name}><span>{b.name}</span><small>{b.trades}</small><b className={tone(b.net)}>{signed(b.net, cur)}</b></li>)}</ul>}
        </>}
      </div>
      {a.recent.length > 0 && <div className="card"><h4><Icon name="clock" size={14} />Closed</h4>{a.recent.slice(0, 10).map((d) => <div key={d.id} className="prow bkrow"><Side long={d.side === 'long'} /><span className="pmid"><b>{d.name}</b><small>{d.lots} · {mdHm(d.time)}</small></span><span className="pres"><b className={tone(d.net)}>{signed(d.net, cur)}</b></span></div>)}</div>}
    </>
  );
}

/** How a sign-in at cTrader ended, when it did not work. */
const ENDED: Record<string, string> = { no: 'You did not finish at cTrader. Nothing was connected.', late: 'That took too long. Try again.', fail: 'cTrader did not finish it. Try again.', none: 'No account was ticked at cTrader. Try again and tick one.' };

/** A person's own broker account: how to link it, then the account, its trades and what they really earned. */
export function BrokerPanel({ broker, symbol, onPick, onAsk, onSize, size }: { broker: ReturnType<typeof useBroker>; symbol: SymbolId; onPick: (id: string) => void; onAsk?: (q: string) => void; onSize: (balance: number) => void; size: number }) {
  const { view, problem, busy } = broker, [sure, setSure] = useState(false), [again, setAgain] = useState(false), [pick, put] = useState<Pick | null>(savedPick), [left, setLeft] = useState(false);
  const setPick = (p: Pick | null) => { put(p); keepPick(p); setLeft(!p); }, got = !!view?.accounts.length, first = useRef(true);
  // A setup that was begun and then cancelled on another device is not waited for.
  useEffect(() => { if (!view || !first.current) return; first.current = false; if (pick?.went === 'ctrader') { if (!view.ctrader?.linked) { const { went: _went, ...p } = pick; setPick(p); } } else if (pick?.went && !view.linked) setPick(null); }, [view]); // eslint-disable-line react-hooks/exhaustive-deps
  // The link a phone sends to the computer names the broker.
  useEffect(() => { const open = () => { let id: string | null = null, how: string | null = null; try { id = sessionStorage.getItem('bwenge.with'); how = sessionStorage.getItem('bwenge.ct'); sessionStorage.removeItem('bwenge.with'); sessionStorage.removeItem('bwenge.ct'); } catch { /* private window */ } const b = BROKERS.find((x) => x.id === id); if (b) put({ name: b.name, reach: 'watch', before: broker.view?.since ?? null }); if (how && Object.hasOwn(ENDED, how)) broker.setProblem(ENDED[how]!); }; open(); window.addEventListener('bwenge:with', open); return () => window.removeEventListener('bwenge:with', open); }, []);
  if (!view) return <div className="stack" data-testid="broker"><Skeleton cards={2} label="Loading your broker account" /></div>;
  if (view.off) return <div className="stack" data-testid="broker"><p className="tiny">Not available on this server.</p></div>;
  // A link without an account yet, made on another device or before the page was closed: carry on waiting.
  const now: Pick | null = pick ?? (view.ctrader?.linked && !view.ctrader.again && !got && !left ? { name: 'cTrader', reach: 'watch', went: 'ctrader', before: null } : view.linked && !got && !left && !view.ctrader?.again ? { name: 'Another', reach: 'watch', went: 'setup', before: null } : null), done = () => { setPick(null); setAgain(false); };
  return (
    <div className="stack" data-testid="broker">
      {problem && <p className="tiny bkwarn" role="alert">{problem}</p>}
      {view.ctrader?.again && !now && <div className="card bkagain" role="status"><p>cTrader ended this connection.</p><button className="bknew" onClick={() => setPick({ name: 'cTrader', reach: view.accounts.some((a) => a.via && a.trade) ? 'trade' : 'watch', before: view.since })}>Sign in again</button></div>}
      {now ? <BrokerConnect broker={broker} pick={now} setPick={setPick} onBack={() => setPick(null)} onDone={done} /> : got && !again ? view.accounts.map((a) => <Account key={a.id} a={a} symbol={symbol} onPick={onPick} onAsk={onAsk} onSize={onSize} size={size} />) : <>
        <div className="bkintro"><h3>Connect your broker</h3><p>Free, and we never see your password.</p></div>
        <BrokerList one={!!view.ctrader} onPick={(name) => setPick({ name, reach: 'watch', before: view.since })} />{!got && <Partner />}
        {again && <button className="bktext" onClick={() => setAgain(false)}>Back to my account</button>}</>}
      {view.linked && !(now && got) && !again && <div className="resetrow">{sure ? <><span className="tiny">{got ? 'Forget this account?' : 'Stop connecting?'}</span><button className="ghost" disabled={busy} onClick={() => { setSure(false); setPick(null); void broker.disconnect(); }}>{got ? 'Disconnect' : 'Stop'}</button><button className="ghost" onClick={() => setSure(false)}>Keep</button></> : <>{got && <button className="ghost" onClick={() => setAgain(true)}>Set up again</button>}<button className="ghost" onClick={() => setSure(true)}>{got ? 'Disconnect' : 'Cancel'}</button></>}</div>}
    </div>
  );
}
