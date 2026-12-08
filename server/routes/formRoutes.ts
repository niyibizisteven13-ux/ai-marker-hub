import { Router } from 'express';
import { normalizeBranding } from '../../shared/formBranding.js';
import { keepMysebLink, normalizeExam } from '../../shared/examRules.js';
import { NotAQuizError, quizWorkbook, responsesWorkbook } from '../services/forms/resultsWorkbook.js';
import { normalizePicks } from '../../shared/formPool.js';

/** Test-design settings the creator chooses: one question at a time, no going back, a timer per question, no copying, question pools. */
function designSettings(src: any, questions: any[]) {
  const secs = Number(src.perQuestionSeconds);
  const picks = normalizePicks(src.poolPicks, questions);
  return {
    oneAtATime: src.oneAtATime === true || src.noGoingBack === true,
    noGoingBack: src.noGoingBack === true,
    perQuestionSeconds: Number.isFinite(secs) && secs >= 5 ? Math.min(3600, Math.round(secs)) : 0,
    blockCopy: src.blockCopy === true,
    ...(Object.keys(picks).length ? { poolPicks: picks } : { poolPicks: {} }),
  };
}
import { FormOrchestrator } from '../services/FormOrchestrator.js';
import { ResultsPdfService } from '../services/ResultsPdfService.js';
import { GradingService } from '../services/GradingService.js';
import { requireAuth } from '../../production/auth.js';
import logger from '../utils/logger.js';
import { prisma } from '../db.js';
import { FormError, formDataset, formLinks, ownForm, saveForm, setOpen } from '../services/forms/service.js';
import { analyzeItems } from '../services/forms/itemAnalysis.js';
import { itemAnalysisCsv, itemAnalysisWorkbook } from '../services/forms/itemAnalysisExport.js';
import { notifyChanged } from '../services/forms/regradeNotice.js';
import { EmailService } from '../services/EmailService.js';
import { reviewForm } from '../services/forms/review.js';
import { codebook } from '../services/forms/model.js';
import { summarize } from '../services/forms/analysis.js';
import { listVersions } from '../services/forms/versions.js';
import { normalizeFields, CHOICE_KINDS, kindOf } from '../services/forms/model.js';
import { gradeQuiz } from '../services/forms/quiz.js';
import { checkQuiz } from '../services/forms/quizCheck.js';
import { applyRegrade, planRegrade } from '../services/forms/regrade.js';
import { checkUsage } from '../services/billing/usage.js';
import { allowAi, chargeAi, AI_PRICE } from '../services/billing/aiMeter.js';
import { applyWrittenMarks, markSubmissionWithAi } from '../services/forms/aiMarking.js';
import { normalizeAssessment, usesAiGrading } from '../../shared/assessment.js';
import { classReview } from '../services/forms/classReview.js';
import { reviewInputs } from '../services/forms/classReviewInput.js';
import { applyPool } from '../../shared/formPool.js';

const router = Router();
const formOrchestrator = FormOrchestrator.getInstance();
const pdfService = ResultsPdfService.getInstance();
const gradingService = GradingService.getInstance();

router.post('/', requireAuth, async (req, res) => {
  try {
    const {
      title,
      description = '',
      descriptionImageUrl,
      questions,
      blocks = [],
      themeColor = '#D97757',
      isQuiz = false,
      collectEmail = false,
      acceptingResponses = true,
      allowMultipleResponses = true,
      confirmationMessage = 'Your response has been recorded.',
      confirmationTitle = '',
      showScore = true,
      blockPaste = false,
      shuffleQuestions = false,
      shuffleAllOptions = false,
      trackIntegrity = false,
      exam,
      oneAtATime, noGoingBack, perQuestionSeconds, blockCopy, poolPicks,
      quizShowAnswers = false,
      branding,
    } = req.body || {};
    if (typeof title !== 'string' || !title.trim() || !Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ error: 'A title and at least one question are required.' });
    }
    if (questions.length > 100 || questions.some((q: any) => !q || typeof q.title !== 'string' || !q.title.trim())) {
      return res.status(400).json({ error: 'Each question needs a title; forms can contain up to 100 questions.' });
    }
    const userId = (req as any).user?.userId;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const safeThemeColor = /^#[0-9a-fA-F]{6}$/.test(themeColor) ? themeColor : '#D97757';
    const schema = {
      title: title.trim(),
      description: String(description).trim(),
      ...(descriptionImageUrl ? { descriptionImageUrl: String(descriptionImageUrl) } : {}),
      questions,
      blocks: Array.isArray(blocks) ? blocks.slice(0, 100) : [],
      themeColor: safeThemeColor,
      isQuiz: Boolean(isQuiz),
      ...(isQuiz && req.body.assessment ? { assessment: normalizeAssessment(req.body.assessment) } : {}),
      collectEmail: Boolean(collectEmail),
      acceptingResponses: acceptingResponses !== false,
      allowMultipleResponses: allowMultipleResponses !== false,
      confirmationMessage: String(confirmationMessage || 'Your response has been recorded.').slice(0, 1000),
      confirmationTitle: String(confirmationTitle || '').trim().slice(0, 120),
      showScore: showScore !== false,
      blockPaste: blockPaste === true, shuffleQuestions: shuffleQuestions === true, shuffleAllOptions: shuffleAllOptions === true, trackIntegrity: trackIntegrity === true,
      ...(exam ? { exam: normalizeExam(exam) } : {}),
      ...designSettings({ oneAtATime, noGoingBack, perQuestionSeconds, blockCopy, poolPicks }, questions),
      quizShowAnswers: quizShowAnswers === true,
      ...(branding ? { branding: normalizeBranding(branding) } : {}),
      ...(req.body.requirements ? { requirements: String(req.body.requirements).slice(0, 12000) } : {}),
    };
    const rubric = req.body?.rubric && typeof req.body.rubric === 'object' ? JSON.stringify(req.body.rubric) : null;
    const selectionSettings = req.body?.selectionSettings && typeof req.body.selectionSettings === 'object'
      ? JSON.stringify(req.body.selectionSettings)
      : JSON.stringify({ requirements: schema.requirements || schema.description || '' });
    const form = await prisma.applicationForm.create({
      data: { userId, title: schema.title, schema: JSON.stringify(schema), rubric, selectionSettings },
    });
    res.status(201).json({
      success: true,
      form: {
        id: form.id,
        ...schema,
        schema,
        shareableLink: `/forms/${form.id}`,
        responseCount: 0,
        updatedAt: form.updatedAt,
      },
    });
  } catch (error: any) {
    logger.error('Failed to save manually created form', error);
    res.status(500).json({ error: 'Failed to save form.' });
  }
});

router.put('/:id', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId || (req as any).teacher?.teacherId;
    const existing = await prisma.applicationForm.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Form not found.' });
    if (!userId || existing.userId !== userId) return res.status(403).json({ error: 'You do not have access to this form.' });

    let prevSchema: any = {};
    try { prevSchema = JSON.parse(existing.schema || '{}'); } catch { prevSchema = {}; }

    const {
      title = existing.title,
      description = prevSchema.description || '',
      descriptionImageUrl = prevSchema.descriptionImageUrl,
      questions = prevSchema.questions || [],
      blocks = prevSchema.blocks || [],
      themeColor = prevSchema.themeColor || '#D97757',
      isQuiz = prevSchema.isQuiz ?? false,
      assessment = prevSchema.assessment,
      collectEmail = prevSchema.collectEmail ?? false,
      acceptingResponses = prevSchema.acceptingResponses ?? true,
      allowMultipleResponses = prevSchema.allowMultipleResponses ?? true,
      confirmationMessage = prevSchema.confirmationMessage || 'Your response has been recorded.',
      confirmationTitle = prevSchema.confirmationTitle || '',
      showScore = prevSchema.showScore ?? true,
      blockPaste = prevSchema.blockPaste ?? false,
      shuffleQuestions = prevSchema.shuffleQuestions ?? false,
      shuffleAllOptions = prevSchema.shuffleAllOptions ?? false,
      trackIntegrity = prevSchema.trackIntegrity ?? false,
      exam = prevSchema.exam,
      oneAtATime = prevSchema.oneAtATime, noGoingBack = prevSchema.noGoingBack, perQuestionSeconds = prevSchema.perQuestionSeconds, blockCopy = prevSchema.blockCopy, poolPicks = prevSchema.poolPicks,
      requirements = prevSchema.requirements || '',
      quizShowAnswers = prevSchema.quizShowAnswers ?? false,
      branding = prevSchema.branding,
    } = req.body || {};

    if (typeof title !== 'string' || !title.trim() || !Array.isArray(questions) || questions.length === 0) {
      return res.status(400).json({ error: 'A title and at least one question are required.' });
    }

    const safeThemeColor = /^#[0-9a-fA-F]{6}$/.test(themeColor) ? themeColor : '#D97757';
    const nextSchema = {
      ...prevSchema,
      title: title.trim(),
      description: String(description).trim(),
      descriptionImageUrl: descriptionImageUrl || undefined,
      questions,
      blocks: Array.isArray(blocks) ? blocks.slice(0, 100) : [],
      themeColor: safeThemeColor,
      isQuiz: Boolean(isQuiz),
      ...(isQuiz && assessment ? { assessment: normalizeAssessment(assessment) } : {}),
      collectEmail: Boolean(collectEmail),
      acceptingResponses: acceptingResponses !== false,
      allowMultipleResponses: allowMultipleResponses !== false,
      confirmationMessage: String(confirmationMessage || 'Your response has been recorded.').slice(0, 1000),
      confirmationTitle: String(confirmationTitle || '').trim().slice(0, 120),
      showScore: showScore !== false,
      blockPaste: blockPaste === true, shuffleQuestions: shuffleQuestions === true, shuffleAllOptions: shuffleAllOptions === true, trackIntegrity: trackIntegrity === true,
      // The live room can create the MySEB exam while the builder is open: a save from the builder must not drop that link.
      ...(exam ? { exam: keepMysebLink(exam, prevSchema.exam) } : {}),
      ...designSettings({ oneAtATime, noGoingBack, perQuestionSeconds, blockCopy, poolPicks }, questions),
      requirements: String(requirements || '').slice(0, 12000),
      quizShowAnswers: quizShowAnswers === true,
      ...(branding ? { branding: normalizeBranding(branding) } : {}),
    };

    const prevSelection = existing.selectionSettings ? JSON.parse(existing.selectionSettings) : {};
    const nextSelection = req.body?.selectionSettings
      ? { ...prevSelection, ...req.body.selectionSettings, requirements: nextSchema.requirements }
      : { ...prevSelection, requirements: nextSchema.requirements };

    const updated = await prisma.applicationForm.update({
      where: { id: existing.id },
      data: {
        title: nextSchema.title,
        schema: JSON.stringify(nextSchema),
        rubric: req.body?.rubric ? JSON.stringify(req.body.rubric) : existing.rubric,
        selectionSettings: JSON.stringify(nextSelection),
      },
      include: { _count: { select: { submissions: true } } },
    });

    res.json({
      success: true,
      form: {
        id: updated.id,
        ...nextSchema,
        schema: nextSchema,
        shareableLink: `/forms/${updated.id}`,
        responseCount: (updated as any)._count?.submissions ?? 0,
        updatedAt: updated.updatedAt,
      },
    });
  } catch (error: any) {
    logger.error('Failed to update form', error);
    res.status(500).json({ error: 'Failed to update form.' });
  }
});

router.delete('/:id', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId || (req as any).teacher?.teacherId;
    const existing = await prisma.applicationForm.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: 'Form not found.' });
    if (!userId || existing.userId !== userId) return res.status(403).json({ error: 'You do not have access to this form.' });

    const subs = await prisma.formSubmission.findMany({ where: { formId: existing.id } });
    for (const s of subs) {
      await prisma.extractedInsight.deleteMany({ where: { submissionId: s.id } });
    }
    await prisma.formSubmission.deleteMany({ where: { formId: existing.id } });
    await prisma.applicationForm.delete({ where: { id: existing.id } });
    res.json({ success: true });
  } catch (error: any) {
    logger.error('Failed to delete form', error);
    res.status(500).json({ error: 'Failed to delete form.' });
  }
});

// ── Form studio (owner): everything the form page shows, saving the builder's schema, opening and closing ──
const studioFail = (res: any, e: any) => res.status(e instanceof FormError ? (e.code === 'NOT_FOUND' ? 404 : 400) : 500).json({ error: e instanceof FormError ? e.message : 'The form could not be loaded.' });
router.get('/:id/studio', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId;
    const { row, schema } = await ownForm(userId, req.params.id);
    const { ds } = await formDataset(userId, req.params.id);
    res.json({
      success: true,
      form: { id: row.id, title: row.title, schema, open: schema.acceptingResponses !== false, updatedAt: row.updatedAt },
      links: formLinks(row.id), responses: ds.rows.length, review: reviewForm(schema), versions: await listVersions(row.id),
      codebook: codebook(ds.fields), summaries: ds.fields.filter((f) => f.kind !== 'file').map((f) => summarize(ds, f, { examples: 3 })),
    });
  } catch (e) { studioFail(res, e); }
});
/**
 * Things to look at across the whole class: near-identical answers, the same wrong answers, two students on one
 * device. Leads for the lecturer, never a finding, and never a change to a mark.
 */
router.get('/:id/class-review', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId;
    const { schema } = await ownForm(userId, req.params.id);
    const rows = await prisma.formSubmission.findMany({ where: { formId: req.params.id }, orderBy: { createdAt: 'asc' }, take: 400 });
    const { questions, responses } = reviewInputs(schema, rows);
    res.json({ flags: classReview(questions, responses) });
  } catch (e) { studioFail(res, e); }
});
router.put('/:id/schema', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId;
    const schema = req.body?.schema;
    if (!schema || typeof schema !== 'object' || !Array.isArray(schema.fields ?? schema.questions)) return res.status(400).json({ error: 'A form schema with questions is required.' });
    // Room for the form's own pictures (logo, banner, background), which are shrunk in the browser first.
    if (Buffer.byteLength(JSON.stringify(schema)) > 4_000_000) return res.status(413).json({ error: 'The form is too large. Use smaller pictures.' });
    const { schema: prev } = await ownForm(userId, req.params.id);
    if (schema.branding !== undefined) schema.branding = normalizeBranding(schema.branding);
    if (schema.exam !== undefined) schema.exam = keepMysebLink(schema.exam, prev.exam);
    Object.assign(schema, designSettings({ ...prev, ...schema }, schema.fields ?? schema.questions ?? prev.fields ?? prev.questions ?? []));
    if (schema.confirmationTitle !== undefined) schema.confirmationTitle = String(schema.confirmationTitle || '').trim().slice(0, 120);
    if (schema.confirmationMessage !== undefined) schema.confirmationMessage = String(schema.confirmationMessage || 'Your response has been recorded.').slice(0, 1000);
    // Saving from the editor never silently opens or closes the form, and keeps scoring settings.
    await saveForm(userId, req.params.id, { ...prev, ...schema, acceptingResponses: prev.acceptingResponses ?? false });
    res.json({ success: true, review: reviewForm({ ...prev, ...schema }) });
  } catch (e) { studioFail(res, e); }
});
/** Every stored response of a form, in pages (a class can be larger than one query should return). */
async function allResponses(formId: string, cap = 20_000) {
  const out: Array<{ id: string; data: string }> = [];
  for (let cursor: string | undefined; out.length < cap;) {
    const page = await prisma.formSubmission.findMany({ where: { formId }, orderBy: { id: 'asc' }, take: 500, select: { id: true, data: true }, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    out.push(...page);
    if (page.length < 500) break;
    cursor = page[page.length - 1].id;
  }
  return out;
}

/**
 * After fixing an answer key: who would gain or lose marks if every response were marked again with the questions as they are now.
 * Changes nothing. The lecturer reviews this, then confirms with /regrade/apply.
 */
router.post('/:id/regrade/preview', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId;
    const { schema } = await ownForm(userId, req.params.id);
    if (!schema.isQuiz) return res.status(409).json({ error: 'Only quizzes with an answer key can be marked again.' });
    const plan = planRegrade(schema, await allResponses(req.params.id));
    const title = (id: string) => String((schema.fields ?? schema.questions ?? []).find((f: any, i: number) => String(f?.id ?? f?.number ?? i + 1) === id)?.label ?? id).slice(0, 120);
    const rows = [...plan.rows].sort((a, b) => Math.abs((b.after.score - (b.before?.score ?? 0))) - Math.abs((a.after.score - (a.before?.score ?? 0)))).slice(0, 200);
    res.json({ success: true, total: plan.total, marked: plan.marked, unchanged: plan.unchanged, raised: plan.raised, lowered: plan.lowered, unreadable: plan.unreadable,
      affected: plan.rows.length, shown: rows.length,
      byQuestion: Object.entries(plan.byQuestion).map(([id, v]) => ({ id, title: title(id), ...v })),
      rows: rows.map((r) => ({ id: r.submissionId, respondent: r.respondent, before: r.before, after: r.after, questions: r.questions })) });
  } catch (e) { studioFail(res, e); }
});

/** Marks every response again with the current questions and saves the new marks. Every earlier mark is kept in the response's history. */
router.post('/:id/regrade/apply', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId;
    const { schema } = await ownForm(userId, req.params.id);
    if (!schema.isQuiz) return res.status(409).json({ error: 'Only quizzes with an answer key can be marked again.' });
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (req.body?.confirm !== true || !reason) return res.status(400).json({ error: 'Review the preview, then confirm with a reason (for example "question 5 had the wrong answer").' });
    logger.info('[forms] regrade', { formId: req.params.id });
    const out = await applyRegrade(prisma as any, req.params.id, schema, { by: String(userId), reason });
    // Telling students is the lecturer's explicit choice; it never changes the re-marking and its failures are reported, not hidden.
    const notices = req.body?.notify === true
      ? await notifyChanged(out.changes, { title: String(schema.title || 'your quiz'), send: (mail) => EmailService.getInstance().sendEmail({ to: mail.to, subject: mail.subject, text: mail.text, html: mail.html }) })
      : undefined;
    res.json({ success: true, changed: out.changed, skipped: out.skipped, total: out.total, ...(notices ? { notices } : {}) });
  } catch (e) { studioFail(res, e); }
});

/** Checks the quiz's answer key before students sit it (wrong or stale keys, missing points, duplicates). Changes nothing. */
router.get('/:id/quiz-check', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId;
    const { schema } = await ownForm(userId, req.params.id);
    res.json({ success: true, isQuiz: !!schema.isQuiz, ...(schema.isQuiz ? checkQuiz(schema) : {}) });
  } catch (e) { studioFail(res, e); }
});

router.post('/:id/open', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId;
    const version = await setOpen(userId, req.params.id, !!req.body?.open);
    // Opening is never blocked by the check; the lecturer is told what it found so a wrong key is fixed before students sit the quiz.
    let quizCheck: ReturnType<typeof checkQuiz> | undefined;
    if (req.body?.open) { try { const { schema } = await ownForm(userId, req.params.id); if (schema.isQuiz) quizCheck = checkQuiz(schema); } catch { /* the check is advice only */ } }
    res.json({ success: true, open: !!req.body?.open, version, links: formLinks(req.params.id), ...(quizCheck && quizCheck.issues.length ? { quizCheck } : {}) });
  } catch (e) { studioFail(res, e); }
});

router.get('/', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId;
    const forms = await prisma.applicationForm.findMany({
      where: userId ? { userId } : { userId: '__unauthenticated__' },
      orderBy: { updatedAt: 'desc' },
      include: { _count: { select: { submissions: true } } },
    });
    res.json({
      success: true,
      forms: forms.map(({ schema, rubric, selectionSettings, ...form }) => {
        let parsedSchema: any = {};
        try { parsedSchema = JSON.parse(schema || '{}'); } catch { parsedSchema = {}; }
        return {
          ...form,
          schema: parsedSchema,
          rubric: rubric ? JSON.parse(rubric) : null,
          selectionSettings: selectionSettings ? JSON.parse(selectionSettings) : null,
          shareableLink: `/forms/${form.id}`,
          responseCount: form._count.submissions,
        };
      }),
    });
  } catch (error: any) {
    logger.error('Failed to list application forms', error);
    res.status(500).json({ error: 'Failed to load forms.' });
  }
});

router.get('/:id/responses', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId || (req as any).teacher?.teacherId;
    const form = await prisma.applicationForm.findUnique({ where: { id: req.params.id } });
    if (!form) return res.status(404).json({ error: 'Form not found.' });
    if (!userId || form.userId !== userId) return res.status(403).json({ error: 'You do not have access to this form.' });
    const submissions = await prisma.formSubmission.findMany({ where: { formId: form.id }, include: { extractedInsights: true }, orderBy: { createdAt: 'desc' } });
    res.json({
      success: true,
      submissions: submissions.map((submission) => ({
        id: submission.id,
        submittedAt: submission.createdAt,
        answers: JSON.parse(submission.data),
        analysis: submission.extractedInsights
          ? {
              score: submission.extractedInsights.score,
              selected: submission.extractedInsights.selected,
              summary: submission.extractedInsights.summary,
              feedback: submission.extractedInsights.scoringFeedback,
              sentiment: submission.extractedInsights.sentiment,
              skills: (() => {
                try { return JSON.parse(submission.extractedInsights.skills || '[]'); } catch { return []; }
              })(),
              details: (() => { try { return JSON.parse(submission.extractedInsights.scoringDetails || 'null'); } catch { return null; } })(),
              ownerReviewed: (() => { try { return JSON.parse(submission.extractedInsights.scoringDetails || '{}').ownerReview === true; } catch { return false; } })(),
            }
          : null,
      })),
    });
  } catch (error: any) {
    logger.error('Failed to load form responses', error);
    res.status(500).json({ error: 'Failed to load responses.' });
  }
});

router.patch('/:id/responses/:submissionId', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId || (req as any).teacher?.teacherId;
    const form = await prisma.applicationForm.findUnique({ where: { id: req.params.id } });
    if (!form) return res.status(404).json({ error: 'Form not found.' });
    if (!userId || form.userId !== userId) return res.status(403).json({ error: 'You do not have access to this form.' });

    const submission = await prisma.formSubmission.findFirst({
      where: { id: req.params.submissionId, formId: form.id },
    });
    if (!submission) return res.status(404).json({ error: 'Response not found for this form.' });

    const { selected, score, feedback } = req.body || {};
    const updateData: Record<string, any> = {};
    if (typeof selected === 'boolean') updateData.selected = selected;
    if (score !== undefined) {
      const parsedScore = Number(score);
      if (!Number.isFinite(parsedScore) || parsedScore < 0 || parsedScore > 100) {
        return res.status(400).json({ error: 'Score must be a number from 0 to 100.' });
      }
      updateData.score = parsedScore;
    }
    if (feedback !== undefined) {
      if (typeof feedback !== 'string' || feedback.length > 5000) {
        return res.status(400).json({ error: 'Feedback must be text with at most 5,000 characters.' });
      }
      updateData.scoringFeedback = feedback.trim();
    }
    if (Object.keys(updateData).length === 0) {
      return res.status(400).json({ error: 'Provide a selection, score, or feedback change.' });
    }

    const currentInsight = await prisma.extractedInsight.findUnique({ where: { submissionId: submission.id } });
    let currentDetails: Record<string, any> = {};
    try { currentDetails = currentInsight?.scoringDetails ? JSON.parse(currentInsight.scoringDetails) : {}; } catch { currentDetails = {}; }
    updateData.scoringDetails = JSON.stringify({
      ...currentDetails,
      ownerReview: true,
      ownerReviewedAt: new Date().toISOString(),
    });

    const insight = await prisma.extractedInsight.upsert({
      where: { submissionId: submission.id },
      update: updateData,
      create: {
        submissionId: submission.id,
        selected: typeof selected === 'boolean' ? selected : false,
        score: score === undefined ? null : Number(score),
        scoringFeedback: typeof feedback === 'string' ? feedback.trim() : null,
        summary: typeof feedback === 'string' ? feedback.trim() : null,
      },
    });
    res.json({ success: true, insight });
  } catch (error: any) {
    logger.error('Failed to update form response status', error);
    res.status(500).json({ error: 'Failed to update response.' });
  }
});

router.delete('/:id/responses/:submissionId', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId || (req as any).teacher?.teacherId;
    const form = await prisma.applicationForm.findUnique({ where: { id: req.params.id } });
    if (!form) return res.status(404).json({ error: 'Form not found.' });
    if (!userId || form.userId !== userId) return res.status(403).json({ error: 'You do not have access to this form.' });

    const submission = await prisma.formSubmission.findFirst({ where: { id: req.params.submissionId, formId: form.id } });
    if (!submission) return res.status(404).json({ error: 'Response not found for this form.' });
    await prisma.extractedInsight.deleteMany({ where: { submissionId: submission.id } });
    await prisma.formSubmission.delete({ where: { id: submission.id } });
    res.json({ success: true });
  } catch (error: any) {
    logger.error('Failed to delete form response', error);
    res.status(500).json({ error: 'Failed to delete response.' });
  }
});

router.patch('/:id/requirements', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId || (req as any).teacher?.teacherId;
    const form = await prisma.applicationForm.findUnique({ where: { id: req.params.id } });
    if (!form) return res.status(404).json({ error: 'Form not found.' });
    if (!userId || form.userId !== userId) return res.status(403).json({ error: 'You do not have access to this form.' });
    const requirements = typeof req.body?.requirements === 'string' ? req.body.requirements.trim().slice(0, 12000) : '';
    let schema: any = {};
    try { schema = JSON.parse(form.schema || '{}'); } catch { schema = {}; }
    const selectionSettings = { ...(form.selectionSettings ? JSON.parse(form.selectionSettings) : {}), requirements };
    await prisma.applicationForm.update({ where: { id: form.id }, data: { schema: JSON.stringify({ ...schema, requirements }), selectionSettings: JSON.stringify(selectionSettings) } });
    res.json({ success: true });
  } catch (error: any) {
    logger.error('Failed to save form selection requirements', error);
    res.status(500).json({ error: 'Failed to save requirements.' });
  }
});

router.patch('/:id/settings', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId || (req as any).teacher?.teacherId;
    const form = await prisma.applicationForm.findUnique({ where: { id: req.params.id } });
    if (!form) return res.status(404).json({ error: 'Form not found.' });
    if (!userId || form.userId !== userId) return res.status(403).json({ error: 'You do not have access to this form.' });
    if (typeof req.body?.acceptingResponses !== 'boolean') {
      return res.status(400).json({ error: 'acceptingResponses must be true or false.' });
    }
    let schema: any = {};
    try { schema = JSON.parse(form.schema || '{}'); } catch { schema = {}; }
    schema.acceptingResponses = req.body.acceptingResponses;
    await prisma.applicationForm.update({ where: { id: form.id }, data: { schema: JSON.stringify(schema) } });
    res.json({ success: true, acceptingResponses: schema.acceptingResponses });
  } catch (error: any) {
    logger.error('Failed to update form response settings', error);
    res.status(500).json({ error: 'Failed to update form settings.' });
  }
});

/** A quiz's marks as an Excel file (results per student and question, how the class did on each question, a summary); any other form: every response. */
router.get('/:id/results/export.xlsx', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId || (req as any).teacher?.teacherId;
    const form = await prisma.applicationForm.findUnique({ where: { id: req.params.id } });
    if (!form) return res.status(404).json({ error: 'Form not found.' });
    if (!userId || form.userId !== userId) return res.status(403).json({ error: 'You do not have access to this form.' });
    let schema: any = {}; try { schema = JSON.parse(form.schema || '{}'); } catch { schema = {}; }
    const submissions = await prisma.formSubmission.findMany({ where: { formId: form.id }, orderBy: { createdAt: 'asc' } });
    // A marked quiz gets its marks; any other form (a test with camera and screen rules that is not a quiz, a survey) gets every response.
    const title = String(schema.title || form.title || 'Quiz');
    const file = schema.isQuiz ? await quizWorkbook({ title, schema, submissions }) : await responsesWorkbook({ title, schema, submissions });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${file.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    res.setHeader('Cache-Control', 'no-store');
    res.end(file.data);
  } catch (error: any) {
    if (error instanceof NotAQuizError) return res.status(409).json({ error: 'Marks can only be exported for a quiz. Turn on "Make this a quiz" and give the questions points and answers.' });
    logger.error('Failed to export quiz marks', { errorType: error?.name });
    res.status(500).json({ error: 'Failed to export the marks.' });
  }
});


/** Marks for a written answer, set by the lecturer (they always win over an AI mark). */
router.put('/:id/responses/:submissionId/marks', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId;
    const { schema } = await ownForm(userId, req.params.id);
    const row = await prisma.formSubmission.findFirst({ where: { id: req.params.submissionId, formId: req.params.id } });
    if (!row) return res.status(404).json({ error: 'Response not found.' });
    let data: any = {}; try { data = JSON.parse(row.data || '{}'); } catch { data = {}; }
    const seed = String(data._exam?.sessionId || data._pool?.seed || '');
    const given = schema.poolPicks && Object.keys(schema.poolPicks).length && seed ? applyPool(schema, seed) : schema;
    const list: any[] = Array.isArray(given.fields) ? given.fields : Array.isArray(given.questions) ? given.questions : [];
    const qid = String(req.body?.questionId ?? '');
    const q = list.find((x, i) => String(x?.id ?? x?.number ?? i + 1) === qid);
    const kind = kindOf(q?.type);
    if (!schema.isQuiz || !q || (kind !== 'long_text' && !usesAiGrading(kind, q, normalizeAssessment(schema.assessment).aiMarking) && !(kind === 'text' && data._written?.[qid])) || !(Number(q.points) > 0)) return res.status(400).json({ error: 'Only a written question with points can be marked by hand.' });
    const marks = Number(req.body?.marks);
    if (!Number.isFinite(marks) || marks < 0 || marks > Number(q.points)) return res.status(400).json({ error: `Marks must be between 0 and ${q.points}.` });
    const feedback = String(req.body?.feedback ?? '').replace(/[\u0000-\u001f]+/g, ' ').trim().slice(0, 400);
    const next = applyWrittenMarks(schema, data, { [qid]: { marks: Math.round(marks * 2) / 2, ...(feedback ? { feedback } : {}), by: 'lecturer' } });
    const saved = await prisma.formSubmission.updateMany({ where: { id: row.id, data: row.data }, data: { data: JSON.stringify(next) } });
    if (!saved.count) return res.status(409).json({ error: 'The marks changed while you were editing. Try saving again.' });
    res.json({ success: true, quiz: next._quiz, written: next._written });
  } catch (error: any) { studioFail(res, error); }
});

/** Mark every response's unmarked written answers with AI now (for responses that came in before AI marking was switched on). */
router.post('/:id/marks/ai', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId;
    const { schema } = await ownForm(userId, req.params.id);
    if (!schema.isQuiz || !normalizeAssessment(schema.assessment).aiMarking) return res.status(409).json({ error: 'Switch on "Mark written answers with AI" for this quiz first.' });
    const rows = await prisma.formSubmission.findMany({ where: { formId: req.params.id }, orderBy: { createdAt: 'asc' }, take: 400 });
    if (!(await allowAi(res, userId, 'marking'))) return;
    let marked = 0; let left = 0;
    const meter = { gate: async () => (await checkUsage(userId, { kind: 'marking' })).allowed, charge: (n: number) => chargeAi(userId, { kind: 'marking', minCredits: Math.max(1, n) * AI_PRICE.markOneWrittenAnswer }) };
    for (const row of rows) {
      let d: any = {}; try { d = JSON.parse(row.data || '{}'); } catch { continue; }
      if (!d._quiz || !(d._quiz.pending > 0)) continue;
      if (marked >= 40) { left++; continue; }                        // a batch at a time: marking costs time and credits
      if (await markSubmissionWithAi(prisma, row.id, schema, undefined, meter).catch(() => false)) marked++;
    }
    res.json({ success: true, marked, left });
  } catch (error: any) { studioFail(res, error); }
});

router.get('/:id/results/export.csv', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId || (req as any).teacher?.teacherId;
    const form = await prisma.applicationForm.findUnique({ where: { id: req.params.id } });
    if (!form) return res.status(404).json({ error: 'Form not found.' });
    if (!userId || form.userId !== userId) return res.status(403).json({ error: 'You do not have access to this form.' });
    const schema = JSON.parse(form.schema || '{}');
    const labels = [...(schema.questions || []), ...(schema.fields || [])].map((field: any, index: number) => ({ id: String(field.id ?? field.number ?? index + 1), label: String(field.title || field.label || `Question ${index + 1}`) }));
    const submissions = await prisma.formSubmission.findMany({ where: { formId: form.id }, include: { extractedInsights: true }, orderBy: { createdAt: 'asc' } });
    const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const lines = [["Submission ID", "Submitted At", ...labels.map((field: any) => field.label), "AI Score", "Selected", "AI Feedback"].map(escape).join(','), ...submissions.map((submission) => {
      const answers = JSON.parse(submission.data);
      return [submission.id, submission.createdAt.toISOString(), ...labels.map((field: any) => Array.isArray(answers[field.id]) ? answers[field.id].join('; ') : answers[field.id]), submission.extractedInsights?.score, submission.extractedInsights?.selected ? 'Yes' : 'No', submission.extractedInsights?.scoringFeedback || submission.extractedInsights?.summary].map(escape).join(',');
    })];
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="form-responses-${form.id}.csv"`);
    res.send(`\uFEFF${lines.join('\r\n')}`);
  } catch (error: any) {
    logger.error('Failed to export form responses', error);
    res.status(500).json({ error: 'Failed to export responses.' });
  }
});

router.post('/create-from-chat', requireAuth, async (req, res) => {
  try {
    const { description } = req.body;
    const userId = (req as any).user?.userId;
    if (!(await allowAi(res, userId, 'artifact', AI_PRICE.formFromDescription))) return;
    const form = await formOrchestrator.generateFormSchema(userId, description);
    void chargeAi(userId, { kind: 'artifact', input: String(description ?? ''), output: JSON.stringify(form ?? '').length, minCredits: AI_PRICE.formFromDescription });

    res.json({
      success: true,
      formId: form.id,
      title: form.title,
      shareableLink: `/apply/${form.id}`,
      form,
    });
  } catch (error: any) {
    logger.error('Failed to create form from chat', error);
    res.status(500).json({ error: error.message });
  }
});

router.post('/ai-agent', requireAuth, async (req, res) => {
  try {
    const userId = (req as any).user?.userId || 'anonymous';
    const { action, ...payload } = req.body || {};
    if (!action) return res.status(400).json({ error: 'Agent action is required.' });
    const result = await formOrchestrator.runFormAgent(userId, String(action), payload);
    res.json({ success: true, ...result });
  } catch (error: any) {
    logger.error('Form AI Agent action failed', error);
    res.status(500).json({ error: error?.message || 'Form AI Agent failed.' });
  }
});

router.get('/:id/results/pdf', requireAuth, async (req, res) => {
  try {
    const formId = req.params.id;
    const isAudit = req.query.audit === 'true';

    // Payment Check (Reusing grading service's payment logic pattern)
    const paid = await gradingService.isBatchPaid(formId);
    if (!paid) {
      return res.status(402).json({ error: 'Payment required to download final results report.' });
    }

    const pdfBuffer = await pdfService.generateResultsPdf(formId, isAudit);

    const filename = isAudit ? `audit-results-${formId}.pdf` : `results-${formId}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename=${filename}`);
    res.send(pdfBuffer);
  } catch (error: any) {
    logger.error('PDF generation failed', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * After a quiz: how each question worked (difficulty, discrimination, distractors) and how reliable the test was. Read only. Written answers
 * and pending marks are left out, so they never look like wrong answers.
 */
async function analysisFor(userId: string, formId: string) {
  const { schema, row } = await ownForm(userId, formId);
  if (!schema.isQuiz) return null;
  const responses: Array<{ data: string }> = [];
  for (let cursor: string | undefined; responses.length < 20_000;) {
    const page = await prisma.formSubmission.findMany({ where: { formId }, orderBy: { id: 'asc' }, take: 500, select: { id: true, data: true }, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) });
    responses.push(...page);
    if (page.length < 500) break;
    cursor = page[page.length - 1].id;
  }
  return { title: String(schema.title || (row as any).title || 'Quiz'), analysis: analyzeItems(schema, responses) };
}

router.get('/:id/item-analysis', requireAuth, async (req, res) => {
  try {
    const found = await analysisFor((req as any).user?.userId, req.params.id);
    if (!found) return res.status(409).json({ error: 'Only quizzes with an answer key can be analysed.' });
    res.json({ success: true, ...found.analysis });
  } catch (e) { studioFail(res, e); }
});

/** The same analysis as an Excel file (Summary, Questions, Options). */
router.get('/:id/item-analysis/export.xlsx', requireAuth, async (req, res) => {
  try {
    const found = await analysisFor((req as any).user?.userId, req.params.id);
    if (!found) return res.status(409).json({ error: 'Only quizzes with an answer key can be analysed.' });
    const file = await itemAnalysisWorkbook(found);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${file.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.data);
  } catch (e) { studioFail(res, e); }
});

/** The Questions table as CSV. */
router.get('/:id/item-analysis/export.csv', requireAuth, async (req, res) => {
  try {
    const found = await analysisFor((req as any).user?.userId, req.params.id);
    if (!found) return res.status(409).json({ error: 'Only quizzes with an answer key can be analysed.' });
    const file = itemAnalysisCsv(found);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${file.name.replace(/[^\x20-\x7e]/g, '_').replace(/"/g, '')}"; filename*=UTF-8''${encodeURIComponent(file.name)}`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.data);
  } catch (e) { studioFail(res, e); }
});

export default router;
