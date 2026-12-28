import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/** The person who runs the site: an email and a password from the server's own settings. Neither is ever written to the code, the logs or the data folder. */
export interface Admin { email: string; /** Changes with the password, so a new password signs everyone out. */ key: string; ok(email: string, password: string): boolean }
const sha = (s: string) => createHash('sha256').update(s).digest();
export const hashPassword = (password: string, salt = randomBytes(16).toString('hex')) => `scrypt:${salt}:${scryptSync(password, salt, 32).toString('hex')}`;
/** Undefined when nothing is set, a sentence when it is set wrong. `password` is the password itself, or the line `node scripts/admin-password.mjs` made of it. */
export function createAdmin(email?: string, password?: string): Admin | string | undefined {
  const e = email?.trim().toLowerCase() ?? '', p = password?.trim() ?? ''; if (!e && !p) return undefined; if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return 'ADMIN_EMAIL is not an email address.'; if (p.length < 10) return 'ADMIN_PASSWORD needs 10 letters or more.';
  const m = /^scrypt:([0-9a-f]{16,}):([0-9a-f]{64})$/.exec(p); if (p.startsWith('scrypt:') && !m) return 'ADMIN_PASSWORD is a broken hash.'; const want = m ? Buffer.from(m[2]!, 'hex') : sha(p);
  return { email: e, key: sha(`admin|${e}|${p}`).toString('hex'), ok: (who, pw) => { const right = pw.length <= 200 && timingSafeEqual(m ? scryptSync(pw, m[1]!, 32) : sha(pw), want); return timingSafeEqual(sha(who.trim().toLowerCase()), sha(e)) && right; } };
}
