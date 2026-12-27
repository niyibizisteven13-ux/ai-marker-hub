import crypto from 'crypto';
import { Router, type Request, type Response, type NextFunction } from 'express';
import { prisma } from '../db.js';
import { checkUsage, recordUsage, usageSummary } from '../services/billing/usage.js';
import { PLANS, SOLD_PLANS } from '../services/billing/plans.js';
import { upgradeBody } from '../services/billing/aiMeter.js';

/**
 * Server-to-server API for Bwenge Trader (trader.bwenge.space). The trader site holds its own Anthropic key, but every
 * AI answer for a signed-in Bwenge user is checked against, and charged to, that user's plan and credits with the same
 * meter as the chat, so there is one balance. Only the trader server can call this: it must send the key derived from
 * TRADER_SSO_SECRET. Nothing here is reachable from a browser session.
 */
export const traderBillingKey = (secret: string) => crypto.createHash('sha256').update(`trader-billing|${secret}`).digest('hex');

const router = Router();
router.use((req: Request, res: Response, next: NextFunction) => {
  const secret = process.env.TRADER_SSO_SECRET || '';
  const got = String(req.headers['x-trader-key'] ?? ''), want = secret.length >= 32 ? traderBillingKey(secret) : '';
  if (!want || got.length !== want.length || !crypto.timingSafeEqual(Buffer.from(got), Buffer.from(want))) return res.status(401).json({ error: 'unauthorized' });
  res.setHeader('Cache-Control', 'no-store'); next();
});

const userOf = async (req: Request) => {
  const id = typeof req.body?.userId === 'string' ? req.body.userId.slice(0, 80) : '';
  if (!id) return null; const u = await prisma.user.findUnique({ where: { id }, select: { id: true, disabledAt: true } });
  return u && !u.disabledAt ? u : null;
};
const num = (v: unknown, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(0, Math.round(v))) : 0);

/** May this user run one more AI answer? Same gate as every other Bwenge AI feature (plan allowance, GO credits, AI guard). */
router.post('/check', async (req, res) => {
  try {
    const u = await userOf(req); if (!u) return res.status(404).json({ allowed: false, error: 'Unknown Bwenge account.' });
    const g = await checkUsage(u.id, { kind: 'chat', minCredits: 2 });
    if (g.allowed) return res.json({ allowed: true, plan: g.plan.id });
    const { status, body } = upgradeBody(g); return res.status(200).json({ allowed: false, status, error: body.error, upgradeUrl: body.upgrade?.url ?? '/upgrade?reason=limit' });
  } catch { return res.status(503).json({ allowed: false, status: 503, error: 'Bwenge could not check your credits. Please try again.' }); }
});

/** Charges the real tokens of an answer at the model's price, exactly as the chat does. */
router.post('/charge', async (req, res) => {
  try {
    const u = await userOf(req); if (!u) return res.status(404).json({ error: 'Unknown Bwenge account.' });
    const model = typeof req.body?.model === 'string' ? req.body.model.slice(0, 80) : null;
    const credits = await recordUsage(u.id, { kind: 'chat', model, inputTokens: num(req.body?.inputTokens, 200_000), outputTokens: num(req.body?.outputTokens, 50_000), channel: 'trader', minCredits: 1 });
    return res.json({ credits });
  } catch { return res.status(503).json({ error: 'Could not record the usage.' }); }
});

/** A small summary for the trader app's credit chip. */
router.post('/me', async (req, res) => {
  try {
    const u = await userOf(req); if (!u) return res.status(404).json({ error: 'Unknown Bwenge account.' });
    const s = await usageSummary(u.id); const d = s.credits.day;
    const plans = SOLD_PLANS.map((id) => ({ name: PLANS[id].name, rwf: PLANS[id].priceRwf ?? 0 })).filter((p) => p.rwf > 0);
    return res.json({ plans, plan: s.plan.name, wallet: s.wallet.credits, dayUsed: d.used, dayLimit: Number.isFinite(d.limit) ? d.limit : null, resetsAt: d.resetsAt });
  } catch { return res.status(503).json({ error: 'Unavailable.' }); }
});
export default router;
