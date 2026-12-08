import { escapeEmailHtml, renderBwengeEmail } from '../../email/BwengeEmailLayout.js';
import type { RegradeChange } from './regrade.js';

/**
 * Telling students their mark changed, after the lecturer chose to. Only responses whose mark really changed and that carry an email
 * address are written to. The message is plain and neutral (no blame, no reason, nothing about anyone else), and sending never affects
 * the re-marking itself: a failure is counted and reported, not retried silently.
 */
export const NOTICE_MAX = 500;

export interface Notice { subject: string; text: string; html: string }

const num = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));

export function buildNotice(input: { title: string; name: string | null; before: { score: number; maxScore: number }; after: { score: number; maxScore: number } }): Notice {
  const title = input.title.replace(/[\r\n]+/g, ' ').trim().slice(0, 120) || 'your quiz';
  const name = (input.name ?? '').replace(/[\r\n]+/g, ' ').trim().slice(0, 80);
  const was = `${num(input.before.score)} out of ${num(input.before.maxScore)}`, now = `${num(input.after.score)} out of ${num(input.after.maxScore)}`;
  const hello = name ? `Hello ${name},` : 'Hello,';
  const text = `${hello}\n\nYour lecturer corrected the answer key for "${title}" and marked it again.\n\nYour mark was ${was}. It is now ${now}.\n\nIf you have a question about your mark, please ask your lecturer.\n\nBwenge`;
  const e = escapeEmailHtml;
  const html = renderBwengeEmail(`<p style="margin:0 0 12px">${e(hello)}</p><p style="margin:0 0 12px">Your lecturer corrected the answer key for <b>${e(title)}</b> and marked it again.</p><p style="margin:0 0 12px">Your mark was <b>${e(was)}</b>. It is now <b>${e(now)}</b>.</p><p style="margin:0">If you have a question about your mark, please ask your lecturer.</p>`);
  return { subject: `Your mark was updated: ${title}`.slice(0, 150), text, html };
}

export interface NoticeResult { sent: number; failed: number; withoutEmail: number; unchangedScore: number; skippedOverLimit: number }

/** Sends a notice to every changed response that has an email and a different score, a few at a time, never throwing. */
export async function notifyChanged(changes: RegradeChange[], opts: { title: string; send: (mail: { to: string } & Notice) => Promise<{ success: boolean }>; concurrency?: number; max?: number }): Promise<NoticeResult> {
  const r: NoticeResult = { sent: 0, failed: 0, withoutEmail: 0, unchangedScore: 0, skippedOverLimit: 0 };
  const max = opts.max ?? NOTICE_MAX;
  const todo: Array<{ to: string } & Notice> = [];
  for (const c of changes) {
    if (!c.before || c.before.score === c.after.score) { r.unchangedScore++; continue; }
    if (!c.email) { r.withoutEmail++; continue; }
    if (todo.length >= max) { r.skippedOverLimit++; continue; }
    todo.push({ to: c.email, ...buildNotice({ title: opts.title, name: c.respondent, before: c.before, after: c.after }) });
  }
  const lanes = Math.max(1, Math.min(10, opts.concurrency ?? 5));
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(lanes, todo.length) }, async () => {
    while (next < todo.length) {
      const mail = todo[next++];
      try { (await opts.send(mail)).success ? r.sent++ : r.failed++; } catch { r.failed++; }
    }
  }));
  return r;
}
