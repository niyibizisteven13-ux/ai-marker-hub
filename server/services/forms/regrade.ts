import { gradeQuiz, quizRecord } from './quiz.js';
import { givenSchema } from './aiMarking.js';

/**
 * Re-marking after the lecturer corrects an answer key (or a question's points).
 *
 * `planRegrade` is pure: it marks every stored response again with the form's CURRENT questions and compares with the mark stored
 * when the response arrived, so the lecturer sees exactly who is affected before anything changes. `applyRegrade` then rewrites the
 * stored marks, and keeps every earlier mark in `_quizHistory` (who, when, why, the full previous record): the original result is never lost.
 * Written answers already marked by AI or by the lecturer keep those marks; only key-based marking is recomputed.
 */

export interface StoredResponse { id: string; data: string }
export interface RegradeRow {
  submissionId: string; respondent: string | null;
  before: { score: number; maxScore: number; percent: number } | null;
  after: { score: number; maxScore: number; percent: number };
  /** Questions whose result changed: 'raised' (now correct), 'lowered' (no longer correct). */
  questions: Array<{ id: string; change: 'raised' | 'lowered' }>;
}
export interface RegradePlan {
  total: number; marked: number; unchanged: number; raised: number; lowered: number; unreadable: number;
  rows: RegradeRow[];
  /** Per question: how many students gain or lose it. */
  byQuestion: Record<string, { raised: number; lowered: number }>;
}

const same = (a: { score: number; maxScore: number } | null, b: { score: number; maxScore: number }) => !!a && a.score === b.score && a.maxScore === b.maxScore;
const parse = (s: string): any | null => { try { const d = JSON.parse(s || '{}'); return d && typeof d === 'object' ? d : null; } catch { return null; } };

function respondentOf(d: any): string | null {
  const name = d?._exam?.studentName ?? d?._respondent ?? d?.name;
  return typeof name === 'string' && name.trim() ? name.trim().slice(0, 80) : null;
}

function regradeOne(schema: any, data: any) {
  const quiz = gradeQuiz(givenSchema(schema, data), data);
  if (!quiz) return null;
  const record = quizRecord(quiz, schema.assessment);
  const was = new Set<string>(Array.isArray(data?._quiz?.correct) ? data._quiz.correct.map(String) : []);
  const now = new Set(quiz.items.filter((x) => x.correct).map((x) => x.id));
  const questions: RegradeRow['questions'] = [];
  for (const id of new Set([...was, ...now])) {
    if (!was.has(id) && now.has(id)) questions.push({ id, change: 'raised' });
    else if (was.has(id) && !now.has(id)) questions.push({ id, change: 'lowered' });
  }
  return { quiz, record, questions };
}

export function planRegrade(schema: any, responses: StoredResponse[]): RegradePlan {
  const plan: RegradePlan = { total: responses.length, marked: 0, unchanged: 0, raised: 0, lowered: 0, unreadable: 0, rows: [], byQuestion: {} };
  for (const r of responses) {
    const data = parse(r.data);
    if (!data) { plan.unreadable++; continue; }
    const one = regradeOne(schema, data);
    if (!one) continue;
    plan.marked++;
    const before = data._quiz && Number.isFinite(Number(data._quiz.score)) ? { score: Number(data._quiz.score), maxScore: Number(data._quiz.maxScore), percent: Number(data._quiz.percent) } : null;
    const after = { score: one.quiz.score, maxScore: one.quiz.maxScore, percent: one.quiz.percent };
    if (same(before, after) && !one.questions.length) { plan.unchanged++; continue; }
    if (before && same(before, after)) { plan.unchanged++; continue; }
    if (before && after.score > before.score) plan.raised++; else if (before && after.score < before.score) plan.lowered++;
    for (const q of one.questions) { const e = (plan.byQuestion[q.id] ??= { raised: 0, lowered: 0 }); e[q.change]++; }
    plan.rows.push({ submissionId: r.id, respondent: respondentOf(data), before, after, questions: one.questions });
  }
  return plan;
}

/** One response whose mark changed, with what is needed to tell the student (the email, when they gave one). */
export interface RegradeChange { id: string; respondent: string | null; email: string | null; before: { score: number; maxScore: number } | null; after: { score: number; maxScore: number } }
const emailOf = (d: any): string | null => { const e = typeof d?._respondentEmail === 'string' ? d._respondentEmail.trim() : ''; return /^[^\s@<>,;]+@[^\s@<>,;]+\.[^\s@<>,;]+$/.test(e) && e.length <= 254 ? e : null; };

export interface RegradeDb {
  formSubmission: {
    findMany(args: any): Promise<StoredResponse[]>;
    updateMany(args: any): Promise<{ count: number }>;
  };
}

/** Marks again every response of a form and saves the changes. Safe to repeat: a second run changes nothing. */
export async function applyRegrade(db: RegradeDb, formId: string, schema: any, who: { by: string; reason: string }, now = () => new Date()): Promise<{ changed: number; skipped: number; total: number; changes: RegradeChange[] }> {
  const reason = who.reason.trim().slice(0, 300);
  if (!reason) throw new Error('A reason is required');
  let changed = 0, skipped = 0, total = 0;
  const changes: RegradeChange[] = [];
  for (let cursor: string | undefined; ;) {
    const batch = await db.formSubmission.findMany({ where: { formId }, orderBy: { id: 'asc' }, take: 500, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    if (!batch.length) break;
    for (const row of batch) {
      total++;
      const data = parse(row.data);
      const one = data ? regradeOne(schema, data) : null;
      if (!data || !one) { skipped++; continue; }
      if (data._quiz && Number(data._quiz.score) === one.quiz.score && Number(data._quiz.maxScore) === one.quiz.maxScore && !one.questions.length) continue;
      const previous = data._quiz ?? null;
      const next = { ...data, _quiz: one.record, _quizHistory: [...(Array.isArray(data._quizHistory) ? data._quizHistory : []), { at: now().toISOString(), by: who.by, reason, previous }].slice(-20) };
      // Only if the response was not changed meanwhile (a student's later edit or a lecturer's written mark).
      const r = await db.formSubmission.updateMany({ where: { id: row.id, data: row.data }, data: { data: JSON.stringify(next) } });
      if (r.count) {
        changed++;
        changes.push({ id: row.id, respondent: respondentOf(data), email: emailOf(data),
          before: previous && Number.isFinite(Number(previous.score)) ? { score: Number(previous.score), maxScore: Number(previous.maxScore) } : null,
          after: { score: one.quiz.score, maxScore: one.quiz.maxScore } });
      } else skipped++;
    }
    cursor = batch[batch.length - 1].id;
    if (batch.length < 500) break;
  }
  return { changed, skipped, total, changes };
}
