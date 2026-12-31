import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import type { AddressInfo } from 'node:net';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { OwnedRecordStore } from '../server/services/storage/ownedRecordStore.ts';
import { createNotebooks, type NotebookRecord } from '../server/services/notebooks/service.ts';
import { notebookTools, notebookPrompts, SCOPE_NOTEBOOKS } from '../server/services/mcp/notebookTools.ts';
import { createMcpHandler } from '../server/services/mcp/protocol.ts';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nb-test-'));
for (const k of ['EXAMS_DIR', 'DOCUMENTS_DIR', 'ASSESSMENTS_DIR', 'COURSES_DIR', 'FILES_DIR', 'FILE_STORE_DIR', 'JOBS_DIR', 'NOTEBOOKS_DIR']) process.env[k] = path.join(tmp, k.toLowerCase());
process.env.FILE_URL_SECRET = 'f'.repeat(40);

const mk = () => createNotebooks({ store: new OwnedRecordStore<NotebookRecord>(fs.mkdtempSync(path.join(tmp, 's-'))), now: () => '2026-12-30T10:00:00.000Z' });
const GDP = 'Gross domestic product measures the total value of goods and services produced in an economy in a year. Inflation is a sustained rise in the general price level. Unemployment counts people without work who are looking for it.';
const pdf = async (lines: string[]) => { const d = await PDFDocument.create(); const f = await d.embedFont(StandardFonts.Helvetica); for (const l of lines) d.addPage([500, 300]).drawText(l, { x: 20, y: 150, size: 12, font: f }); return Buffer.from(await d.save()); };

test('a notebook keeps text and file sources, finds the passages with their pages, and cites them', async () => {
  const nb = mk(); const n = await nb.create('u1', { title: 'Econ 201', kind: 'course' });
  const a = await nb.addText('u1', n.id, 'Lecture 1', GDP); assert.equal(a.id, 'S1');
  const b = await nb.addFile('u1', n.id, { name: 'Notes.pdf', buffer: await pdf(['Elasticity measures how demand responds to a change in price.', 'The Gini coefficient measures income inequality in a country.']) });
  assert.deepEqual([b.id, b.title, b.pages], ['S2', 'Notes', 2]);
  const r = await nb.search('u1', n.id, 'what is the gini coefficient'); assert.equal(r.passages[0].source, 'S2'); assert.equal(r.passages[0].page, 2); assert.match(r.passages[0].text, /income inequality/);
  assert.equal((await nb.search('u1', n.id, 'photosynthesis chlorophyll')).passages.length, 0, 'nothing is invented when the sources do not cover it');
  assert.equal((await nb.search('u1', n.id, 'inflation price level')).passages[0].source, 'S1');
});

test('csv and text files are read too, and an unreadable file is refused with a reason', async () => {
  const nb = mk(); const n = await nb.create('u1', { title: 'Data' });
  const c = await nb.addFile('u1', n.id, { name: 'districts.csv', buffer: Buffer.from('district,rate\nHuye,12\nGasabo,9\n') }); assert.equal(c.kind, 'file');
  assert.match((await nb.search('u1', n.id, 'Huye rate')).passages[0].text, /Huye/);
  await assert.rejects(() => nb.addFile('u1', n.id, { name: 'x.exe', buffer: Buffer.from('MZ\0\0') }), (e: any) => ['UNSUPPORTED', 'NO_TEXT'].includes(e.code));
});

test('a note with a citation is kept only if the quote is really in that source', async () => {
  const nb = mk(); const n = await nb.create('u1', { title: 'N' }); await nb.addText('u1', n.id, 'Lecture', GDP);
  const ok = await nb.saveNote('u1', n.id, { text: 'GDP is output.', citations: [{ source: 'S1', quote: 'total value of goods and services produced' }], by: 'ai' }); assert.equal(ok.citations, 1);
  await assert.rejects(() => nb.saveNote('u1', n.id, { text: 'GDP is magic.', citations: [{ source: 'S1', quote: 'GDP is calculated by magicians' }], by: 'ai' }), (e: any) => e.code === 'CITATION_NOT_IN_SOURCE');
  await assert.rejects(() => nb.saveNote('u1', n.id, { text: 'x', citations: [{ source: 'S9', quote: 'total value of goods' }], by: 'ai' }), (e: any) => e.code === 'CITATION_NOT_IN_SOURCE');
  const un = await nb.saveNote('u1', n.id, { text: 'My own thought.', by: 'you' }); assert.equal(un.uncited, true);
  assert.equal((await nb.notes('u1', n.id)).notes.length, 2, 'the refused notes were not saved');
});

test('one person can never see or change another person\u2019s notebook', async () => {
  const nb = mk(); const n = await nb.create('u1', { title: 'Private' }); await nb.addText('u1', n.id, 'S', GDP);
  for (const f of [() => nb.search('u2', n.id, 'gdp'), () => nb.sources('u2', n.id), () => nb.addText('u2', n.id, 't', GDP), () => nb.saveNote('u2', n.id, { text: 'x y', by: 'you' }), () => nb.removeSource('u2', n.id, 'S1')]) await assert.rejects(f, (e: any) => e.code === 'NOT_FOUND');
  assert.deepEqual(await nb.list('u2'), []); assert.deepEqual(await nb.searchAll('u2', 'gdp'), []);
});

test('removing a source removes its passages, and the notebook has sensible limits', async () => {
  const nb = mk(); const n = await nb.create('u1', { title: 'L' }); await nb.addText('u1', n.id, 'A', GDP); await nb.addText('u1', n.id, 'B', 'Elasticity of demand is the responsiveness of quantity demanded to price.');
  await nb.removeSource('u1', n.id, 's1'); assert.equal((await nb.search('u1', n.id, 'gross domestic product')).passages.length, 0); assert.equal((await nb.sources('u1', n.id)).sources.length, 1);
  await assert.rejects(() => nb.addText('u1', n.id, 'big', 'x'.repeat(200_001)), (e: any) => e.code === 'TOO_LONG');
  await assert.rejects(() => nb.addText('u1', n.id, 'empty', '          '), (e: any) => e.code === 'NO_TEXT');
});

const run = (h: ReturnType<typeof createMcpHandler>, name: string, args: unknown, user = 'u1', scopes = [SCOPE_NOTEBOOKS]) => h({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, { userId: user, scopes: new Set(scopes) }).then((r: any) => { const x = r.body.result ?? {}; return { error: !!x.isError || !!r.body.error, text: x.content?.[0]?.text ?? r.body.error?.message ?? '' }; });

test('the connector gives an AI app notebook tools, the search and fetch pair ChatGPT looks for, and refuses invented citations', async () => {
  const nb = mk(); const h = createMcpHandler(notebookTools(nb, { uploadLink: (u, n) => `https://x/n/${u}.${n}`, pageUrl: (n) => `https://x/notebooks/${n}` }), { name: 't', version: '1' }, notebookPrompts);
  const created = JSON.parse((await run(h, 'makdive_create_notebook', { title: 'Study', kind: 'course' })).text); const id = created.id;
  assert.ok(!(await run(h, 'makdive_add_text_source', { notebookId: id, title: 'Lecture', text: GDP })).error);
  const found = JSON.parse((await run(h, 'makdive_search_notebook', { notebookId: id, query: 'inflation' })).text); assert.match(found.passages[0].text, /sustained rise/); assert.match(found.note, /cite them/);
  const s = JSON.parse((await run(h, 'search', { query: 'unemployment' })).text); assert.ok(s.results.length >= 1); assert.deepEqual(Object.keys(s.results[0]).sort(), ['id', 'text', 'title', 'url']); assert.match(s.results[0].url, /notebooks\//);
  const f = JSON.parse((await run(h, 'fetch', { id: s.results[0].id })).text); assert.match(f.text, /without work/); assert.ok(f.title && f.url);
  assert.match((await run(h, 'makdive_save_note', { notebookId: id, text: 'Bad', citations: [{ source: 'S1', quote: 'not in the source at all' }] })).text, /not in the cited source|not in the source/);
  assert.ok(!(await run(h, 'makdive_save_note', { notebookId: id, text: 'Good', citations: [{ source: 'S1', quote: 'sustained rise in the general price level' }] })).error);
  assert.equal(JSON.parse((await run(h, 'makdive_get_notebook_upload_link', { notebookId: id })).text).expiresInMinutes, 120);
  assert.ok((await run(h, 'makdive_search_notebook', { notebookId: id, query: 'inflation' }, 'u2')).error, 'another person cannot read it');
  assert.ok((await run(h, 'search', { query: 'inflation' }, 'u1', [])).error, 'without the scope the tools do not exist');
  const tools = ((await h({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, { userId: 'u1', scopes: new Set([SCOPE_NOTEBOOKS]) })).body as any).result.tools;
  assert.equal(tools.find((t: any) => t.name === 'search').annotations.readOnlyHint, true); assert.equal(tools.find((t: any) => t.name === 'makdive_save_note').annotations.readOnlyHint, false);
  const pr = ((await h({ jsonrpc: '2.0', id: 3, method: 'prompts/get', params: { name: 'study_notebook' } }, { userId: 'u1', scopes: new Set([SCOPE_NOTEBOOKS]) })).body as any).result.messages[0].content.text; assert.match(pr, /Answer only from the passages/);
});

test('files reach a notebook through a signed link, over real HTTP, only for the right link', async () => {
  const { createUploadLinkRouter } = await import('../server/routes/examRoutes.ts');
  const { notebooks } = await import('../server/services/educationRuntime.ts');
  const { signUploadLink } = await import('../server/services/exams/uploadLink.ts');
  const { getFileUrlSecret } = await import('../server/auth/secrets.ts');
  const n = await notebooks.create('lect-1', { title: 'Research' });
  const app = express(); app.use(createUploadLinkRouter()); const server = app.listen(0); const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const tok = signUploadLink('lect-1', n.id, getFileUrlSecret(), Date.now(), undefined, 'notebook');
    const page = await fetch(`${base}/n/${tok}`); const html = await page.text(); assert.equal(page.status, 200); assert.match(html, /Add sources/); assert.match(html, /api\/notebook-link/);
    const send = async (name: string, body: Buffer, token = tok) => { const fd = new FormData(); fd.append('scripts', new Blob([body]), name); return fetch(`${base}/api/notebook-link/${token}`, { method: 'POST', body: fd }); };
    const ok = await send('survey.pdf', await pdf(['Youth unemployment in the survey is reported for ages sixteen to thirty.'])); assert.equal(ok.status, 201, JSON.stringify(await ok.clone().json()));
    assert.match((await notebooks.search('lect-1', n.id, 'youth unemployment ages')).passages[0].text, /sixteen to thirty/);
    assert.equal((await fetch(`${base}/n/${tok}x`)).status, 410);
    const exam = signUploadLink('lect-1', n.id, getFileUrlSecret(), Date.now(), undefined, 'upload'); assert.equal((await fetch(`${base}/n/${exam}`)).status, 410, 'an exam upload link does not open a notebook');
    const other = signUploadLink('lect-2', n.id, getFileUrlSecret(), Date.now(), undefined, 'notebook'); const stolen = await send('x.txt', Buffer.from('hello hello hello hello'), other); assert.equal(stolen.status, 422, 'another person\u2019s link cannot add to this notebook');
    assert.equal((await notebooks.sources('lect-1', n.id)).sources.length, 1);
  } finally { server.close(); }
});
