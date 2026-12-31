import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon, Mark, type IconName } from '@bwenge/ui';
import { post } from '../lib/access.js';
import { Ads } from './admin/Ads.js';
import { AskHost, type AdSend, type Desk, type Send } from './admin/kit.js';
import { Money, Prices } from './admin/Money.js';
import { Models } from './admin/Models.js';
import { Answers } from './admin/Answers.js';
import { People } from './admin/People.js';
import { Activity, BotPage, Controls, System, Today, type Page } from './admin/Platform.js';
import '../access.css';
import '../markets.css';
import '../admin.css';

const PAGES: Array<[Page, string, IconName]> = [['today', 'Today', 'live'], ['money', 'Money', 'dollar'], ['people', 'People', 'list'], ['ads', 'Ads', 'external'], ['prices', 'Prices', 'scale'], ['models', 'Models', 'ai'], ['answers', 'Answers', 'book'], ['bot', 'Bot', 'bolt'], ['controls', 'Controls', 'sliders'], ['activity', 'Activity', 'clock'], ['system', 'System', 'layers']];
const here = (): Page => PAGES.find(([k]) => k === location.hash.slice(1))?.[0] ?? 'today';

/** The owner's desk, at /admin: money, people, ads, prices, the bot and every switch of the platform. */
export function Admin() {
  const [d, setD] = useState<Desk | null>(null), [shut, setShut] = useState(false), [error, setError] = useState<string | null>(null), [page, setPage] = useState<Page>(here), [more, setMore] = useState(false), word = useRef('');
  const go = (p: Page) => { if (p !== page) history.pushState(null, '', `#${p}`); setPage(p); setMore(false); setError(null); window.scrollTo(0, 0); };
  const load = useCallback(() => fetch(`/api/admin${word.current ? `?q=${encodeURIComponent(word.current)}` : ''}`).then(async (r) => { if (r.status === 401) location.replace('/login'); else if (r.ok) { setD(await r.json() as Desk); setError((e) => (e === LOST ? null : e)); } else if (r.status === 403) setShut(true); else setError(LOST); }).catch(() => setError(LOST)), []);
  useEffect(() => { document.title = 'Admin, Fidxtrade'; void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 30_000), pop = () => { setPage(here()); setMore(false); }; window.addEventListener('popstate', pop); return () => { clearInterval(t); window.removeEventListener('popstate', pop); }; }, [load]);
  const send: Send = async (path, body) => { const r = await post<Desk>(`/api/admin/${path}`, body); setError(r.ok ? null : r.error); if (!r.ok) return null; if (word.current) await load(); else setD(r.data); return r.data; }, ads: AdSend = async (path, body) => { const r = await post<{ added?: string }>(`/api/ads/${path}`, body); setError(r.ok ? null : r.error); if (r.ok) await load(); return r.ok ? r.data : null; };
  if (shut) return <main className="ad-shut"><Mark size={28} /><h1>This page is for the owner</h1><p>Sign out, then sign in with the admin email and password.</p><form method="post" action="/logout"><button className="ax-go">Sign in as admin</button></form><a href="/">Back to the charts</a></main>;
  const badge: Partial<Record<Page, number>> = { money: d?.waiting.length, ads: d?.ads?.ads.filter((a) => a.state === 'asked').length }, tab = ([k, w, icon]: (typeof PAGES)[number]) => <button key={k} className={page === k ? 'on' : ''} aria-current={page === k ? 'page' : undefined} onClick={() => go(k)}><Icon name={icon} size={18} /><span>{w}</span>{!!badge[k] && <em>{badge[k]}</em>}</button>;
  return <div className="ad"><AskHost />
    <nav className={`ad-nav${more ? ' open' : ''}`} aria-label="Admin"><a className="ad-brand" href="/" aria-label="Back to the charts"><Mark size={22} /><b>Fidxtrade</b></a>
      <div className="ad-first">{PAGES.slice(0, 4).map(tab)}<button className={`ad-morebtn${PAGES.slice(4).some(([k]) => k === page) ? ' on' : ''}`} aria-expanded={more} onClick={() => setMore(!more)}><Icon name="more" size={18} /><span>More</span></button></div>
      <div className="ad-rest">{PAGES.slice(4).map(tab)}</div>
      <div className="ad-out"><a href="/"><Icon name="candle" size={18} /><span>Charts</span></a><form method="post" action="/logout"><button><Icon name="x" size={18} /><span>Sign out</span></button></form></div></nav>
    {more && <div className="ad-veil" onClick={() => setMore(false)} aria-hidden />}
    <div className="ad-page">{error && <p className="aerr ad-err" role="alert">{error}</p>}
      {!d ? <div className="ax-wait" aria-busy /> : <main key={page}>{page === 'today' ? <Today d={d} send={send} go={go} /> : page === 'money' ? <Money d={d} send={send} /> : page === 'people' ? <People d={d} send={send} find={(q) => { if (word.current === q) return; word.current = q; void load(); }} /> : page === 'ads' ? <Ads d={d} send={ads} fail={setError} /> : page === 'prices' ? <Prices d={d} send={send} ads={ads} /> : page === 'models' ? <Models fail={setError} /> : page === 'answers' ? <Answers fail={setError} /> : page === 'bot' ? <BotPage /> : page === 'controls' ? <Controls d={d} send={send} /> : page === 'activity' ? <Activity d={d} /> : <System d={d} />}</main>}</div>
  </div>;
}
const LOST = 'Could not reach the server.';
