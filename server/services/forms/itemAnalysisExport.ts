import ExcelJS from 'exceljs';
import type { ItemAnalysis } from './itemAnalysis.js';
import { cellText } from '../exams/workbook.js';

/**
 * The question analysis as an Excel workbook (Summary, Questions, Options) or one CSV of the Questions table.
 * Text that a spreadsheet could read as a formula is neutralised (a question or option can start with "=").
 */
const FLAG_LABEL: Record<string, string> = {
  too_easy: 'too easy', too_hard: 'too hard', negative_discrimination: 'check the key (stronger students did worse)', low_discrimination: 'low separation',
  unused_option: 'an option nobody chose', distractor_beats_key: 'strong students preferred a wrong option', rarely_answered: 'often left blank',
};
const flagText = (flags: Array<{ code: string }>) => flags.map((f) => FLAG_LABEL[f.code] ?? f.code).join('; ');
const safeName = (title: string) => `${title.replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Quiz'} question analysis`;

export async function itemAnalysisWorkbook(input: { title: string; analysis: ItemAnalysis }): Promise<{ name: string; data: Buffer }> {
  const { analysis: a } = input;
  const wb = new ExcelJS.Workbook(); wb.creator = 'Bwenge'; wb.created = new Date();

  const ws = wb.addWorksheet('Summary');
  ws.columns = [{ header: 'Measure', key: 'k', width: 34 }, { header: 'Value', key: 'v', width: 22 }];
  const t = a.test;
  const rows: Array<[string, string | number | null]> = [['Quiz', input.title], ['Students', t.students], ['Questions analysed', t.items], ['Maximum score', t.maxScore], ['Average', t.mean], ['Median', t.median],
    ['Standard deviation', t.sd], ['Lowest', t.min], ['Highest', t.max], ['Reliability (Cronbach alpha)', t.alpha], ['Standard error of measurement', t.sem]];
  for (const [k, v] of rows) ws.addRow({ k, v: typeof v === 'string' ? cellText(v) : v ?? '' });
  ws.addRow({}); ws.addRow({ k: 'Marks distribution', v: '' }).font = { bold: true };
  for (const b of t.distribution) ws.addRow({ k: `${b.from} to ${b.to}`, v: b.students });
  if (a.notes.length) { ws.addRow({}); for (const n of a.notes) ws.addRow({ k: cellText(n) }); }
  ws.getRow(1).font = { bold: true };

  const wq = wb.addWorksheet('Questions', { views: [{ state: 'frozen', ySplit: 1 }] });
  wq.columns = [{ header: '#', key: 'n', width: 5 }, { header: 'Question', key: 'q', width: 56 }, { header: 'Points', key: 'p', width: 8 }, { header: 'Students', key: 's', width: 10 }, { header: 'Answered', key: 'a', width: 10 },
    { header: 'Got it right', key: 'd', width: 12 }, { header: 'Separation (top 27% minus bottom 27%)', key: 'x', width: 20 }, { header: 'Correlation with rest of test', key: 'r', width: 16 }, { header: 'Notes', key: 'f', width: 52 }];
  a.items.forEach((it, i) => {
    const row = wq.addRow({ n: i + 1, q: cellText(it.title), p: it.points, s: it.attempts, a: it.answered, d: it.difficulty ?? '', x: it.discrimination ?? '', r: it.pointBiserial ?? '', f: cellText(flagText(it.flags)) });
    row.getCell('d').numFmt = '0%';
  });
  wq.getRow(1).font = { bold: true }; wq.getRow(1).alignment = { wrapText: true, vertical: 'top' };

  const wo = wb.addWorksheet('Options', { views: [{ state: 'frozen', ySplit: 1 }] });
  wo.columns = [{ header: 'Question', key: 'q', width: 50 }, { header: 'Option', key: 'o', width: 32 }, { header: 'Correct answer', key: 'c', width: 14 }, { header: 'Chose it', key: 'n', width: 10 }, { header: 'Share', key: 's', width: 9 },
    { header: 'Top group', key: 'u', width: 11 }, { header: 'Bottom group', key: 'l', width: 13 }];
  for (const it of a.items) for (const o of it.options ?? []) wo.addRow({ q: cellText(it.title), o: cellText(o.option), c: o.correct ? 'yes' : '', n: o.chosen, s: o.share, u: o.upper ?? '', l: o.lower ?? '' }).getCell('s').numFmt = '0%';
  wo.getRow(1).font = { bold: true };
  return { name: `${safeName(input.title)}.xlsx`, data: Buffer.from(await wb.xlsx.writeBuffer()) };
}

export function itemAnalysisCsv(input: { title: string; analysis: ItemAnalysis }): { name: string; data: string } {
  const q = (v: unknown) => `"${cellText(v).replace(/"/g, '""')}"`;
  const lines = [['#', 'Question', 'Points', 'Students', 'Answered', 'Got it right', 'Separation', 'Correlation', 'Notes'].map(q).join(',')];
  input.analysis.items.forEach((it, i) => lines.push([i + 1, it.title, it.points, it.attempts, it.answered, it.difficulty ?? '', it.discrimination ?? '', it.pointBiserial ?? '', flagText(it.flags)].map(q).join(',')));
  return { name: `${safeName(input.title)}.csv`, data: `﻿${lines.join('\r\n')}` };
}
