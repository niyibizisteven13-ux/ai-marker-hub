import { useState, type FormEvent } from 'react';
import { Icon } from '@bwenge/ui';
import { usd } from '../../lib/access.js';
import { AdCard } from '../Access.js';
import { ask, date, Head, many, PLACE, PLACES, type Ad, type AdSend, type Desk, type Place } from './kit.js';

/** Makes a sponsor's picture small enough to load at once on a phone. */
async function shrink(f: File): Promise<string> {
  const img = await createImageBitmap(f), W = 720, k = Math.min(1, W / img.width), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  for (const q of [0.86, 0.7, 0.5]) { const u = c.toDataURL('image/jpeg', q).split(',')[1]!; if (u.length < 390_000) return u; } throw new Error('big');
}
const none = { id: '', by: '', line: '', url: '', until: '', place: 'app' as Place }, rate = (a: { shown: number; clicks: number }) => (a.shown ? `${((a.clicks / a.shown) * 100).toFixed(1)}%` : '–');

export function Ads({ d, send, fail }: { d: Desk; send: AdSend; fail: (e: string) => void }) {
  const [x, setX] = useState<typeof none | null>(null), [pic, setPic] = useState<string | null>(null), [busy, setBusy] = useState(false), [copied, setCopied] = useState(false), all = d.ads?.ads ?? [], old = all.find((a) => a.id && a.id === x?.id), page = `${location.origin}/advertise`;
  const read = async (f: File | undefined) => { if (!f) return; try { setPic(await shrink(f)); } catch { fail('That picture could not be read. Use a JPG, PNG or WebP.'); } }, open = (v: typeof none | null) => { setX(v); setPic(null); };
  const save = async (e: FormEvent) => { e.preventDefault(); setBusy(true); const r = await send(x!.id ? 'edit' : 'add', x!), id = x!.id || r?.added; if (r && id && pic) await send('pic', { id, data: pic }); setBusy(false); if (r) open(null); };
  const row = (a: Ad) => <li key={a.id}>{a.pic ? <img src={`/api/ads/pic/${a.id}?v=${a.pic}`} alt="" /> : null}<div><b>{a.by}</b><span>{a.line}</span><small>{a.state === 'on' ? `${PLACE[a.place]}${a.until ? `, ${a.until > d.at ? 'until' : 'ended'} ${date(a.until)}` : ''}` : `${PLACE[a.place]}, ${many(a.weeks ?? 1, 'week')}, ${usd(a.price ?? 0)}. ${a.contact}`}</small></div>
    {a.state === 'on' && <dl className="ad-nums"><div><dt>Shown</dt><dd>{a.shown.toLocaleString('en-US')}</dd></div><div><dt>Pressed</dt><dd>{a.clicks.toLocaleString('en-US')}</dd></div><div><dt>Rate</dt><dd>{rate(a)}</dd></div></dl>}
    <div className="ad-acts">{a.state === 'asked' && <button className="ax-go" onClick={() => void send('agree', { id: a.id })}>Accept</button>}{a.state === 'agreed' && <button className="ax-alt" onClick={async () => { if (await ask(`Start the ad of ${a.by}?`, `${usd(a.price ?? 0)} is counted as received, without the payment page.`, 'Paid, start')) void send('start', { id: a.id }); }}>Paid, start</button>}
      {a.state === 'on' && (a.held || a.on) && <button className="ib" aria-label={`${a.held ? 'Resume' : 'Pause'} ${a.by}`} title={a.held ? 'Resume' : 'Pause'} onClick={() => void send('hold', { id: a.id, held: !a.held })}><Icon name={a.held ? 'play' : 'pause'} size={15} /></button>}
      <button className="ib" aria-label={`Edit ${a.by}`} title="Edit" onClick={() => { open({ id: a.id, by: a.by, line: a.line, url: a.url, place: a.place, until: a.until && a.until > d.at ? new Date(a.until).toISOString().slice(0, 10) : '' }); window.scrollTo({ top: 0 }); }}><Icon name="sliders" size={15} /></button>
      <button className="ib" aria-label={`Remove ${a.by}`} title="Remove" onClick={async () => { if (await ask(`Remove the ad of ${a.by}?`, 'It stops at once and its numbers are gone. What it paid stays in your books.', 'Remove', true)) void send('remove', { id: a.id }); }}><Icon name="trash" size={15} /></button></div></li>;
  const part = (title: string, l: Ad[]) => l.length > 0 && <section><h2>{title}</h2><ul className="ad-list ad-ads">{l.map(row)}</ul></section>, sum = all.reduce((n, a) => ({ shown: n.shown + a.shown, clicks: n.clicks + a.clicks }), { shown: 0, clicks: 0 }), month = d.months.at(-1)?.ads ?? 0;
  return <>
    <Head title={`${many(all.filter((a) => a.on).length, 'ad')} running`}><p>{d.control?.switches.ads === false ? 'Ads are switched off in Controls.' : `${usd(month)} this month. ${sum.shown.toLocaleString('en-US')} shown, ${sum.clicks.toLocaleString('en-US')} pressed.`}</p></Head>
    <div className="ax-row ad-do"><button className="ax-go" aria-expanded={!!x} onClick={() => open(x ? null : none)}>{x ? 'Close' : 'New ad'}</button><button className="ax-alt" onClick={() => { void navigator.clipboard?.writeText(page).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1600); }).catch(() => {}); }}>{copied ? 'Copied' : 'Copy sponsor page'}</button></div>
    {x && <form className="ad-new" onSubmit={(e) => void save(e)}><div className="ax-key">
      <label className="ax-field"><span>Sponsor</span><input required value={x.by} maxLength={30} onChange={(e) => setX({ ...x, by: e.target.value })} /></label><label className="ax-field"><span>One line</span><input required value={x.line} maxLength={80} onChange={(e) => setX({ ...x, line: e.target.value })} /></label><label className="ax-field"><span>Link</span><input required value={x.url} type="url" placeholder="https://" onChange={(e) => setX({ ...x, url: e.target.value })} /></label>
      <div className="ad-three two"><label className="ax-field"><span>Where</span><select value={x.place} onChange={(e) => setX({ ...x, place: e.target.value as Place })}>{PLACES.map((p) => <option key={p} value={p}>{PLACE[p]}</option>)}</select></label><label className="ax-field"><span>Last day, if any</span><input value={x.until} type="date" onChange={(e) => setX({ ...x, until: e.target.value })} /></label></div>
      <label className="ad-file"><Icon name="plus" size={15} />{pic || old?.pic ? 'Change the picture' : 'Add a picture'}<input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => void read(e.target.files?.[0])} /></label>
      <div className="ax-row"><button className="ax-go" disabled={busy}>{x.id ? 'Save the ad' : 'Start the ad'}</button></div></div>
      <aside><small>What people see</small><AdCard still ad={{ id: '', by: x.by || 'Sponsor', line: x.line || 'One line about it', host: '', ...(pic ? { pic: `data:image/jpeg;base64,${pic}` } : old?.pic ? { pic: `/api/ads/pic/${old.id}?v=${old.pic}` } : {}) }} /></aside></form>}
    {part('Requests', all.filter((a) => a.state === 'asked'))}{part('Waiting for payment', all.filter((a) => a.state === 'agreed'))}{part('Running', all.filter((a) => a.on))}{part('Paused', all.filter((a) => a.state === 'on' && a.held && (a.until === null || a.until > d.at)))}{part('Ended', all.filter((a) => a.state === 'on' && a.until !== null && a.until <= d.at))}
    {!all.length && !x && <p className="ad-note ad-none">No ads yet. Send sponsors your page, or add one yourself.</p>}
  </>;
}
