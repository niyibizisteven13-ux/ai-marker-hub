import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeItems, MIN_STUDENTS_FOR_DISCRIMINATION } from '../server/services/forms/itemAnalysis.ts';

const mc = (id: string, key: string, options: string[], points = 1) => ({ id, type: 'radio', label: `Question ${id}`, points, options, correctAnswer: key });
const resp = (answers: Record<string, unknown>) => ({ data: JSON.stringify(answers) });
const OPT = ['A', 'B', 'C', 'D'];

test('a tiny test: totals, mean, median, SD and Cronbach alpha match the hand calculation', () => {
  // 4 students x 3 right/wrong questions. Scores: s1 3, s2 2, s3 1, s4 0.
  const schema = { isQuiz: true, fields: [mc('q1', 'A', OPT), mc('q2', 'A', OPT), mc('q3', 'A', OPT)] };
  const a = analyzeItems(schema, [resp({ q1: 'A', q2: 'A', q3: 'A' }), resp({ q1: 'A', q2: 'A', q3: 'B' }), resp({ q1: 'A', q2: 'B', q3: 'B' }), resp({ q1: 'B', q2: 'B', q3: 'B' })]);
  assert.deepEqual([a.test.students, a.test.items, a.test.maxScore, a.test.min, a.test.max], [4, 3, 3, 0, 3]);
  assert.equal(a.test.mean, 1.5); assert.equal(a.test.median, 1.5);
  assert.equal(a.test.sd, 1.29);   // sample SD of [0,1,2,3]
  // KR-20: k/(k-1) * (1 - sum(item variances)/total variance). Item variances (sample): q1 .25, q2 .3333, q3 .25 (p=.75,.5,.25 -> n/(n-1)*pq = .25,.3333,.25)
  // total variance (sample) of [0,1,2,3] = 1.6667. alpha = 1.5 * (1 - 0.8333/1.6667) = 0.75
  assert.equal(a.test.alpha, 0.75);
  assert.equal(a.test.sem, 0.645);  // SD * sqrt(1 - alpha) = 1.2910 * 0.5 = 0.6455
  assert.deepEqual(a.items.map((i) => i.difficulty), [0.75, 0.5, 0.25]);
  assert.ok(a.notes.some((n) => /Only 4 student/.test(n)), 'small classes are told the numbers are rough');
  assert.deepEqual(a.items.map((i) => i.discrimination), [null, null, null], 'no discrimination below 30 students');
});

/** A class of `n` students whose ability goes from 0 to 1; each question has a chance of being answered right that depends on ability. */
function classOf(n: number, make: (ability: number, i: number) => Record<string, unknown>) {
  return Array.from({ length: n }, (_, i) => resp(make(i / (n - 1), i)));
}

test('a good question separates strong from weak; a miskeyed one shows negative discrimination and is flagged', () => {
  const schema = { isQuiz: true, fields: [
    mc('good', 'A', OPT), mc('filler1', 'A', OPT), mc('filler2', 'A', OPT), mc('filler3', 'A', OPT),
    mc('miskeyed', 'B', OPT),   // the key says B, but the strong students (who are right elsewhere) all chose A
  ] };
  const r = classOf(60, (ab) => ({
    good: ab > 0.5 ? 'A' : 'C',
    filler1: ab > 0.3 ? 'A' : 'B', filler2: ab > 0.5 ? 'A' : 'B', filler3: ab > 0.7 ? 'A' : 'B',
    miskeyed: ab > 0.5 ? 'A' : 'B',
  }));
  const a = analyzeItems(schema, r);
  const good = a.items.find((i) => i.id === 'good')!, bad = a.items.find((i) => i.id === 'miskeyed')!;
  assert.ok(good.discrimination! > 0.8 && good.pointBiserial! > 0.5, `good: D=${good.discrimination} r=${good.pointBiserial}`);
  assert.ok(bad.discrimination! < 0 && bad.pointBiserial! < 0, `miskeyed: D=${bad.discrimination} r=${bad.pointBiserial}`);
  assert.ok(bad.flags.some((f) => f.code === 'negative_discrimination'), 'the lecturer is told to check the key');
  assert.ok(bad.flags.some((f) => f.code === 'distractor_beats_key'), 'and that strong students preferred another option');
  assert.ok(!good.flags.some((f) => f.code === 'negative_discrimination'));
});

test('difficulty flags: too easy, too hard, unused options, and blank answers', () => {
  const schema = { isQuiz: true, fields: [mc('easy', 'A', OPT), mc('hard', 'A', OPT), mc('sparse', 'A', OPT), mc('base', 'A', OPT)] };
  const r = classOf(40, (ab, i) => ({ easy: 'A', hard: i === 0 ? 'A' : 'B', sparse: i % 2 ? 'A' : undefined, base: ab > 0.4 ? 'A' : 'C' }));
  const a = analyzeItems(schema, r); const f = (id: string) => a.items.find((x) => x.id === id)!.flags.map((x) => x.code);
  assert.ok(f('easy').includes('too_easy')); assert.ok(f('hard').includes('too_hard')); assert.ok(f('sparse').includes('rarely_answered'));
  assert.ok(f('easy').includes('unused_option'), 'nobody chose B, C or D on the easy question');
  const hard = a.items.find((x) => x.id === 'hard')!;
  assert.equal(hard.options!.find((o) => o.option === 'B')!.chosen, 39); assert.equal(hard.options!.find((o) => o.correct)!.option, 'A');
});

test('distractor counts add up and the top and bottom groups are reported only for a real class', () => {
  const schema = { isQuiz: true, fields: [mc('q', 'B', OPT), mc('r', 'A', OPT)] };
  const small = analyzeItems(schema, classOf(10, (ab) => ({ q: ab > 0.5 ? 'B' : 'A', r: 'A' })));
  assert.ok(small.items[0].options!.every((o) => o.upper === null && o.lower === null));
  const big = analyzeItems(schema, classOf(MIN_STUDENTS_FOR_DISCRIMINATION + 10, (ab) => ({ q: ab > 0.5 ? 'B' : 'A', r: ab > 0.5 ? 'A' : 'B' })));
  const q = big.items[0]; assert.equal(q.options!.reduce((s, o) => s + o.chosen, 0), q.answered);
  assert.ok(q.options!.find((o) => o.correct)!.upper! > q.options!.find((o) => o.correct)!.lower!, 'the keyed answer is chosen more by the top group');
});

test('written answers and pending marks never count as wrong answers', () => {
  const schema = { isQuiz: true, assessment: { aiMarking: true }, fields: [mc('q1', 'A', OPT), { id: 'essay', type: 'long_text', label: 'Explain', points: 10 }] };
  const a = analyzeItems(schema, classOf(12, (ab) => ({ q1: ab > 0.5 ? 'A' : 'B', essay: 'text, still waiting for a mark' })));
  assert.deepEqual(a.items.map((i) => i.id), ['q1'], 'the essay is not analysed');
  assert.equal(a.test.maxScore, 1, 'and does not inflate the maximum');
  assert.ok(a.test.max! <= 1);
});

test('distribution covers everyone; empty and unreadable input do not crash', () => {
  const schema = { isQuiz: true, fields: [mc('a', 'A', OPT), mc('b', 'A', OPT)] };
  const a = analyzeItems(schema, classOf(20, (ab) => ({ a: ab > 0.3 ? 'A' : 'B', b: ab > 0.6 ? 'A' : 'B' })));
  assert.equal(a.test.distribution.reduce((s, b) => s + b.students, 0), 20);
  assert.equal(analyzeItems(schema, []).test.students, 0);
  const junk = analyzeItems(schema, [{ data: 'not json' }, resp({ a: 'A', b: 'A' })]);
  assert.equal(junk.test.students, 1); assert.ok(junk.notes.some((n) => /could not be read/.test(n)));
  assert.equal(analyzeItems({ title: 'plain', fields: [] }, [resp({})]).items.length, 0);
});
