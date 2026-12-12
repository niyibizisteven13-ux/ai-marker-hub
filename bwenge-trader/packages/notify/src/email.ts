import nodemailer from 'nodemailer';

export interface MailInput { to: string[]; subject: string; text: string; html: string; png?: Uint8Array }
export type MailSender = (m: MailInput) => Promise<boolean>;
export interface SmtpConfig { host: string; port: number; user?: string; pass?: string; from: string; secure?: boolean }

/** SMTP (any provider). The chart goes inline as `cid:chart`. Returns false on any failure instead of throwing, so one bad channel never stops the others. */
export function createSmtpSender(c: SmtpConfig, transport = nodemailer.createTransport({ host: c.host, port: c.port, secure: c.secure ?? c.port === 465, auth: c.user ? { user: c.user, pass: c.pass } : undefined })): MailSender {
  return async (m) => { try { await transport.sendMail({ from: c.from, to: m.to.join(','), subject: m.subject, text: m.text, html: m.html, attachments: m.png ? [{ filename: 'chart.png', content: Buffer.from(m.png), cid: 'chart', contentType: 'image/png' }] : [] }); return true; } catch { return false; } };
}

/** Resend (https://resend.com): one HTTPS call with the key. The chart is attached with a content id so the HTML shows it inline. */
export function createResendSender(apiKey: string, from: string, fetcher: typeof fetch = fetch): MailSender {
  return async (m) => {
    try {
      const body: Record<string, unknown> = { from, to: m.to, subject: m.subject, text: m.text, html: m.html };
      if (m.png) body.attachments = [{ filename: 'chart.png', content: Buffer.from(m.png).toString('base64'), content_id: 'chart' }];
      const r = await fetcher('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return r.ok;
    } catch { return false; }
  };
}
