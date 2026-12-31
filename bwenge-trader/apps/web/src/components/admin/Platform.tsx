import { useState, type FormEvent } from 'react';
import { Icon } from '@bwenge/ui';
import { ago } from '../../lib/markets.js';
import { useBot } from '../../lib/useBot.js';
import { useBroker } from '../../lib/useBroker.js';
import { BotPanel } from '../BotPanel.js';
import { Earned, Waiting } from './Money.js';
import { ask, clock, date, Head, many, Toggle, useSaved, type Desk, type Send, type SwitchId } from './kit.js';

export type Page = 'today' | 'money' | 'people' | 'ads' | 'prices' | 'models' | 'answers' | 'bot' | 'controls' | 'activity' | 'system';
const SWITCH: Array<[SwitchId, string, string, string]> = [
  ['site', 'Site', 'Open to everybody', 'Closed. Only you can use it'], ['join', 'New accounts', 'Anybody can join', 'Only people who already joined'], ['ai', 'AI', 'Answers on your key', 'Only people with their own key'],
  ['ads', 'Ads', 'Shown to free people', 'Hidden everywhere'], ['orders', 'Broker orders', 'People can open trades', 'They can only close trades'], ['tests', 'Backtests', 'Open', 'Paused'],
];

/** The first page: how it goes, what waits for the owner, and what runs. */
export function Today({ d, send, go }: { d: Desk; send: Send; go: (p: Page) => void }) {
  const asks = d.ads?.ads.filter((a) => a.state === 'asked').length ?? 0, off = SWITCH.filter(([k]) => d.control?.switches[k] === false), check = d.health.filter((h) => h.state === 'warn'), { status: bot } = useBot();
  const todo: Array<[string, Page]> = [...(asks ? [[`${many(asks, 'ad request')} to answer`, 'ads'] as [string, Page]] : []), ...off.map(([, w]) => [`${w}: switched off`, 'controls'] as [string, Page]), ...(d.ai.failed ? [[`${many(d.ai.failed, 'AI answer')} failed today`, 'system'] as [string, Page]] : []), ...check.map((h) => [`${h.name}: ${h.note}`, 'system'] as [string, Page])];
  const facts: Array<[string, string]> = [['Here now', String(d.watching)], ['People today', String(d.count.today)], ['New this week', String(d.count.fresh)], ['Paying', String(d.count.paying)], ['AI answers today', String(d.ai.answers)], ['Bot', !bot || bot.off ? '–' : bot.config.on ? (bot.config.mode === 'real' ? (bot.real?.demo ? 'On, demo' : 'On, real money') : 'On, paper') : 'Off']];
  return <><Earned d={d} /><Waiting d={d} send={send} />
    {todo.length > 0 && <section><h2>Needs a look</h2><ul className="ad-list ad-todo">{todo.map(([w, p]) => <li key={w}><button className="ad-row" onClick={() => go(p)}><div><b>{w}</b></div><Icon name="chevron" size={14} /></button></li>)}</ul></section>}
    <section><h2>Now</h2><dl className="ad-facts">{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section></>;
}

export function Controls({ d, send }: { d: Desk; send: Send }) {
  const c = d.control, [text, setText] = useState(c?.notice?.text ?? ''), [hours, setHours] = useState('24'), [saved, tell] = useSaved(); if (!c) return <Head title="Controls"><p>Not running on this server.</p></Head>;
  const flip = async (k: SwitchId, on: boolean) => { if (k === 'site' && !on && !(await ask('Close the site?', 'Everybody but you sees a page that says you are back soon. Open trades and the bot keep running.', 'Close the site', true))) return; void send('switch', { name: k, on }); };
  const put = (e: FormEvent) => { e.preventDefault(); void send('notice', { text, hours: Number(hours) }).then((r) => r && tell('notice')); };
  return <><Head title="Controls"><p>Each one works at once, for everybody but you.</p></Head>
    <ul className="ad-list ad-set">{SWITCH.map(([k, w, yes, no]) => <li key={k}><div><b>{w}</b><small>{c.switches[k] ? yes : no}</small></div><Toggle on={c.switches[k]} label={w} onChange={(on) => void flip(k, on)} /></li>)}</ul>
    <section><h2>Notice</h2><p className="ad-note">One line at the top of the app.</p><form className="ad-line" onSubmit={put}><input value={text} maxLength={140} placeholder="Gold is closed for the holiday" aria-label="Notice" onChange={(e) => setText(e.target.value)} /><select aria-label="How long" value={hours} onChange={(e) => setHours(e.target.value)}><option value="1">1 hour</option><option value="24">1 day</option><option value="168">1 week</option><option value="0">Until I stop it</option></select><button className="ax-go" disabled={!text.trim()}>{saved === 'notice' ? 'Shown' : 'Show'}</button></form>
      {c.notice && <div className="ad-now"><span>{c.notice.text}</span><small>{c.notice.until ? `Until ${date(c.notice.until)}, ${clock(c.notice.until)}` : 'Until you stop it'}</small><button className="ax-alt" onClick={() => { setText(''); void send('notice', { text: '' }); }}>Stop</button></div>}</section></>;
}

/** The same bot as in the app, with everything it can do. */
export function BotPage() { const bot = useBot(), broker = useBroker(true, true); return <div className="ad-bot"><BotPanel bot={bot} broker={broker} inside /></div>; }

export function Activity({ d }: { d: Desk }) {
  const log = d.control?.log ?? []; let day = '';
  return <><Head title="Activity"><p>Who changed what.</p></Head>{log.length ? <ul className="ad-list ad-log">{log.map((l, i) => { const x = date(l.at), head = x !== day; day = x; return <li key={`${l.at}${i}`}>{head && <h2>{x}</h2>}<time>{clock(l.at)}</time><div><b>{l.what}</b><small>{l.who}</small></div></li>; })}</ul> : <p className="ad-note ad-none">Nothing yet.</p>}</>;
}

const STATE = { on: 'On', off: 'Off', warn: 'Check' };
export function System({ d }: { d: Desk }) {
  const off = d.health.filter((h) => h.state !== 'on').length;
  return <><Head title={off ? `${off} to set up` : 'Everything is on'}><p>Set in the server’s .env file, then restart it. Checked {ago(d.at) === 'now' ? 'now' : `${ago(d.at)} ago`}.</p></Head>
    <section><h2>AI, last 24 hours</h2><dl className="ad-facts"><div><dt>Answered</dt><dd>{d.ai.answers}</dd></div><div><dt>Failed</dt><dd>{d.ai.failed}</dd></div></dl>{d.ai.last && <p className="ad-note ad-why">{d.ai.last}</p>}</section>
    <section><h2>Services</h2><ul className="ad-list ad-sys">{d.health.map((h) => <li key={h.name}><div><b>{h.name}</b><small>{h.note}</small></div><span className={h.state}>{STATE[h.state]}</span></li>)}</ul></section></>;
}
