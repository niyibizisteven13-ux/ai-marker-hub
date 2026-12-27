import { useState } from 'react';
import { Icon } from '@bwenge/ui';
import { brokerMoney, reviewText, type BrokerAccount, type BrokerTrade, type useBroker } from '../lib/useBroker.js';
import { px } from '../lib/markets.js';
import { mdHm } from '../lib/tz.js';
import { Curve } from './PaperPanel.js';
import { Skeleton } from './Skeleton.js';
import { Spark } from './Spark.js';

const signed = (n: number, cur: string) => `${n > 0 ? '+' : ''}${brokerMoney(n, cur)}`, tone = (n: number) => (n > 0 ? 'up' : n < 0 ? 'down' : '');
const Side = ({ long }: { long: boolean }) => <span className={`dir ${long ? 'buy' : 'sell'}`}>{long ? 'BUY' : 'SELL'}</span>;

function Steps({ broker }: { broker: ReturnType<typeof useBroker> }) {
  const [copied, setCopied] = useState(false), site = location.origin;
  return (
    <ol className="bksteps">
      <li><b>Get the add-on</b><p>Your key is already inside. Don't share the file.</p><button className="bkgo" disabled={broker.busy} onClick={() => void broker.download()}><Icon name="down" size={15} />{broker.view?.linked ? 'Download again' : 'Download'}</button></li>
      <li><b>Put it in MetaTrader 5</b><p>File, Open Data Folder, MQL5, Experts. Drop the file there, double-click it, press F7.</p></li>
      <li><b>Allow this address</b><p>Tools, Options, Expert Advisors, Allow WebRequest. Add:</p><button className="bkaddr" onClick={() => { void navigator.clipboard?.writeText(site).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => {}); }} aria-label="Copy the address"><code>{site}</code><Icon name={copied ? 'check' : 'copy'} size={14} /></button></li>
      <li><b>Start it</b><p>Refresh Expert Advisors in the Navigator, then drag Fidxtrade onto any chart.</p></li>
    </ol>
  );
}

function Trade({ p, cur, onPick }: { p: BrokerTrade; cur: string; onPick: (id: string) => void }) {
  const fmt = (n: number) => (p.symbol ? px(p.symbol, n) : String(n)), body = <><Side long={p.side === 'long'} />
    <span className="pmid"><b>{p.name}</b><small>{p.lots} at {fmt(p.entry)}</small><small>{p.sl ? `S/L ${fmt(p.sl)}` : <em className="bkwarn">No stop</em>}{p.tp ? ` · T/P ${fmt(p.tp)}` : ''}</small></span>
    <span className="pres"><b className={tone(p.profit)}>{signed(p.profit, cur)}</b><small>{fmt(p.price)}</small></span></>;
  return p.symbol ? <button className="prow bkrow" onClick={() => onPick(p.symbol!)} title="Open its chart">{body}</button> : <div className="prow bkrow">{body}</div>;
}

function Account({ a, onPick, onAsk, onSize, size }: { a: BrokerAccount; onPick: (id: string) => void; onAsk?: (q: string) => void; onSize: (balance: number) => void; size: number }) {
  const cur = a.currency, floating = a.equity - a.balance, s = a.stats;
  return (
    <>
      <div className="card paperhead" data-testid="bk-account">
        <div className="bkwho"><i className={a.live ? 'on' : ''} /><b>{a.broker || a.server}</b><span>{a.demo ? 'Demo' : 'Real'} · …{a.login}</span></div>
        <div className="pbal"><span>Balance</span><b>{brokerMoney(a.balance, cur)}</b><em className={tone(floating)}>{signed(floating, cur)} open</em></div>
        <dl className="bknums"><div><dt>Equity</dt><dd>{brokerMoney(a.equity, cur)}</dd></div><div><dt>Free margin</dt><dd>{brokerMoney(a.free, cur)}</dd></div><div><dt>Today</dt><dd className={tone(a.today)}>{signed(a.today, cur)}</dd></div></dl>
        {!a.live && <p className="tiny" role="status">MetaTrader is not running. Last seen {mdHm(a.at)}.</p>}
        {(onAsk && s.trades > 0) || (cur === 'USD' && a.balance > 0) ? <div className="ptoggles">{onAsk && s.trades > 0 && <button className="modechip" onClick={() => onAsk(reviewText(a))}>Review with AI</button>}{cur === 'USD' && a.balance > 0 && (Math.abs(size - a.balance) < 1 ? <span className="tiny">Sizes use this balance</span> : <button className="modechip" onClick={() => onSize(Math.round(a.balance))}>Size signals from this</button>)}</div> : null}
      </div>
      <div className="card"><h4><Icon name="bolt" size={14} />Open ({a.open.length})</h4>{a.open.length ? a.open.map((p) => <Trade key={p.id} p={p} cur={cur} onPick={onPick} />) : <p className="tiny">Nothing open.</p>}</div>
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
export function BrokerPanel({ broker, onPick, onAsk, onSize, size }: { broker: ReturnType<typeof useBroker>; onPick: (id: string) => void; onAsk?: (q: string) => void; onSize: (balance: number) => void; size: number }) {
  const { view, problem, busy } = broker, [sure, setSure] = useState(false), [again, setAgain] = useState(false);
  if (!view) return <div className="stack" data-testid="broker"><Skeleton cards={2} label="Loading your broker account" /></div>;
  if (view.off) return <div className="stack" data-testid="broker"><p className="tiny">Not available on this server.</p></div>;
  const got = view.accounts.length > 0;
  return (
    <div className="stack" data-testid="broker">
      {!got && <div className="bkintro"><h3>Connect your broker</h3><p>Free, with any MetaTrader 5 broker. Your trades show here, live signals show there. It can't trade, and never asks for your password.</p></div>}
      {problem && <p className="tiny bkwarn" role="alert">{problem}</p>}
      {got && view.accounts.map((a) => <Account key={a.id} a={a} onPick={onPick} onAsk={onAsk} onSize={onSize} size={size} />)}
      {(!got || again) && <Steps broker={broker} />}
      {!got && (view.linked ? <p className="bkwait" role="status"><Spark size={16} />Waiting for MetaTrader</p> : <p className="tiny">Needs MetaTrader 5 on a computer; the phone app can't run add-ons. Signals can still reach your phone: turn on Phone alerts when you start it.</p>)}
      {view.linked && <div className="resetrow">{sure ? <><span className="tiny">Forget this account?</span><button className="ghost" disabled={busy} onClick={() => { setSure(false); setAgain(false); void broker.disconnect(); }}>Disconnect</button><button className="ghost" onClick={() => setSure(false)}>Keep</button></> : <>{got && <button className="ghost" aria-expanded={again} onClick={() => setAgain(!again)}>Set up again</button>}<button className="ghost" onClick={() => setSure(true)}>Disconnect</button></>}</div>}
    </div>
  );
}
