import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { authFetch } from '../utils/authFetch';
import { isMakdiveHost } from '../auth/makdiveHost';
import { attentionOf, hardestQuestion, summarizePercents, totalsOf, type ExamRow } from './dashboardMath';

/**
 * The Makdive dashboard. Every figure comes from the person's own exams (GET /api/exams, and /results for the class
 * statistics of one exam). Nothing is estimated or filled in: with no exams the page says so and offers the first step.
 */
// The class statistics hold marks, not percentages, so mean/median/highest are worked out here from each candidate's percent.
type Stats = {
  passRate: number | null; // percent, 0 to 100
  distribution: Array<{ from: number; to: number; count: number }>;
  questions: Array<{ number: string; marked: number; meanPercent: number | null }>;
  percents: number[];
};
type NbRow = { id: string; title: string; sources: number; updatedAt: string };

const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
  return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;
};
const pct = (n: number | null | undefined) => (n == null ? '–' : `${Math.round(n)}%`);

const ICONS: Record<string, ReactNode> = {
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /></>,
  file: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M9 13h6M9 17h6" /></>,
  book: <><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" /></>,
  plug: <><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></>,
  chat: <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />,
  plus: <path d="M12 5v14M5 12h14" />, right: <path d="M9 18l6-6-6-6" />,
};
const Ic = ({ n, s = 18 }: { n: keyof typeof ICONS; s?: number }) => <svg aria-hidden width={s} height={s} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{ICONS[n]}</svg>;
const Logo = ({ s = 26 }: { s?: number }) => <svg role="img" aria-label="Makdive" width={s} height={s} viewBox="0 0 64 64" fill="none"><path d="M11 42V12L32 54 53 12v30" stroke="currentColor" strokeWidth="7" strokeLinejoin="miter" /></svg>;

const NAV: Array<{ k: string; label: string; href: string; icon: keyof typeof ICONS }> = [
  { k: 'dash', label: 'Dashboard', href: '/dashboard', icon: 'grid' },
  { k: 'exams', label: 'Exams', href: '/exams', icon: 'file' },
  { k: 'nb', label: 'Notebooks', href: '/notebooks', icon: 'book' },
  { k: 'connect', label: 'Connect', href: '/connect', icon: 'plug' },
];

const CSS = `
.dz{--bg:#f5f5f7;--card:#fff;--ink:#1d1d1f;--mute:#6e6e73;--line:#e5e5ea;--fill:#ececf0;--green:#10a37f;--amber:#c77700;--red:#d93025;--ring:#e5e5ea;
position:fixed;inset:0;z-index:40;overflow-y:auto;overflow-x:hidden;background:var(--bg);color:var(--ink);font:15px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text","Inter","Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
@media(prefers-color-scheme:dark){.dz{--bg:#000;--card:#111113;--ink:#f5f5f7;--mute:#98989d;--line:#232326;--fill:#1c1c1e;--ring:#2c2c2e}}
.dz *{box-sizing:border-box}.dz a{color:inherit;text-decoration:none}
.dz a.dz-btn{color:var(--bg)}.dz a.dz-btn.ghost{color:var(--ink)}
.dz-side{display:none}
.dz-main{max-width:1040px;margin:0 auto;padding:24px 20px calc(96px + env(safe-area-inset-bottom))}
.dz-top{display:flex;align-items:center;gap:12px;margin-bottom:22px}
.dz-top h1{font-size:30px;letter-spacing:-.04em;margin:0;font-weight:700}
.dz-top .r{margin-left:auto}
.dz-btn{width:fit-content;display:inline-flex;align-items:center;gap:8px;min-height:40px;padding:0 18px;border-radius:999px;background:var(--ink);color:var(--bg);font-weight:600;font-size:14px;border:0;cursor:pointer}
.dz-btn.ghost{background:transparent;color:var(--ink);border:1px solid var(--line)}
.dz-card{background:var(--card);border-radius:22px;padding:22px;border:1px solid transparent}
@media(prefers-color-scheme:dark){.dz-card{border-color:var(--line)}}
.dz-hero{display:flex;gap:22px;align-items:center;flex-wrap:wrap}
.dz-hero .t{flex:1;min-width:230px}
.dz-hero .n{font-size:clamp(40px,8vw,64px);line-height:1;letter-spacing:-.05em;font-weight:700}
.dz-hero .s{color:var(--mute);margin-top:8px;font-size:17px}
.dz-tiles{display:grid;gap:12px;grid-template-columns:repeat(2,1fr);margin:12px 0}
.dz-tile{background:var(--card);border-radius:18px;padding:16px 18px}
@media(prefers-color-scheme:dark){.dz-tile{border:1px solid var(--line)}}
.dz-tile b{display:block;font-size:30px;letter-spacing:-.04em;line-height:1.1}.dz-tile span{color:var(--mute);font-size:13px}
.dz h2{font-size:19px;letter-spacing:-.02em;margin:0 0 14px;font-weight:650}
.dz-sec{margin-top:26px}
.dz-list{list-style:none;margin:0;padding:0}
.dz-list li+li{border-top:1px solid var(--line)}
.dz-row{display:flex;align-items:center;flex-wrap:wrap;gap:8px 12px;padding:14px 4px;min-height:56px}
.dz-row .m{flex:1 1 160px;min-width:0}.dz-row .m b{display:block;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dz-row .m span{color:var(--mute);font-size:13px}
.dz-chip{display:inline-block;border-radius:999px;padding:3px 10px;font-size:12px;font-weight:600;white-space:nowrap}
.dz-chip.a{background:color-mix(in srgb,var(--amber) 15%,transparent);color:var(--amber)}
.dz-chip.g{background:color-mix(in srgb,var(--green) 15%,transparent);color:var(--green)}
.dz-chip.n{background:var(--fill);color:var(--mute)}
.dz-bar{height:6px;border-radius:99px;background:var(--fill);overflow:hidden;min-width:70px}.dz-bar i{display:block;height:100%;background:var(--green);border-radius:99px}
.dz-cols{display:grid;gap:12px;grid-template-columns:minmax(0,1fr)}
.dz-dist{display:flex;align-items:flex-end;gap:6px;height:130px;margin:6px 0 8px}
.dz-dist div{flex:1;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;height:100%;gap:4px;font-size:11px;color:var(--mute)}
.dz-dist i{display:block;width:100%;border-radius:6px 6px 2px 2px;background:var(--green);min-height:3px}
.dz-dist i.z{background:var(--fill)}
.dz-axis{display:flex;justify-content:space-between;color:var(--mute);font-size:12px}
.dz-kv{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:16px}
.dz-kv b{display:block;font-size:20px;letter-spacing:-.03em}.dz-kv span{color:var(--mute);font-size:12px}
.dz-empty{text-align:center;padding:34px 12px;color:var(--mute)}.dz-empty b{display:block;color:var(--ink);font-size:19px;margin-bottom:6px;letter-spacing:-.02em}
.dz-skel{height:96px;border-radius:22px;background:var(--fill);animation:dzp 1.2s infinite alternate}
@keyframes dzp{to{opacity:.55}}
.dz-tabs{position:fixed;left:0;right:0;bottom:0;display:flex;justify-content:space-around;background:color-mix(in srgb,var(--bg) 85%,transparent);backdrop-filter:saturate(180%) blur(20px);-webkit-backdrop-filter:saturate(180%) blur(20px);border-top:1px solid var(--line);padding:8px 6px calc(8px + env(safe-area-inset-bottom));z-index:3}
.dz-tabs a{display:flex;flex-direction:column;align-items:center;gap:3px;font-size:11px;color:var(--mute);min-width:64px;min-height:44px;justify-content:center}
.dz-tabs a.on{color:var(--ink)}
.dz a:focus-visible,.dz button:focus-visible{outline:2px solid var(--green);outline-offset:2px}
@media(min-width:900px){
 .dz-side{display:flex;position:fixed;top:0;bottom:0;left:0;width:236px;flex-direction:column;padding:26px 14px;gap:4px;border-right:1px solid var(--line);background:var(--bg)}
 .dz-side a.dz-brand{display:flex;align-items:center;gap:9px;font-weight:600;font-size:19px;letter-spacing:-.03em;padding:0 12px 22px}
 .dz-side a{display:flex;align-items:center;gap:12px;padding:10px 12px;border-radius:12px;color:var(--mute);font-weight:500}
 .dz-side a.dz-brand{color:var(--ink);background:none;border:0;border-radius:0}.dz-side a.dz-brand svg{border:0;background:none;padding:0;border-radius:0;box-shadow:none}
 .dz-side a:hover{background:var(--fill);color:var(--ink)}.dz-side a.on{background:var(--fill);color:var(--ink)}
 .dz-side .sp{flex:1}
 .dz-main{margin-left:236px;max-width:none;padding:36px 40px 60px}.dz-main>*{max-width:980px}
 .dz-tabs{display:none}
 .dz-tiles{grid-template-columns:repeat(4,1fr)}
 .dz-cols{grid-template-columns:minmax(0,1.25fr) minmax(0,1fr)}
}
@media(prefers-reduced-motion:reduce){.dz-skel{animation:none}}
`;

function Ring({ done, total }: { done: number; total: number }) {
  const r = 52, c = 2 * Math.PI * r, p = total ? Math.min(1, done / total) : 0;
  return (
    <svg width="132" height="132" viewBox="0 0 132 132" role="img" aria-label={total ? `${done} of ${total} papers marked` : 'No papers yet'}>
      <circle cx="66" cy="66" r={r} fill="none" stroke="var(--ring)" strokeWidth="12" />
      <circle cx="66" cy="66" r={r} fill="none" stroke="var(--green)" strokeWidth="12" strokeLinecap="round" strokeDasharray={`${c * p} ${c}`} transform="rotate(-90 66 66)" />
      <text x="66" y="74" textAnchor="middle" fontSize="26" fontWeight="700" fill="currentColor">{total ? `${Math.round(p * 100)}%` : '–'}</text>
    </svg>
  );
}

export default function DashboardPage({ onBack }: { onBack?: () => void }) {
  const [exams, setExams] = useState<ExamRow[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [nbs, setNbs] = useState<NbRow[] | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [stats, setStats] = useState<Stats | null | 'loading'>(null);

  const load = useCallback(() => {
    setFailed(false);
    authFetch('/api/exams').then(async (r) => { if (!r.ok) throw new Error(); const j = await r.json(); setExams(j.exams ?? []); }).catch(() => { setExams([]); setFailed(true); });
    authFetch('/api/notebooks').then(async (r) => (r.ok ? r.json() : null)).then((j) => setNbs(j?.notebooks ?? [])).catch(() => setNbs([]));
  }, []);
  useEffect(load, [load]);

  const withMarks = useMemo(() => (exams ?? []).filter((e) => e.marked > 0), [exams]);
  useEffect(() => { if (!pick && withMarks.length) setPick(withMarks[0].examId); }, [withMarks, pick]);
  useEffect(() => {
    if (!pick) { setStats(null); return; }
    let live = true; setStats('loading');
    authFetch(`/api/exams/${encodeURIComponent(pick)}/results`).then(async (r) => (r.ok ? r.json() : null)).then((j) => { if (live) setStats(j?.statistics ? { passRate: j.statistics.passRate, distribution: j.statistics.distribution, questions: j.statistics.questions, percents: (j.candidates ?? []).map((c: { percent: number }) => c.percent).filter((x: unknown) => typeof x === 'number') } : null); }).catch(() => { if (live) setStats(null); });
    return () => { live = false; };
  }, [pick]);

  const t = useMemo(() => totalsOf(exams ?? []), [exams]);
  const attention = useMemo(() => attentionOf(exams ?? []), [exams]);

  const loading = exams === null;
  const hero = t.waiting ? { n: t.waiting, label: t.waiting === 1 ? 'paper waiting to be marked' : 'papers waiting to be marked' }
    : t.review ? { n: t.review, label: t.review === 1 ? 'paper needs your check' : 'papers need your check' }
    : { n: 0, label: '' };
  const target = attention[0]?.e.examId;
  const maxBin = stats && stats !== 'loading' ? Math.max(1, ...stats.distribution.map((d) => d.count)) : 1;
  const done = stats && stats !== 'loading' ? stats : null;
  const hardest = done ? hardestQuestion(done.questions) : undefined;
  const sum = done ? summarizePercents(done.percents) : null;

  return (
    <div className="dz">
      <style>{CSS}</style>
      <aside className="dz-side" aria-label="Main">
        <a className="dz-brand" href="/dashboard"><Logo />makdive</a>
        {NAV.map((n) => <a key={n.k} href={n.href} className={n.k === 'dash' ? 'on' : ''} aria-current={n.k === 'dash' ? 'page' : undefined}><Ic n={n.icon} />{n.label}</a>)}
        <span className="sp" />
        {!isMakdiveHost() && <a href="/chat" onClick={onBack ? (e) => { e.preventDefault(); onBack(); } : undefined}><Ic n="chat" />Chat</a>}
      </aside>

      <main className="dz-main">
        <div className="dz-top">
          <h1>Dashboard</h1>
          <div className="r"><a className="dz-btn" href="/mark"><Ic n="plus" s={16} />New exam</a></div>
        </div>

        {failed && <div className="dz-card" role="alert" style={{ marginBottom: 12 }}>Couldn&rsquo;t load your exams. <button className="dz-btn ghost" style={{ marginLeft: 10 }} onClick={load}>Try again</button></div>}

        {loading ? <div className="dz-skel" aria-busy="true" /> : (exams ?? []).length === 0 && !failed ? (
          <section className="dz-card dz-empty"><b>No exams yet</b>Add a question paper and your marking scheme, then the scripts.<div style={{ marginTop: 18 }}><a className="dz-btn" href="/mark"><Ic n="plus" s={16} />Create your first exam</a></div></section>
        ) : (
          <>
            <section className="dz-card dz-hero">
              <Ring done={t.marked} total={t.candidates} />
              <div className="t">
                {hero.n ? <><div className="n">{hero.n}</div><div className="s">{hero.label}</div></> : <><div className="n" style={{ fontSize: 'clamp(30px,6vw,44px)' }}>You&rsquo;re up to date.</div><div className="s">Nothing is waiting to be marked or checked.</div></>}
                {target && hero.n ? <div style={{ marginTop: 18 }}><a className="dz-btn" href={`/exams/${target}/review`}>{t.waiting ? 'Open exam' : 'Review now'} <Ic n="right" s={16} /></a></div> : null}
              </div>
            </section>

            <div className="dz-tiles">
              <div className="dz-tile"><b>{t.waiting}</b><span>To mark</span></div>
              <div className="dz-tile"><b>{t.review}</b><span>To check</span></div>
              <div className="dz-tile"><b>{t.marked}</b><span>Marked</span></div>
              <div className="dz-tile"><b>{t.released}</b><span>Released</span></div>
            </div>

            <div className="dz-cols dz-sec">
              <section className="dz-card" aria-labelledby="dz-att">
                <h2 id="dz-att">Needs you</h2>
                {attention.length === 0 ? <div className="dz-empty" style={{ padding: '18px 0' }}>Nothing right now.</div> : (
                  <ul className="dz-list">
                    {attention.slice(0, 6).map(({ e, waiting, ready }) => (
                      <li key={e.examId}><a className="dz-row" href={`/exams/${e.examId}/review`}>
                        <span className="m"><b>{e.title}</b><span>{ago(e.updatedAt)} ago</span></span>
                        {waiting > 0 && <span className="dz-chip n">{waiting} to mark</span>}
                        {e.needsReview > 0 && <span className="dz-chip a">{e.needsReview} to check</span>}
                        {ready > 0 && <span className="dz-chip g">{ready} ready</span>}
                        <Ic n="right" s={16} />
                      </a></li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="dz-card" aria-labelledby="dz-res">
                <h2 id="dz-res">Results</h2>
                {withMarks.length === 0 ? <div className="dz-empty" style={{ padding: '18px 0' }}>Results appear here once papers are marked.</div> : (
                  <>
                    {withMarks.length > 1 && (
                      <select aria-label="Exam" value={pick ?? ''} onChange={(e) => setPick(e.target.value)} style={{ width: '100%', minHeight: 40, borderRadius: 12, border: '1px solid var(--line)', background: 'var(--card)', color: 'var(--ink)', padding: '0 12px', marginBottom: 12 }}>
                        {withMarks.map((e) => <option key={e.examId} value={e.examId}>{e.title}</option>)}
                      </select>
                    )}
                    {stats === 'loading' ? <div className="dz-skel" style={{ height: 150 }} /> : !stats ? <div className="dz-empty" style={{ padding: '18px 0' }}>Couldn&rsquo;t load these results.</div> : (
                      <>
                        <div className="dz-dist" role="img" aria-label={`Score distribution: ${stats.distribution.map((d) => `${d.from} to ${d.to} percent, ${d.count}`).join('; ')}`}>
                          {stats.distribution.map((d) => <div key={d.from}><span>{d.count || ''}</span><i className={d.count ? '' : 'z'} style={{ height: `${Math.max(3, (d.count / maxBin) * 100)}%` }} /></div>)}
                        </div>
                        <div className="dz-axis"><span>0%</span><span>100%</span></div>
                        <div className="dz-kv">
                          <div><b>{pct(sum?.mean)}</b><span>Average</span></div>
                          <div><b>{pct(sum?.median)}</b><span>Median</span></div>
                          <div><b>{pct(stats.passRate)}</b><span>Passed</span></div>
                          <div><b>{pct(sum?.max)}</b><span>Highest</span></div>
                        </div>
                        {hardest && <p style={{ margin: '16px 0 0', color: 'var(--mute)', fontSize: 14 }}>Hardest: question {hardest.number}, averaging {Math.round(hardest.meanPercent as number)}%.</p>}
                      </>
                    )}
                  </>
                )}
              </section>
            </div>

            <section className="dz-card dz-sec" aria-labelledby="dz-all">
              <h2 id="dz-all">All exams</h2>
              <ul className="dz-list">
                {(exams ?? []).map((e) => (
                  <li key={e.examId}><a className="dz-row" href={`/exams/${e.examId}/review`}>
                    <span className="m"><b>{e.title}</b><span>{e.marked} of {e.candidates} marked · {e.released} released · {ago(e.updatedAt)} ago</span></span>
                    {e.externalAi && <span className="dz-chip n">Your AI</span>}
                    <span className="dz-bar" aria-hidden style={{ width: 90 }}><i style={{ width: `${e.candidates ? Math.round((e.marked / e.candidates) * 100) : 0}%` }} /></span>
                    <Ic n="right" s={16} />
                  </a></li>
                ))}
              </ul>
            </section>
          </>
        )}

        <div className="dz-cols dz-sec">
          <section className="dz-card" aria-labelledby="dz-nb">
            <h2 id="dz-nb">Notebooks</h2>
            {nbs === null ? <div className="dz-skel" style={{ height: 60 }} /> : nbs.length === 0 ? <div className="dz-empty" style={{ padding: '12px 0' }}>No notebooks yet.<div style={{ marginTop: 14 }}><a className="dz-btn ghost" href="/notebooks">Open notebooks</a></div></div> : (
              <ul className="dz-list">{nbs.slice(0, 4).map((n) => <li key={n.id}><a className="dz-row" href="/notebooks"><span className="m"><b>{n.title}</b><span>{n.sources} {n.sources === 1 ? 'source' : 'sources'} · {ago(n.updatedAt)} ago</span></span><Ic n="right" s={16} /></a></li>)}</ul>
            )}
          </section>
          <section className="dz-card" aria-labelledby="dz-ai">
            <h2 id="dz-ai">Your AI</h2>
            <p style={{ margin: '0 0 16px', color: 'var(--mute)' }}>Mark with your own Claude or ChatGPT. You allow each exam.</p>
            <a className="dz-btn ghost" href="/connect">Connect</a>
          </section>
        </div>
      </main>

      <nav className="dz-tabs" aria-label="Main">
        {NAV.map((n) => <a key={n.k} href={n.href} className={n.k === 'dash' ? 'on' : ''} aria-current={n.k === 'dash' ? 'page' : undefined}><Ic n={n.icon} s={22} />{n.label}</a>)}
      </nav>
    </div>
  );
}
