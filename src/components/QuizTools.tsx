import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CircleCheck, Download, Loader2, RefreshCw } from 'lucide-react';
import { authFetch } from '../utils/authFetch';

/**
 * A lecturer's tools for a quiz, in one place:
 *  - Answer key check: problems that would mark students wrongly (a key that matches no option, missing points...).
 *  - Question analysis: how each question worked, and how reliable the test was.
 *  - Re-mark: after fixing a wrong key, see who gains or loses marks, then re-mark with a reason. Earlier marks are kept.
 * Everything here only reads, except the last confirmed step, which asks first.
 */

type Issue = { severity: 'error' | 'warning'; code: string; question: string | null; message: string };
type KeyCheck = { ok: boolean; errors: number; warnings: number; questions: number; marked: number; totalPoints: number; issues: Issue[] };
type Flag = { code: string; message: string };
type OptionStat = { option: string; correct: boolean; chosen: number; share: number; upper: number | null; lower: number | null };
type Item = { id: string; title: string; points: number; attempts: number; answered: number; difficulty: number | null; discrimination: number | null; pointBiserial: number | null; options?: OptionStat[]; flags: Flag[] };
type Analysis = { test: { students: number; items: number; maxScore: number; mean: number | null; median: number | null; sd: number | null; min: number | null; max: number | null; alpha: number | null; sem: number | null; distribution: Array<{ from: number; to: number; students: number }> }; items: Item[]; notes: string[] };
type Preview = { total: number; marked: number; unchanged: number; raised: number; lowered: number; affected: number; shown: number; unreadable: number;
  byQuestion: Array<{ id: string; title: string; raised: number; lowered: number }>;
  rows: Array<{ id: string; respondent: string | null; before: { score: number; maxScore: number } | null; after: { score: number; maxScore: number }; questions: Array<{ id: string; change: 'raised' | 'lowered' }> }> };

/** id, full name (also the accessible name), short name for narrow screens */
const TABS = [['key', 'Answer key check', 'Key'], ['analysis', 'Question analysis', 'Analysis'], ['remark', 'Re-mark', 'Re-mark']] as const;
type Tab = typeof TABS[number][0];

const pct = (n: number | null) => (n === null ? '—' : `${Math.round(n * 100)}%`);
const reliability = (a: number | null) => (a === null ? null : a >= 0.8 ? ['good', 'text-emerald-700'] : a >= 0.7 ? ['acceptable', 'text-emerald-700'] : a >= 0.6 ? ['low', 'text-amber-700'] : ['poor', 'text-rose-700']) as [string, string] | null;

async function getJson(path: string, init?: RequestInit) {
  const r = await authFetch(path, init);
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(b.error || 'That did not work. Try again.');
  return b;
}

/** Downloads a file the server builds for the signed-in lecturer (a plain link could not carry the sign-in). */
async function saveFile(path: string, fallbackName: string) {
  const r = await authFetch(path);
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Could not download the file.');
  const name = decodeURIComponent(/filename\*=UTF-8''([^;]+)/.exec(r.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName);
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a'); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export default function QuizTools({ formId, responses, onChanged }: { formId: string; responses: number; onChanged?: () => void }) {
  const base = `/api/forms/${encodeURIComponent(formId)}`;
  const [tab, setTab] = useState<Tab>('key');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [key, setKey] = useState<KeyCheck | null>(null);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reason, setReason] = useState('');
  const [done, setDone] = useState('');
  const [notify, setNotify] = useState(false);

  const run = useCallback(async <T,>(fn: () => Promise<T>, set: (v: T) => void) => {
    setBusy(true); setError('');
    try { set(await fn()); } catch (e) { setError(e instanceof Error ? e.message : 'That did not work. Try again.'); } finally { setBusy(false); }
  }, []);
  const loadKey = useCallback(() => run(() => getJson(`${base}/quiz-check`), (b: any) => setKey(b.isQuiz === false ? null : b)), [base, run]);
  const loadAnalysis = useCallback(() => run(() => getJson(`${base}/item-analysis`), (b: Analysis) => setAnalysis(b)), [base, run]);
  const loadPreview = () => { setDone(''); return run(() => getJson(`${base}/regrade/preview`, { method: 'POST' }), (b: Preview) => setPreview(b)); };
  const apply = () => run(() => getJson(`${base}/regrade/apply`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: true, reason: reason.trim(), notify }) }),
    (b: { changed: number; notices?: { sent: number; failed: number; withoutEmail: number } }) => {
      const n = b.notices;
      setDone(`Re-marked ${b.changed} response${b.changed === 1 ? '' : 's'}. The earlier marks are kept in each response's history.${n ? ` Emailed ${n.sent} student${n.sent === 1 ? '' : 's'}${n.failed ? `; ${n.failed} could not be reached` : ''}${n.withoutEmail ? `; ${n.withoutEmail} had no email address` : ''}.` : ''}`);
      setPreview(null); setReason(''); setNotify(false); onChanged?.();
    });
  const download = (ext: 'xlsx' | 'csv') => run(() => saveFile(`${base}/item-analysis/export.${ext}`, `question-analysis.${ext}`), () => undefined);

  useEffect(() => { void loadKey(); }, [loadKey]);
  useEffect(() => { if (tab === 'analysis' && !analysis && responses > 0) void loadAnalysis(); }, [tab, analysis, responses, loadAnalysis]);

  const rel = reliability(analysis?.test.alpha ?? null);
  const maxBin = Math.max(1, ...(analysis?.test.distribution ?? []).map((b) => b.students));

  return (
    <section className="rounded-2xl border border-[#E0E0E0] bg-white p-5" aria-label="Quiz tools">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="flex-1 font-semibold">Quiz tools</h3>
        <div role="tablist" aria-label="Quiz tools" className="qt-tabs flex w-full rounded-xl border border-[#DADCE0] bg-[#F8F9FA] p-0.5 text-sm sm:inline-flex sm:w-auto">
          {TABS.map(([id, label, short]) => (
            <button key={id} role="tab" type="button" aria-selected={tab === id} aria-label={label} onClick={() => setTab(id)}
              className={`flex-1 whitespace-nowrap rounded-lg px-3 py-1.5 font-medium sm:flex-none ${tab === id ? 'bg-white text-[#202124] shadow-sm' : 'text-[#5F6368] hover:text-[#202124]'}`}><span className="sm:hidden" aria-hidden="true">{short}</span><span className="hidden sm:inline" aria-hidden="true">{label}</span></button>
          ))}
        </div>
      </div>
      {error && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p>}

      {tab === 'key' && (
        <div className="mt-4" role="tabpanel" aria-label="Answer key check">
          <p className="text-sm text-[#5F6368]">Checks the answer key the same way marking reads it, so a problem found here is a problem that would have cost students marks.</p>
          {!key && busy && <p className="mt-3 flex items-center gap-2 text-sm text-[#5F6368]"><Loader2 className="animate-spin" size={15} /> Checking…</p>}
          {key && (
            <>
              <div className={`mt-3 flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${key.errors ? 'border-rose-200 bg-rose-50 text-rose-800' : key.warnings ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
                {key.errors ? <AlertTriangle size={16} /> : <CircleCheck size={16} />}
                <span className="font-semibold">{key.errors ? `${key.errors} problem${key.errors === 1 ? '' : 's'} to fix` : key.warnings ? 'No errors, a few things to look at' : 'No problems found'}</span>
                <span className="ml-auto text-xs opacity-80">{key.marked} marked question{key.marked === 1 ? '' : 's'} · {key.totalPoints} points</span>
              </div>
              {key.issues.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {key.issues.map((i, n) => (
                    <li key={n} className={`rounded-xl border px-3 py-2 text-sm ${i.severity === 'error' ? 'border-rose-200 bg-rose-50 text-rose-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
                      <span className="font-semibold">{i.severity === 'error' ? 'Fix' : 'Check'}</span>{i.question ? ` · ${i.question}` : ''}: {i.message}
                    </li>
                  ))}
                </ul>
              )}
              <button type="button" onClick={() => void loadKey()} disabled={busy} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-[#DADCE0] px-3 py-1.5 text-sm hover:bg-[#F8F9FA] disabled:opacity-50"><RefreshCw size={14} /> Check again</button>
            </>
          )}
        </div>
      )}

      {tab === 'analysis' && (
        <div className="mt-4" role="tabpanel" aria-label="Question analysis">
          {responses === 0 && <p className="text-sm text-[#5F6368]">Available once students have answered.</p>}
          {responses > 0 && !analysis && busy && <p className="flex items-center gap-2 text-sm text-[#5F6368]"><Loader2 className="animate-spin" size={15} /> Analysing {responses} response{responses === 1 ? '' : 's'}…</p>}
          {analysis && (
            <>
              <dl className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {[['Students', analysis.test.students], ['Average', analysis.test.mean === null ? '—' : `${analysis.test.mean} / ${analysis.test.maxScore}`], ['Middle (median)', analysis.test.median ?? '—'], ['Spread (SD)', analysis.test.sd ?? '—'],
                  ['Reliability', analysis.test.alpha === null ? '—' : `${analysis.test.alpha}${rel ? ` · ${rel[0]}` : ''}`]].map(([k, v]) => (
                  <div key={String(k)} className="rounded-xl border border-[#F1F3F4] bg-[#F8F9FA] px-3 py-2"><dt className="text-[11px] text-[#5F6368]">{k}</dt><dd className={`text-sm font-semibold ${k === 'Reliability' && rel ? rel[1] : 'text-[#202124]'}`}>{v}</dd></div>
                ))}
              </dl>
              {analysis.test.distribution.length > 0 && (
                <div className="mt-3" aria-label="How marks were spread">
                  <div className="flex h-24 items-end gap-1" role="img" aria-label={`Marks spread: ${analysis.test.distribution.map((b) => `${b.from} to ${b.to}: ${b.students}`).join('; ')}`}>
                    {analysis.test.distribution.map((b, n) => <div key={n} className="qt-bar flex-1 rounded-t bg-[#B4502F]/70" style={{ height: `${Math.max(2, (b.students / maxBin) * 100)}%` }} title={`${b.from}–${b.to}: ${b.students} student${b.students === 1 ? '' : 's'}`} />)}
                  </div>
                  <div className="mt-1 flex justify-between text-[11px] text-[#5F6368]"><span>0</span><span>marks</span><span>{analysis.test.maxScore}</span></div>
                </div>
              )}
              {analysis.notes.map((n, k) => <p key={k} className="mt-2 rounded-lg bg-[#F8F9FA] px-3 py-2 text-xs text-[#5F6368]">{n}</p>)}
              <div className="mt-3 overflow-x-auto">
                <table className="w-full min-w-[560px] text-left text-sm">
                  <thead className="text-xs text-[#5F6368]"><tr><th className="py-2 pr-3">Question</th><th className="pr-3" title="Share of students who got it right">Got it right</th><th className="pr-3" title="Top 27% minus bottom 27% of students">Separates strong from weak</th><th>Notes</th></tr></thead>
                  <tbody>
                    {analysis.items.map((it) => (
                      <tr key={it.id} className="border-t border-[#F1F3F4] align-top">
                        <td className="py-2 pr-3">
                          <div className="font-medium text-[#202124]">{it.title}</div>
                          {it.options && it.options.length > 0 && (
                            <details className="mt-1 text-xs text-[#5F6368]"><summary className="cursor-pointer">Who chose what</summary>
                              <ul className="mt-1 space-y-0.5">{it.options.map((o) => <li key={o.option}>{o.correct ? '✓ ' : ''}{o.option}: {o.chosen} ({pct(o.share)}){o.upper !== null ? ` · top group ${o.upper}, bottom group ${o.lower}` : ''}</li>)}</ul>
                            </details>
                          )}
                        </td>
                        <td className="pr-3 tabular-nums">{pct(it.difficulty)}</td>
                        <td className="pr-3 tabular-nums">{it.discrimination === null ? '—' : it.discrimination.toFixed(2)}</td>
                        <td>{it.flags.length ? <ul className="space-y-1">{it.flags.map((f) => <li key={f.code} className={`rounded-md px-2 py-1 text-xs ${f.code === 'negative_discrimination' || f.code === 'distractor_beats_key' ? 'bg-rose-50 text-rose-800' : 'bg-amber-50 text-amber-900'}`}>{f.message}</li>)}</ul> : <span className="text-xs text-[#5F6368]">—</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => void download('xlsx')} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-[#DADCE0] px-3 py-1.5 text-sm hover:bg-[#F8F9FA] disabled:opacity-50"><Download size={14} /> Excel</button>
                <button type="button" onClick={() => void download('csv')} disabled={busy} className="inline-flex items-center gap-1.5 rounded-lg border border-[#DADCE0] px-3 py-1.5 text-sm hover:bg-[#F8F9FA] disabled:opacity-50"><Download size={14} /> CSV</button>
                <span className="text-[11px] text-[#5F6368]">These are leads, not verdicts. Written answers still waiting for a mark are left out.</span>
              </div>
            </>
          )}
        </div>
      )}

      {tab === 'remark' && (
        <div className="mt-4" role="tabpanel" aria-label="Re-mark">
          <p className="text-sm text-[#5F6368]">Found a wrong answer key after students sat the quiz? Fix the question in the builder first, then see here who would gain or lose marks. Nothing changes until you confirm, and every earlier mark is kept.</p>
          {responses === 0 && <p className="mt-3 text-sm text-[#5F6368]">There are no responses to re-mark yet.</p>}
          {responses > 0 && !preview && (
            <button type="button" onClick={() => void loadPreview()} disabled={busy} className="mt-3 inline-flex items-center gap-2 rounded-lg border border-[#DADCE0] px-3 py-1.5 text-sm font-medium hover:bg-[#F8F9FA] disabled:opacity-50">{busy ? <Loader2 className="animate-spin" size={14} /> : null} See who would be affected</button>
          )}
          {done && <p role="status" className="mt-3 flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800"><CircleCheck size={15} /> {done}</p>}
          {preview && (
            <div className="mt-3">
              <p className="text-sm"><b>{preview.affected}</b> of {preview.marked} response{preview.marked === 1 ? '' : 's'} would change: <span className="text-emerald-700">{preview.raised} gain</span>, <span className="text-rose-700">{preview.lowered} lose</span>, {preview.unchanged} stay the same.</p>
              {preview.byQuestion.length > 0 && <ul className="mt-2 space-y-1 text-sm">{preview.byQuestion.map((q) => <li key={q.id} className="rounded-lg bg-[#F8F9FA] px-3 py-1.5">{q.title}: <span className="text-emerald-700">{q.raised} gain it</span>, <span className="text-rose-700">{q.lowered} lose it</span></li>)}</ul>}
              {preview.rows.length > 0 && (
                <div className="mt-2 overflow-x-auto"><table className="w-full min-w-[420px] text-left text-sm"><thead className="text-xs text-[#5F6368]"><tr><th className="py-1.5 pr-3">Student</th><th className="pr-3">Before</th><th>After</th></tr></thead>
                  <tbody>{preview.rows.slice(0, 15).map((r) => <tr key={r.id} className="border-t border-[#F1F3F4]"><td className="py-1.5 pr-3">{r.respondent ?? 'Unnamed'}</td><td className="pr-3 tabular-nums">{r.before ? `${r.before.score} / ${r.before.maxScore}` : '—'}</td><td className={`tabular-nums font-semibold ${r.before && r.after.score < r.before.score ? 'text-rose-700' : 'text-emerald-700'}`}>{r.after.score} / {r.after.maxScore}</td></tr>)}</tbody></table>
                  {preview.shown > 15 && <p className="mt-1 text-xs text-[#5F6368]">Showing the 15 biggest changes of {preview.affected}.</p>}</div>
              )}
              {preview.affected === 0 ? <p className="mt-3 text-sm text-[#5F6368]">Nothing would change, so there is nothing to re-mark.</p> : (
                <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50 px-3 py-3">
                  <label className="block text-sm font-medium text-amber-900" htmlFor="remark-reason">Why are you re-marking? (kept with each student's history)</label>
                  <input id="remark-reason" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="For example: question 5 had the wrong answer key" className="mt-1 w-full rounded-lg border border-[#DADCE0] bg-white px-3 py-2 text-sm" />
                  <label className="mt-2 flex items-start gap-2 text-sm text-amber-900"><input type="checkbox" checked={notify} onChange={(e) => setNotify(e.target.checked)} className="mt-0.5 h-4 w-4" /><span>Email each student whose mark changes (only those who gave an email address). The email gives their old and new mark, not your reason.</span></label>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => void apply()} disabled={busy || reason.trim().length < 3} className="rounded-lg bg-[#B4502F] px-3.5 py-2 text-sm font-semibold text-white disabled:opacity-40">Re-mark {preview.affected} response{preview.affected === 1 ? '' : 's'}</button>
                    <button type="button" onClick={() => setPreview(null)} className="rounded-lg border border-[#DADCE0] bg-white px-3 py-2 text-sm">Cancel</button>
                    <span className="text-xs text-amber-900">{notify ? 'Students with an email address will be told.' : 'Students are not told unless you tick the box. Published results will show the new marks.'}</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
