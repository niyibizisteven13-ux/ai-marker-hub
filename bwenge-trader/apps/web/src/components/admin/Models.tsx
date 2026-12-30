import { useCallback, useEffect, useRef, useState } from 'react';
import { post } from '../../lib/access.js';
import { ago } from '../../lib/markets.js';
import { clock, date, Head, many } from './kit.js';

type Which = 'lite' | 'main';
interface Last { at: number; ok: boolean | null; ms: number; text: string; person?: boolean }
interface One { set: boolean; name: string; answers: number; failed: number; usual: number | null; last: Last | null; now: Last | null; live?: { up: boolean; running: number; waiting: number } | null }
interface Point { day: number; score: number; base: number; of: number }
interface Market { symbol: string; name: string; n: number; at: number; score: number | null; better: number; note?: string }
interface Brain { id: string; on: boolean; size?: number; grown?: number; n: number; at: number; score: number | null; base: number; better: number; lessons: number; line: Point[]; markets?: Market[] }
interface Step { at: number; id: string; market: string | null; score: number | null; base: number; n: number; better: boolean }
interface Day { day: number; open?: boolean; say: string[]; markets: Array<{ symbol: string; name: string; pct: number; times: number | null; why?: string }>; news: { stories: number; measured: number; effects: string[] }; learned: Array<{ id: string; lessons: number; better: number; score: number | null; was: number | null }>; ai: { answers: number; failed: number }; trades: Record<'bot' | 'people' | 'drawn', { n: number; won: number; r: number }>; candles: Array<{ name: string; n: number; right: number }> }
interface Chance { symbol: string; name: string; made: number; n: number; own: number | null; plain: number | null; side: number | null; test: { n: number; own: number; plain: number }; lessons: number; kept: number }
interface Did { n: number; won: number; r: number }
interface Own { markets: number; running: number; strong: Did; weak: Did; long: Did; short: Did }
interface Moves { coins: number; open: number; calls: number; days: number; need: number; right: number | null; day: number | null; sizes: { n: number; own: number | null; plain: number | null }; past: { days: number; right: number; mean: number; far: number; plain: number } | null; now: Array<{ symbol: string; name: string; far: number; past: number; side: 'up' | 'down' | null }> }
interface View { at: number; days?: Day[]; chances?: Chance[]; own?: Own | null; moves?: Moves | null; mails: boolean; ai: Record<Which, One>; brains: Brain[]; rules: { on: boolean; lessons: number; rules: number; tested: number; best: string; events: Array<{ at: number; text: string }> } | null; steps: Step[] }

const NAME: Record<string, string> = { patterns: 'Patterns', trend: 'Trend', price: 'Price', news: 'News', movement: 'Movement' };
const ABOUT: Record<string, { what: string; score: string; base: string; studied: string; none: string }> = {
  patterns: { what: 'Reads candles and chart shapes. Studies every market once a day.', score: 'Skill', base: 'Guessing', studied: 'moment', none: 'It is judged after enough new candles.' },
  movement: { what: 'Says how far each coin may move in a day, from the last month of hourly candles. Studies once a week.', score: 'Moves explained, last four weeks', base: 'Yesterday alone', studied: 'past moment', none: 'It is judged after its first lesson.' },
  trend: { what: 'Says how far each coin may move in a week. Studies once a week.', score: 'Moves explained, last nine weeks', base: 'Last month alone', studied: 'past day', none: 'It is judged after its first lesson.' },
  price: { what: 'Weighs the bot’s entries on gold and bitcoin. Studies as new candles come.', score: 'Skill', base: 'Guessing', studied: 'past entry', none: 'It is judged after enough entries.' },
  news: { what: 'Reads every headline day and night, and measures what the price does next.', score: 'Right way an hour later', base: 'Guessing', studied: 'story', none: 'It is judged after 30 stories.' },
};
const pct = (n: number) => `${(n * 100).toFixed(1)}%`, secs = (ms: number) => `${Math.max(1, Math.round(ms / 1000))} s`, when = (t: number) => (!t ? 'Not yet' : ago(t) === 'now' ? 'Now' : `${ago(t)} ago`), big = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n.toLocaleString('en-US')), dayName = (d: number) => date(d * 86_400_000);
const entries = (n: number, one: string) => (one === 'past entry' ? `${n.toLocaleString('en-US')} past ${n === 1 ? 'entry' : 'entries'}` : many(n, one));

/** How good a brain was on candles it had not studied, day by day, next to what it has to beat. */
function Line({ b }: { b: Brain }) {
  const p = b.line, [at, setAt] = useState<number | null>(null), W = 600, H = 120, all = p.flatMap((x) => [x.score, x.base]), mid = (Math.max(...all) + Math.min(...all)) / 2, half = Math.max((Math.max(...all) - Math.min(...all)) / 2, 0.02) * 1.25, x = (i: number) => (i / (p.length - 1)) * W, y = (v: number) => H / 2 - ((v - mid) / half) * (H / 2), path = (k: 'score' | 'base') => p.map((q, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(q[k]).toFixed(1)}`).join(' '), i = at ?? p.length - 1, q = p[i]!, a = ABOUT[b.id]!;
  const move = (e: React.PointerEvent<HTMLDivElement>) => { const r = e.currentTarget.getBoundingClientRect(); setAt(Math.max(0, Math.min(p.length - 1, Math.round(((e.clientX - r.left) / r.width) * (p.length - 1))))); };
  return <figure className="md-line"><div tabIndex={0} role="img" aria-label={`${a.score}: ${pct(p[0]!.score)} on ${dayName(p[0]!.day)}, ${pct(p.at(-1)!.score)} on ${dayName(p.at(-1)!.day)}`} onPointerMove={move} onPointerLeave={() => setAt(null)} onKeyDown={(e) => { const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0; if (d) { e.preventDefault(); setAt(Math.max(0, Math.min(p.length - 1, i + d))); } }} onBlur={() => setAt(null)}>
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden><path d={path('base')} className="md-base" /><path d={path('score')} className="md-own" /></svg>{at !== null && <i style={{ left: `${(i / (p.length - 1)) * 100}%` }} />}<u style={{ left: `${(i / (p.length - 1)) * 100}%`, top: `${(y(q.score) / H) * 100}%` }} /></div>
    <figcaption><span><i className="md-own" />{a.score} <b>{pct(q.score)}</b></span><span><i className="md-base" />{a.base} <b>{pct(q.base)}</b></span><time>{dayName(q.day)}</time></figcaption></figure>;
}

function BrainCard({ b }: { b: Brain }) {
  const a = ABOUT[b.id]!, lead = b.score === null ? null : b.score - b.base, judged = b.markets?.filter((m) => m.score !== null).length ?? 0;
  return <section className="md-card" data-testid={`brain-${b.id}`}>
    <div className="md-top"><div><h3>{NAME[b.id]}</h3><p>{a.what}</p></div>{!b.on && <span className="md-off">Off</span>}</div>
    <div className="md-score">{b.score !== null && <b>{pct(b.score)}</b>}<span>{b.score === null ? a.none : <>{a.score}. {a.base} is {pct(b.base)}. {lead! > 0.02 ? 'It is ahead.' : lead! < -0.02 ? 'It is behind.' : 'About the same.'}</>}</span></div>
    {b.line.length > 1 ? <Line b={b} /> : b.score !== null && <p className="ad-note md-wait">The line starts after its lesson on a second day.</p>}
    <dl className="ad-facts"><div><dt>Studied</dt><dd>{big(b.n)}</dd></div>{b.id === 'price' || b.id === 'news' ? <div><dt>Judged</dt><dd>{judged} of {b.markets!.length}</dd></div> : <div><dt>Got better</dt><dd>{b.better} of {b.lessons}</dd></div>}<div><dt>Last lesson</dt><dd>{when(b.at)}</dd></div>{b.size ? <><div><dt>Size</dt><dd>{big(b.size)}</dd></div><div><dt>Grown here</dt><dd>{big(b.grown ?? 0)}</dd></div><div><dt>Markets studied</dt><dd>{b.markets!.filter((m) => m.at).length} of {b.markets!.length}</dd></div></> : null}</dl>
    {b.markets && <details className="md-all"><summary>Every market</summary><div className="md-scroll"><table><thead><tr><th scope="col">Market</th><th scope="col">{a.score}</th><th scope="col">Studied</th>{b.id !== 'price' && b.id !== 'news' && <th scope="col">Got better</th>}<th scope="col">Last lesson</th></tr></thead><tbody>{[...b.markets].sort((p, q) => (q.score ?? -1) - (p.score ?? -1) || q.n - p.n).map((m) => <tr key={m.symbol} title={m.note}><th scope="row">{m.name}</th><td>{m.score === null ? '–' : pct(m.score)}</td><td>{m.n.toLocaleString('en-US')}</td>{b.id !== 'price' && b.id !== 'news' && <td>{m.better}</td>}<td>{when(m.at)}</td></tr>)}</tbody></table></div></details>}
  </section>;
}

/** One day: what the markets did, what the news did, and what was learned. */
function Report({ days }: { days: Day[] }) {
  const [i, setI] = useState(0), d = days[Math.min(i, days.length - 1)]!, sum = d.trades, sign = (n: number) => `${n > 0 ? '+' : ''}${n}`, closed = ([['bot', 'Bot'], ['people', 'People, on paper'], ['drawn', 'Drawn on charts']] as const).filter(([k]) => sum[k].n);
  return <section className="md-card" data-testid="day-report">
    <div className="md-top"><div><h3>{d.open ? 'Today so far' : dayName(d.day)}</h3></div><div className="md-days"><button className="ax-alt" disabled={i >= days.length - 1} onClick={() => setI(i + 1)}>Earlier</button><button className="ax-alt" disabled={!i} onClick={() => setI(i - 1)}>Later</button></div></div>
    {d.say.map((s) => <p key={s} className="md-say">{s}</p>)}
    <dl className="ad-facts"><div><dt>Stories read</dt><dd>{d.news.stories.toLocaleString('en-US')}</dd></div><div><dt>Effects measured</dt><dd>{d.news.measured.toLocaleString('en-US')}</dd></div><div><dt>AI answers</dt><dd>{d.ai.answers}{d.ai.failed ? `, ${d.ai.failed} failed` : ''}</dd></div>{closed.map(([k, n]) => <div key={k}><dt>{n}</dt><dd>{sum[k].won} of {sum[k].n} won, {sign(sum[k].r)}R</dd></div>)}</dl>
    {d.markets.length > 0 && <details className="md-all" open><summary>Markets</summary><div className="md-scroll"><table><thead><tr><th scope="col">Market</th><th scope="col">Move</th><th scope="col">Range</th></tr></thead><tbody>{d.markets.map((m) => <tr key={m.symbol} title={m.why}><th scope="row">{m.name}</th><td>{sign(m.pct)}%</td><td>{m.times === null ? '–' : `${m.times} × usual`}</td></tr>)}</tbody></table></div></details>}
    {d.learned.length > 0 && <details className="md-all"><summary>Lessons</summary><div className="md-scroll"><table><thead><tr><th scope="col">Model</th><th scope="col">Before</th><th scope="col">Now</th><th scope="col">Kept</th></tr></thead><tbody>{d.learned.map((l) => <tr key={l.id}><th scope="row">{NAME[l.id] ?? l.id}</th><td>{l.was === null ? '–' : pct(l.was)}</td><td>{l.score === null ? '–' : pct(l.score)}</td><td>{l.better} of {l.lessons}</td></tr>)}</tbody></table></div></details>}
    {d.news.effects.length > 0 && <details className="md-all"><summary>What news does</summary><ul className="ad-list">{d.news.effects.map((e) => <li key={e}><div><small>{e}</small></div></li>)}</ul></details>}
  </section>;
}

/** The sides the AI took by itself, on paper, and how they ended. */
function OwnWatch({ w }: { w: Own }) {
  const say = (d: Did) => (d.n ? `${d.won} of ${d.n} won, ${d.r > 0 ? '+' : ''}${d.r.toFixed(2)}R` : 'None closed yet');
  return <section className="md-card" data-testid="own-watch"><div className="md-top"><div><h3>Its own trades</h3><p>It chooses long or short by itself on every market. On paper only.</p></div></div>
    <dl className="ad-facts"><div><dt>Markets watched</dt><dd>{w.markets}</dd></div><div><dt>Open now</dt><dd>{w.running}</dd></div><div><dt>Strong</dt><dd>{say(w.strong)}</dd></div><div><dt>Weak</dt><dd>{say(w.weak)}</dd></div><div><dt>Long</dt><dd>{say(w.long)}</dd></div><div><dt>Short</dt><dd>{say(w.short)}</dd></div></dl></section>;
}

/** The movement specialist: how far each coin may go in a day, and how its sure calls did on paper. */
function Movement({ m }: { m: Moves }) {
  const more = (n: number) => `${n > 0 ? '+' : ''}${(n * 100).toFixed(2)}%`, ready = m.days >= m.need;
  return <section className="md-card" data-testid="movement"><div className="md-top"><div><h3>Movement</h3><p>How far each coin may go in 24 hours. Gives a side for 12 hours, only when it is sure. On paper only.</p></div></div>
    <dl className="ad-facts"><div><dt>Open now</dt><dd>{m.open}</dd></div><div><dt>Closed</dt><dd>{m.calls} on {m.days} {m.days === 1 ? 'day' : 'days'}</dd></div><div><dt>Right side</dt><dd>{ready ? pct(m.right!) : `After ${m.need} days`}</dd></div><div><dt>A day, after costs</dt><dd>{ready ? more(m.day!) : `After ${m.need} days`}</dd></div><div><dt>Size</dt><dd>{m.sizes.n < 100 ? 'After 100' : m.sizes.own! < m.sizes.plain! ? 'Beats yesterday' : 'Behind yesterday'}</dd></div>{m.past && <div><dt>In tests</dt><dd>{pct(m.past.right)} right, {more(m.past.mean)} a call</dd></div>}</dl>
    {m.now.length > 0 && <details className="md-all"><summary>Next 24 hours</summary><div className="md-scroll"><table><thead><tr><th scope="col">Coin</th><th scope="col">May move</th><th scope="col">Last day</th><th scope="col">Side</th></tr></thead><tbody>{m.now.map((x) => <tr key={x.symbol}><th scope="row">{x.name}</th><td>{(x.far * 100).toFixed(1)}%</td><td>{(x.past * 100).toFixed(1)}%</td><td>{x.side === 'up' ? 'Up' : x.side === 'down' ? 'Down' : '–'}</td></tr>)}</tbody></table></div></details>}
  </section>;
}

/** The chances of the next day: how they did on old candles they had not seen, and how they do live. A smaller error is better. */
function Chances({ list }: { list: Chance[] }) {
  const verdict = (own: number, plain: number) => (own < plain - 0.01 ? 'Ahead' : own > plain + 0.01 ? 'Behind' : 'Same');
  return <section className="md-card" data-testid="chances">
    <div className="md-top"><div><h3>Next 24 hours</h3><p>Gives the chances of up, down and quiet. Writes each one down, and is judged a day later.</p></div></div>
    <div className="md-all"><div className="md-scroll"><table><thead><tr><th scope="col">Market</th><th scope="col">In the test</th><th scope="col">Live</th><th scope="col">Right side, live</th><th scope="col">Judged</th></tr></thead><tbody>{list.map((c) => <tr key={c.symbol}><th scope="row">{c.name}</th><td title={`Error ${c.test.own}, averages ${c.test.plain}, ${c.test.n} moments`}>{verdict(c.test.own, c.test.plain)}</td><td title={c.own === null ? undefined : `Error ${c.own.toFixed(3)}, averages ${c.plain!.toFixed(3)}`}>{c.own === null ? 'After 30' : verdict(c.own, c.plain!)}</td><td>{c.side === null ? '–' : pct(c.side)}</td><td>{c.n} of {c.made}</td></tr>)}</tbody></table></div></div>
    <p className="ad-note">Ahead means a smaller error than the plain averages. It learns after 200 results.</p>
  </section>;
}

const SETUP = 'bash bwenge-trader/deploy/update.sh lite';
function Answer({ w, a, ask }: { w: Which; a: One; ask: (w: Which) => void }) {
  const l = a.last, state = a.now ? 'wait' : !a.set ? 'off' : l?.ok === false || a.live?.up === false ? 'warn' : l ? 'on' : 'wait', word = { wait: a.now ? `Writing, ${secs(a.now.ms)}` : 'Not asked yet', off: 'Not set up', warn: 'Not answering', on: 'Answering' }[state];
  return <section className="md-card" data-testid={`ai-${w}`}>
    <div className="md-top"><div><h3>{w === 'lite' ? 'Free AI' : 'Main AI'}</h3><p>{a.set ? a.name : w === 'lite' ? 'Answers everybody, on your own server.' : 'Set ANTHROPIC_API_KEY in the server’s .env file. Without it, people use the free AI or their own key.'}</p></div><span className={`md-state ${state}`} role="status">{word}</span></div>
    {!a.set && w === 'lite' && <><p className="ad-note">Run this on the server:</p><code className="md-code">{SETUP}</code></>}
    {(a.now || (l && !l.person && l.text)) && <blockquote className={a.now ? 'md-live' : l?.ok === false ? 'md-bad' : ''}><b>Which way is gold going now?</b>{a.now ? a.now.text || 'Reading the market' : l!.text}</blockquote>}
    {a.set && <><dl className="ad-facts"><div><dt>Answers today</dt><dd>{a.answers}</dd></div><div><dt>Failed today</dt><dd>{a.failed}</dd></div><div><dt>Usual time</dt><dd>{a.usual ? secs(a.usual) : l?.ok ? secs(l.ms) : '–'}</dd></div></dl>
      <div className="md-do"><button className="ax-alt" disabled={!!a.now} onClick={() => ask(w)}>Ask it now</button><small>{l ? `${l.person ? 'Last asked by a person' : 'Last check'} ${when(l.at).toLowerCase()}, ${l.ok ? `answered in ${secs(l.ms)}` : 'no answer'}.` : ''}{w === 'main' ? ' Uses your key.' : ''}</small></div></>}
  </section>;
}

/** Every model: does it answer, and does it get better. The work itself runs on the server. */
export function Models({ fail }: { fail: (e: string | null) => void }) {
  const [v, setV] = useState<View | null>(null), [lost, setLost] = useState(false), alive = useRef(true), busy = !!v && (!!v.ai.lite.now || !!v.ai.main.now);
  const load = useCallback(() => fetch('/api/admin/models').then((r) => (r.ok ? r.json() as Promise<View> : Promise.reject(new Error()))).then((j) => { if (alive.current) { setV(j); setLost(false); } }).catch(() => { if (alive.current) setLost(true); }), []);
  useEffect(() => { alive.current = true; void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, busy ? 1500 : 20_000); return () => { alive.current = false; clearInterval(t); }; }, [load, busy]);
  const ask = async (which: Which) => { const r = await post<View>('/api/admin/models/check', { which }); fail(r.ok ? null : r.error); if (r.ok) setV(r.data); };
  if (!v) return lost ? <Head title="Models"><p>The server did not answer. Trying again.</p></Head> : <div className="ax-wait" aria-busy />;
  const can = (['lite', 'main'] as const).filter((w) => v.ai[w].set && v.ai[w].last?.ok && v.ai[w].live?.up !== false).length, set = v.ai.lite.set || v.ai.main.set;
  return <><Head title={can ? 'The AI is answering' : !set ? 'No AI is set up' : v.ai.lite.last || v.ai.main.last ? 'The AI is not answering' : 'Checking the AI'}><p>{lost ? 'The server did not answer. Trying again.' : `Checked every hour.${v.mails && v.ai.lite.set ? ' You get an email if the free AI stops.' : ''}`}</p></Head>
    {v.days?.length ? <Report days={v.days} /> : null}
    {v.own ? <OwnWatch w={v.own} /> : null}
    {v.moves ? <Movement m={v.moves} /> : null}
    {v.chances?.length ? <Chances list={v.chances} /> : null}
    <Answer w="lite" a={v.ai.lite} ask={(w) => void ask(w)} /><Answer w="main" a={v.ai.main} ask={(w) => void ask(w)} />
    <div className="md-head"><h2>Learning</h2><p className="ad-note">Scores come from candles the model had not studied. Patterns, Trend and Movement keep a new version only when it is better.</p></div>
    {v.brains.map((b) => <BrainCard key={b.id} b={b} />)}
    {v.rules && <section className="md-card"><div className="md-top"><div><h3>Trade lessons</h3><p>Learns from how the bot’s paper trades end. Now uses {v.rules.best}.</p></div>{!v.rules.on && <span className="md-off">Off</span>}</div><dl className="ad-facts"><div><dt>Lessons</dt><dd>{v.rules.lessons.toLocaleString('en-US')}</dd></div><div><dt>Rules found</dt><dd>{v.rules.rules}</dd></div><div><dt>Ideas in test</dt><dd>{v.rules.tested}</dd></div></dl>{v.rules.events.length > 0 && <ul className="ad-list">{v.rules.events.map((e) => <li key={`${e.at}${e.text}`}><div><b>{e.text}</b><small>{date(e.at)}</small></div></li>)}</ul>}</section>}
    <section><h2>Latest lessons</h2>{v.steps.length ? <ul className="ad-list">{v.steps.slice(0, 12).map((s) => <li key={`${s.at}${s.id}${s.market}`}><div><b>{NAME[s.id]}{s.market ? `, ${s.market}` : ''}</b><small>{entries(s.n, ABOUT[s.id]!.studied)}. {s.better ? 'Better, kept.' : s.id === 'news' ? 'Measured again.' : s.id === 'price' ? 'Trained again.' : s.score === null ? 'Too early to judge.' : 'Not better, so the old one stays.'}</small></div><strong>{s.score === null ? '–' : pct(s.score)}</strong><time>{date(s.at) === date(Date.now()) ? clock(s.at) : date(s.at)}</time></li>)}</ul> : <p className="ad-note">Nothing yet. The first lessons start a few minutes after the server does.</p>}</section></>;
}
