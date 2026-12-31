import { useEffect, useRef, useState } from 'react';
import { Icon } from '@bwenge/ui';
import { post } from '../lib/access.js';

let known: boolean | null = null; const all = new Set<(on: boolean) => void>(), set = (on: boolean) => { known = on; all.forEach((f) => f(on)); };
/** May wrong answers of this person help the AI learn? */
export function useTeach(): [boolean | null, (on: boolean) => Promise<void>] {
  const [on, put] = useState(known); useEffect(() => { all.add(put); if (known === null) void post<{ on: boolean }>('/api/ai/learn').then((r) => { if (r.ok) set(r.data.on); }); return () => { all.delete(put); }; }, []);
  return [on, async (yes) => { const r = await post<{ on: boolean }>('/api/ai/learn', { on: yes }); if (r.ok) set(r.data.on); }];
}
const SEEN = 'fidx.teach.seen', wasSeen = () => { try { return Number(localStorage.getItem(SEEN)) || 0; } catch { return 0; } };
/** One line that says it, with the switch in it. */
export function TeachLine() {
  const [on, turn] = useTeach(); if (on === null) return null;
  return <p className="teachline" data-testid="teach">{on ? 'Wrong answers help it learn, without your name.' : 'Your chats do not teach it.'} <button type="button" onClick={() => void turn(!on)}>{on ? 'Turn off' : 'Turn on'}</button> <a href="/privacy" target="_blank" rel="noopener noreferrer">Privacy</a></p>;
}
/** Right or wrong, under an answer. After wrong: what it should have said, if they want to say it. */
export function Rate({ id }: { id: string }) {
  const [said, setSaid] = useState<'good' | 'bad' | 'sent' | null>(null), [text, setText] = useState(''), [lost, setLost] = useState<string | null>(null), [on, turn] = useTeach(), [tellThem] = useState(() => wasSeen() < 3), box = useRef<HTMLDivElement>(null);
  useEffect(() => { try { if (tellThem) localStorage.setItem(SEEN, String(wasSeen() + 1)); } catch { /* private window */ } }, [tellThem]);
  useEffect(() => { if (said === 'bad') box.current?.scrollIntoView({ block: 'nearest' }); }, [said]);
  const tell = async (good: boolean, more?: string) => { const r = await post<{ ok: boolean }>('/api/ai/rate', { id, good, ...(more ? { said: more } : {}) }); setLost(r.ok ? null : r.error); if (r.ok) setSaid(good ? 'good' : more ? 'sent' : 'bad'); };
  if (on === null) return null;
  if (said === 'good' || said === 'sent') return <p className="rate" role="status">Thank you</p>;
  return <div className="rate" data-testid="rate" ref={box}>{on && said === null && <><button type="button" aria-label="Good answer" title="Good answer" onClick={() => void tell(true)}><Icon name="thumbUp" size={15} /></button><button type="button" aria-label="Wrong answer" title="Wrong answer" onClick={() => void tell(false)}><Icon name="thumbDown" size={15} /></button>{tellThem && <TeachLine />}</>}
    {said === 'bad' && <><form onSubmit={(e) => { e.preventDefault(); if (text.trim()) void tell(false, text.trim()); }}><input value={text} maxLength={500} autoFocus placeholder="What should it have said?" aria-label="What should it have said?" onChange={(e) => setText(e.target.value)} /><button type="submit" disabled={!text.trim()}>Send</button></form><small>We keep the question and answer, not your name. <button type="button" onClick={() => void turn(false).then(() => setSaid(null))}>Turn off</button></small></>}
    {lost && <small role="alert">{lost}</small>}</div>;
}
