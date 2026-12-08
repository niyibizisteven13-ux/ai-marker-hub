// A tiny in-memory stand-in for the form studio endpoints, to check the Quiz tools panel in a real browser. Port 3000.
import http from 'node:http';
const schema = { title: 'Entrepreneurship CAT', isQuiz: true, fields: [
  { id: 'q1', type: 'radio', label: 'Capital of Rwanda?', points: 2, options: ['Huye', 'Kigali'], correctAnswer: 'Kigali' },
  { id: 'q5', type: 'radio', label: 'Largest lake?', points: 3, options: ['Kivu', 'Muhazi'], correctAnswer: 'Muhazi' } ] };
let remarked = false; const calls = [];
const analysis = () => ({ success: true, test: { students: 42, items: 2, maxScore: 5, mean: 3.1, median: 3, sd: 1.4, min: 0, max: 5, alpha: remarked ? 0.78 : 0.52, sem: 0.9,
  distribution: [1, 2, 3, 5, 6, 8, 7, 5, 3, 2].map((students, b) => ({ from: b * 0.5, to: (b + 1) * 0.5, students })) },
  items: [
    { id: 'q1', title: 'Capital of Rwanda?', points: 2, attempts: 42, answered: 41, difficulty: 0.81, discrimination: 0.42, pointBiserial: 0.38, flags: [],
      options: [{ option: 'Huye', correct: false, chosen: 8, share: 0.19, upper: 1, lower: 5 }, { option: 'Kigali', correct: true, chosen: 34, share: 0.81, upper: 10, lower: 6 }] },
    { id: 'q5', title: 'Largest lake?', points: 3, attempts: 42, answered: 40, difficulty: remarked ? 0.55 : 0.38, discrimination: remarked ? 0.35 : -0.45, pointBiserial: remarked ? 0.3 : -0.4,
      flags: remarked ? [] : [{ code: 'negative_discrimination', message: 'Students who did better overall did WORSE on this question. The answer key may be wrong.' }],
      options: [{ option: 'Kivu', correct: false, chosen: 25, share: 0.6, upper: 9, lower: 3 }, { option: 'Muhazi', correct: true, chosen: 15, share: 0.36, upper: 1, lower: 7 }] } ],
  notes: [] });
http.createServer((req, res) => {
  const url = req.url.split('?')[0]; const json = (o, code = 200) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
  let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
    const b = (() => { try { return JSON.parse(body || '{}'); } catch { return {}; } })();
    if (url === '/__calls') return json(calls);
    if (url === '/api/auth/refresh') return json({ accessToken: 't', expiresIn: 3600 });
    if (url === '/api/auth/me') return json({ user: { id: 'u1', name: 'Lecturer', email: 'l@example.org', role: 'INSTRUCTOR' } });
    if (url === '/api/billing/me') return json({ plan: 'PRO', planName: 'Pro', wallet: 0, subscription: null, usage: { day: { used: 1, limit: 475 } } });
    if (url === '/api/forms/F1/studio') return json({ form: { id: 'F1', title: schema.title, schema, open: true, updatedAt: new Date().toISOString() }, links: { fill: '/forms/F1', edit: '/forms/F1/edit', results: '/forms/F1/edit?tab=results' }, responses: 42,
      review: { score: 90, ready: true, findings: [], questions: 2, sections: 0 }, versions: [], codebook: [], summaries: [] });
    if (url === '/api/forms/F1/quiz-check') return json(remarked ? { success: true, isQuiz: true, ok: true, errors: 0, warnings: 0, questions: 2, marked: 2, totalPoints: 5, issues: [] }
      : { success: true, isQuiz: true, ok: false, errors: 1, warnings: 1, questions: 2, marked: 2, totalPoints: 5, issues: [{ severity: 'error', code: 'key_not_in_options', questionId: 'q5', question: 'Largest lake?', message: 'The correct answer "Muhazi" matches no option.' }, { severity: 'warning', code: 'duplicate_options', questionId: 'q1', question: 'Capital of Rwanda?', message: 'Two options read the same.' }] });
    if (url === '/api/forms/F1/item-analysis') return json(analysis());
    if (url === '/api/forms/F1/regrade/preview') { calls.push('preview'); return json({ success: true, total: 42, marked: 42, unchanged: 30, raised: 8, lowered: 4, unreadable: 0, affected: 12, shown: 3,
      byQuestion: [{ id: 'q5', title: 'Largest lake?', raised: 8, lowered: 4 }],
      rows: [{ id: 'a', respondent: 'Uwase Aline', before: { score: 2, maxScore: 5 }, after: { score: 5, maxScore: 5 }, questions: [] }, { id: 'b', respondent: 'Mugisha Eric', before: { score: 5, maxScore: 5 }, after: { score: 2, maxScore: 5 }, questions: [] }, { id: 'c', respondent: null, before: null, after: { score: 3, maxScore: 5 }, questions: [] }] }); }
    if (url === '/api/forms/F1/regrade/apply') { calls.push(['apply', b]); if (b.confirm !== true || !b.reason) return json({ error: 'Confirm with a reason.' }, 400); remarked = true; return json({ success: true, changed: 12, skipped: 0, total: 42, ...(b.notify ? { notices: { sent: 7, failed: 1, withoutEmail: 4, unchangedScore: 0, skippedOverLimit: 0 } } : {}) }); }
    if (url === '/api/forms/F1/item-analysis/export.xlsx' || url === '/api/forms/F1/item-analysis/export.csv') {
      const csv = url.endsWith('.csv'); calls.push(csv ? 'csv' : 'xlsx');
      res.writeHead(200, { 'Content-Type': csv ? 'text/csv' : 'application/octet-stream', 'Content-Disposition': `attachment; filename="Entrepreneurship CAT question analysis.${csv ? 'csv' : 'xlsx'}"; filename*=UTF-8''Entrepreneurship%20CAT%20question%20analysis.${csv ? 'csv' : 'xlsx'}` });
      return res.end(csv ? '\uFEFF"#","Question"\r\n"1","Easy"' : 'PK-fake-xlsx');
    }
    if (url === '/api/forms/F1/responses') return json({ submissions: [] });
    if (url === '/api/forms/F1/class-review') return json({ flags: {} });
    json({});
  });
}).listen(3000, '127.0.0.1', () => console.log('studio mock on 3000'));
