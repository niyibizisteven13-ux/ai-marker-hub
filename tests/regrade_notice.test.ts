import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNotice, notifyChanged, NOTICE_MAX } from '../server/services/forms/regradeNotice.ts';
import type { RegradeChange } from '../server/services/forms/regrade.ts';

const change = (over: Partial<RegradeChange> = {}): RegradeChange => ({ id: 'x', respondent: 'Aline', email: 'aline@example.org', before: { score: 2, maxScore: 5 }, after: { score: 5, maxScore: 5 }, ...over });

test('the notice is plain: the old and new mark, no reason, no blame, nothing about anyone else', () => {
  const n = buildNotice({ title: 'Entrepreneurship CAT', name: 'Aline', before: { score: 2, maxScore: 5 }, after: { score: 4.5, maxScore: 5 } });
  assert.equal(n.subject, 'Your mark was updated: Entrepreneurship CAT');
  assert.match(n.text, /Hello Aline,/); assert.match(n.text, /was 2 out of 5\. It is now 4\.5 out of 5\./);
  assert.match(n.html, /was <b>2 out of 5<\/b>/);
  assert.doesNotMatch(n.text, /cheat|wrong|fault|mistake of|reason/i);
});

test('HTML in a title or a name cannot become markup, and line breaks cannot inject headers', () => {
  const n = buildNotice({ title: 'Quiz <script>alert(1)</script>\r\nBcc: evil@example.org', name: '<img src=x onerror=1>', before: { score: 1, maxScore: 2 }, after: { score: 2, maxScore: 2 } });
  assert.doesNotMatch(n.html, /<script>alert|<img src=x/); assert.match(n.html, /&lt;script&gt;/); assert.match(n.html, /&lt;img src=x/);
  assert.doesNotMatch(n.subject, /[\r\n]/);
});

test('only changed marks with an email are written to, and every other case is counted', async () => {
  const sent: string[] = [];
  const r = await notifyChanged([
    change({ id: 'a' }), change({ id: 'b', email: 'bob@example.org', respondent: 'Bob' }),
    change({ id: 'c', email: null }),                                    // no email on file
    change({ id: 'd', before: { score: 5, maxScore: 5 } }),              // same score: nothing to tell
    change({ id: 'e', before: null }),                                   // had no earlier mark
  ], { title: 'CAT', send: async (m) => { sent.push(m.to); return { success: true }; } });
  assert.deepEqual(sent.sort(), ['aline@example.org', 'bob@example.org']);
  assert.deepEqual(r, { sent: 2, failed: 0, withoutEmail: 1, unchangedScore: 2, skippedOverLimit: 0 });
});

test('a failing or throwing mail service is counted and never stops the others or throws', async () => {
  let n = 0;
  const r = await notifyChanged([change({ email: 'a@x.org' }), change({ email: 'b@x.org' }), change({ email: 'c@x.org' })], { title: 'CAT', send: async () => { n++; if (n === 1) throw new Error('smtp down'); return { success: n !== 2 }; } });
  assert.deepEqual([r.sent, r.failed], [1, 2]);
});

test('there is a cap, and sending runs a few at a time, not all at once', async () => {
  const many = Array.from({ length: 12 }, (_, i) => change({ email: `s${i}@x.org` }));
  let active = 0, peak = 0;
  const r = await notifyChanged(many, { title: 'CAT', max: 10, concurrency: 3, send: async () => { active++; peak = Math.max(peak, active); await new Promise((x) => setTimeout(x, 5)); active--; return { success: true }; } });
  assert.deepEqual([r.sent, r.skippedOverLimit], [10, 2]); assert.ok(peak <= 3, `peak ${peak}`);
  assert.ok(NOTICE_MAX > 0);
});
