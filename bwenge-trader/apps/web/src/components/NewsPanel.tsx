import { useEffect, useState, type ReactNode } from 'react';
import { isSymbolId, newsLabels, newsMatters, specOf, untilText, type SymbolId } from '@bwenge/data';
import { Icon } from '@bwenge/ui';
import { ago, sidePct, useMarkSeen, type MarketRow, type News, type Moved, type NewsEvent, type NewsItem } from '../lib/markets.js';
import { mdHm } from '../lib/tz.js';
import { AdLine } from './Access.js';
import { useAccess } from '../lib/access.js';
import { Moves, ReleaseCard } from './ReleaseCard.js';

const HOUR = 3_600_000;
/** The release worth showing in full: one that just came out, else the biggest one of the next days. */
export const mainRelease = (events: NewsEvent[], now: number): NewsEvent | null => {
  const known = events.filter((e) => e.about), out = known.filter((e) => e.time <= now && e.time > now - 18 * HOUR && e.about!.rank === 1 && (e.about!.actual !== undefined || e.time > now - HOUR / 2)).sort((a, b) => b.time - a.time)[0], soon = known.filter((e) => e.time > now);
  return out ?? [1, 2, 3].flatMap((r) => soon.filter((e) => e.about!.rank === r).sort((a, b) => a.time - b.time))[0] ?? null;
};

const Day = ({ v }: { v: number[] }) => { const lo = Math.min(...v), hi = Math.max(...v); return <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden><path d={v.map((n, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * 100).toFixed(1)} ${(28 - ((n - lo) / (hi - lo || 1)) * 26).toFixed(1)}`).join('')} fill="none" stroke="#fff" strokeWidth="1.4" vectorEffect="non-scaling-stroke" /></svg>; };
const SHOWN = 'bwenge.release', WEEK = 168 * HOUR;
const cardDue = () => { try { const t = Number(localStorage.getItem(SHOWN)), ago = Date.now() - t; return !t || ago >= WEEK || ago < 0; } catch { return true; } };
const cardShown = () => { try { localStorage.setItem(SHOWN, String(Date.now())); } catch { /* private window */ } };

/** The story's own picture. Without one, the market it is about: its real line of the last day. */
function Picture({ x, rows, big }: { x: NewsItem; rows: MarketRow[] | null; big?: boolean }) {
  const [gone, setGone] = useState(false), id = x.tags.find((t): t is SymbolId => isSymbolId(t)), row = id && rows?.find((r) => r.id === id && r.spark.length > 5);
  if (x.pic && !gone) return <span className="ns-pic"><img src={`/api/news/pic/${encodeURIComponent(x.id)}`} alt="" loading={big ? 'eager' : 'lazy'} decoding="async" onError={() => setGone(true)} /></span>;
  return row && !big ? <span className="ns-pic chart"><b>{specOf(row.id).name}</b><Day v={row.spark} />{row.change !== null && <small className={row.change >= 0 ? 'up' : 'down'}>{sidePct(row.change)}</small>}</span> : null;
}
/** What the AI expects a story to do, in one line. */
const Read = ({ x }: { x: NewsItem }) => (x.read?.moves.length ? <span className="ns-read" title="Read by AI. It can be wrong."><Icon name="ai" size={13} /><Moves moves={x.read.moves} />{x.read.why && <em>{x.read.why}</em>}{x.read.past && <em> · {specOf(x.read.past.symbol).name} moved {x.read.past.size.toFixed(1)}× the usual, {x.read.past.n} times seen</em>}</span> : null);
const Open = ({ x, className, children }: { x: NewsItem; className: string; children: ReactNode }) => (x.url ? <a className={className} href={x.url} target="_blank" rel="noopener noreferrer nofollow">{children}</a> : <div className={className}>{children}</div>);

/** Markets that went much further than usual today, each with the reason found in the news. */
function Why({ list, now }: { list: Moved[]; now: number }) {
  return <section className="ns-why" aria-label="Why it moved"><h3>Why it moved</h3><ul>{list.map((m) => { const inside = <><b>{specOf(m.symbol).name}</b><span className={m.pct > 0 ? 'up' : 'down'}>{sidePct(m.pct)}</span><time dateTime={new Date(m.at).toISOString()}>{ago(m.at, now)}</time><p>{m.with ? `With ${specOf(m.with).name}` : m.why ?? 'No clear reason yet'}{m.sure === 'possible' && <small> possible</small>}</p></>; return <li key={m.id}>{m.url ? <a href={m.url} target="_blank" rel="noopener noreferrer nofollow">{inside}</a> : <div>{inside}</div>}</li>; })}</ul></section>;
}
/** Headlines as the server gets them, with their pictures and what they may move, and the scheduled numbers markets wait for. */
export function NewsPanel({ news, symbol, rows }: { news: News | null; symbol: SymbolId; rows: MarketRow[] | null }) {
  const [mine, setMine] = useState(false), [now, setNow] = useState(Date.now()), [pick, setPick] = useState<string | null>(null), sp = specOf(symbol); useMarkSeen(news?.items[0]?.time);
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 15_000); return () => clearInterval(t); }, []);
  if (!news) return <div className="mk" data-testid="news"><p className="mk-note">No news yet.</p></div>;
  const key = (e: NewsEvent) => `${e.time}${e.title}`, events = news.events.filter((e) => e.time > now - 18 * HOUR && (mine ? sp.events.includes(e.country) : e.impact === 'high' || !!e.about)), main = events.find((e) => key(e) === pick && e.about) ?? mainRelease(events, now), name = (e: NewsEvent) => e.about?.name ?? e.title;
  // For someone in their first month the full card opens by itself once a week, and is gone the next time News is opened. After that a tap on its line in the list opens it.
  const fresh = !!useAccess()?.fresh, [due] = useState(cardDue), full = !!main && (key(main) === pick || (fresh && due && !pick)); useEffect(() => { if (full && due) cardShown(); }, [full, due]);
  // Several speeches or numbers with one name are one line: the next of them.
  const next = [...(main && !full ? [main] : []), ...events.filter((e) => e !== main && e.time > now - 10 * 60_000)].filter((e, i, all) => !(full && name(e) === name(main!)) && all.findIndex((x) => name(x) === name(e) && x.country === e.country) === i).slice(0, 4);
  const items = news.items.filter((x) => !mine || newsMatters(x.tags, sp)).slice(0, 80), lead = items.slice(0, 6).find((x) => x.pic && x.level === 3) ?? items.slice(0, 6).find((x) => x.pic) ?? null, list = items.filter((x) => x !== lead);
  const moved = (news.moved ?? []).filter((m) => !mine || m.symbol === symbol).slice(0, 4);
  const foot = (x: NewsItem) => <small className="ns-foot"><time dateTime={new Date(x.time).toISOString()}>{ago(x.time, now)}</time><span>{x.source}</span>{!x.read?.moves.length && newsLabels(x.tags).slice(0, 2).map((t) => <span key={t.label}>{t.label}</span>)}</small>;
  const story = (x: NewsItem) => <li key={x.id}><Open x={x} className="ns"><span className="ns-text"><span className={x.level === 3 ? 'ns-t big' : 'ns-t'}>{x.title}</span><Read x={x} />{foot(x)}</span><Picture x={x} rows={rows} /></Open></li>;
  return (
    <div className="mk nws" data-testid="news">
      <div className="mk-views" role="group" aria-label="Show"><button className={!mine ? 'on' : ''} aria-pressed={!mine} onClick={() => setMine(false)}>All</button><button className={mine ? 'on' : ''} aria-pressed={mine} onClick={() => setMine(true)}>{sp.name}</button></div>
      {lead && <Open x={lead} className="ns-lead"><Picture x={lead} rows={rows} big /><h2>{lead.title}</h2><Read x={lead} />{foot(lead)}</Open>}
      {moved.length > 0 && <Why list={moved} now={now} />}
      {(main || next.length > 0) && <section className="ns-cal" aria-label="Coming up">{main && full && <ReleaseCard key={key(main)} e={main} now={now} />}
        {next.length > 0 && <ul>{next.map((e) => { const inside = <><b>{e.country}</b><span>{e.about?.name ?? e.title}</span><small title={mdHm(e.time)}>{e.time > now ? untilText(e.time - now) : 'out'}</small></>; return <li key={key(e)}>{e.about ? <button onClick={() => setPick(key(e))}>{inside}</button> : <div>{inside}</div>}</li>; })}</ul>}</section>}
      {items.length === 0 ? <><AdLine big /><p className="mk-note">{mine ? `No ${sp.name} headlines yet.` : 'No headlines yet.'}</p></> : <><ul className="nsl">{list.slice(0, 3).map(story)}</ul><AdLine big /><ul className="nsl">{list.slice(3).map(story)}</ul></>}
    </div>
  );
}
