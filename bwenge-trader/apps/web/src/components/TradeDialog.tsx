import { useEffect, useRef, useState } from 'react';
import { specOf, type SymbolId } from '@bwenge/data';
import { post } from '../lib/access.js';
import { levelProblem, openTicket, shiftPlan, sizeFor, useTicket, type Order, type Quote, type Ticket } from '../lib/trade.js';
import { brokerMoney, programOf, type BrokerAccount, type useBroker } from '../lib/useBroker.js';
import { Dialog } from './pro/Dialog.js';
import { Spark } from './Spark.js';
import '../trade.css';

type Broker = ReturnType<typeof useBroker>;
const toNum = (s: string) => { const n = Number(s.replace(',', '.')); return s.trim() && Number.isFinite(n) && n > 0 ? n : null; }, RISKS = [0.5, 1, 2];

/** The one place an order starts. The person sets it, reads it back in words, and confirms. */
export function TradeDialog({ broker }: { broker: Broker }) {
  const t = useTicket(); if (!t) return null; const close = () => { openTicket(null); void broker.reload(); };
  const can = (broker.view?.accounts ?? []).filter((a) => a.live && a.trade && (!t.trade || a.id === t.trade.account));
  return can.length ? <Sheet key={`${t.symbol}${t.trade?.now.id ?? ''}`} t={t} broker={broker} accounts={can} onClose={close} /> : <Dialog title="Trade" onClose={close}><div className="tk"><h3>{broker.view?.accounts[0]?.via ? 'Not ready' : 'MetaTrader is not ready'}</h3><p>{broker.view?.accounts.find((a) => a.live)?.why || (broker.view?.accounts[0]?.via ? 'Not connected to cTrader right now. Try again in a minute.' : 'Start MetaTrader 5 with the Fidxtrade add-on, then try again.')}</p><button className="ax-go" data-first onClick={close}>Close</button></div></Dialog>;
}

function Sheet({ t, broker, accounts, onClose }: { t: Ticket; broker: Broker; accounts: BrokerAccount[]; onClose: () => void }) {
  const [id, setId] = useState(accounts[0]!.id), a = accounts.find((x) => x.id === id) ?? accounts[0]!, [q, setQ] = useState<Quote | null>(null), [orders, setOrders] = useState<Order[]>([]), [mine, setMine] = useState<string | null>(null);
  const [long, setLong] = useState(t.plan?.long ?? true), [stop, setStop] = useState(''), [target, setTarget] = useState(''), [risk, setRisk] = useState(Math.min(1, a.limits?.risk || 1)), [sure, setSure] = useState<{ lots: number; loss: number; price: number; gain: number | null } | null>(null), [read, setRead] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null);
  const cur = a.currency, trade = t.trade, name = specOf(t.symbol as SymbolId).name, filled = useRef(false), order = orders.find((o) => o.id === mine);
  // The person's own broker's price, once a second while the ticket is open.
  useEffect(() => {
    let live = true; const ask = async () => { const r = await post<{ quote: Quote | null; orders: Order[] }>('/api/broker/watch', { account: a.id, symbol: t.symbol }); if (!live || !r.ok) return; setQ(r.data.quote); setOrders(r.data.orders); };
    void ask(); const h = setInterval(() => void ask(), 1000); return () => { live = false; clearInterval(h); };
  }, [a.id, t.symbol]);
  useEffect(() => {
    if (!q || filled.current) return; filled.current = true; if (trade) { setStop(trade.now.sl ? trade.now.sl.toFixed(q.digits) : ''); setTarget(trade.now.tp ? trade.now.tp.toFixed(q.digits) : ''); return; }
    const p = t.plan && shiftPlan(t.plan, q); if (p) { setStop(p.stop.toFixed(q.digits)); setTarget(p.target.toFixed(q.digits)); }
  }, [q, t, trade]);
  const sl = toNum(stop), tp = toNum(target), price = q ? (long ? q.ask : q.bid) : null, f = (n: number) => n.toFixed(q?.digits ?? 2), wrong = !q ? null : target.trim() && !tp ? 'That target is not a price.' : levelProblem(q, trade ? trade.now.side === 'long' : long, sl, tp);
  const size = q && price && sl && !wrong ? sizeFor(q, a.equity, risk, price, sl) : null, gain = q && price && tp && size ? (Math.abs(tp - price) / q.tick) * q.worth * size.lots : null, over = risk > (a.limits?.risk ?? 100);
  const send = async (body: object) => {
    setBusy(true); setError(null); if (!a.demo && !broker.view?.agreed && !trade) { const y = await post('/api/broker/agree', { agree: true }); if (!y.ok) { setBusy(false); return setError(y.error); } }
    const r = await post<{ order: Order }>('/api/broker/order', { account: a.id, confirm: true, ...body }); setBusy(false); if (r.ok) { setMine(r.data.order.id); setOrders((o) => [r.data.order, ...o]); } else { setError(r.error); setSure(null); }
  };
  const chip = <span className={`tk-kind${a.demo ? '' : ' real'}`}>{a.demo ? 'Demo' : 'Real money'}</span>, blocked = !a.demo && !broker.view?.real;
  const shell = (title: string, body: React.ReactNode) => <Dialog title={title} side={chip} onClose={onClose}><div className="tk" data-testid="ticket">{body}{error && <p className="aerr" role="alert">{error}</p>}</div></Dialog>;
  const from = <p className="tk-from">{a.broker || a.server}, ends in {a.login}</p>;

  if (mine) {
    const s = order?.state ?? 'waiting', wait = s === 'waiting' || s === 'sent';
    return shell(name, <div className="tk-end" role="status">{wait ? <><Spark size={26} /><h3>With {programOf(a)}</h3></> : <h3 className={s === 'unknown' ? 'warn' : ''}>{s === 'done' ? 'Done' : s === 'unknown' ? 'Not known' : 'Not sent'}</h3>}{!wait && <p>{order?.note}</p>}
      {!wait && <div className="tk-row">{(s === 'late' || s === 'refused') && <button className="ax-alt" onClick={() => { setMine(null); setSure(null); }}>Back</button>}<button className="ax-go" onClick={onClose}>Close</button></div>}</div>);
  }
  if (blocked && !trade) return shell(name, <><h3>Demo only for now</h3><p>Real accounts are not open on this site yet. {a.via ? 'Connect a demo account to trade here.' : 'Sign in to a demo account in MetaTrader to trade here.'}</p>{from}</>);
  if (trade?.do === 'close') return shell(`Close ${trade.now.name}`, <><p className="tk-say">Close your {trade.now.side === 'long' ? 'buy' : 'sell'} of <b>{trade.now.lots}</b> at the market price. Now: <b className={trade.now.profit < 0 ? 'down' : 'up'}>{brokerMoney(trade.now.profit, cur)}</b></p>{from}<button className="ax-go tk-main" data-first disabled={busy} onClick={() => void send({ do: 'close', ticket: trade.now.id })}>{busy ? 'Sending' : a.demo ? 'Close trade' : 'Close real trade'}</button></>);
  const levels = <div className="tk-two"><label className="ax-field"><span>Stop</span><input inputMode="decimal" value={stop} onChange={(e) => setStop(e.target.value)} /></label><label className="ax-field"><span>Target, if any</span><input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></label></div>;
  if (trade) return shell(`Change ${trade.now.name}`, <><p className="tk-say">{trade.now.side === 'long' ? 'Buy' : 'Sell'} of <b>{trade.now.lots}</b> from {f(trade.now.entry)}. Price now {q ? f(trade.now.side === 'long' ? q.bid : q.ask) : '–'}.</p>{levels}{wrong && <p className="tk-hint">{wrong}</p>}{from}<button className="ax-go tk-main" disabled={busy || !q || !!wrong} onClick={() => void send({ do: 'change', ticket: trade.now.id, sl, tp })}>{busy ? 'Sending' : 'Move them'}</button></>);
  if (sure && q) return shell(name, <><p className="tk-say big">{long ? 'Buy' : 'Sell'} <b>{sure.lots}</b> {q.name} at about <b>{f(sure.price)}</b>.</p>
    <dl className="tk-facts"><div><dt>If the stop is hit</dt><dd className="down">{brokerMoney(-sure.loss, cur)}</dd></div>{sure.gain !== null && <div><dt>If the target is hit</dt><dd className="up">+{brokerMoney(sure.gain, cur)}</dd></div>}</dl>
    <p className="tk-hint">Before fees. In a fast market a stop can fill at a worse price.</p>{from}
    {!a.demo && !broker.view?.agreed && <label className="tk-read"><input type="checkbox" checked={read} onChange={(e) => setRead(e.target.checked)} /><span>This is my own decision. I can lose this money, and Fidxtrade cannot give it back.</span></label>}
    <div className="tk-row"><button className="ax-alt" disabled={busy} onClick={() => setSure(null)}>Back</button><button className={`ax-go tk-main ${long ? 'buy' : 'sell'}`} disabled={busy || (!a.demo && !broker.view?.agreed && !read)} onClick={() => void send({ do: 'open', name: q.name, long, lots: sure.lots, sl, tp, price: sure.price })}>{busy ? 'Sending' : `${long ? 'Buy' : 'Sell'} with ${a.demo ? 'demo' : 'real'} money`}</button></div></>);
  return shell(name, <>
    <div className="tk-sides" role="radiogroup" aria-label="Side">{([[false, 'Sell', q?.bid], [true, 'Buy', q?.ask]] as const).map(([l, w, p]) => <button key={w} role="radio" aria-checked={long === l} className={`${l ? 'buy' : 'sell'}${long === l ? ' on' : ''}`} onClick={() => setLong(l)}><span>{w}</span><b>{p ? f(p) : '–'}</b></button>)}</div>
    {levels}
    <div className="tk-risk"><span>Risk</span><div role="radiogroup" aria-label="Risk">{RISKS.map((r) => <button key={r} role="radio" aria-checked={risk === r} className={risk === r ? 'on' : ''} onClick={() => setRisk(r)}>{r}%</button>)}</div></div>
    <dl className="tk-facts"><div><dt>Size</dt><dd>{size?.lots ? `${size.lots} lots` : '–'}</dd></div><div><dt>You can lose</dt><dd>{size?.lots ? brokerMoney(size.loss, cur) : '–'}</dd></div></dl>
    {(!q || wrong || over || size?.small) && <p className="tk-hint" role="status">{!q ? 'Getting your broker’s price…' : over ? `Your limit in the add-on is ${a.limits?.risk}%.` : wrong ?? `The least size loses ${brokerMoney(size!.loss, cur)} at this stop. Pick a closer stop or more risk.`}</p>}
    {accounts.length > 1 ? <label className="ax-field"><span>Account</span><select value={id} onChange={(e) => { setId(e.target.value); filled.current = false; }}>{accounts.map((x) => <option key={x.id} value={x.id}>{x.broker || x.server} …{x.login} {x.demo ? 'demo' : 'real money'}</option>)}</select></label> : from}
    <button className="ax-go tk-main" disabled={!size?.lots || !!wrong || over} onClick={() => price && size && setSure({ lots: size.lots, loss: size.loss, price, gain })}>Review</button></>);
}
