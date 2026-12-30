import { useCallback, useEffect, useState } from 'react';
import { post } from '../../lib/access.js';
import { ago } from '../../lib/markets.js';
import { Head, many } from './kit.js';

interface Item { id: string; at: number; q: string; a: string; market: string | null; tools: string[]; lite: boolean; signs: Partial<Record<'down' | 'said' | 'again' | 'price', number>>; people: number; said: string[]; steady: boolean; fix?: { answer?: string; tool?: string; at: number } }
interface View { waiting: number; taught: number; good: number; bad: number; open: Item[]; done: Item[]; tools: Array<{ id: string; name: string }> }
const SIGN = { down: 'Thumbs down', said: 'Said it is wrong', again: 'Asked again', price: 'Price not in the facts' } as const;

/** One question that went wrong, and the right answer from the owner. */
function One({ x, tools, act }: { x: Item; tools: View['tools']; act: (body: object) => Promise<boolean> }) {
  const [answer, setAnswer] = useState(x.fix?.answer ?? ''), [tool, setTool] = useState(x.fix?.tool ?? ''), [busy, setBusy] = useState(false), go = async (body: object) => { setBusy(true); await act({ id: x.id, ...body }); setBusy(false); };
  return <section className="md-card an" data-testid="wrong-answer"><div className="md-top"><div><h3>{x.q}</h3><p>{[...(Object.keys(x.signs) as Array<keyof typeof SIGN>).map((k) => SIGN[k]), many(x.people, 'person'), x.market, ago(x.at) === 'now' ? 'now' : `${ago(x.at)} ago`].filter(Boolean).join(' · ')}</p></div></div>
    <blockquote><b>{x.lite ? 'Free AI' : 'Main AI'}{x.tools.length ? ` opened: ${x.tools.join(', ')}` : ''}</b>{x.a || 'Not kept, because it was about their own account.'}</blockquote>
    {x.said.map((s) => <blockquote key={s}><b>They say it should be</b>{s}</blockquote>)}
    <form className="an-form" onSubmit={(e) => { e.preventDefault(); void go({ answer: answer.trim(), tool }); }}>
      <label className="ax-field"><span>Right answer</span><textarea rows={3} maxLength={2000} value={answer} onChange={(e) => setAnswer(e.target.value)} /></label>
      <label className="ax-field"><span>It should open</span><select value={tool} onChange={(e) => setTool(e.target.value)}><option value="">Nothing to change</option>{tools.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
      <div className="md-do"><button className="ax-go" disabled={busy || (!answer.trim() && !tool)}>Teach</button><button type="button" className="ax-alt" disabled={busy} onClick={() => void go({ drop: true })}>Nothing wrong</button><small>{x.steady ? 'Used from the next question.' : answer.trim() ? 'The text waits for the next training, because the right answer changes with the market.' : ''}</small></div>
    </form></section>;
}
/** Answers that went wrong. Nothing is learned before the owner says what is right. */
export function Answers({ fail }: { fail: (e: string | null) => void }) {
  const [v, setV] = useState<View | null>(null), [lost, setLost] = useState(false), load = useCallback(() => fetch('/api/admin/chats').then((r) => (r.ok ? r.json() as Promise<View> : Promise.reject(new Error()))).then((j) => { setV(j); setLost(false); }).catch(() => setLost(true)), []);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 60_000); return () => clearInterval(t); }, [load]);
  const act = async (body: object) => { const r = await post<View>('/api/admin/chats', body); fail(r.ok ? null : r.error); if (r.ok) setV(r.data); return r.ok; };
  if (!v) return lost ? <Head title="Answers"><p>The server did not answer. Trying again.</p></Head> : <div className="ax-wait" aria-busy />;
  return <><Head title={v.waiting ? `${many(v.waiting, 'answer')} to check` : 'Nothing to check'}><p>{v.good + v.bad ? `${v.good} good, ${v.bad} wrong, as people say. ` : ''}The AI learns only what you teach here.</p></Head>
    {v.open.map((x) => <One key={x.id} x={x} tools={v.tools} act={act} />)}
    {v.done.length > 0 && <section><h2>Taught</h2><p className="ad-note">Download these for the next training. Check that they hold nothing private first.</p><div className="md-do"><a className="ax-alt" href="/api/admin/chats.jsonl" download="checked.jsonl">Download {many(v.taught, 'lesson')}</a></div>
      <ul className="ad-list">{v.done.map((x) => <li key={x.id}><div><b>{x.q}</b><small>{x.fix?.answer ?? ''}{x.fix?.tool ? `${x.fix.answer ? ' · ' : ''}Opens: ${v.tools.find((t) => t.id === x.fix!.tool)?.name ?? x.fix.tool}` : ''}</small></div><button className="ad-quiet" onClick={() => void act({ id: x.id, drop: true })}>Take back</button></li>)}</ul></section>}</>;
}
