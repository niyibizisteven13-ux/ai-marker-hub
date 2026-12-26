import { Icon } from '@bwenge/ui';
import { px } from '../lib/markets.js';
import { EmptyState } from './EmptyState.js';
import { useBrief, useMemory } from '../lib/useBrief.js';
import { Skeleton } from './Skeleton.js';
import { dayHm } from '../lib/tz.js';

const when = dayHm;
const ago = (t: number) => { const m = Math.max(0, Math.round((Date.now() - t) / 60_000)); return m < 60 ? `${m}m` : m < 1440 ? `${Math.round(m / 60)}h` : `${Math.round(m / 1440)}d`; };
const R = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`;

export function BriefPanel({ onAnalyse, symbol = 'XAUUSD' }: { onAnalyse?: () => void; symbol?: string }) {
  const r2 = (n: number) => px(symbol, n); const { data, error, retry } = useBrief(symbol); const mem = useMemory(symbol), q = symbol === 'XAUUSD' ? '' : `symbol=${symbol}`;
  if (!data) return <div className="stack" data-testid="brief">{error ? <EmptyState icon="news" title="The brief did not load" hint="The server may be busy or starting. Nothing is lost." action="Try again" onAction={retry} /> : <Skeleton cards={4} label="Loading the brief" />}</div>;
  const b = data.brief, e = data.edge, rv = data.review, ap = data.autopilot, n = data.news, good = e?.items.filter((i) => i.verdict === 'good').slice(0, 3) ?? [], weak = [...(e?.items.filter((i) => i.verdict === 'weak') ?? [])].reverse().slice(0, 3);
  return (
    <div className="stack" data-testid="brief">
      {onAnalyse && <button className="btwatch" onClick={onAnalyse}><Icon name="sparkle" size={16} /> Analyse the week</button>}
      {rv && <div className="card"><h4><Icon name="list" size={14} />Evening review · {rv.day}</h4><div className="reviewtext">{rv.text.split(/\n+/).map((l, i) => <p key={i}>{l}</p>)}</div><p className="tiny">Written from the day's facts. Suggestions only; nothing is changed for you.</p></div>}
      {ap && ap.enabled && <div className="card"><h4><Icon name="bolt" size={14} />Autonomous agent</h4>
        <p className="tiny" style={{ margin: '0 0 6px' }}>{ap.score.trades === 0 ? 'No finished trades yet.' : `Its own paper trades: ${ap.score.trades}, win rate ${Math.round(ap.score.winRate * 100)}%, average ${ap.score.avgR >= 0 ? '+' : ''}${ap.score.avgR.toFixed(2)}R${ap.score.reliable ? '' : ' (too few to trust)'}`} · {ap.runsToday} of {ap.cap} runs today</p>
        {ap.notes.length === 0 && <p className="tiny">It wakes at session opens, after big US news and on new signals.</p>}
        {ap.notes.slice(0, 3).map((n, i) => <div key={i} className="hrow"><span><b>{n.question}</b>{n.plan && <> · <span className={n.plan.direction === 'long' ? 'up' : 'down'}>{n.plan.direction === 'long' ? 'BUY' : 'SELL'} {r2(n.plan.entry)}</span></>}</span><span>{n.error ? `Failed: ${n.error}` : n.answer}</span><em>{new Date(n.at).toISOString().slice(5, 16).replace('T', ' ')} UTC</em></div>)}
      </div>}
      <div className="card"><h4><Icon name="clock" size={14} />This week</h4>
        {b ? <>
          <div className="kv"><span>Opened<b>{b.weekOpen !== null ? r2(b.weekOpen) : '–'}</b></span>{symbol === 'XAUUSD' ? <span>Gap<b className={(b.gap ?? 0) >= 0 ? 'up' : 'down'}>{b.gap !== null ? `${b.gap >= 0 ? '+' : ''}${r2(b.gap)}` : '–'}</b></span> : <span>Week change<b className={(b.price ?? 0) >= (b.weekOpen ?? 0) ? 'up' : 'down'}>{b.price !== null && b.weekOpen !== null ? `${b.price >= b.weekOpen ? '+' : ''}${r2(b.price - b.weekOpen)}` : '–'}</b></span>}<span>Range<b>{b.rangeSoFar ? `${r2(b.rangeSoFar.low)}–${r2(b.rangeSoFar.high)}` : '–'}</b></span><span>Daily ATR<b>{b.dailyAtr !== null ? r2(b.dailyAtr) : '–'}</b></span></div>
          <div className="lvls">{b.levels.map((l) => <span key={l.label} className="tag">{l.label} <b>{r2(l.price)}</b></span>)}</div>
        </> : <p className="tiny">The brief is built when the data is ready.</p>}
      </div>
      {data.radar && <div className="card" data-testid="radar"><h4><Icon name="eye" size={14} />World radar</h4>
        <div className="kv"><span>News heat<b className={data.radar.heat === 'hot' ? 'down' : data.radar.heat === 'active' ? '' : 'muted'}>{data.radar.heat[0]!.toUpperCase() + data.radar.heat.slice(1)}</b></span><span>Leans<b className={data.radar.tilt === 'up' ? 'up' : data.radar.tilt === 'down' ? 'down' : 'muted'}>{{ up: 'Up', down: 'Down', mixed: 'Mixed', none: 'No clear lean' }[data.radar.tilt]}</b></span></div>
        <div className="lvls">{data.radar.themes.length ? data.radar.themes.map((t) => <span key={t.id} className="tag">{t.label} <b>{t.count}</b></span>) : <span className="tiny">Nothing market-moving in the headlines.</span>}</div>
        {data.radar.top.slice(0, 3).map((h, i) => <div key={i} className="hrow"><span>{h.title}</span><em>{h.label} · {ago(h.time)}</em></div>)}
        <p className="tiny">Read from {data.radar.headlines} headlines by keyword. A hint, not a signal: it never trades.</p>
      </div>}
      <div className="card"><h4><Icon name="news" size={14} />News</h4>
        {n.upcoming.length > 0 ? n.upcoming.slice(0, 6).map((x, i) => <div key={i} className="nrow"><span className="dot gold" /><b>{x.title}</b><em>{when(x.time)}</em>{(x.forecast || x.previous) && <small>forecast {x.forecast ?? '–'} · previous {x.previous ?? '–'}</small>}</div>) : <p className="tiny">{n.state === 'ok' ? 'No big US events coming.' : 'News feed unavailable.'}</p>}
        {n.headlines.slice(0, 5).map((h, i) => <div key={i} className="hrow"><span>{h.title}</span><em>{h.source || 'news'} · {ago(h.time)}</em></div>)}
      </div>
      <div className="card" data-testid="memory"><h4><Icon name="scale" size={14} />Signal memory</h4>
        {mem && (mem.size > 0 || (mem.moves?.size ?? 0) > 0) ? <>
          {mem.moves && mem.moves.size > 0 && <div className="strow"><b style={{ minWidth: 0, flex: 1 }}>Every possible buy and sell</b><span className="sub">{Math.round((mem.moves.wins / mem.moves.size) * 100)}% won</span><em>{mem.moves.size}</em></div>}
          {mem.size > 0 && <div className="strow"><b style={{ minWidth: 0, flex: 1 }}>Engine signals{mem.bySource?.live ? ` (${mem.bySource.live} live)` : ''}</b><span className="sub">{mem.wins} won</span><em>{mem.size}</em></div>}
          {[mem.moves, mem].map((k, i) => k?.check && k.size > 0 && <p key={i} className="tiny"><span className={`dot ${k.check.verdict === 'helps' ? '' : 'gold'}`} style={k.check.verdict === 'helps' ? { background: 'var(--green)' } : undefined} /> {i === 0 ? 'All entries: ' : 'Signals: '}{k.check.text}</p>)}
          <p className="tiny">The agent compares each new setup with the most similar past ones, winners and losers alike, and every stored move keeps the reason it was taken. Updated {ago(Math.max(mem.builtAt, mem.moves?.builtAt ?? 0))} ago.</p>
          <div className="row" style={{ gap: 8, marginTop: 6, flexWrap: 'wrap' }}><a className="btn" href={`/api/memory/export.csv${q ? `?${q}` : ''}`} download>Signals</a><a className="btn" href={`/api/memory/export.csv?won=1${q ? `&${q}` : ''}`} download>Winners only</a>{mem.moves && mem.moves.size > 0 && <a className="btn" href={`/api/memory/export.csv?book=moves${q ? `&${q}` : ''}`} download>All entries</a>}</div>
        </> : <p className="tiny">{mem?.building || mem?.moves?.building ? 'Building from the year of history…' : 'Builds itself once the year of history has downloaded.'}</p>}
      </div>
      <div className="card"><h4><Icon name="scale" size={14} />What worked</h4>
        {e ? <>
          {good.length === 0 && weak.length === 0 && <p className="tiny">Nothing has a proven edge yet ({e.trades} trades in {e.days} days).</p>}
          {good.map((i) => <div key={i.key} className="strow"><span className="dot" style={{ background: 'var(--green)' }} /><b style={{ minWidth: 0, flex: 1 }}>{i.label}</b><span className="sub">{i.trades}</span><em className="up">{R(i.avgR)}</em></div>)}
          {weak.map((i) => <div key={i.key} className="strow"><span className="dot" style={{ background: 'var(--red)' }} /><b style={{ minWidth: 0, flex: 1 }}>{i.label}</b><span className="sub">{i.trades}</span><em className="down">{R(i.avgR)}</em></div>)}
          <p className="tiny">Last {e.days} days · only 30+ trades are judged.</p>
        </> : <p className="tiny">Needs the year of history. It builds itself once it has downloaded.</p>}
      </div>
    </div>
  );
}
