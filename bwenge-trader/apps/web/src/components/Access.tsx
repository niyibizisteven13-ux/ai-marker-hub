import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Icon } from '@bwenge/ui';
import { specOf, type SymbolId } from '@bwenge/data';
import { change, loadAccess, openWall, post, useAccess, useWall, type AccessState, type Wall } from '../lib/access.js';
import { reloadMarkets } from '../lib/markets.js';
import { Dialog } from './pro/Dialog.js';
import '../access.css';

const TITLE: Record<Wall, string> = { ai: 'Your free answer is used', signal: 'Your free signal is used', auto: 'Auto runs on every signal', plans: 'Plans', key: 'Your AI key', ads: 'Sponsors' };

/** One box for everything about access: what a plan costs, a person's own AI key, and the owner's sponsors. */
export function AccessDialog() {
  const why = useWall(), a = useAccess(), [form, setForm] = useState(false); useEffect(() => { setForm(false); if (why) void loadAccess(true); }, [why]);
  if (!why || !a) return null; const close = () => openWall(null), key = why === 'key' || form;
  return <Dialog title={key ? TITLE.key : TITLE[why]} onClose={close}><div className="ax" data-testid="access">{why === 'ads' ? <Sponsors /> : key ? <KeyForm a={a} onDone={close} /> : <Choose a={a} onKey={() => setForm(true)} />}</div></Dialog>;
}

function Choose({ a, onKey }: { a: AccessState; onKey: () => void }) {
  return <div className="ax-two">
    <section><h3>Upgrade</h3><p>Every signal, AI included, no ads.</p>
      {a.plans.length > 0 && <dl className="ax-plans">{a.plans.map((p) => <div key={p.name}><dt>{p.name}</dt><dd>{p.rwf.toLocaleString('en-US')} <small>RWF a month</small></dd></div>)}</dl>}
      <a className="ax-go" data-first href={a.upgradeUrl} target="_blank" rel="noopener noreferrer">Upgrade</a></section>
    <section><h3>Use your own AI key</h3><p>OpenAI, Anthropic, Google and more. Opens every signal. You pay them for what you ask, not us. Ads stay.</p>
      <button className="ax-alt" onClick={onKey}>{a.key ? 'Change key' : 'Add a key'}</button></section>
  </div>;
}

function KeyForm({ a, onDone }: { a: AccessState; onDone: () => void }) {
  const [id, setId] = useState(a.key?.provider ?? a.providers[0]?.id ?? ''), [key, setKey] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState<string | null>(null), [edit, setEdit] = useState(false);
  const p = a.providers.find((x) => x.id === id), k = a.key, run = async (f: () => Promise<string | null>) => { setBusy(true); setError(null); const e = await f(); setBusy(false); setError(e); if (!e) void reloadMarkets(); return !e; };
  const save = async (e: FormEvent) => { e.preventDefault(); if (await run(() => change('key', { provider: id, key }))) { setKey(''); setEdit(false); } };
  if (k && !k.bad && !edit) return <div className="ax-key">
    <div className="ax-has"><b>{k.name}</b><code>•••• {k.last4}</code><span>Working</span></div>
    <label className="ax-field"><span>Model</span><select value={k.model} disabled={busy} onChange={(e) => void run(() => change('model', { model: e.target.value }))}>{k.models.map((m) => <option key={m}>{m}</option>)}</select></label>
    {error && <p className="aerr" role="alert">{error}</p>}
    <div className="ax-row"><button className="ax-go" data-first onClick={onDone}>Done</button><button className="ax-alt" onClick={() => setEdit(true)}>Change key</button><button className="ax-alt" disabled={busy} onClick={() => void run(() => change('forget'))}>Remove</button></div>
  </div>;
  return <form className="ax-key" onSubmit={(e) => void save(e)}>
    <div className="ax-who" role="radiogroup" aria-label="AI company">{a.providers.map((x) => <button type="button" role="radio" key={x.id} aria-checked={x.id === id} className={x.id === id ? 'on' : ''} onClick={() => { setId(x.id); setError(null); }}>{x.name}</button>)}</div>
    <label className="ax-field"><span>{p?.name} API key</span><input data-first type="password" value={key} onChange={(e) => setKey(e.target.value)} autoComplete="off" spellCheck={false} maxLength={300} /></label>
    {error ? <p className="aerr" role="alert">{error}</p> : k?.bad && !key && <p className="aerr" role="alert">{k.name} stopped accepting the key ending {k.last4}.</p>}
    <div className="ax-row"><button className="ax-go" type="submit" disabled={busy || key.trim().length < 16}>{busy ? 'Checking' : 'Check and save'}</button>{p && <a className="ax-link" href={p.keys} target="_blank" rel="noopener noreferrer">Get a key <Icon name="external" size={13} /></a>}</div>
    <p className="ax-fine">Stored encrypted, used only for your questions. Never shown again.</p>
  </form>;
}

interface Ad { id: string; by: string; line: string; url: string; until: number | null; shown: number; clicks: number; on: boolean }
/** The owner's desk: who has the space, how it does, and the next one. */
function Sponsors() {
  const [ads, setAds] = useState<Ad[] | null>(null), [x, setX] = useState({ by: '', line: '', url: '', until: '' }), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => { fetch('/api/ads/all').then((r) => r.json()).then((j) => setAds(Array.isArray(j?.ads) ? j.ads : [])).catch(() => setAds([])); }, []);
  const send = async (path: string, body: object) => { setBusy(true); const r = await post<{ ads: Ad[] }>(`/api/ads/${path}`, body); setBusy(false); setError(r.ok ? null : r.error); if (r.ok) setAds(r.data.ads); return r.ok; };
  const add = async (e: FormEvent) => { e.preventDefault(); if (await send('add', x)) setX({ by: '', line: '', url: '', until: '' }); };
  return <div className="ax-key">
    {ads && ads.length > 0 && <ul className="ax-ads">{ads.map((a) => <li key={a.id}><div><b>{a.by}</b><span>{a.line}</span><small>{a.shown.toLocaleString('en-US')} shown, {a.clicks.toLocaleString('en-US')} clicked{a.until ? `, ${a.on ? 'until' : 'ended'} ${new Date(a.until).toISOString().slice(0, 10)}` : ''}</small></div><button className="ib" disabled={busy} onClick={() => void send('remove', { id: a.id })} aria-label={`Remove ${a.by}`}><Icon name="trash" size={15} /></button></li>)}</ul>}
    {ads?.length === 0 && <p className="ax-fine">No sponsor yet. Free people see a line about plans instead.</p>}
    <form className="ax-key" onSubmit={(e) => void add(e)}>
      <label className="ax-field"><span>Sponsor</span><input value={x.by} maxLength={30} onChange={(e) => setX({ ...x, by: e.target.value })} /></label>
      <label className="ax-field"><span>One line</span><input value={x.line} maxLength={80} onChange={(e) => setX({ ...x, line: e.target.value })} /></label>
      <label className="ax-field"><span>Link</span><input value={x.url} type="url" placeholder="https://" onChange={(e) => setX({ ...x, url: e.target.value })} /></label>
      <label className="ax-field"><span>Last day, if any</span><input value={x.until} type="date" onChange={(e) => setX({ ...x, until: e.target.value })} /></label>
      {error && <p className="aerr" role="alert">{error}</p>}
      <div className="ax-row"><button className="ax-go" type="submit" disabled={busy || !x.by || !x.line || !x.url}>Add sponsor</button></div>
    </form>
  </div>;
}

/** The person's plan and key, at the top of Settings. */
export function AccessCard() {
  const a = useAccess(); if (!a) return null;
  return <div className="card ax-card">
    {a.plan && <button onClick={() => openWall('plans')}><span>Plan</span><b>{a.plan}</b><Icon name="chevron" size={14} /></button>}
    <button onClick={() => openWall('key')}><span>AI key</span><b>{a.key ? (a.key.bad ? 'Not working' : `${a.key.name} •••• ${a.key.last4}`) : 'None'}</b><Icon name="chevron" size={14} /></button>
    {a.sponsor && <button onClick={() => openWall('ads')}><span>Sponsors</span><b /><Icon name="chevron" size={14} /></button>}
  </div>;
}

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

let kept: { at: number; ad: { id: string; by: string; line: string; host: string } | null } | null = null;
/** One sponsored line in a list. Never on the chart, never moving, and gone on a paid plan. It is asked for, and so counted, only while its place is on the screen. */
export function AdLine() {
  const a = useAccess(), [ad, setAd] = useState(kept?.ad ?? null), show = !!a?.ads, box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current; if (!show || !el) return; let live = true, seen = false;
    const load = () => { if (!seen || document.hidden || (kept && Date.now() - kept.at < 90_000)) return; kept = { at: Date.now(), ad: kept?.ad ?? null }; fetch('/api/ads').then((r) => (r.ok ? r.json() : null)).then((j) => { if (!j) return; kept = { at: Date.now(), ad: j.ad ?? null }; if (live) setAd(kept.ad); }).catch(() => {}); };
    const eye = new IntersectionObserver((e) => { seen = e.some((x) => x.isIntersecting); load(); }, { threshold: 0.6 }); eye.observe(el); const t = setInterval(load, 100_000);
    return () => { live = false; eye.disconnect(); clearInterval(t); };
  }, [show]);
  if (!show) return null;
  return <div ref={box} className="adbox">{ad ? <a className="adline" data-testid="ad" href={`/go/ad/${ad.id}`} target="_blank" rel="sponsored noopener noreferrer"><small>Ad</small><span><b>{ad.by}</b>{ad.line}</span></a>
    : a!.limited && <button className="adline house" onClick={() => openWall('plans')}><span>Every signal, no ads</span><b>See plans</b></button>}</div>;
}
