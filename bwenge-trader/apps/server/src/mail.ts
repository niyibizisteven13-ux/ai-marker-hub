import { createResendSender, createSmtpSender, type MailSender } from '@bwenge/notify';

export const DEFAULT_FROM = 'Fidxtrade <trader@bwenge.space>';
/** The sender follows the site's address: once the site is on fidxtrade.com, so are its emails. */
export const fromFor = (publicUrl?: string) => { try { return /(^|\.)fidxtrade\.com$/.test(new URL(publicUrl ?? '').hostname) ? 'Fidxtrade <signals@fidxtrade.com>' : DEFAULT_FROM; } catch { return DEFAULT_FROM; } };
type Env = Record<string, string | undefined>;

/** Which mail service the server is set up with: Resend if RESEND_API_KEY is set, else any SMTP server if SMTP_HOST is. The sender defaults to the site's own domain. */
export function mailConfig(env: Env): { kind: 'resend' | 'smtp' | 'none'; from: string } {
  const from = (env.ALERT_EMAIL_FROM || env.SMTP_FROM || '').trim() || fromFor(env.PUBLIC_URL); return { kind: env.RESEND_API_KEY ? 'resend' : env.SMTP_HOST ? 'smtp' : 'none', from };
}
export function mailFromEnv(env: Env, fetcher?: typeof fetch): MailSender | undefined {
  const c = mailConfig(env);
  if (c.kind === 'resend') return createResendSender(env.RESEND_API_KEY!.trim(), c.from, fetcher, DEFAULT_FROM);
  if (c.kind === 'smtp') return createSmtpSender({ host: env.SMTP_HOST!, port: Number(env.SMTP_PORT || 587), user: env.SMTP_USER, pass: env.SMTP_PASS, from: c.from });
  return undefined;
}
