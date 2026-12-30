import { Router, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { notebooks } from '../services/educationRuntime.js';
import { LIMITS, NotebookError } from '../services/notebooks/service.js';
import logger from '../utils/logger.js';

/** The signed-in person's notebooks (mount behind requireAuth). Everything is scoped to the caller. */
const uid = (req: Request): string => (req as any).user?.userId;
const fail = (res: Response, err: unknown) => {
  if (err instanceof NotebookError) return res.status(err.status).json({ code: err.code, error: err.message });
  if (err instanceof z.ZodError) return res.status(400).json({ code: 'INVALID_REQUEST', error: err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ') });
  logger.error('[notebooks] request failed', { errorType: (err as Error)?.name });
  return res.status(500).json({ code: 'INTERNAL_ERROR', error: 'The request could not be completed.' });
};
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: LIMITS.fileBytes, files: 10, fields: 5 } });
export const notebooksRouter = Router();

notebooksRouter.get('/', async (req, res) => { try { res.json({ notebooks: await notebooks.list(uid(req)) }); } catch (e) { fail(res, e); } });
notebooksRouter.post('/', async (req, res) => { try { const b = z.object({ title: z.string().max(120).optional(), kind: z.string().max(20).optional() }).strict().parse(req.body ?? {}); res.status(201).json(await notebooks.create(uid(req), b)); } catch (e) { fail(res, e); } });
notebooksRouter.get('/:id', async (req, res) => { try { res.json(await notebooks.sources(uid(req), req.params.id)); } catch (e) { fail(res, e); } });
notebooksRouter.post('/:id/text', async (req, res) => { try { const b = z.object({ title: z.string().max(160).default('Pasted text'), text: z.string().min(10).max(LIMITS.textChars) }).strict().parse(req.body); res.status(201).json(await notebooks.addText(uid(req), req.params.id, b.title, b.text)); } catch (e) { fail(res, e); } });
notebooksRouter.post('/:id/files', upload.array('files', 10), async (req, res) => {
  try {
    const out: unknown[] = []; const rejected: Array<{ fileName: string; reason: string }> = [];
    for (const f of (req.files as Express.Multer.File[] | undefined) ?? []) { try { out.push(await notebooks.addFile(uid(req), req.params.id, { name: f.originalname, buffer: f.buffer })); } catch (e) { if (e instanceof NotebookError && e.code === 'NOT_FOUND') throw e; rejected.push({ fileName: f.originalname, reason: e instanceof NotebookError ? e.message : 'Could not read this file.' }); } }
    res.status(out.length ? 201 : 422).json({ added: out, rejected });
  } catch (e) { fail(res, e); }
});
notebooksRouter.post('/:id/search', async (req, res) => { try { const b = z.object({ query: z.string().min(2).max(300), limit: z.number().int().min(1).max(10).optional() }).strict().parse(req.body); res.json(await notebooks.search(uid(req), req.params.id, b.query, b.limit)); } catch (e) { fail(res, e); } });
notebooksRouter.get('/:id/notes', async (req, res) => { try { res.json(await notebooks.notes(uid(req), req.params.id)); } catch (e) { fail(res, e); } });
notebooksRouter.post('/:id/notes', async (req, res) => { try { const b = z.object({ text: z.string().min(2).max(4000), citations: z.array(z.object({ source: z.string().max(10), quote: z.string().min(6).max(300), page: z.number().int().optional() })).max(12).optional() }).strict().parse(req.body); res.status(201).json(await notebooks.saveNote(uid(req), req.params.id, { ...b, by: 'you' })); } catch (e) { fail(res, e); } });
notebooksRouter.delete('/:id/sources/:sid', async (req, res) => { try { res.json(await notebooks.removeSource(uid(req), req.params.id, req.params.sid)); } catch (e) { fail(res, e); } });
