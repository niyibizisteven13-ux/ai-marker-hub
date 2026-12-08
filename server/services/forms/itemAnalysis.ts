import { normalizeAssessment } from '../../../shared/assessment.js';
import { kindOf, CHOICE_KINDS } from './model.js';
import { gradeQuiz } from './quiz.js';
import { givenSchema } from './aiMarking.js';

/**
 * After a quiz: how well did each question work, and how reliable was the test? Pure and deterministic; it changes nothing.
 *
 * Only questions marked against an answer key take part (written answers marked by AI or by the lecturer are left out, so a mark that is
 * still pending never looks like a wrong answer). Every response counts as one attempt. Each student's total is the sum of the key-marked
 * questions they were given.
 *
 *  - difficulty:        share of students who got the question right (high = easy)
 *  - discrimination:    correct share in the top 27% minus the bottom 27% by total, and the point-biserial correlation of the question
 *                       with the rest of the test (the question's own mark is removed from the total so it cannot vouch for itself).
 *                       Only reported for 30 or more students: below that the numbers are noise.
 *  - distractors:       for choice questions, how many chose each option, overall and in the top and bottom groups
 *  - reliability:       Cronbach's alpha (equal to KR-20 for right/wrong questions) and the standard error of measurement
 */
export const MIN_STUDENTS_FOR_DISCRIMINATION = 30;
const GROUP = 0.27;

export type ItemFlagCode = 'too_easy' | 'too_hard' | 'negative_discrimination' | 'low_discrimination' | 'unused_option' | 'distractor_beats_key' | 'rarely_answered';
export interface ItemFlag { code: ItemFlagCode; message: string }
export interface OptionStat { option: string; correct: boolean; chosen: number; share: number; upper: number | null; lower: number | null }
export interface ItemStat {
  id: string; title: string; points: number; attempts: number; answered: number; correct: number;
  difficulty: number | null; discrimination: number | null; pointBiserial: number | null;
  options?: OptionStat[]; flags: ItemFlag[];
}
export interface TestStat {
  students: number; items: number; maxScore: number; mean: number | null; median: number | null; sd: number | null; min: number | null; max: number | null;
  alpha: number | null; sem: number | null; distribution: Array<{ from: number; to: number; students: number }>;
}
export interface ItemAnalysis { test: TestStat; items: ItemStat[]; notes: string[] }

const round = (n: number, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
const fold = (v: unknown) => String(v ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const optionText = (o: any): string => (typeof o === 'string' ? o : String(o?.label ?? o?.text ?? o?.value ?? ''));

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const variance = (xs: number[]) => { if (xs.length < 2) return NaN; const m = mean(xs); return xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1); };
function correlation(x: number[], y: number[]): number | null {
  if (x.length < 2) return null;
  const mx = mean(x), my = mean(y);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; syy += (y[i] - my) ** 2; }
  return sxx > 0 && syy > 0 ? sxy / Math.sqrt(sxx * syy) : null;
}

export function analyzeItems(schema: any, responses: Array<{ data: string }>): ItemAnalysis {
  const notes: string[] = [];
  const list: any[] = Array.isArray(schema?.fields) ? schema.fields : Array.isArray(schema?.questions) ? schema.questions : [];
  const assessment = normalizeAssessment(schema?.assessment);
  void assessment;
  type Row = { earned: Map<string, { earned: number; points: number; given: unknown }>; total: number };
  const rows: Row[] = [];
  let unreadable = 0;
  for (const r of responses) {
    let data: any; try { data = JSON.parse(r.data || '{}'); } catch { unreadable++; continue; }
    if (!data || typeof data !== 'object') { unreadable++; continue; }
    const quiz = gradeQuiz(givenSchema(schema, data), data);
    if (!quiz) continue;
    const earned = new Map<string, { earned: number; points: number; given: unknown }>();
    let total = 0;
    for (const it of quiz.items) { if (it.written) continue; earned.set(it.id, { earned: it.earned, points: it.points, given: it.given }); total += it.earned; }
    rows.push({ earned, total });
  }
  if (unreadable) notes.push(`${unreadable} response(s) could not be read and were left out.`);

  // The questions that are marked against a key, in paper order.
  const keyed = list.map((q, i) => ({ q, id: String(q?.id ?? q?.number ?? i + 1), i })).filter(({ id }) => rows.some((r) => r.earned.has(id)));
  const sorted = [...rows].sort((a, b) => a.total - b.total);
  const n = rows.length;
  const g = Math.max(1, Math.round(n * GROUP));
  const lowerGroup = new Set(sorted.slice(0, g)), upperGroup = new Set(sorted.slice(n - g));
  const enough = n >= MIN_STUDENTS_FOR_DISCRIMINATION;
  if (n && !enough) notes.push(`Only ${n} student(s): discrimination and distractor groups need at least ${MIN_STUDENTS_FOR_DISCRIMINATION} to mean anything, so they are not reported.`);

  const items: ItemStat[] = keyed.map(({ q, id }) => {
    const points = Number(q?.points);
    const attempts = rows.filter((r) => r.earned.has(id));
    const answered = attempts.filter((r) => { const v = r.earned.get(id)!.given; return !(v === undefined || v === null || v === '' || (Array.isArray(v) && !v.length)); });
    const correct = attempts.filter((r) => r.earned.get(id)!.earned >= points).length;
    const difficulty = attempts.length ? round(correct / attempts.length) : null;
    let discrimination: number | null = null, pointBiserial: number | null = null;
    if (enough && attempts.length >= MIN_STUDENTS_FOR_DISCRIMINATION) {
      const share = (grp: Set<Row>) => { const m = attempts.filter((r) => grp.has(r)); return m.length ? m.filter((r) => r.earned.get(id)!.earned >= points).length / m.length : NaN; };
      const d = share(upperGroup) - share(lowerGroup);
      discrimination = Number.isFinite(d) ? round(d) : null;
      const x = attempts.map((r) => (r.earned.get(id)!.earned >= points ? 1 : 0));
      const y = attempts.map((r) => r.total - r.earned.get(id)!.earned);   // the rest of the test
      const c = correlation(x, y); pointBiserial = c === null ? null : round(c);
    }
    const stat: ItemStat = { id, title: String(q?.label ?? q?.title ?? q?.text ?? `Question ${id}`).slice(0, 140), points, attempts: attempts.length, answered: answered.length, correct, difficulty, discrimination, pointBiserial, flags: [] };

    const kind = kindOf(q?.type);
    if (CHOICE_KINDS.has(kind) && (kind !== 'checkbox')) {
      const options = (Array.isArray(q?.options) ? q.options : []).map(optionText).filter((o: string) => o.trim());
      const key = new Set(String(q?.correctAnswer ?? '').split('|').map(fold).filter(Boolean));
      stat.options = options.map((o: string) => {
        const chose = (r: Row) => { const v = r.earned.get(id)?.given; return fold(Array.isArray(v) ? v[0] : v) === fold(o); };
        const chosen = attempts.filter(chose).length;
        return { option: o, correct: key.has(fold(o)), chosen, share: attempts.length ? round(chosen / attempts.length) : 0,
          upper: enough ? attempts.filter((r) => upperGroup.has(r) && chose(r)).length : null, lower: enough ? attempts.filter((r) => lowerGroup.has(r) && chose(r)).length : null };
      });
    }

    // Flags: things worth a lecturer's look. They are leads, not verdicts.
    if (attempts.length >= 10) {
      if (difficulty !== null && difficulty >= 0.9) stat.flags.push({ code: 'too_easy', message: `${Math.round(difficulty * 100)}% got it right: it tells you little about who is ahead.` });
      if (difficulty !== null && difficulty <= 0.2) stat.flags.push({ code: 'too_hard', message: `Only ${Math.round(difficulty * 100)}% got it right. Check the wording and the answer key.` });
    }
    if (attempts.length >= 10 && answered.length / attempts.length < 0.6) stat.flags.push({ code: 'rarely_answered', message: `${Math.round((1 - answered.length / attempts.length) * 100)}% left it blank.` });
    if (discrimination !== null && pointBiserial !== null) {
      if (discrimination < 0 || pointBiserial < 0) stat.flags.push({ code: 'negative_discrimination', message: 'Students who did better overall did WORSE on this question. The answer key may be wrong.' });
      else if (discrimination < 0.2 && pointBiserial < 0.2 && difficulty !== null && difficulty > 0.2 && difficulty < 0.9) stat.flags.push({ code: 'low_discrimination', message: 'It hardly separates strong from weak students.' });
    }
    if (stat.options && enough) {
      for (const o of stat.options) if (!o.correct && o.chosen === 0 && attempts.length >= 20) stat.flags.push({ code: 'unused_option', message: `Nobody chose "${o.option}": it is not working as a wrong answer.` });
      const key = stat.options.find((o) => o.correct);
      const bad = stat.options.find((o) => !o.correct && (o.upper ?? 0) > (key?.upper ?? 0) && o.chosen >= 5);
      if (bad) stat.flags.push({ code: 'distractor_beats_key', message: `Strong students chose "${bad.option}" more than the keyed answer. Check the key.` });
    }
    return stat;
  });

  // The whole test.
  const totals = rows.map((r) => r.total);
  const maxScore = keyed.reduce((a, { q }) => a + (Number(q?.points) || 0), 0);
  const k = keyed.length;
  let alpha: number | null = null, sem: number | null = null;
  const totalVar = variance(totals);
  if (n >= 2 && k >= 2 && totalVar > 0) {
    const itemVars = keyed.map(({ id }) => variance(rows.map((r) => r.earned.get(id)?.earned ?? 0)));
    const a = (k / (k - 1)) * (1 - itemVars.reduce((x, y) => x + (Number.isFinite(y) ? y : 0), 0) / totalVar);
    alpha = round(Math.max(-1, Math.min(1, a)));
    sem = round(Math.sqrt(totalVar) * Math.sqrt(1 - Math.max(0, alpha)));
  }
  if (n && n < 10) notes.push('Fewer than 10 students: treat every number here as a rough guide.');
  if (alpha !== null && alpha < 0.6 && n >= 30) notes.push('Reliability is low (below 0.6): the test may be too short or its questions too mixed to rank students dependably.');
  const sortedTotals = [...totals].sort((a, b) => a - b);
  const median = n ? (n % 2 ? sortedTotals[(n - 1) / 2] : (sortedTotals[n / 2 - 1] + sortedTotals[n / 2]) / 2) : null;
  const bins = Array.from({ length: 10 }, (_, b) => ({ from: round((maxScore * b) / 10, 2), to: round((maxScore * (b + 1)) / 10, 2), students: 0 }));
  if (maxScore > 0) for (const t of totals) bins[Math.min(9, Math.floor((t / maxScore) * 10))].students++;
  return {
    test: { students: n, items: k, maxScore, mean: n ? round(mean(totals), 2) : null, median: median === null ? null : round(median, 2), sd: n >= 2 ? round(Math.sqrt(totalVar), 2) : null,
      min: n ? sortedTotals[0] : null, max: n ? sortedTotals[n - 1] : null, alpha, sem, distribution: maxScore > 0 ? bins : [] },
    items, notes,
  };
}
