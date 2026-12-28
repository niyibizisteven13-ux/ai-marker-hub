import { useEffect, useState } from 'react';
import { Icon } from '@bwenge/ui';
import { usd } from '../../lib/access.js';
import { ago } from '../../lib/markets.js';
import { ask, date, Head, many, type Desk, type Person, type Send } from './kit.js';

const SHOW = [['all', 'All'], ['paid', 'Paying'], ['free', 'Free'], ['off', 'Closed']] as const; type Show = (typeof SHOW)[number][0];
const fits = (p: Person, s: Show) => s === 'all' || (s === 'off' ? p.off : !p.off && (s === 'paid' ? p.bought : !p.plan));
export function People({ d, send, find }: { d: Desk; send: Send; /** Asks the server, when there are more people than it sends at once. */ find: (q: string) => void }) {
  const [q, setQ] = useState(''), [show, setShow] = useState<Show>('all'), [open, setOpen] = useState<string | null>(null), [plan, setPlan] = useState(d.plans[0]?.id ?? ''), [months, setMonths] = useState('1'), c = d.count, word = q.trim().toLowerCase(), more = c.people > 500, list = d.people.filter((p) => fits(p, show) && (!word || `${p.email} ${p.name ?? ''}`.toLowerCase().includes(word)));
  useEffect(() => { if (!more) return; const t = setTimeout(() => find(word), 250); return () => clearTimeout(t); }, [word, more]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => find(''), []); // eslint-disable-line react-hooks/exhaustive-deps
  return <>
    <Head title={many(c.people, 'person')}><p>{c.today} today, {c.fresh} new this week, {c.paying} paying.</p></Head>
    <div className="ad-tools"><label className="mk-find ad-find"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an email" aria-label="Find a person" /></label><div className="ad-seg" role="group" aria-label="Show">{SHOW.map(([k, w]) => <button key={k} className={show === k ? 'on' : ''} aria-pressed={show === k} onClick={() => setShow(k)}>{w}</button>)}</div></div>
    <ul className="ad-list ad-people">{list.map((p) => <li key={p.id} className={p.off ? 'off' : ''}><button className="ad-row" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}><div><b>{p.email || 'No email'}</b><small>{p.off ? 'Closed' : p.plan ? `${p.plan}${p.gift ? ', given' : ''}${p.until ? ` until ${date(p.until)}` : ''}` : p.keys.length ? 'Own AI key' : 'Free'}</small></div>{p.spent > 0 && <strong>{usd(p.spent)}</strong>}<time>{ago(p.seen, d.at) === 'now' ? 'Here now' : `${ago(p.seen, d.at)} ago`}</time><Icon name="chevron" size={14} /></button>
      {open === p.id && <div className="ad-more"><dl className="ax-facts"><div><dt>Joined</dt><dd>{date(p.at)}</dd></div><div><dt>Signs in with</dt><dd>{p.via.map((v) => v[0]!.toUpperCase() + v.slice(1)).join(', ')}</dd></div><div><dt>Paid in all</dt><dd>{usd(p.spent)}</dd></div><div><dt>AI answers this month</dt><dd>{p.asked}</dd></div>{p.keys.length > 0 && <div><dt>Own keys</dt><dd>{p.keys.join(', ')}</dd></div>}</dl>
        <form className="ax-row" onSubmit={(e) => { e.preventDefault(); void send('give', { id: p.id, plan, months: Number(months) }); }}><select aria-label="Plan" value={plan} onChange={(e) => setPlan(e.target.value)}>{d.plans.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select><select aria-label="Months" value={months} onChange={(e) => setMonths(e.target.value)}>{[1, 3, 6, 12].map((n) => <option key={n} value={n}>{many(n, 'month')}</option>)}</select><button className="ax-alt">Give for free</button></form>
        <div className="ax-row">{p.until && <button className="ax-alt" onClick={async () => { if (await ask('End this plan now?', `${p.email} goes back to free at once.`, 'End plan', true)) void send('end', { id: p.id }); }}>End plan</button>}{p.off ? <button className="ax-alt" onClick={() => void send('reopen', { id: p.id })}>Open again</button> : <button className="ax-alt red" onClick={async () => { if (await ask('Close this account?', `${p.email} is signed out at once. You can open it again.`, 'Close account', true)) void send('close', { id: p.id }); }}>Close account</button>}</div></div>}</li>)}</ul>
    {!list.length && <p className="ad-note ad-none">{q || show !== 'all' ? 'Nobody here.' : 'Nobody has signed in yet.'}</p>}
  </>;
}
