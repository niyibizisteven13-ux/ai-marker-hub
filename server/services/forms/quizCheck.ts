import { normalizeAssessment, usesAiGrading } from '../../../shared/assessment.js';
import { kindOf, CHOICE_KINDS } from './model.js';

/**
 * Checks a quiz's answer key BEFORE students sit it, using exactly the rules marking uses (quiz.ts), so a problem found here is a
 * problem that would have cost students marks. Pure: it changes nothing. Errors are things that would mark students wrongly; warnings
 * are things worth a look. The lecturer decides; nothing here blocks publishing.
 */
export type QuizIssueCode =
  | 'key_not_in_options' | 'key_partly_not_in_options' | 'key_missing' | 'points_missing' | 'duplicate_options'
  | 'written_not_marked' | 'key_matches_several_options' | 'duplicate_question' | 'question_empty' | 'number_key_not_numeric' | 'no_marked_questions';
export interface QuizIssue { severity: 'error' | 'warning'; code: QuizIssueCode; questionId: string | null; question: string | null; message: string }
export interface QuizCheck { ok: boolean; errors: number; warnings: number; questions: number; marked: number; totalPoints: number; issues: QuizIssue[] }

const fold = (v: unknown) => String(v ?? '').normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const optionText = (o: any): string => (typeof o === 'string' ? o : String(o?.label ?? o?.text ?? o?.value ?? ''));
const alternatives = (key: unknown): string[] => String(key ?? '').split('|').map((x) => x.trim()).filter(Boolean);

export function checkQuiz(schema: any): QuizCheck {
  const issues: QuizIssue[] = [];
  const list: any[] = Array.isArray(schema?.fields) ? schema.fields : Array.isArray(schema?.questions) ? schema.questions : [];
  const assessment = normalizeAssessment(schema?.assessment);
  let marked = 0, totalPoints = 0;
  const seenQuestions = new Map<string, string>();
  const add = (severity: QuizIssue['severity'], code: QuizIssueCode, id: string, text: string, message: string) => issues.push({ severity, code, questionId: id, question: text.slice(0, 120), message });

  list.forEach((q, i) => {
    const id = String(q?.id ?? q?.number ?? i + 1);
    const kind = kindOf(q?.type);
    const text = String(q?.label ?? q?.title ?? q?.text ?? '').trim();
    const points = Number(q?.points);
    const key = q?.correctAnswer;
    const hasKey = !(key === undefined || key === null || key === '' || (Array.isArray(key) && !key.length));
    const written = usesAiGrading(kind, q, assessment.aiMarking) || (kind === 'long_text' && assessment.manualWritten);
    if (!text) add('warning', 'question_empty', id, `Question ${i + 1}`, 'This question has no wording.');
    else { const f = fold(text); if (seenQuestions.has(f)) add('warning', 'duplicate_question', id, text, `Same wording as question ${seenQuestions.get(f)}.`); else seenQuestions.set(f, id); }

    const options = (Array.isArray(q?.options) ? q.options : []).map(optionText).filter((o: string) => o.trim());
    if (CHOICE_KINDS.has(kind)) {
      const folded = options.map(fold);
      const dup = folded.find((o: string, n: number) => folded.indexOf(o) !== n);
      if (dup !== undefined) add('warning', 'duplicate_options', id, text, `Two options read the same ("${options[folded.indexOf(dup)]}"). A student choosing either is treated alike.`);
    }
    if (!(points > 0)) { if (hasKey) add('warning', 'points_missing', id, text, 'This question has an answer key but no points, so it is not counted in the total.'); return; }
    // A written answer with points that is neither marked by AI nor set for the lecturer to mark is left out of the score by marking.
    if (kind === 'long_text' && !written) { add('warning', 'written_not_marked', id, text, `This written question has ${points} point(s) but written answers are not set to be marked (by AI or by you), so it is left out of the score.`); return; }
    totalPoints += points;
    if (written) { marked++; return; }
    if (!hasKey) { add('error', 'key_missing', id, text, `This question is worth ${points} point(s) but has no correct answer, so nobody can earn them.`); return; }
    marked++;

    if (CHOICE_KINDS.has(kind)) {
      const folded = new Set(options.map(fold));
      if (Array.isArray(key)) {
        const missing = key.filter((k) => !folded.has(fold(k)));
        if (missing.length === key.length) add('error', 'key_not_in_options', id, text, 'None of the correct answers matches an option. Every student would get 0. The option wording was probably edited after the key was set.');
        else if (missing.length) add('error', 'key_partly_not_in_options', id, text, `These correct answers match no option, so nobody can tick them: ${missing.map((m) => `"${m}"`).join(', ')}.`);
      } else {
        const alts = alternatives(key);
        const matching = alts.filter((a) => folded.has(fold(a)));
        if (!matching.length) add('error', 'key_not_in_options', id, text, `The correct answer "${String(key).slice(0, 80)}" matches no option. Every student would get 0. The option wording was probably edited after the key was set.`);
        else if (new Set(matching.map(fold)).size > 1) add('warning', 'key_matches_several_options', id, text, 'More than one option is accepted as correct. Check that this is intended.');
      }
    } else if (kind === 'number') {
      const bad = alternatives(key).filter((a) => !Number.isFinite(Number(a.replace(/,/g, '.').replace(/\s/g, ''))));
      if (bad.length === alternatives(key).length) add('warning', 'number_key_not_numeric', id, text, `The correct answer "${String(key).slice(0, 60)}" is not a number, so numeric answers will not match it.`);
    }
  });
  if (list.length && !marked) issues.push({ severity: 'error', code: 'no_marked_questions', questionId: null, question: null, message: 'No question has both points and a correct answer, so this quiz cannot be marked.' });
  const errors = issues.filter((x) => x.severity === 'error').length;
  return { ok: errors === 0, errors, warnings: issues.length - errors, questions: list.length, marked, totalPoints, issues };
}
