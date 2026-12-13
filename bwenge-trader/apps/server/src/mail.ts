import { createResendSender, createSmtpSender, type MailSender } from '@bwenge/notify';

export const DEFAULT_FROM = 'Bwenge Trader <trader@bwenge.space>';
type Env = Record<string, string | undefined>;

/** Which mail service the server is set up with: Resend if RESEND_API_KEY is set, else any SMTP server if SMTP_HOST is. The sender defaults to trader@bwenge.space. */
export function mailConfig(env: Env): { kind: 'resend' | 'smtp' | 'none'; from: string } {
  const from = (env.ALERT_EMAIL_FROM || env.SMTP_FROM || '').trim() || DEFAULT_FROM; return { kind: env.RESEND_API_KEY ? 'resend' : env.SMTP_HOST ? 'smtp' : 'none', from };
}
export function mailFromEnv(env: Env, fetcher?: typeof fetch): MailSender | undefined {
  const c = mailConfig(env);
  if (c.kind === 'resend') return createResendSender(env.RESEND_API_KEY!.trim(), c.from, fetcher);
  if (c.kind === 'smtp') return createSmtpSender({ host: env.SMTP_HOST!, port: Number(env.SMTP_PORT || 587), user: env.SMTP_USER, pass: env.SMTP_PASS, from: c.from });
  return undefined;
}
