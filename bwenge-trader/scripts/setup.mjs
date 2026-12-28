// The questions and checks behind deploy/setup.sh. Plain node, nothing to install.
import { randomBytes, scryptSync } from 'node:crypto'; import { chmodSync, chownSync, existsSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process'; import { connect } from 'node:net'; import { join, resolve } from 'node:path'; import { fileURLToPath } from 'node:url'; import { parseEnv } from 'node:util';

/** Puts one setting in the text of .env. Other lines stay as they are. Throws on a value the file cannot hold. */
export function setEnv(text, key, value) {
  const v = value.trim(); if (!/^[A-Z][A-Z0-9_]*$/.test(key) || /[\r\n\0]/.test(v)) throw new Error('That does not fit in the settings file.');
  const q = /^[\w@.:/+=,*-]*$/.test(v) ? '' : ["'", '"', '`'].find((c) => !v.includes(c)); if (q === undefined || (q === '"' && v.includes('\\'))) throw new Error('That has quotes the settings file cannot hold.');
  const kept = text.split('\n').filter((l) => !new RegExp(`^\\s*(?:export\\s+)?${key}\\s*=`).test(l)), out = kept.join('\n').replace(/\n*$/, ''); return `${out ? `${out}\n` : ''}${key}=${q}${v}${q}\n`;
}
/** The password itself is not kept, only something it can be checked against. */
export const hashed = (pw) => { const salt = randomBytes(16).toString('hex'); return `scrypt:${salt}:${scryptSync(pw, salt, 32).toString('hex')}`; };
/** Asks the company itself whether a key is good. ok: true, false, or null when it could not be asked. */
export async function tryKey(kind, key, f = fetch) {
  const [url, headers] = kind === 'resend' ? ['https://api.resend.com/domains', { authorization: `Bearer ${key}` }] : ['https://api.anthropic.com/v1/models?limit=1', { 'x-api-key': key, 'anthropic-version': '2023-06-01' }];
  try { const r = await f(url, { headers, signal: AbortSignal.timeout(12_000) }), t = await r.text(); if (r.ok) return { ok: true, note: kind === 'resend' ? senders(t) : 'Works' }; if (kind === 'resend' && /restricted/i.test(t)) return { ok: true, note: 'Works, for sending only' }; if (r.status >= 500 || r.status === 429) return { ok: null, note: `No clear answer (${r.status})` }; return { ok: false, note: `Refused (${r.status})` }; }
  catch { return { ok: null, note: 'Could not be reached' }; }
}
function senders(t) { try { const d = JSON.parse(t).data ?? [], good = d.filter((x) => x.status === 'verified').map((x) => x.name); return good.length ? `Works. May send from ${good.join(', ')}` : 'The key works, but no sending domain is verified in Resend yet'; } catch { return 'Works'; } }
export const reach = (host, port, wait = 6000) => new Promise((done) => { const s = connect({ host, port }), end = (ok) => { s.destroy(); done(ok); }; s.setTimeout(wait, () => end(false)); s.once('connect', () => end(true)); s.once('error', () => end(false)); });
const json = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };
/** What works now. Each line: name, state (on, off, wait or bad), a note. Never prints a key. */
export async function look(env, o = {}) {
  const f = o.fetcher ?? fetch, open = o.reach ?? reach, port = o.port ?? 5180, rows = [], add = (name, state, note) => rows.push({ name, state, note }), site = env.PUBLIC_URL?.replace(/\/$/, '') ?? '';
  const h = await f(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(5000) }).then((r) => r.json()).catch(() => null);
  add('Site', h?.ok ? 'on' : 'bad', h?.ok ? `Running ${h.version ?? ''}`.trim() : 'Not answering');
  add('Free AI', h?.lite === true ? 'on' : h?.lite === false ? 'bad' : 'off', h?.lite === true ? 'Answers, chooses tools and reads news' : h?.lite === false ? 'Set up but not answering. See: systemctl status fidx-lite' : 'Not installed. Run: bash deploy/setup-lite.sh');
  if (env.ANTHROPIC_API_KEY) { const k = await tryKey('anthropic', env.ANTHROPIC_API_KEY, f); add('Main AI', k.ok ? 'on' : k.ok === false ? 'bad' : 'wait', k.note); } else add('Main AI', 'off', 'Optional. The free AI answers');
  if (env.RESEND_API_KEY) { const k = await tryKey('resend', env.RESEND_API_KEY, f); add('Emails', k.ok ? 'on' : k.ok === false ? 'bad' : 'wait', k.note); } else if (env.SMTP_HOST) { const ok = await open(env.SMTP_HOST, Number(env.SMTP_PORT || 587)); add('Emails', ok ? 'on' : 'bad', ok ? 'The mail server answers' : 'The mail server does not answer'); } else add('Emails', 'off', 'Alerts and sign-in codes are not sent');
  add('Admin', env.ADMIN_EMAIL && env.ADMIN_PASSWORD ? 'on' : 'off', env.ADMIN_EMAIL && env.ADMIN_PASSWORD ? `${site}/admin` : 'No admin sign-in with a password');
  if (env.CTRADER_CLIENT_ID && env.CTRADER_CLIENT_SECRET) { const at = await Promise.all([open('openapi.ctrader.com', 443), open('demo.ctraderapi.com', 5035), open('live.ctraderapi.com', 5035)]); add('cTrader brokers', at.every(Boolean) ? 'on' : 'bad', at.every(Boolean) ? 'Set. Try a demo account to be sure' : 'This server cannot reach cTrader. Allow port 5035 outward'); } else add('cTrader brokers', 'off', 'Needs the two values from openapi.ctrader.com');
  add('MetaTrader 5 brokers', h?.ok ? 'on' : 'bad', h?.ok ? 'Ready. Each person connects their own' : 'The site is not running');
  const b = env.BOT === 'off' ? null : json(join(o.data ?? env.TRADER_DATA ?? 'data', 'bot.json'))?.config; add('AI bot', !b ? 'off' : b.on ? 'on' : 'off', !b ? (env.BOT === 'off' ? 'Switched off by BOT=off' : 'Has not started yet') : `${b.on ? 'Trading' : 'Paused'}, ${b.mode === 'real' ? 'through MetaTrader' : 'paper money'}`);
  return rows;
}
const SIGN = { on: '✓', off: '·', wait: '?', bad: '✗' };
export const table = (rows) => rows.map((r) => `  ${SIGN[r.state]} ${r.name.padEnd(21)} ${r.note}`).join('\n');

/** One line from the person. A secret is not shown while it is typed. */
function ask(text, hide = false) {
  return new Promise((done) => {
    const i = process.stdin; process.stdout.write(text); let s = ''; if (i.isTTY) i.setRawMode(true); i.setEncoding('utf8'); i.resume();
    const on = (d) => { for (const c of d.replace(/\x1b\[20[01]~/g, '')) { if (c === '\r' || c === '\n') { i.off('data', on); if (i.isTTY) i.setRawMode(false); i.pause(); process.stdout.write('\n'); return done(s.trim()); } if (c === '\x03') { process.stdout.write('\nStopped. Nothing was changed.\n'); process.exit(130); } if (c === '\x7f' || c === '\b') { if (s) { s = s.slice(0, -1); process.stdout.write('\b \b'); } } else if (c >= ' ') { s += c; process.stdout.write(hide ? '*' : c); } } }; i.on('data', on);
  });
}
const yes = async (q) => /^y/i.test(await ask(`${q} (y/N) `));

/** Same owner and rights as before, and never half written. */
function put(file, text) { const s = statSync(file); writeFileSync(`${file}.new`, text, { mode: 0o600 }); chownSync(`${file}.new`, s.uid, s.gid); chmodSync(`${file}.new`, s.mode & 0o777); renameSync(`${file}.new`, file); }
const run = (cmd, args) => spawnSync(cmd, args, { stdio: 'ignore' }).status === 0;
async function restart() {
  if (spawnSync('systemctl', ['cat', 'bwenge-trader'], { stdio: 'ignore' }).status === 0) { if (!run('systemctl', ['restart', 'bwenge-trader'])) return false; } else return null;
  for (let i = 0; i < 30; i++) { await new Promise((r) => setTimeout(r, 2000)); if (await fetch('http://127.0.0.1:5180/healthz', { signal: AbortSignal.timeout(3000) }).then((r) => r.ok).catch(() => false)) return true; } return false;
}

async function main(only) {
  const file = resolve('.env'), before = readFileSync(file, 'utf8'); let text = before; const env = () => parseEnv(text), has = (k) => !!env()[k]?.trim(), site = (env().PUBLIC_URL ?? 'https://trader.bwenge.space').replace(/\/$/, '');
  const save = (k, v) => { try { text = setEnv(text, k, v); return true; } catch (e) { console.log(`  ${e.message}`); return false; } };
  const key = async (name, kind, label) => { for (let i = 0; i < 3; i++) { const v = await ask(`${label}: `, true); if (!v) return; const r = await tryKey(kind, v); console.log(`  ${r.note}`); if (r.ok === false) continue; if (r.ok === null && !await yes('  Save it anyway?')) return; save(name, v); return; } };
  if (!only) {
    if (!process.stdin.isTTY) { console.log('Run this in a terminal, so it can ask you.'); process.exit(1); }
    console.log('\nEnter skips a question. Keys stay hidden and stay on this server.\n');
    if (!has('ADMIN_EMAIL') || !has('ADMIN_PASSWORD')) { console.log('YOUR ADMIN SIGN-IN'); const mail = await ask('Your email: '); if (/^\S+@\S+\.\S+$/.test(mail)) { let pw = ''; for (let i = 0; i < 3 && pw.length < 10; i++) { pw = await ask('A password, 10 letters or more: ', true); if (!pw) break; if (pw.length < 10) console.log('  Too short.'); else if (await ask('The same again: ', true) !== pw) { console.log('  Not the same.'); pw = ''; } } if (pw.length >= 10 && save('ADMIN_EMAIL', mail)) save('ADMIN_PASSWORD', hashed(pw)); } else if (mail) console.log('  That is not an email address. Skipped.'); console.log(''); }
    if (!has('RESEND_API_KEY') && !has('SMTP_HOST')) { console.log('EMAILS (signal alerts and sign-in codes)\nMake a free account at resend.com, add your domain, then API Keys, Create.'); await key('RESEND_API_KEY', 'resend', 'Resend key'); console.log(''); }
    if (!has('CTRADER_CLIENT_ID') || !has('CTRADER_CLIENT_SECRET')) { console.log(`BROKERS WITH cTRADER (people just sign in)\nAt openapi.ctrader.com add an application with this return address:\n  ${site}/broker/ctrader/back\nWait until it says Active, then copy its two values.`); const id = await ask('Client ID: '); if (id) { const secret = await ask('Client secret: ', true); if (secret) { save('CTRADER_CLIENT_ID', id); save('CTRADER_CLIENT_SECRET', secret); } else console.log('  Both are needed. Skipped.'); } console.log(''); }
    if (!has('ANTHROPIC_API_KEY')) { console.log('MAIN AI (optional, costs money for each answer. The free AI works without it)'); const main = resolve('../.env'); let other = ''; try { other = existsSync(main) ? parseEnv(readFileSync(main, 'utf8')).ANTHROPIC_API_KEY?.trim() ?? '' : ''; } catch { /* not readable */ } if (other && await yes('Your main site has a key. Use it here too?')) { const r = await tryKey('anthropic', other); console.log(`  ${r.note}`); if (r.ok) save('ANTHROPIC_API_KEY', other); } else if (!other) await key('ANTHROPIC_API_KEY', 'anthropic', 'Anthropic key'); console.log(''); }
    if (text !== before) {
      console.log('Saving and restarting...'); put(file, text); const r = await restart();
      if (r === null) console.log('Saved. Now restart it:  pm2 restart bwenge-trader --update-env'); else if (!r) { put(file, before); const back = await restart(); console.log(`The site did not start with the new settings, so the old ones are back${back ? ' and it runs again' : ''}. Nothing was changed. See why:  journalctl -u bwenge-trader -n 40`); process.exit(1); }
    } else console.log('Nothing new to save.');
  }
  // The free AI reports a few seconds after a restart.
  let rows = await look(env()); for (let i = 0; i < 8 && !only && has('LITE_URL') && rows.find((r) => r.name === 'Free AI')?.state !== 'on'; i++) { await new Promise((r) => setTimeout(r, 4000)); rows = await look(env()); }
  console.log(`\n${table(rows)}\n\nThe bot:    ${site}  (menu, AI bot)\nBrokers:    ${site}/?open=broker\nEverything: ${site}/admin\n`);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main(process.argv[2] === 'check');
