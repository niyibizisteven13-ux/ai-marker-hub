import { useEffect, useState } from 'react';
import { specOf, type SymbolId } from '@bwenge/data';
import { openTicket } from '../lib/trade.js';
import { useAccess } from '../lib/access.js';
import { useMarkets } from '../lib/markets.js';
import '../trade.css';
import { Icon } from '@bwenge/ui';
import { BROKERS, findBrokers } from '../lib/brokers.js';
import type { Reach } from '../lib/addon.js';
import { brokerMoney, reviewText, type BrokerAccount, type BrokerTrade, type useBroker } from '../lib/useBroker.js';
import { px } from '../lib/markets.js';
import { mdHm } from '../lib/tz.js';
import { Curve } from './PaperPanel.js';
import { Skeleton } from './Skeleton.js';
import { Spark } from './Spark.js';

const signed = (n: number, cur: string) => `${n > 0 ? '+' : ''}${brokerMoney(n, cur)}`, tone = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
const Side = ({ long }: { long: boolean }) => <span className={`dir ${long ? 'buy' : 'sell'}`}>{long ? 'BUY' : 'SELL'}</span>;

/** A broker's logo; its first letter when there is none. */
function Logo({ id, name }: { id?: string; name: string }) { const [gone, setGone] = useState(false); return <span className="bklogo" aria-hidden="true">{id && !gone ? <img src={`/brokers/${id}.png`} alt="" width={28} height={28} loading="lazy" onError={() => setGone(true)} /> : name[0]}</span>; }

function Steps({ broker }: { broker: ReturnType<typeof useBroker> }) {
  const [copied, setCopied] = useState(false), [reach, setReach] = useState<Reach>('watch'), [name, setName] = useState(''), [q, setQ] = useState(''), mine = BROKERS.find((b) => b.name === name), site = location.origin, windows = /Windows/.test(navigator.userAgent), again = broker.view?.linked;
  const address = <button className="bkaddr" onClick={() => { void navigator.clipboard?.writeText(site).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => {}); }} aria-label="Copy the address"><code>{site}</code><Icon name={copied ? 'check' : 'copy'} size={14} /></button>;
  const pick = (id: Reach, name: string, text: string) => <button role="radio" aria-checked={reach === id} className={reach === id ? 'on' : ''} onClick={() => setReach(id)}><b>{name}</b><span>{text}</span></button>;
  return (
    <>
      {name ? <div className="bkmine"><Logo id={mine?.id} name={name} /><b>{name === 'Another' ? 'Another broker' : name}</b><button className="linkbtn" onClick={() => setName('')}>Change</button></div> : <>
        <input className="bkfind" type="search" aria-label="Find your broker" placeholder="Find your broker" value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="bklist" role="group" aria-label="Brokers">{findBrokers(q).map((b) => <button key={b.id} onClick={() => setName(b.name)}><Logo id={b.id} name={b.name} />{b.name}</button>)}<button onClick={() => setName('Another')}><Logo name="+" />Another</button></div>
        <p className="tiny">Any broker with MetaTrader 5 works. Logos belong to their owners, who are not partners of Fidxtrade.</p></>}
      {name && <><div className="bkreach" role="radiogroup" aria-label="What Fidxtrade may do">{pick('watch', 'Watch', 'See your trades here')}{pick('trade', 'Trade', 'You confirm every order')}</div>
      {reach === 'trade' && <p className="tiny">{broker.view?.real ? 'Works with demo and real accounts. ' : 'Demo accounts only for now. '}Turns on Algo Trading for every add-on in that MetaTrader.</p>}
      <ol className="bksteps">
        <li><b>Open the setup</b><p>{windows ? 'Windows may ask first, because the file is new to it.' : 'On your Windows computer, where MetaTrader is.'} Your key is inside, so don't share it.</p><button className="bkgo" disabled={broker.busy} onClick={() => void broker.download('setup', reach, mine?.find)}><Icon name="down" size={15} />{again ? 'Download again' : 'Download'}</button></li>
        <li><b>Press Enter</b><p>{mine ? `It finds ${mine.name} on your computer` : 'It lists the brokers on your computer'} and does the rest.</p></li>
        <li><b>Allow this address</b><p>MetaTrader wants you to do this yourself, once. Ctrl+O, Expert Advisors, Allow WebRequest, paste.</p>{address}</li>
      </ol>
      <details className="bkhand"><summary>Mac, or by hand</summary><p>Save the add-on in MQL5, Experts (File, Open Data Folder). Open it and press F7. Allow the address above, then drag Fidxtrade onto a chart.{reach === 'trade' ? ' Turn on Algo Trading.' : ''}</p><button className="modechip" disabled={broker.busy} onClick={() => void broker.download('addon', reach)}>Add-on only</button></details>
      <details className="bkhand"><summary>No MetaTrader 5 yet?</summary><p><a href="https://www.metatrader5.com/en/download" target="_blank" rel="noopener noreferrer">Get it free</a>, open it, then File, Open an Account, and type {mine ? mine.name : "your broker's name"}.</p></details></>}
    </>
  );
}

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
  const row = useMarkets(true)?.find((r) => r.id === symbol), sig = row?.signal, cur = a.currency, floating = a.equity - a.balance, s = a.stats;
  return (
    <>
      <div className="card paperhead" data-testid="bk-account">
        <div className="bkwho"><i className={a.live ? 'on' : ''} /><b>{a.broker || a.server}</b><span>{a.demo ? 'Demo' : 'Real'} · …{a.login}</span></div>
        <div className="pbal"><span>Balance</span><b>{brokerMoney(a.balance, cur)}</b><em className={tone(floating)}>{signed(floating, cur)} open</em></div>
        <dl className="bknums"><div><dt>Equity</dt><dd>{brokerMoney(a.equity, cur)}</dd></div><div><dt>Free margin</dt><dd>{brokerMoney(a.free, cur)}</dd></div><div><dt>Today</dt><dd className={tone(a.today)}>{signed(a.today, cur)}</dd></div></dl>
        {!a.live && <p className="tiny" role="status">MetaTrader is not running. Last seen {mdHm(a.at)}.</p>}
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

/** A person's own MetaTrader 5: how to link it, then the account, its trades and what they really earned. */
export function BrokerPanel({ broker, symbol, onPick, onAsk, onSize, size }: { broker: ReturnType<typeof useBroker>; symbol: SymbolId; onPick: (id: string) => void; onAsk?: (q: string) => void; onSize: (balance: number) => void; size: number }) {
  const { view, problem, busy } = broker, [sure, setSure] = useState(false), [again, setAgain] = useState(false);
  if (!view) return <div className="stack" data-testid="broker"><Skeleton cards={2} label="Loading your broker account" /></div>;
  if (view.off) return <div className="stack" data-testid="broker"><p className="tiny">Not available on this server.</p></div>;
  const got = view.accounts.length > 0;
  return (
    <div className="stack" data-testid="broker">
      {!got && <div className="bkintro"><h3>Connect your broker</h3><p>Pick yours. Free, and it never asks for your password.</p></div>}
      {!got && <Partner />}
      {problem && <p className="tiny bkwarn" role="alert">{problem}</p>}
      {got && view.accounts.map((a) => <Account key={a.id} a={a} symbol={symbol} onPick={onPick} onAsk={onAsk} onSize={onSize} size={size} />)}
      {(!got || again) && <Steps broker={broker} />}
      {!got && (view.linked ? <p className="bkwait" role="status"><Spark size={16} />Waiting for MetaTrader</p> : <p className="tiny">Needs MetaTrader 5 on a computer. The phone app can't run add-ons.</p>)}
      {view.linked && <div className="resetrow">{sure ? <><span className="tiny">Forget this account?</span><button className="ghost" disabled={busy} onClick={() => { setSure(false); setAgain(false); void broker.disconnect(); }}>Disconnect</button><button className="ghost" onClick={() => setSure(false)}>Keep</button></> : <>{got && <button className="ghost" aria-expanded={again} onClick={() => setAgain(!again)}>Set up again</button>}<button className="ghost" onClick={() => setSure(true)}>Disconnect</button></>}</div>}
    </div>
  );
}
