import webpush from 'web-push';

export interface PushSubscription { endpoint: string; keys: { p256dh: string; auth: string } }
export interface PushPayload { title: string; body: string; tag: string; image?: string; url?: string }
export type SendResult = 'ok' | 'gone' | 'error';

/** Browsers only ever give out push addresses on their vendor's push services. Anything else is refused so the server cannot be pointed at other sites. */
const ALLOWED = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^[a-z0-9.-]*\.push\.apple\.com$/, /^[a-z0-9.-]*\.notify\.windows\.com$/, /^push\.services\.mozilla\.com$/, /^android\.googleapis\.com$/];
export function isAllowedPushEndpoint(raw: unknown): raw is string {
  if (typeof raw !== 'string' || raw.length > 1000) return false;
  try { const u = new URL(raw); return u.protocol === 'https:' && !u.username && !u.password && ALLOWED.some((re) => re.test(u.hostname)); } catch { return false; }
}
const b64url = (v: unknown, max: number): v is string => typeof v === 'string' && v.length >= 8 && v.length <= max && /^[A-Za-z0-9_-]+=*$/.test(v);

/** Checks what a browser sent when it subscribed and returns a clean copy, or null if anything is off. */
export function cleanSubscription(raw: unknown): PushSubscription | null {
  const r = raw as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  if (!r || !isAllowedPushEndpoint(r.endpoint) || !b64url(r.keys?.p256dh, 200) || !b64url(r.keys?.auth, 100)) return null;
  return { endpoint: r.endpoint, keys: { p256dh: r.keys.p256dh, auth: r.keys.auth } };
}

export interface Vapid { publicKey: string; privateKey: string; subject: string }
export type SendFn = (sub: PushSubscription, payload: string, opts: { TTL: number; urgency: 'high' | 'normal' | 'low'; topic?: string }) => Promise<unknown>;

export function createPushSender(v: Vapid, send: SendFn = (sub, payload, o) => webpush.sendNotification(sub, payload, { ...o, vapidDetails: { subject: v.subject, publicKey: v.publicKey, privateKey: v.privateKey } })) {
  return async (sub: PushSubscription, p: PushPayload): Promise<SendResult> => {
    try { await send(sub, JSON.stringify(p), { TTL: 3600, urgency: 'high', topic: p.tag.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) || undefined }); return 'ok'; }
    catch (e) { const code = (e as { statusCode?: number }).statusCode; return code === 404 || code === 410 ? 'gone' : 'error'; }
  };
}
export const generateVapid = () => webpush.generateVAPIDKeys();
