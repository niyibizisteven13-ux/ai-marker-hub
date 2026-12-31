import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { OwnedRecord, OwnedRecordStore } from '../storage/ownedRecordStore.js';
import { extractForIndex } from '../knowledge/extract.js';
import { splitDocumentIntoChunks } from '../ExtractionQualityService.js';

/**
 * Notebooks: a person's own place for a subject, a course or a research project. Sources go in once (files, pasted
 * text), are cut into passages with their page, and every answer, whether from Makdive or from the person's own Claude or
 * ChatGPT, is built from those passages and cites them. Notes are kept with their citations, and a citation is only
 * accepted when its quote really is in the source, so an AI cannot invent a reference.
 */

export class NotebookError extends Error { constructor(public code: string, message: string, public status = 400) { super(message); } }

export interface Source { id: string; title: string; kind: 'file' | 'text'; addedAt: string; pages: number; chars: number; passages: number; note?: string }
export interface Passage { id: string; sourceId: string; text: string; page?: number; section?: string }
export interface Citation { source: string; quote: string; page?: number; verified: boolean }
export interface Note { id: string; text: string; citations: Citation[]; by: 'you' | 'ai'; at: string }
export interface NotebookRecord extends OwnedRecord { title: string; kind: 'course' | 'research' | 'exam' | 'general'; sources: Source[]; passages: Passage[]; notes: Note[]; sourceSeq: number }

export const LIMITS = { sources: 100, passages: 6000, textChars: 200_000, noteChars: 4000, fileBytes: 40 * 1024 * 1024 };
const KINDS = ['course', 'research', 'exam', 'general'] as const;

const norm = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/\s+/g, ' ').trim();
const terms = (s: string) => [...new Set(norm(s).split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 2))];

export interface NotebookDeps { store: OwnedRecordStore<NotebookRecord>; now?: () => string }

export function createNotebooks(deps: NotebookDeps) {
  const now = deps.now ?? (() => new Date().toISOString());
  const get = async (userId: string, id: string) => (await deps.store.get(id, userId)) ?? (() => { throw new NotebookError('NOT_FOUND', 'No such notebook.', 404); })();
  const srcLabel = (n: number) => `S${n}`;

  async function create(userId: string, input: { title?: string; kind?: string }) {
    const title = (input.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 120) || 'Untitled notebook';
    const kind = (KINDS as readonly string[]).includes(input.kind ?? '') ? (input.kind as NotebookRecord['kind']) : 'general';
    const rec = await deps.store.create(userId, { title, kind, sources: [], passages: [], notes: [], sourceSeq: 0 } as Omit<NotebookRecord, keyof OwnedRecord>);
    return summary(rec);
  }
  const summary = (n: NotebookRecord) => ({ id: n.id, title: n.title, kind: n.kind, sources: n.sources.length, notes: n.notes.length, updatedAt: n.updatedAt });
  async function list(userId: string) { return (await deps.store.list(userId, 100)).map(summary); }

  /** Adds already-extracted text (page by page when known) as one source. */
  async function addSegments(userId: string, id: string, title: string, kind: Source['kind'], segments: Array<{ text: string; page?: number; section?: string }>, pages: number, warnings: string[] = []) {
    const parts: Array<Omit<Passage, 'id' | 'sourceId'>> = [];
    for (const s of segments) for (const t of splitDocumentIntoChunks(s.text, 1100, 140)) parts.push({ text: t, ...(s.page ? { page: s.page } : {}), ...(s.section ? { section: s.section } : {}) });
    if (!parts.length) throw new NotebookError('NO_TEXT', 'No readable text was found in this source.', 422);
    let out!: Source;
    await deps.store.update(id, userId, (n) => {
      if (n.sources.length >= LIMITS.sources) throw new NotebookError('TOO_MANY_SOURCES', `A notebook holds at most ${LIMITS.sources} sources.`, 413);
      if (n.passages.length + parts.length > LIMITS.passages) throw new NotebookError('NOTEBOOK_FULL', 'This notebook is full. Start a new notebook for the next topic.', 413);
      n.sourceSeq = (n.sourceSeq ?? 0) + 1; const sid = srcLabel(n.sourceSeq);
      out = { id: sid, title: title.slice(0, 160), kind, addedAt: now(), pages, chars: parts.reduce((a, p) => a + p.text.length, 0), passages: parts.length, ...(warnings.length ? { note: warnings[0].slice(0, 200) } : {}) };
      n.sources.push(out); parts.forEach((p, i) => n.passages.push({ id: `${sid}.${i + 1}`, sourceId: sid, ...p }));
    });
    return out;
  }
  const mustOwn = async (userId: string, id: string) => { await get(userId, id); };

  async function addText(userId: string, id: string, title: string, text: string) {
    await mustOwn(userId, id);
    if (text.length > LIMITS.textChars) throw new NotebookError('TOO_LONG', `Add at most ${LIMITS.textChars.toLocaleString('en-US')} characters at a time; add long material as a file.`, 413);
    return addSegments(userId, id, title || 'Pasted text', 'text', [{ text }], 1);
  }

  async function addFile(userId: string, id: string, f: { name: string; buffer: Buffer }) {
    await mustOwn(userId, id);
    if (f.buffer.length > LIMITS.fileBytes) throw new NotebookError('TOO_LARGE', `Files may be at most ${Math.round(LIMITS.fileBytes / 1048576)} MB.`, 413);
    const dir = await mkdtemp(path.join(os.tmpdir(), 'nb-')); const safe = f.name.replace(/[^\w.\- ]+/g, '_').slice(-120) || 'file';
    try {
      const file = path.join(dir, safe); await writeFile(file, f.buffer);
      const x = await extractForIndex(file, safe);
      if (!x.supported) throw new NotebookError('UNSUPPORTED', x.warnings[0] ?? 'This kind of file cannot be read yet.', 415);
      const segs = x.segments.map((s) => ({ text: s.text, page: s.page ?? s.slide, section: s.sheet ?? s.section }));
      return await addSegments(userId, id, safe.replace(/\.[A-Za-z0-9]{1,5}$/, ''), 'file', segs, x.pages ?? Math.max(1, ...x.segments.map((s) => s.page ?? s.slide ?? 1)), x.warnings);
    } finally { await rm(dir, { recursive: true, force: true }); }
  }

  /** Keyword ranking (BM25-style) over the notebook's passages. Returns the passages with their citation handles. */
  function rank(n: NotebookRecord, query: string, limit: number) {
    const q = terms(query); if (!q.length) return [];
    const docs = n.passages.map((p) => ({ p, t: norm(p.text) })); const N = docs.length || 1; const avg = docs.reduce((a, d) => a + d.t.length, 0) / N || 1;
    const df = new Map(q.map((t) => [t, docs.filter((d) => d.t.includes(t)).length]));
    return docs.map(({ p, t }) => {
      let score = 0; for (const term of q) { const f = t.split(term).length - 1; if (!f) continue; const idf = Math.log(1 + (N - (df.get(term) ?? 0) + 0.5) / ((df.get(term) ?? 0) + 0.5)); score += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (t.length / avg)))); }
      return { p, score };
    }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, limit)
      .map(({ p, score }) => ({ passageId: p.id, source: p.sourceId, title: n.sources.find((s) => s.id === p.sourceId)?.title ?? '', page: p.page ?? null, text: p.text.slice(0, 900), score: Math.round(score * 100) / 100 }));
  }
  async function search(userId: string, id: string, query: string, limit = 6) { const n = await get(userId, id); return { notebook: n.title, query, passages: rank(n, query, Math.max(1, Math.min(10, limit))), note: 'Answer only from these passages and cite them as [S1 p.3]. If they do not answer the question, say the sources do not cover it.' }; }
  /** Searches every notebook the person has, best passages first. */
  async function searchAll(userId: string, query: string, limit = 8) {
    const out: Array<ReturnType<typeof rank>[number] & { notebookId: string; notebook: string }> = [];
    for (const m of await deps.store.list(userId, 100)) { const n = await get(userId, m.id); for (const r of rank(n, query, limit)) out.push({ ...r, notebookId: n.id, notebook: n.title }); }
    return out.sort((a, b) => b.score - a.score).slice(0, limit);
  }
  async function passage(userId: string, id: string, passageId: string) { const n = await get(userId, id); const p = n.passages.find((x) => x.id === passageId); if (!p) throw new NotebookError('NOT_FOUND', 'No such passage.', 404); const s = n.sources.find((x) => x.id === p.sourceId); return { notebook: n.title, source: p.sourceId, title: s?.title ?? '', page: p.page ?? null, text: p.text }; }
  async function sources(userId: string, id: string) { const n = await get(userId, id); return { notebook: n.title, kind: n.kind, sources: n.sources, notes: n.notes.length }; }

  /** Saves a note. Every citation's quote must appear in the cited source, or the note is refused and says which. */
  async function saveNote(userId: string, id: string, input: { text: string; citations?: Array<{ source: string; quote: string; page?: number }>; by: 'you' | 'ai' }) {
    const n = await get(userId, id); const text = input.text.trim().slice(0, LIMITS.noteChars); if (!text) throw new NotebookError('EMPTY', 'The note is empty.');
    const bad: string[] = []; const cites: Citation[] = (input.citations ?? []).slice(0, 12).map((c) => {
      const src = n.sources.find((s) => s.id.toLowerCase() === c.source.toLowerCase()); const q = norm(c.quote);
      const ok = !!src && q.length >= 6 && n.passages.some((p) => p.sourceId === src.id && (c.page === undefined || p.page === undefined || p.page === c.page) && norm(p.text).includes(q));
      if (!ok) bad.push(`${c.source}: "${c.quote.slice(0, 50)}"`);
      return { source: src?.id ?? c.source, quote: c.quote.slice(0, 300), ...(c.page ? { page: c.page } : {}), verified: ok };
    });
    if (bad.length) throw new NotebookError('CITATION_NOT_IN_SOURCE', `Not saved. These quotes are not in the cited source: ${bad.join('; ')}. Quote the source exactly, or save the note without a citation.`, 422);
    const note: Note = { id: randomUUID(), text, citations: cites, by: input.by, at: now() };
    await deps.store.update(id, userId, (r) => { r.notes.push(note); if (r.notes.length > 500) r.notes.splice(0, r.notes.length - 500); });
    return { saved: true, id: note.id, citations: cites.length, uncited: cites.length === 0 };
  }
  async function notes(userId: string, id: string) { const n = await get(userId, id); return { notebook: n.title, notes: n.notes.slice(-60).map((x) => ({ id: x.id, by: x.by, at: x.at, text: x.text, citations: x.citations.map((c) => `${c.source}${c.page ? ` p.${c.page}` : ''}`) })) }; }
  async function removeSource(userId: string, id: string, sourceId: string) {
    await mustOwn(userId, id); let removed = 0;
    await deps.store.update(id, userId, (n) => { const i = n.sources.findIndex((s) => s.id.toLowerCase() === sourceId.toLowerCase()); if (i < 0) return; removed = 1; const sid = n.sources[i].id; n.sources.splice(i, 1); n.passages = n.passages.filter((p) => p.sourceId !== sid); });
    if (!removed) throw new NotebookError('NOT_FOUND', 'No such source.', 404); return { removed: true };
  }
  return { create, list, addText, addFile, search, searchAll, passage, sources, saveNote, notes, removeSource };
}
export type Notebooks = ReturnType<typeof createNotebooks>;
