import test from 'node:test';
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { analyzeItems } from '../server/services/forms/itemAnalysis.ts';
import { itemAnalysisCsv, itemAnalysisWorkbook } from '../server/services/forms/itemAnalysisExport.ts';

const mc = (id: string, label: string, key: string) => ({ id, type: 'radio', label, points: 1, options: ['A', 'B', '=EVIL()'], correctAnswer: key });
const schema = { title: 'Cells quiz', isQuiz: true, fields: [mc('q1', 'Easy one', 'A'), mc('q2', '=HYPERLINK("http://evil","click")', 'B')] };
const responses = Array.from({ length: 40 }, (_, i) => ({ data: JSON.stringify({ q1: 'A', q2: i % 2 ? 'B' : 'A' }) }));
const analysis = analyzeItems(schema, responses);

test('the workbook has Summary, Questions and Options with the analysis numbers', async () => {
  const { name, data } = await itemAnalysisWorkbook({ title: 'Cells quiz', analysis });
  assert.equal(name, 'Cells quiz question analysis.xlsx');
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(data as any);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Summary', 'Questions', 'Options']);
  const q = wb.getWorksheet('Questions')!;
  assert.equal(q.rowCount, 3); assert.equal(q.getRow(2).getCell(6).value, 1);        // q1: everyone right
  assert.equal(q.getRow(3).getCell(6).value, 0.5);                                   // q2: half right
  const summary = wb.getWorksheet('Summary')!; const find = (k: string) => { let v: unknown; summary.eachRow((r) => { if (r.getCell(1).value === k) v = r.getCell(2).value; }); return v; };
  assert.equal(find('Students'), 40); assert.equal(find('Maximum score'), 2);
  assert.ok(wb.getWorksheet('Options')!.rowCount > 1);
});

test('text a spreadsheet could run as a formula is neutralised everywhere', async () => {
  const { data } = await itemAnalysisWorkbook({ title: 'Cells quiz', analysis });
  const wb = new ExcelJS.Workbook(); await wb.xlsx.load(data as any);
  const cells: string[] = [];
  for (const ws of wb.worksheets) ws.eachRow((r) => r.eachCell((c) => { if (typeof c.value === 'string') cells.push(c.value); }));
  assert.ok(cells.some((c) => c.includes('HYPERLINK')) && cells.some((c) => c.includes('EVIL()')), 'the text is there');
  assert.ok(!cells.some((c) => /^[=+\-@]/.test(c)), 'but never starts like a formula');
  const csv = itemAnalysisCsv({ title: 'Cells quiz', analysis }).data;
  assert.ok(!csv.split('\r\n').some((l) => /(^|,)"[=+\-@]/.test(l)), 'the CSV is safe too');
});

test('the CSV is Excel-friendly (BOM, quoted, one row per question) and file names are safe', () => {
  const csv = itemAnalysisCsv({ title: 'a/b:c*"?', analysis });
  assert.equal(csv.name, 'a b c question analysis.csv');
  assert.ok(csv.data.startsWith('﻿"#"')); assert.equal(csv.data.split('\r\n').length, 3);
});
