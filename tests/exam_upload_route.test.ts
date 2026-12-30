import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { PDFDocument } from 'pdf-lib';

// Real routes and the real exam service, with every store in a temporary folder.
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'upload-route-'));
for (const k of ['EXAMS_DIR', 'DOCUMENTS_DIR', 'ASSESSMENTS_DIR', 'COURSES_DIR', 'FILES_DIR', 'FILE_STORE_DIR', 'JOBS_DIR']) process.env[k] = path.join(tmp, k.toLowerCase());
process.env.FILE_URL_SECRET = 'f'.repeat(40);

const pdf = async (tag: string) => { const d = await PDFDocument.create(); d.addPage([300, 400]).drawText(`script ${tag}`, { x: 40, y: 300 }); return Buffer.from(await d.save()); };

test('the upload link page and upload endpoint work end to end, only for the right link', async () => {
  const { createUploadLinkRouter } = await import('../server/routes/examRoutes.ts');
  const { examStore } = await import('../server/services/educationRuntime.ts');
  const { signUploadLink } = await import('../server/services/exams/uploadLink.ts');
  const { getFileUrlSecret } = await import('../server/auth/secrets.ts');
  const exam = await examStore.create('lect-1', { title: 'Econ <b>final</b>', passPercent: 50, questionPaper: null, schemes: [], submissions: [], runs: [], results: {}, resultRevision: 0, audit: [], artifacts: [] } as any);
  const app = express(); app.use(createUploadLinkRouter());
  const server = app.listen(0); const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const tok = signUploadLink('lect-1', exam.id, getFileUrlSecret());
    const page = await fetch(`${base}/u/${tok}`); const html = await page.text();
    assert.equal(page.status, 200); assert.match(html, /Upload scripts/); assert.ok(!html.includes('<b>final'), 'the title is escaped'); assert.equal(page.headers.get('cache-control'), 'no-store');
    assert.equal((await fetch(`${base}/u/${tok}x`)).status, 410, 'a tampered link is refused');
    const live = await fetch(`${base}/live/${tok}`); assert.equal(live.status, 410, 'an upload link does not open the live screen');

    const send = async (names: string[], token = tok) => { const fd = new FormData(); for (const n of names) fd.append('scripts', new Blob([await pdf(n)], { type: 'application/pdf' }), n); return fetch(`${base}/api/upload-link/${token}`, { method: 'POST', body: fd }); };
    const ok = await send(['REG001.pdf', 'REG002.pdf', 'REG003.pdf']); const j = await ok.json() as any;
    assert.equal(ok.status, 201, JSON.stringify(j)); assert.deepEqual(j.accepted.map((a: any) => a.candidateId).sort(), ['REG001', 'REG002', 'REG003']);
    const saved = (await examStore.get(exam.id, 'lect-1'))!; assert.equal(saved.submissions.length, 3, 'the scripts are saved in the exam record'); assert.ok(saved.submissions.every((s) => s.fileId));
    const dup = await send(['REG001.pdf']); // same name and same content as before assert.notEqual(dup.status, 201, 'the same file twice is not added twice'); assert.equal((await examStore.get(exam.id, 'lect-1'))!.submissions.length, 3);
    const other = signUploadLink('lect-2', exam.id, getFileUrlSecret()); const stolen = await send(['REG009.pdf'], other); assert.ok(stolen.status >= 400, 'another lecturer\u2019s link cannot add to this exam');
    assert.equal((await examStore.get(exam.id, 'lect-1'))!.submissions.length, 3);
    assert.equal((await send(['x.pdf'], tok + 'zz')).status, 410);
  } finally { server.close(); }
});
