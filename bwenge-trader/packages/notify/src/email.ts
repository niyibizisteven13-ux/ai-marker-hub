import nodemailer from 'nodemailer';
import { logoPng } from './logo.js';

export interface MailInput { to: string[]; subject: string; text: string; html: string; png?: Uint8Array; /** One press in the mail app ends these emails. */ stop?: string }
const endOf = (m: MailInput) => (m.stop ? { headers: { 'List-Unsubscribe': `<${m.stop}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } } : {});
/** The pictures inside the email: the logo when the page asks for it, and the chart. */
const pictures = (m: MailInput) => { const logo = m.html.includes('cid:logo') ? logoPng() : null; return [...(logo ? [{ name: 'fidxtrade.png', id: 'logo', png: logo }] : []), ...(m.png ? [{ name: 'chart.png', id: 'chart', png: m.png }] : [])]; };
export type MailSender = (m: MailInput) => Promise<boolean>;
export interface SmtpConfig { host: string; port: number; user?: string; pass?: string; from: string; secure?: boolean }

/** SMTP (any provider). The chart goes inline as `cid:chart`. Returns false on any failure instead of throwing, so one bad channel never stops the others. */
export function createSmtpSender(c: SmtpConfig, transport = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.secure ?? c.port === 465, auth: c.user ? { user: c.user, pass: c.pass } : undefined })): MailSender {
  return async (m) => { try { await transport.sendMail({ from: c.from, to: m.to.join(','), subject: m.subject, text: m.text, html: m.html, ...endOf(m), attachments: pictures(m).map((x) => ({ filename: x.name, content: Buffer.from(x.png), cid: x.id, contentType: 'image/png' })) }); return true; } catch { return false; } };
}

/** Resend (https://resend.com): one HTTPS call with the key. Pictures are attached with a content id so the HTML shows them inline. `backup` is the sender to use while the first one's domain is not verified yet, so no alert is lost. */
export function createResendSender(apiKey: string, from: string, fetcher: typeof fetch = fetch, backup?: string): MailSender {
  return async (m) => {
    try {
      const body: Record<string, unknown> = { from, to: m.to, subject: m.subject, text: m.text, html: m.html, ...endOf(m) }, files = pictures(m);
      if (files.length) body.attachments = files.map((x) => ({ filename: x.name, content: Buffer.from(x.png).toString('base64'), content_id: x.id }));
      const post = () => fetcher('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); let r = await post(); if (r.status === 403 && backup && backup !== from) { body.from = backup; r = await post(); } return r.ok;
    } catch { return false; }
  };
}
