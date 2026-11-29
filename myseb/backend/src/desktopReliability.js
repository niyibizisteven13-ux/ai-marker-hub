import { createHmac } from 'node:crypto';

// TURN REST credentials are time-limited; the shared secret never leaves the server.
export function desktopIce(env = process.env, now = Date.now()) {
  const urls = (value, pattern) => [...new Set(String(value || '').split(',').map(x => x.trim()).filter(x => pattern.test(x)))].slice(0, 8);
  const stun = urls(env.MYSEB_STUN_URLS || 'stun:stun.l.google.com:19302', /^stuns?:[^\s]+$/i);
  const turn = urls(env.MYSEB_TURN_URLS, /^turns?:[^\s]+$/i);
  const iceServers = stun.length ? [{ urls: stun }] : [];
  const enabled = turn.length > 0 && !!env.MYSEB_TURN_SECRET;
  if (enabled) {
    const username = Math.floor(now / 1000) + 6 * 3600 + ':myseb';
    iceServers.push({ urls: turn, username, credential: createHmac('sha1', env.MYSEB_TURN_SECRET).update(username).digest('base64') });
  }
  return { iceServers, turn: enabled };
}

// Restarting preparation must revalidate the external form in the new desktop window.
export function resetPrivateAuth(previous, external, client, privateAuth) {
  return !!previous?.preparing && external && client === 'desktop' && privateAuth === true;
}

// Keep the existing database status contract while distinguishing students not yet testing.
export function displayPhase(session) {
  if (session.status === 'ENDED') return 'ENDED';
  if (session.preparing) return session.auth_pending ? 'AUTHENTICATING' : 'PREPARING';
  return session.status;
}
