import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { Icon, Mark } from '@bwenge/ui';
import { post, usd } from '../lib/access.js';
import { ago } from '../lib/markets.js';
import { AdCard } from './Access.js';
import '../access.css';
import '../admin.css';

type Place = 'app' | 'email' | 'broker';
interface Ad { id: string; place: Place; state: 'asked' | 'agreed' | 'on'; by: string; line: string; url: string; until: number | null; shown: number; clicks: number; on: boolean; contact?: string; weeks?: number; price?: number; pic?: number }
interface Bill { id: string; ref: string; email: string; name: string; usd: number; by: 'card' | 'momo' | 'binance' | 'hand'; at: number; state: string; note: string | null }
interface Person { id: string; email: string; name: string | null; via: string[]; at: number; seen: number; off: boolean; plan: string | null; until: number | null; gift: boolean; bought: boolean; keys: string[]; asked: number }
interface Desk {
  at: number; count: { people: number; today: number; week: number; fresh: number; paying: number }; people: Person[]; months: Array<{ month: string; usd: number; ads: number }>; all: number; waiting: Bill[]; paid: Bill[];
  plans: Array<{ id: string; name: string; usd: number; ai: number }>; rwf: number | null; hand: string; ads: { ads: Ad[]; rates: Record<Place, number> } | null; health: Array<{ name: string; state: 'on' | 'off' | 'warn'; note: string }>;
}
type Send = (path: string, body: object) => Promise<Desk | null>;
const PAGES = [['money', 'Money'], ['people', 'People'], ['ads', 'Ads'], ['prices', 'Prices'], ['system', 'System']] as const; type Page = (typeof PAGES)[number][0];
const PLACE: Record<Place, string> = { app: 'In the app', email: 'In alert emails', broker: 'For new traders' }, PLACES = Object.keys(PLACE) as Place[], BY = { card: 'Card', momo: 'Mobile money', binance: 'Binance Pay', hand: 'Transfer' };
const date = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }), monthName = (m: string, long?: boolean) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: long ? 'long' : 'short', ...(long ? { year: 'numeric' } : {}), timeZone: 'UTC' }), many = (n: number, one: string) => `${n.toLocaleString('en-US')} ${n === 1 ? one : `${one === 'person' ? 'people' : `${one}s`}`}`;

/** The owner's desk, at /admin: money, people, ads, prices and what is switched on. */
export function Admin() {
  const [d, setD] = useState<Desk | null>(null), [shut, setShut] = useState(false), [error, setError] = useState<string | null>(null), [page, setPageState] = useState<Page>(() => (PAGES.find(([k]) => k === location.hash.slice(1))?.[0] ?? 'money')), setPage = (p: Page) => { setPageState(p); history.replaceState(null, '', `#${p}`); setError(null); window.scrollTo(0, 0); };
  const load = () => fetch('/api/admin').then(async (r) => { if (r.status === 401) location.replace('/login'); else if (r.ok) setD(await r.json() as Desk); else setShut(true); }).catch(() => setError('Could not reach the server.'));
  useEffect(() => { document.title = 'Admin, Fidxtrade'; void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 60_000); return () => clearInterval(t); }, []);
  const send: Send = async (path, body) => { const r = await post<Desk>(`/api/admin/${path}`, body); setError(r.ok ? null : r.error); if (r.ok) setD(r.data); return r.ok ? r.data : null; }, ads = async (path: string, body: object) => { const r = await post<{ added?: string }>(`/api/ads/${path}`, body); setError(r.ok ? null : r.error); if (r.ok) await load(); return r.ok ? r.data : null; };
  if (shut) return <main className="ad-shut"><Mark size={28} /><h1>This page is for the owner</h1><p>Sign in with an address listed as an admin on the server, or with the owner password.</p><a className="ax-go" href="/">Back to the charts</a></main>;
  const wait = (d?.waiting.length ?? 0), asks = d?.ads?.ads.filter((a) => a.state === 'asked').length ?? 0;
  return <div className="ad">
    <header className="ad-head"><a href="/" aria-label="Back to the charts"><Mark size={22} /></a><nav aria-label="Admin">{PAGES.map(([k, w]) => <button key={k} className={page === k ? 'on' : ''} aria-current={page === k ? 'page' : undefined} onClick={() => setPage(k)}>{w}{k === 'money' && wait > 0 && <em>{wait}</em>}{k === 'ads' && asks > 0 && <em>{asks}</em>}</button>)}</nav></header>
    {error && <p className="aerr ad-err" role="alert">{error}</p>}
    {!d ? <div className="ax-wait" aria-busy /> : <main>{page === 'money' ? <Money d={d} send={send} /> : page === 'people' ? <People d={d} send={send} /> : page === 'ads' ? <Ads d={d} send={ads} fail={setError} /> : page === 'prices' ? <Prices d={d} send={send} ads={ads} /> : <System d={d} />}</main>}
  </div>;
}

const Head = ({ title, children }: { title: string; children?: ReactNode }) => <div className="ad-title"><h1>{title}</h1>{children}</div>;
function Money({ d, send }: { d: Desk; send: Send }) {
  return <>
    <Earned d={d} />
    {d.waiting.length > 0 && <section><h2>Did this arrive?</h2><p className="ad-note">Look in your bank or MoMo first. Yes starts the plan and sends a receipt.</p><ul className="ad-list">{d.waiting.map((b) => <li key={b.id}><div><b>{usd(b.usd)} from {b.email}</b><small>{b.name}. Reason {b.ref}. {b.note}</small></div><button className="ax-go" onClick={() => void send('confirm', { id: b.id })}>Yes</button><button className="ax-alt" onClick={() => void send('void', { id: b.id })}>No</button></li>)}</ul></section>}
    <section><h2>Payments</h2>{d.paid.length ? <ul className="ad-list">{d.paid.map((b) => <li key={b.id}><div><b>{b.email}</b><small>{b.name}, {BY[b.by]}{b.note ? `. ${b.note}` : ''}</small></div><time>{date(b.at)}</time><strong>{usd(b.usd)}</strong></li>)}</ul> : <p className="ad-note">Nothing yet. Plans and paid ads show here the moment the money is confirmed.</p>}</section>
  </>;
}
/** Money by month: plans below, ads on top. */
function Earned({ d }: { d: Desk }) {
  const m = d.months, [on, setOn] = useState<number | null>(null), x = m[on ?? m.length - 1], total = (i: { usd: number; ads: number }) => i.usd + i.ads, top = Math.max(1, ...m.map(total)), W = 720, H = 170, step = W / Math.max(1, m.length), w = Math.min(38, step - 8), h = (n: number) => (n / top) * (H - 4);
  if (!x) return <Head title={usd(d.all)}><p>In all</p></Head>;
  return <><Head title={usd(total(x))}><p>{monthName(x.month, true)}{x.ads > 0 && `. ${usd(x.usd)} from plans, ${usd(x.ads)} from ads`}. {usd(d.all)} in all.</p></Head>
    <figure className="ad-chart" onPointerLeave={() => setOn(null)}><svg viewBox={`0 0 ${W} ${H + 22}`} role="img" aria-label={`Money by month: ${m.map((i) => `${monthName(i.month, true)} ${usd(total(i))}`).join(', ')}`}>
      <line x1={0} x2={W} y1={H} y2={H} stroke="#333" />
      {m.map((i, n) => { const cx = n * step + step / 2 - w / 2, a = h(i.usd), b = h(i.ads), dim = on !== null && on !== n; return <g key={i.month} opacity={dim ? 0.45 : 1} onPointerEnter={() => setOn(n)} onPointerDown={() => setOn(n)}><rect x={n * step} y={0} width={step} height={H + 22} fill="transparent" />{i.usd > 0 && <rect x={cx} y={H - a} width={w} height={a} rx={3} fill="#fff" />}{i.ads > 0 && <rect x={cx} y={H - a - b - (a ? 2 : 0)} width={w} height={b} rx={3} fill="#777" />}<text x={cx + w / 2} y={H + 17} textAnchor="middle">{monthName(i.month)}</text></g>; })}
    </svg><figcaption><span><i />Plans</span><span><i className="two" />Ads</span></figcaption></figure></>;
}

function People({ d, send }: { d: Desk; send: Send }) {
  const [q, setQ] = useState(''), [open, setOpen] = useState<string | null>(null), [plan, setPlan] = useState(d.plans[0]?.id ?? ''), [months, setMonths] = useState('1'), c = d.count, list = d.people.filter((p) => !q || `${p.email} ${p.name ?? ''}`.toLowerCase().includes(q.trim().toLowerCase()));
  return <>
    <Head title={many(c.people, 'person')}><p>{c.today} here today, {c.week} this week, {c.fresh} new this week. {c.paying} paying.</p></Head>
    <label className="mk-find ad-find"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find an email" aria-label="Find a person" /></label>
    <ul className="ad-list ad-people">{list.map((p) => <li key={p.id} className={p.off ? 'off' : ''}><button className="ad-row" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}><div><b>{p.email || 'No email'}</b><small>{p.off ? 'Closed' : p.plan ? `${p.plan}${p.gift ? ', given' : ''}${p.until ? ` until ${date(p.until)}` : ''}` : p.keys.length ? 'Own AI key' : 'Free'}</small></div><time>{ago(p.seen, d.at) === 'now' ? 'Here now' : `${ago(p.seen, d.at)} ago`}</time><Icon name="chevron" size={14} /></button>
      {open === p.id && <div className="ad-more"><dl className="ax-facts"><div><dt>Joined</dt><dd>{date(p.at)}</dd></div><div><dt>Signs in with</dt><dd>{p.via.map((v) => v[0]!.toUpperCase() + v.slice(1)).join(', ')}</dd></div><div><dt>AI answers this month</dt><dd>{p.asked}</dd></div>{p.keys.length > 0 && <div><dt>Own keys</dt><dd>{p.keys.join(', ')}</dd></div>}</dl>
        <form className="ax-row" onSubmit={(e) => { e.preventDefault(); void send('give', { id: p.id, plan, months: Number(months) }); }}><select aria-label="Plan" value={plan} onChange={(e) => setPlan(e.target.value)}>{d.plans.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select><select aria-label="Months" value={months} onChange={(e) => setMonths(e.target.value)}>{[1, 3, 6, 12].map((n) => <option key={n} value={n}>{many(n, 'month')}</option>)}</select><button className="ax-alt">Give for free</button></form>
        <div className="ax-row">{p.until && <button className="ax-alt" onClick={() => { if (confirm(`End the plan of ${p.email} now?`)) void send('end', { id: p.id }); }}>End plan</button>}{p.off ? <button className="ax-alt" onClick={() => void send('reopen', { id: p.id })}>Open again</button> : <button className="ax-alt red" onClick={() => { if (confirm(`Close the account of ${p.email}? They are signed out at once. You can open it again.`)) void send('close', { id: p.id }); }}>Close account</button>}</div></div>}</li>)}</ul>
    {!list.length && <p className="ad-note">{q ? 'Nobody by that name.' : 'Nobody has signed in yet.'}</p>}
  </>;
}

/** Makes a sponsor's picture small enough to load at once on a phone. */
async function shrink(f: File): Promise<string> {
  const img = await createImageBitmap(f), W = 720, k = Math.min(1, W / img.width), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  for (const q of [0.86, 0.7, 0.5]) { const u = c.toDataURL('image/jpeg', q).split(',')[1]!; if (u.length < 390_000) return u; } throw new Error('big');
}
type AdSend = (path: string, body: object) => Promise<{ added?: string } | null>;
function Ads({ d, send, fail }: { d: Desk; send: AdSend; fail: (e: string) => void }) {
  const none = { by: '', line: '', url: '', until: '', place: 'app' as Place }, [x, setX] = useState(none), [pic, setPic] = useState<string | null>(null), [form, setForm] = useState(false), [busy, setBusy] = useState(false), [copied, setCopied] = useState(false), all = d.ads?.ads ?? [], page = `${location.origin}/advertise`;
  const read = async (f: File | undefined, to: (s: string) => void) => { if (!f) return; try { to(await shrink(f)); } catch { fail('That picture could not be read. Use a JPG, PNG or WebP.'); } };
  const add = async (e: FormEvent) => { e.preventDefault(); setBusy(true); const r = await send('add', x); if (r?.added && pic) await send('pic', { id: r.added, data: pic }); setBusy(false); if (r) { setX(none); setPic(null); setForm(false); } };
  const row = (a: Ad) => <li key={a.id}>{a.pic ? <img src={`/api/ads/pic/${a.id}?v=${a.pic}`} alt="" /> : null}<div><b>{a.by}</b><span>{a.line}</span><small>{a.state === 'on' ? `${PLACE[a.place]}. ${a.shown.toLocaleString('en-US')} shown, ${a.clicks.toLocaleString('en-US')} pressed${a.until ? `, ${a.on ? 'until' : 'ended'} ${date(a.until)}` : ''}` : `${PLACE[a.place]}, ${many(a.weeks ?? 1, 'week')}, ${usd(a.price ?? 0)}. ${a.contact}`}</small><small>{a.url}</small></div>
    {a.state === 'asked' && <button className="ax-go" onClick={() => void send('agree', { id: a.id })}>Accept</button>}{a.state === 'agreed' && <button className="ax-alt" onClick={() => { if (confirm(`Start this ad now, without waiting for the payment page? ${usd(a.price ?? 0)} is counted as received.`)) void send('start', { id: a.id }); }}>Paid, start</button>}
    <label className="ib" title="Picture"><Icon name="layers" size={15} /><input type="file" accept="image/jpeg,image/png,image/webp" aria-label={`Picture for ${a.by}`} onChange={(e) => void read(e.target.files?.[0], (data) => void send('pic', { id: a.id, data }))} /></label><button className="ib" aria-label={`Remove ${a.by}`} onClick={() => { if (confirm(`Remove the ad of ${a.by}?`)) void send('remove', { id: a.id }); }}><Icon name="trash" size={15} /></button></li>;
  const part = (title: string, l: Ad[], note?: string) => l.length > 0 && <section><h2>{title}</h2>{note && <p className="ad-note">{note}</p>}<ul className="ad-list">{l.map(row)}</ul></section>, clicks = all.reduce((n, a) => n + a.clicks, 0), shown = all.reduce((n, a) => n + a.shown, 0);
  return <>
    <Head title={many(all.filter((a) => a.on).length, 'ad') + ' running'}><p>{shown ? `${shown.toLocaleString('en-US')} shown, ${clicks.toLocaleString('en-US')} pressed.` : 'People on the free plan see one line, marked as an ad. Never on the chart.'}</p></Head>
    <div className="ax-row ad-do"><button className="ax-go" aria-expanded={form} onClick={() => setForm(!form)}>{form ? 'Close' : 'New ad'}</button><button className="ax-alt" onClick={() => { void navigator.clipboard?.writeText(page).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => {}); }}>{copied ? 'Copied' : 'Copy the page for sponsors'}</button></div>
    {form && <form className="ad-new" onSubmit={(e) => void add(e)}><div className="ax-key">
      <label className="ax-field"><span>Sponsor</span><input required value={x.by} maxLength={30} onChange={(e) => setX({ ...x, by: e.target.value })} /></label><label className="ax-field"><span>One line</span><input required value={x.line} maxLength={80} onChange={(e) => setX({ ...x, line: e.target.value })} /></label><label className="ax-field"><span>Link</span><input required value={x.url} type="url" placeholder="https://" onChange={(e) => setX({ ...x, url: e.target.value })} /></label>
      <label className="ax-field"><span>Where</span><select value={x.place} onChange={(e) => setX({ ...x, place: e.target.value as Place })}>{PLACES.map((p) => <option key={p} value={p}>{PLACE[p]}</option>)}</select></label><label className="ax-field"><span>Last day, if any</span><input value={x.until} type="date" onChange={(e) => setX({ ...x, until: e.target.value })} /></label>
      <label className="ad-file"><Icon name="plus" size={15} />{pic ? 'Change the picture' : 'Add a picture'}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => void read(e.target.files?.[0], setPic)} /></label>
      <div className="ax-row"><button className="ax-go" disabled={busy}>Start the ad</button></div></div>
      <aside><small>What people see</small><AdCard still ad={{ id: '', by: x.by || 'Sponsor', line: x.line || 'One line about it', host: '', ...(pic ? { pic: `data:image/jpeg;base64,${pic}` } : {}) }} /></aside></form>}
    {part('Requests', all.filter((a) => a.state === 'asked'), 'Accept sends the sponsor a link to pay. Nothing shows before that.')}{part('Waiting for payment', all.filter((a) => a.state === 'agreed'))}{part('Running', all.filter((a) => a.state === 'on' && a.on))}{part('Ended', all.filter((a) => a.state === 'on' && !a.on))}
  </>;
}

function Prices({ d, send, ads }: { d: Desk; send: Send; ads: AdSend }) {
  const [plans, setPlans] = useState(() => Object.fromEntries(d.plans.map((p) => [p.id, { usd: String(p.usd), ai: String(p.ai) }]))), [rwf, setRwf] = useState(d.rwf ? String(d.rwf) : ''), [hand, setHand] = useState(d.hand), [rates, setRates] = useState(() => Object.fromEntries(PLACES.map((p) => [p, String(d.ads?.rates[p] ?? '')]))), [saved, setSaved] = useState<string | null>(null), num = (s: string) => s.replace(/[^\d.]/g, '').slice(0, 8), tell = (k: string) => { setSaved(k); setTimeout(() => setSaved(null), 1800); };
  const n = Object.fromEntries(Object.entries(plans).map(([k, v]) => [k, { usd: Number(v.usd), ai: Number(v.ai) }]));
  return <><Head title="Prices"><p>In US dollars. A new price counts for the next payment, never for one already made.</p></Head>
    <form onSubmit={(e) => { e.preventDefault(); void send('setup', { plans: n, rwf, hand }).then((r) => r && tell('plans')); }}>
      <section><h2>Plans</h2>{d.plans.map((p) => <div className="ad-two" key={p.id}><b>{p.name}</b><label className="ax-field"><span>Dollars a month</span><input inputMode="decimal" value={plans[p.id]?.usd ?? ''} onChange={(e) => setPlans({ ...plans, [p.id]: { ...plans[p.id]!, usd: num(e.target.value) } })} /></label><label className="ax-field"><span>AI answers a month</span><input inputMode="numeric" value={plans[p.id]?.ai ?? ''} onChange={(e) => setPlans({ ...plans, [p.id]: { ...plans[p.id]!, ai: num(e.target.value) } })} /></label></div>)}</section>
      <section><h2>Ways to pay</h2><label className="ax-field"><span>Francs for one dollar. Mobile money is charged in RWF, so it needs this.</span><input inputMode="decimal" value={rwf} placeholder="1450" onChange={(e) => setRwf(num(e.target.value))} /></label><label className="ax-field"><span>Where people can send money by hand. Leave empty to not offer it.</span><textarea rows={3} value={hand} maxLength={400} placeholder="MoMo number and name, or bank account" onChange={(e) => setHand(e.target.value)} /></label></section>
      <div className="ax-row"><button className="ax-go">{saved === 'plans' ? 'Saved' : 'Save'}</button></div></form>
    {d.ads && <form onSubmit={(e) => { e.preventDefault(); void ads('setup', { rates }).then((r) => r && tell('ads')); }}><section><h2>Ads, dollars a week</h2><div className="ad-three">{PLACES.map((p) => <label className="ax-field" key={p}><span>{PLACE[p]}</span><input inputMode="decimal" value={rates[p]} onChange={(e) => setRates({ ...rates, [p]: num(e.target.value) })} /></label>)}</div></section><div className="ax-row"><button className="ax-go">{saved === 'ads' ? 'Saved' : 'Save ad prices'}</button></div></form>}
  </>;
}
const STATE = { on: 'On', off: 'Off', warn: 'Check' };
const System = ({ d }: { d: Desk }) => { const off = d.health.filter((h) => h.state !== 'on').length; return <><Head title={off ? `${off} to set up` : 'Everything is on'}><p>Set these in the server’s .env file, then restart it.</p></Head><ul className="ad-list ad-sys">{d.health.map((h) => <li key={h.name}><div><b>{h.name}</b><small>{h.note}</small></div><span className={h.state}>{STATE[h.state]}</span></li>)}</ul></>; };
