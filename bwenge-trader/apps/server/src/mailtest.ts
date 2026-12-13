import { readFileSync, existsSync } from 'node:fs';
import { mailConfig, mailFromEnv } from './mail.js';
import { renderAlertEmail } from './emailTemplate.js';

// Sends one real test alert so you can see the email works: node dist/mailtest.mjs you@example.com   (reads .env from the current folder)
const env: Record<string, string | undefined> = { ...process.env };
if (existsSync('.env')) for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) { const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/.exec(line); if (m && !line.trim().startsWith('#') && env[m[1]!] === undefined) env[m[1]!] = m[2]!.replace(/^["']|["']$/g, ''); }
const to = process.argv[2]?.trim(), c = mailConfig(env);
if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) { console.error('Usage: node dist/mailtest.mjs you@example.com'); process.exit(2); }
const send = mailFromEnv(env);
if (!send) { console.error('No mail service is set up. Put RESEND_API_KEY (or SMTP_HOST, SMTP_USER, SMTP_PASS) in .env, then run this again.'); process.exit(1); }
console.log(`Sending a test alert to ${to} from ${c.from} using ${c.kind}...`);
const mail = renderAlertEmail({ kind: 'alert', symbol: 'BTCUSD', headline: 'BTCUSD trades above 47,896.77 (test)', price: 47901.2, note: 'This is only a test of your alert email.', url: (env.PUBLIC_URL || 'https://trader.bwenge.space').replace(/\/$/, ''), rows: [['Market', 'Bitcoin (BTCUSD)'], ['Condition', 'trades above 47,896.77'], ['Triggered', `${new Date().toISOString().slice(0, 16).replace('T', ', ')} UTC`], ['Alert ref', 'test']] });
const ok = await send({ to: [to], subject: mail.subject, text: mail.text, html: mail.html });
if (ok) console.log('Sent. Check the inbox (and the spam folder the first time).'); else { console.error('The mail service refused it. For Resend: the sender domain (bwenge.space) must be verified in your Resend account, or use onboarding@resend.dev as ALERT_EMAIL_FROM to test to your own address.'); process.exit(1); }
