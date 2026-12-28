import { useState, type FormEvent } from 'react';
import { usd } from '../../lib/access.js';
import { ask, BY, date, digits, Head, money, monthName, Toggle, type Bill, type Desk, type Month, type Send } from './kit.js';

export const net = (m: Month) => m.usd + m.ads - m.out;
const said = (m: Month) => [m.usd > 0 && `${usd(m.usd)} from plans`, m.ads !== 0 && `${money(m.ads)} from ads`, m.out > 0 && `${usd(m.out)} costs`].filter(Boolean).join(', ') || 'Nothing in, nothing out';

/** What is left each month: plans and ads above the line, costs below it. */
export function Earned({ d }: { d: Desk }) {
  const m = d.months, [on, setOn] = useState<number | null>(null), x = m[on ?? m.length - 1], top = Math.max(...m.map((i) => Math.max(0, i.usd) + Math.max(0, i.ads)), 0), low = Math.max(...m.map((i) => i.out), 0), k = 168 / Math.max(1, top + low), some = top + low > 0;
  if (!x) return <Head title={money(d.all)}><p>In all</p></Head>;
  return <><Head title={money(net(x))}><p>{monthName(x.month, true)}. {said(x)}.</p></Head>
    {some && <figure className="ad-chart" onPointerLeave={() => setOn(null)}>
      <div className="ad-bars">{m.map((i, n) => <button key={i.month} className={on === null || on === n ? '' : 'dim'} aria-label={`${monthName(i.month, true)}: ${money(net(i))} left. ${said(i)}`} onPointerEnter={() => setOn(n)} onFocus={() => setOn(n)} onBlur={() => setOn(null)}>
        <span className="in" style={{ height: top * k }}>{i.ads > 0 && <i className="ads" style={{ height: Math.max(2, i.ads * k - 2) }} />}{i.usd > 0 && <i style={{ height: Math.max(2, i.usd * k) }} />}</span><span className="out" style={{ height: low * k }}>{i.out > 0 && <i style={{ height: Math.max(2, i.out * k) }} />}</span><small>{monthName(i.month)}</small></button>)}</div>
      <figcaption><span><i />Plans</span><span><i className="ads" />Ads</span><span><i className="cost" />Costs</span></figcaption></figure>}</>;
}

/** Payments by hand that wait for a look in the bank. */
export const Waiting = ({ d, send }: { d: Desk; send: Send }) => d.waiting.length ? <section><h2>Did this arrive?</h2><ul className="ad-list">{d.waiting.map((b) => <li key={b.id}><div><b>{usd(b.usd)} from {b.email}</b><small>{b.name}. Reason {b.ref}. {b.note}</small></div><button className="ax-go" onClick={() => void send('confirm', { id: b.id })}>Yes</button><button className="ax-alt" onClick={() => void send('void', { id: b.id })}>No</button></li>)}</ul></section> : null;

export function Money({ d, send }: { d: Desk; send: Send }) {
  const [all, setAll] = useState(false), paid = all ? d.paid : d.paid.slice(0, 8), by = d.ways.filter((w) => d.by[w.id]);
  const back = async (b: Bill) => { if (await ask(`Give back ${usd(b.usd)}?`, `This ends what ${b.email} bought and takes the money off your books. It does not move money: send it back yourself ${b.by === 'card' || b.by === 'momo' ? 'in Flutterwave' : b.by === 'binance' ? 'in Binance' : 'from your account'}.`, 'Mark as given back', true)) void send('refund', { id: b.id }); };
  return <>
    <Earned d={d} />
    <Waiting d={d} send={send} />
    {by.length > 0 && <section><h2>This month, by way</h2><dl className="ad-facts">{by.map((w) => <div key={w.id}><dt>{BY[w.id]}</dt><dd>{money(d.by[w.id]!)}</dd></div>)}</dl></section>}
    <section><h2>Ways to pay</h2><ul className="ad-list ad-set">{d.ways.map((w) => <li key={w.id}><div><b>{BY[w.id]}</b><small>{!w.ready ? (w.id === 'hand' ? 'Add your details in Prices' : 'Needs its key on the server') : w.open ? 'Open' : 'Shut'}</small></div><Toggle on={w.ready && w.open} off={!w.ready} label={BY[w.id]} onChange={(on) => void send('way', { way: w.id, on })} /></li>)}</ul></section>
    <section><div className="ad-h"><h2>Payments</h2><a className="ax-alt" href="/api/admin/money.csv" download>Download</a></div>{d.paid.length ? <><ul className="ad-list">{paid.map((b) => <li key={b.id} className={b.state === 'back' ? 'off' : ''}><div><b>{b.email}</b><small>{b.name}, {BY[b.by]}{b.note ? `. ${b.note}` : ''}</small></div><time>{b.state === 'back' ? 'Given back' : date(b.at)}</time><strong>{usd(b.usd)}</strong>{b.state === 'paid' && <button className="ad-quiet" aria-label={`Give back ${usd(b.usd)} to ${b.email}`} onClick={() => void back(b)}>Give back</button>}</li>)}</ul>{d.paid.length > 8 && !all && <button className="ax-alt ad-all" onClick={() => setAll(true)}>Show all</button>}</> : <p className="ad-note">No payments yet.</p>}</section>
    {d.control && <Costs d={d} send={send} />}
  </>;
}

function Costs({ d, send }: { d: Desk; send: Send }) {
  const none = { name: '', usd: '', monthly: true }, [x, setX] = useState(none), list = d.control!.costs, add = (e: FormEvent) => { e.preventDefault(); void send('cost', { ...x, usd: Number(x.usd) }).then((r) => r && setX(none)); };
  return <section><h2>Costs</h2>
    <form className="ad-line" onSubmit={add}><input required value={x.name} maxLength={40} placeholder="Server, AI, domain" aria-label="What for" onChange={(e) => setX({ ...x, name: e.target.value })} /><input required className="num" inputMode="decimal" value={x.usd} placeholder="$" aria-label="Dollars" onChange={(e) => setX({ ...x, usd: digits(e.target.value) })} /><select aria-label="How often" value={x.monthly ? 'm' : '1'} onChange={(e) => setX({ ...x, monthly: e.target.value === 'm' })}><option value="m">Every month</option><option value="1">Once</option></select><button className="ax-alt">Add</button></form>
    {list.length > 0 && <ul className="ad-list">{list.map((c) => <li key={c.id} className={c.ended ? 'off' : ''}><div><b>{c.name}</b><small>{c.ended ? `Ended ${date(c.ended)}` : c.monthly ? `Every month since ${date(c.at)}` : date(c.at)}</small></div><strong>{usd(c.usd)}</strong>{!c.ended && <button className="ad-quiet" aria-label={`${c.monthly ? 'End' : 'Remove'} ${c.name}`} onClick={() => void send('uncost', { id: c.id })}>{c.monthly ? 'End' : 'Remove'}</button>}</li>)}</ul>}
  </section>;
}

export function Prices({ d, send, ads }: { d: Desk; send: Send; ads: (path: string, body: object) => Promise<unknown> }) {
  const [plans, setPlans] = useState(() => Object.fromEntries(d.plans.map((p) => [p.id, { usd: String(p.usd), ai: String(p.ai) }]))), [rwf, setRwf] = useState(d.rwf ? String(d.rwf) : ''), [hand, setHand] = useState(d.hand), [rates, setRates] = useState<Record<string, string>>(() => ({ app: String(d.ads?.rates.app ?? ''), email: String(d.ads?.rates.email ?? ''), broker: String(d.ads?.rates.broker ?? '') })), [free, setFree] = useState({ ai: String(d.control?.free.ai ?? 1), signals: String(d.control?.free.signals ?? 1) }), [saved, setSaved] = useState<string | null>(null), tell = (k: string) => { setSaved(k); setTimeout(() => setSaved(null), 1800); };
  const n = Object.fromEntries(Object.entries(plans).map(([k, v]) => [k, { usd: Number(v.usd), ai: Number(v.ai) }]));
  return <><Head title="Prices"><p>In US dollars. A new price counts from the next payment.</p></Head>
    <form onSubmit={(e) => { e.preventDefault(); void send('setup', { plans: n, rwf, hand }).then((r) => r && tell('plans')); }}>
      <section><h2>Plans</h2>{d.plans.map((p) => <div className="ad-two" key={p.id}><b>{p.name}</b><label className="ax-field"><span>Dollars a month</span><input inputMode="decimal" value={plans[p.id]?.usd ?? ''} onChange={(e) => setPlans({ ...plans, [p.id]: { ...plans[p.id]!, usd: digits(e.target.value) } })} /></label><label className="ax-field"><span>AI answers a month</span><input inputMode="numeric" value={plans[p.id]?.ai ?? ''} onChange={(e) => setPlans({ ...plans, [p.id]: { ...plans[p.id]!, ai: digits(e.target.value) } })} /></label></div>)}
        <label className="ax-field"><span>Francs for one dollar, for mobile money</span><input inputMode="decimal" value={rwf} placeholder="1450" onChange={(e) => setRwf(digits(e.target.value))} /></label><label className="ax-field"><span>Where to send a transfer. Empty means not offered.</span><textarea rows={3} value={hand} maxLength={400} placeholder="MoMo number and name, or bank account" onChange={(e) => setHand(e.target.value)} /></label></section>
      <div className="ax-row"><button className="ax-go">{saved === 'plans' ? 'Saved' : 'Save'}</button></div></form>
    {d.control && <form onSubmit={(e) => { e.preventDefault(); void send('free', { ai: Number(free.ai), signals: Number(free.signals) }).then((r) => r && tell('free')); }}><section><h2>Free, for each person</h2><div className="ad-three two"><label className="ax-field"><span>AI answers</span><input inputMode="numeric" value={free.ai} onChange={(e) => setFree({ ...free, ai: digits(e.target.value) })} /></label><label className="ax-field"><span>Signals</span><input inputMode="numeric" value={free.signals} onChange={(e) => setFree({ ...free, signals: digits(e.target.value) })} /></label></div></section><div className="ax-row"><button className="ax-go">{saved === 'free' ? 'Saved' : 'Save free uses'}</button></div></form>}
    {d.ads && <form onSubmit={(e) => { e.preventDefault(); void ads('setup', { rates }).then((r) => r && tell('ads')); }}><section><h2>Ads, dollars a week</h2><div className="ad-three">{([['app', 'In the app'], ['email', 'In alert emails'], ['broker', 'For new traders']] as const).map(([p, w]) => <label className="ax-field" key={p}><span>{w}</span><input inputMode="decimal" value={rates[p]} onChange={(e) => setRates({ ...rates, [p]: digits(e.target.value) })} /></label>)}</div></section><div className="ax-row"><button className="ax-go">{saved === 'ads' ? 'Saved' : 'Save ad prices'}</button></div></form>}
  </>;
}
