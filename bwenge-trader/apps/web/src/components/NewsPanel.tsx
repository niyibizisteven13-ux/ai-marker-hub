import { useEffect, useState } from 'react';
import { newsLabels, newsMatters, specOf, untilText, type SymbolId } from '@bwenge/data';
import { ago, useMarkSeen, type News } from '../lib/markets.js';
import { AdLine } from './Access.js';
import { mdHm } from '../lib/tz.js';

/** Headlines as the server gets them, and the scheduled events that move this market. */
export function NewsPanel({ news, symbol }: { news: News | null; symbol: SymbolId }) {
  const [mine, setMine] = useState(false), [now, setNow] = useState(Date.now()), sp = specOf(symbol); useMarkSeen(news?.items[0]?.time);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  if (!news) return <div className="mk" data-testid="news"><p className="mk-note">News needs the live server.</p></div>;
  const events = news.events.filter((e) => e.time > now - 10 * 60_000 && (mine ? sp.events.includes(e.country) : e.impact === 'high')).slice(0, 4), items = news.items.filter((x) => !mine || newsMatters(x.tags, sp)).slice(0, 80);
  return (
    <div className="mk" data-testid="news">
      <div className="mk-views" role="group" aria-label="Show"><button className={!mine ? 'on' : ''} aria-pressed={!mine} onClick={() => setMine(false)}>All</button><button className={mine ? 'on' : ''} aria-pressed={mine} onClick={() => setMine(true)}>{sp.name}</button></div>
      {events.length > 0 && <ul className="nw-ev">{events.map((e) => <li key={`${e.time}${e.title}`} title={mdHm(e.time)}><b>{e.country}</b><span>{e.title}</span><small>{e.time > now ? untilText(e.time - now) : 'now'}</small></li>)}</ul>}
      <AdLine />
      {items.length === 0 ? <p className="mk-note">{mine ? `No ${sp.name} headlines yet.` : 'No headlines yet.'}</p> : <ul className="nw">{items.map((x) => { const tags = newsLabels(x.tags).slice(0, 3).map((t) => t.label), body = <><span className={x.level === 3 ? 'nw-t big' : 'nw-t'}>{x.title}</span><small><time dateTime={new Date(x.time).toISOString()}>{ago(x.time, now)}</time><span>{x.source}</span>{tags.length > 0 && <span>{tags.join(', ')}</span>}</small></>; return <li key={x.id}>{x.url ? <a href={x.url} target="_blank" rel="noopener noreferrer nofollow">{body}</a> : <div>{body}</div>}</li>; })}</ul>}
    </div>
  );
}
