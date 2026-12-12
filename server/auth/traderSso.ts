import crypto from 'crypto';
import type { Request, Response } from 'express';
import { prisma } from '../db.js';

/** Short-lived signed ticket that tells the trader site who is signed in here. It carries no password and no session. */
export function makeTraderTicket(userId: string, email: string, name: string, secret: string, now = Date.now()): string {
  const body = Buffer.from(JSON.stringify({ u: userId, e: email, n: name, x: now + 60_000, j: crypto.randomBytes(9).toString('base64url') })).toString('base64url');
  return `${body}.${crypto.createHmac('sha256', secret).update(body).digest('base64url')}`;
}

const page = (msg: string, link: string, label: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Bwenge Trader</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#0a0d12;color:#e8ecf2;font:15px system-ui,sans-serif"><div style="text-align:center;max-width:320px;padding:24px"><p>${msg}</p><a href="${link}" style="display:inline-block;margin-top:8px;padding:11px 20px;border-radius:11px;background:#e6b84a;color:#0a0d12;font-weight:700;text-decoration:none">${label}</a></div></body>`;

/** GET /api/auth/trader-sso: if this browser is signed in to Bwenge, send it to the trader site with a ticket. */
export async function traderSso(req: Request, res: Response) {
  const secret = process.env.TRADER_SSO_SECRET || '';
  const target = (process.env.TRADER_URL || 'https://trader.bwenge.space').replace(/\/$/, '');
  res.setHeader('Cache-Control', 'no-store');
  if (secret.length < 32) return res.status(503).type('text/plain').send('Trader sign-in is not set up.');
  const isProd = process.env.NODE_ENV === 'production';
  const token = req.cookies?.[isProd ? '__Host-session' : 'session'];
  if (!token) return res.status(401).type('html').send(page('Sign in to Bwenge first, then come back.', '/', 'Open Bwenge'));
  const session = await prisma.refreshSession.findUnique({ where: { tokenHash: crypto.createHash('sha256').update(token).digest('hex') }, include: { user: true } });
  if (!session?.user || session.revokedAt || session.expiresAt < new Date() || session.user.disabledAt || !session.user.email)
    return res.status(401).type('html').send(page('Your Bwenge session ended. Sign in again.', '/', 'Open Bwenge'));
  const t = makeTraderTicket(session.user.id, session.user.email.toLowerCase(), session.user.name || '', secret);
  return res.redirect(303, `${target}/sso?t=${encodeURIComponent(t)}`);
}
