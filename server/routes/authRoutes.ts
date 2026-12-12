import { Router, Request, Response, NextFunction } from 'express';
import {
  googleStart,
  googleCallback,
  emailStart,
  emailVerify,
  getMe,
  logout,
  patchMe,
  getSessions,
  revokeSession,
  revokeAllSessions,
  refreshTokenHandler,
} from '../controllers/authController.js';
import {
  authLimiter,
  otpRequestIpLimiter,
  otpRequestEmailLimiter,
  otpVerifyIpLimiter,
  otpVerifyEmailLimiter,
} from '../../production/rateLimiter.js';
import { requireAuth } from '../../production/auth.js';
import { traderSso } from '../auth/traderSso.js';

const router = Router();

const logErrors = (name: string, h: any) =>
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      await h(req, res, next);
    } catch (err: any) {
      console.error(`[AUTH ${name}]`, err?.code, err?.message, err?.stack);
      if (!res.headersSent) res.status(500).json({ error: { code: 'server_error', message: err?.message } });
    }
  };

router.get('/google/start', logErrors('googleStart', googleStart));
router.get('/google/callback', logErrors('googleCallback', googleCallback));
router.post('/email/start', otpRequestIpLimiter, otpRequestEmailLimiter, logErrors('emailStart', emailStart));
router.post('/email/verify', otpVerifyIpLimiter, otpVerifyEmailLimiter, logErrors('emailVerify', emailVerify));
router.post('/refresh', authLimiter, logErrors('refreshToken', refreshTokenHandler));

router.get('/trader-sso', authLimiter, logErrors('traderSso', traderSso));
router.get('/me', requireAuth, logErrors('getMe', getMe));
router.post('/logout', logErrors('logout', logout));
router.patch('/me', requireAuth, logErrors('patchMe', patchMe));

router.get('/sessions', requireAuth, logErrors('getSessions', getSessions));
router.delete('/sessions/:id', requireAuth, logErrors('revokeSession', revokeSession));
router.post('/logout-all', requireAuth, logErrors('revokeAllSessions', revokeAllSessions));

export default router;
