import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '@bwenge/ui';
import { specOf, type SymbolId } from '@bwenge/data';
import { change, loadAccess, openWall, post, usd, useAccess, useWall, WAY, type AccessState, type OwnKey, type PayWay, type Shop, type Wall } from '../lib/access.js';
import { reloadMarkets } from '../lib/markets.js';
import { Dialog } from './pro/Dialog.js';
import '../access.css';

const TITLE: Record<Wall, string> = { ai: 'Your free answer is used', signal: 'Your free signal is used', auto: 'Auto runs on every signal', plans: 'Plans', key: 'AI keys', yes: 'Payment received', no: 'Payment not completed', soon: 'Payment on its way' };
const day = (t: number) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });

/** One box for everything about access: plans and paying, and a person's own AI keys. */
export function AccessDialog() {
  const why = useWall(), a = useAccess(), [keys, setKeys] = useState(false); useEffect(() => { setKeys(false); if (why) void loadAccess(true); if (why === 'yes') void reloadMarkets(); }, [why]);
  if (!why || !a) return null; const close = () => openWall(null), key = why === 'key' || keys, spent = why === 'ai' && a.aiOf;
  return <Dialog title={key ? TITLE.key : spent ? `Your ${a.aiOf} answers are used` : TITLE[why]} onClose={close}><div className="ax" data-testid="access">
    {key ? <Keys a={a} /> : why === 'yes' ? <Done a={a} onClose={close} /> : why === 'no' ? <Told text="Nothing was charged. You can try again, or pay another way." go="Try again" onGo={() => openWall('plans')} /> : why === 'soon' ? <Told text="The payment company has not confirmed it yet. Your plan starts by itself when it does, usually within a few minutes." go="Close" onGo={close} /> : <Checkout a={a} onKey={() => setKeys(true)} onClose={close} />}
  </div></Dialog>;
}
const Told = ({ text, go, onGo }: { text: string; go: string; onGo: () => void }) => <div className="ax-key"><p>{text}</p><div className="ax-row"><button className="ax-go" data-first onClick={onGo}>{go}</button></div></div>;
const Done = ({ a, onClose }: { a: AccessState; onClose: () => void }) => <div className="ax-key"><p className="ax-big">{a.plan ?? 'Your plan'} is on{a.until ? ` until ${day(a.until)}` : ''}.</p><p>Every signal is open and the ads are gone. The receipt is in your email.</p><div className="ax-row"><button className="ax-go" data-first onClick={onClose}>Start</button></div></div>;

let shopKept: Shop | null = null;
/** Picks a plan, how long and how to pay. The paying itself happens on the payment company's own page. */
function Checkout({ a, onKey, onClose }: { a: AccessState; onKey: () => void; onClose: () => void }) {
  const [shop, setShop] = useState<Shop | null>(shopKept), [plan, setPlan] = useState<string | null>(null), [year, setYear] = useState(false), [by, setBy] = useState<PayWay | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [hand, setHand] = useState<{ id: string; ref: string; usd: number; hand: string } | null>(null);
  useEffect(() => { fetch('/api/pay').then((r) => (r.ok ? r.json() : null)).then((j: Shop | null) => { if (Array.isArray(j?.plans)) { shopKept = j; setShop(j); } else setShop({ plans: [], ways: [] }); }).catch(() => setShop((s) => s ?? { plans: [], ways: [] })); }, []);
  if (hand) return <ByHand h={hand} onClose={onClose} />; if (!shop) return <div className="ax-wait" aria-busy />;
  const p = shop.plans.find((x) => x.id === plan) ?? shop.plans[0], way = by && shop.ways.includes(by) ? by : shop.ways[0], price = (m: number) => (year ? Math.round(m * 1000) / 100 : m);
  const buy = async () => { if (!p || !way) return; setBusy(true); setError(null); const r = await post<{ id: string; ref: string; usd: number; url?: string; hand?: string }>('/api/pay/start', { plan: p.id, months: year ? 12 : 1, by: way }); if (!r.ok) { setBusy(false); return setError(r.error); } if (r.data.url) window.location.assign(r.data.url); else { setBusy(false); setHand({ ...r.data, hand: r.data.hand ?? '' }); } };
  return <div className="ax-shop">
    {a.until && <p className="ax-now">{a.plan} runs until {day(a.until)}. Paying again adds to it.</p>}
    {a.upgradeUrl && <p className="ax-now">You have {a.plan} on Bwenge. <a href={a.upgradeUrl} target="_blank" rel="noopener noreferrer">Change it there</a></p>}
    <div className="ax-term" role="radiogroup" aria-label="How long">{([[false, 'Monthly'], [true, 'Yearly']] as const).map(([y, w]) => <button key={w} role="radio" aria-checked={year === y} className={year === y ? 'on' : ''} onClick={() => setYear(y)}>{w}{y && <small>2 months free</small>}</button>)}</div>
    <div className="ax-pick" role="radiogroup" aria-label="Plan">{shop.plans.map((x) => <button key={x.id} role="radio" aria-checked={x === p} className={x === p ? 'on' : ''} onClick={() => setPlan(x.id)}><b>{x.name}</b><span className="ax-price">{usd(price(x.usd))}<small>{year ? 'a year' : 'a month'}</small></span><span>{x.ai} AI answers a month</span></button>)}</div>
    <p className="ax-both">Every signal and no ads, on both.</p>
    {shop.ways.length > 0 ? <>
      <div className="ax-ways" role="radiogroup" aria-label="Pay with">{shop.ways.map((w) => <button key={w} role="radio" aria-checked={w === way} onClick={() => setBy(w)}><i /><b>{WAY[w][0]}</b><small>{WAY[w][1]}</small></button>)}</div>
      {error && <p className="aerr" role="alert">{error}</p>}
      <button className="ax-go wide" data-first disabled={busy || !p} onClick={() => void buy()}>{busy ? 'Opening' : way === 'hand' ? 'Show where to send it' : `Pay ${p ? usd(price(p.usd)) : ''}`}</button>
      {shop.test && <p className="ax-fine">Test mode. No real money moves, and only you can see this.</p>}
    </> : <p className="ax-fine">{a.admin ? <>No way to pay is set up yet. <a href="/admin#prices">Set it up</a></> : 'Plans open soon.'}</p>}
    <button className="ax-own" onClick={onKey}><span><b>Use your own AI key</b><small>Opens every signal. Your AI company charges you, we do not. Ads stay.</small></span><Icon name="chevron" size={14} /></button>
  </div>;
}

function ByHand({ h, onClose }: { h: { id: string; ref: string; usd: number; hand: string }; onClose: () => void }) {
  const [note, setNote] = useState(''), [sent, setSent] = useState(false), [error, setError] = useState<string | null>(null);
  if (sent) return <Told text="Thank you. A person checks that it arrived, then your plan starts and you get an email." go="Close" onGo={onClose} />;
  return <form className="ax-key" onSubmit={(e) => { e.preventDefault(); void post('/api/pay/sent', { id: h.id, note }).then((r) => (r.ok ? setSent(true) : setError(r.error))); }}>
    <p className="ax-hand">{h.hand}</p><dl className="ax-facts"><div><dt>Send</dt><dd>{usd(h.usd)}</dd></div><div><dt>Write as the reason</dt><dd>{h.ref}</dd></div></dl>
    <label className="ax-field"><span>The number or name you sent it from</span><input data-first value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} /></label>{error && <p className="aerr" role="alert">{error}</p>}
    <div className="ax-row"><button className="ax-go" disabled={note.trim().length < 3}>I have sent it</button></div>
  </form>;
}

/** One key for each company, each on its own. The marked one answers; the others wait untouched. */
function Keys({ a }: { a: AccessState }) {
  const [add, setAdd] = useState<string | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), ours = !a.key && !a.lite;
  const run = async (f: () => Promise<string | null>) => { setBusy(true); setError(null); const e = await f(); setBusy(false); setError(e); if (!e) void reloadMarkets(); return !e; };
  if (add !== null || (!a.keys.length && !a.aiReady && !a.liteReady)) return <KeyForm a={a} first={add} onDone={() => setAdd(null)} />;
  const pick = (provider: string | null) => void run(() => change('use', { provider })), row = (k: OwnKey) => <li key={k.provider} className={k.on ? 'on' : ''}>
    <button role="radio" aria-checked={k.on} disabled={busy} onClick={() => pick(k.provider)}><i /><b>{k.name}</b>{k.bad ? <small className="bad">Stopped working</small> : <small>•••• {k.last4}</small>}</button>
    <div>{k.bad ? <button className="ax-mini" onClick={() => setAdd(k.provider)}>New key</button> : <select aria-label={`${k.name} model`} value={k.model} disabled={busy} onChange={(e) => void run(() => change('model', { provider: k.provider, model: e.target.value }))}>{k.models.map((m) => <option key={m}>{m}</option>)}</select>}<button className="ib" disabled={busy} aria-label={`Remove the ${k.name} key`} onClick={() => void run(() => change('forget', { provider: k.provider }))}><Icon name="trash" size={15} /></button></div></li>;
  return <div className="ax-key">
    <ul className="ax-keys" role="radiogroup" aria-label="Who answers">
      {a.aiReady && <li className={ours ? 'on' : ''}><button role="radio" aria-checked={ours} disabled={busy} onClick={() => pick(null)}><i /><b>Fidxtrade</b><small>{a.aiLeft === null ? 'Included' : a.aiOf ? `${a.aiLeft} of ${a.aiOf} left this month` : a.aiLeft ? '1 free answer' : 'Free answer used'}</small></button></li>}
      {a.liteReady && <li className={a.lite || (ours && !a.aiReady) ? 'on' : ''}><button role="radio" aria-checked={!!a.lite || (ours && !a.aiReady)} disabled={busy} onClick={() => pick('lite')}><i /><b>Lite</b><small>Free. Explains and coaches</small></button></li>}
      {a.keys.map(row)}
    </ul>
    {error && <p className="aerr" role="alert">{error}</p>}
    <div className="ax-row"><button className={a.keys.length ? 'ax-alt' : 'ax-go'} data-first onClick={() => setAdd(a.providers.find((x) => !a.keys.some((k) => k.provider === x.id))?.id ?? '')}>Add a key</button></div>
  </div>;
}

function KeyForm({ a, first, onDone }: { a: AccessState; first: string | null; onDone: () => void }) {
  const [id, setId] = useState(first || a.providers[0]?.id || ''), [key, setKey] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), p = a.providers.find((x) => x.id === id);
  const save = async (e: FormEvent) => { e.preventDefault(); setBusy(true); setError(null); const bad = await change('key', { provider: id, key }); setBusy(false); setError(bad); if (!bad) { void reloadMarkets(); onDone(); } };
  return <form className="ax-key" onSubmit={(e) => void save(e)}>
    <div className="ax-who" role="radiogroup" aria-label="AI company">{a.providers.map((x) => <button type="button" role="radio" key={x.id} aria-checked={x.id === id} className={x.id === id ? 'on' : ''} onClick={() => { setId(x.id); setError(null); }}>{x.name}</button>)}</div>
    <label className="ax-field"><span>{p?.name} API key</span><input data-first type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} maxLength={300} /></label>
    {error && <p className="aerr" role="alert">{error}</p>}
    <div className="ax-row"><button className="ax-go" type="submit" disabled={busy || key.trim().length < 16}>{busy ? 'Checking' : 'Check and save'}</button>{(a.keys.length > 0 || a.aiReady || a.liteReady) && <button type="button" className="ax-alt" onClick={onDone}>Back</button>}{p && <a className="ax-link" href={p.keys} target="_blank" rel="noopener noreferrer">Get a key <Icon name="external" size={13} /></a>}</div>
    <p className="ax-fine">Stored encrypted, used only for your questions. Never shown again.</p>
  </form>;
}

/** The person's plan and keys, at the top of Settings. */
export function AccessCard() {
  const a = useAccess(); if (!a) return null;
  return <div className="card ax-card">
    {a.plan && <button onClick={() => openWall('plans')}><span>Plan</span><b>{a.plan}</b><Icon name="chevron" size={14} /></button>}
    <button onClick={() => openWall('key')}><span>AI</span><b>{keyText(a)}</b><Icon name="chevron" size={14} /></button>
    {a.admin && <a href="/admin"><span>Admin</span><b /><Icon name="chevron" size={14} /></a>}
  </div>;
}
export const keyText = (a: AccessState) => (a.lite && a.liteReady ? 'Lite' : a.key ? (a.key.bad ? 'Key not working' : a.key.name) : a.aiReady ? 'Fidxtrade' : a.liteReady ? 'Lite' : 'No key');

/** A signal that is live but not open to this person. Nothing about its side or prices is known here: the server keeps it. */
export function LockedSignal({ symbol, onOpened }: { symbol: SymbolId; onOpened: (signalId: string) => void }) {
  const a = useAccess(), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), left = a?.signalsLeft ?? 0;
  const open = async () => { if (!left) return openWall('signal'); setBusy(true); const r = await post<{ id: string }>('/api/access/signal', { symbol }); if (r.ok) { await Promise.all([reloadMarkets(), loadAccess()]); onOpened(r.data.id); } else if (r.wall) openWall(r.wall); else { setError(r.error); void reloadMarkets(); } setBusy(false); };
  return <div className="ax-lock" data-testid="locked">
    <h2>Live signal on {specOf(symbol).name}</h2>
    <dl aria-hidden>{['Side', 'Entry', 'Stop', 'Target'].map((t) => <div key={t}><dt>{t}</dt><dd /></div>)}</dl>
    <button className="ax-go" disabled={busy} onClick={() => void open()}>{left ? 'Open my free signal' : 'Unlock every signal'}</button>
    {error && <p className="aerr" role="alert">{error}</p>}
  </div>;
}

interface Shown { id: string; by: string; line: string; host: string; /** The sponsor's picture, served by us. */ pic?: string }
let kept: { at: number; ad: Shown | null } | null = null;
/** One sponsored line in a list. Never on the chart, never moving, and gone on a paid plan. It is asked for, and so counted, only while its place is on the screen. */
export function AdLine({ big }: { /** Beside news stories: laid out as one of them, and marked. */ big?: boolean }) {
  const a = useAccess(), [ad, setAd] = useState(kept?.ad ?? null), show = !!a?.ads, box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current; if (!show || !el) return; let live = true, seen = false;
    const load = () => { if (!seen || document.hidden || (kept && Date.now() - kept.at < 90_000)) return; kept = { at: Date.now(), ad: kept?.ad ?? null }; fetch('/api/ads').then((r) => (r.ok ? r.json() : null)).then((j) => { if (!j) return; kept = { at: Date.now(), ad: j.ad ?? null }; if (live) setAd(kept.ad); }).catch(() => {}); };
    const eye = new IntersectionObserver((e) => { seen = e.some((x) => x.isIntersecting); load(); }, { threshold: 0.6 }); eye.observe(el); const t = setInterval(load, 100_000);
    return () => { live = false; eye.disconnect(); clearInterval(t); };
  }, [show]);
  if (!show) return null;
  return <div ref={box} className={`adbox${big ? ' big' : ''}`}>{ad ? <AdCard ad={ad} />
    : a!.limited && <button className="adline house" onClick={() => openWall('plans')}><span>Every signal, no ads</span><b>See plans</b></button>}</div>;
}
/** How a sponsor looks to people. The desk shows the same one before it runs. */
export const AdCard = ({ ad, still }: { ad: Shown; still?: boolean }) => { const inside = <>{ad.pic && <img src={ad.pic} alt="" loading="lazy" decoding="async" />}<span><small>Ad</small><b>{ad.by}</b><em>{ad.line}</em></span></>; return still ? <div className="adline">{inside}</div> : <a className={`adline${ad.pic ? ' pic' : ''}`} data-testid="ad" href={`/go/ad/${ad.id}`} target="_blank" rel="sponsored noopener noreferrer">{inside}</a>; };

const SEEN = 'bwenge.notice';
/** One line from the owner, at the top of the app, until the person closes it. */
export function SiteNote() {
  const text = useAccess()?.notice, [shut, setShut] = useState(() => { try { return localStorage.getItem(SEEN); } catch { return null; } }); if (!text || shut === text) return null;
  return <div className="sitenote" role="status"><span>{text}</span><button onClick={() => { setShut(text); try { localStorage.setItem(SEEN, text); } catch { /* not kept */ } }} aria-label="Close the notice"><Icon name="x" size={15} /></button></div>;
}
