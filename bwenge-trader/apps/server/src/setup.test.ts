import { parseEnv } from 'node:util'; import { mkdtempSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createAdmin } from './admin.js';
// @ts-expect-error a plain script without types
import { hashed, look, setEnv, table, tryKey } from '../../../scripts/setup.mjs';

const says = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as typeof fetch;
describe('the guided setup', () => {
  it('writes a setting that is read back the same, and leaves the rest alone', () => {
    const old = '# A note\nPUBLIC_URL=https://x.y\nRESEND_API_KEY=old\n# RESEND_API_KEY=\n';
    for (const v of ['re_abc123', 'a b#c', "it's", 'say "x"', 'a$b=c', 'x`y']) { const t = setEnv(old, 'RESEND_API_KEY', v); expect(parseEnv(t).RESEND_API_KEY).toBe(v); expect(t).toContain('# A note\nPUBLIC_URL=https://x.y\n'); expect(t).toContain('# RESEND_API_KEY='); }
    expect(() => setEnv(old, 'A', 'x\nADMIN_EMAIL=evil')).toThrow(); expect(() => setEnv(old, 'a b', 'x')).toThrow();
  });
  it('keeps no password, only what the site can check it against', () => { const h = hashed('test-only-long-pass'); expect(h).not.toContain('test-only'); expect(typeof createAdmin('chief@example.com', h)).toBe('object'); });
  it('asks the company about a key', async () => {
    expect(await tryKey('resend', 'k', says(200, { data: [{ name: 'a.com', status: 'verified' }] }))).toMatchObject({ ok: true, note: expect.stringContaining('a.com') }); expect(await tryKey('resend', 'k', says(401, { name: 'restricted_api_key' }))).toMatchObject({ ok: true });
    expect(await tryKey('anthropic', 'k', says(401, {}))).toMatchObject({ ok: false }); expect(await tryKey('anthropic', 'k', says(503, {}))).toMatchObject({ ok: null }); expect(await tryKey('anthropic', 'k', (async () => { throw new Error('x'); }) as never)).toMatchObject({ ok: null });
  });
  it('says what works and never shows a key', async () => {
    const data = mkdtempSync(join(tmpdir(), 'setup-')); writeFileSync(join(data, 'bot.json'), JSON.stringify({ config: { on: true, mode: 'paper' } }));
    const rows = await look({ PUBLIC_URL: 'https://x.y', RESEND_API_KEY: 'SECRET1', CTRADER_CLIENT_ID: 'a', CTRADER_CLIENT_SECRET: 'SECRET2' }, { data, reach: async (_: string, p: number) => p === 443, fetcher: async (u: string) => (u.includes('healthz') ? new Response('{"ok":true,"lite":true}') : new Response('{}', { status: 401 })) }), by = Object.fromEntries(rows.map((r: any) => [r.name, r.state]));
    expect(by).toMatchObject({ Site: 'on', 'Free AI': 'on', 'Main AI': 'off', Emails: 'bad', 'cTrader brokers': 'bad', 'AI bot': 'on' }); expect(table(rows)).toContain('paper money'); expect(table(rows)).not.toContain('SECRET');
  });
});
