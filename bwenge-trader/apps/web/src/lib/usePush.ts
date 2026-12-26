import { useCallback, useEffect, useState } from 'react';
import { loadStars, onStars } from './markets.js';

export interface PushView { supported: boolean; serverPush: boolean; email: boolean; on: boolean; denied: boolean; busy: boolean; message: string | null }
const H = { 'Content-Type': 'application/json', 'X-Requested-With': 'bwenge' };
const toKey = (b64: string) => { const p = '='.repeat((4 - (b64.length % 4)) % 4), raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from(raw, (c) => c.charCodeAt(0)); };

/** Phone and desktop alerts: asks the browser for permission, subscribes to push through the service worker and tells the server. */
export function usePush() {
  const supported = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const [v, setV] = useState<PushView & { key: string | null }>({ supported, serverPush: false, email: false, on: false, denied: false, busy: false, message: null, key: null });
  const patch = (p: Partial<PushView & { key: string | null }>) => setV((x) => ({ ...x, ...p }));

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const st = await (await fetch('/api/alerts/status')).json(); if (!alive) return;
        patch({ serverPush: !!st.push, email: !!st.email, key: st.key ?? null, denied: supported && Notification.permission === 'denied' });
        if (supported && st.push) { const reg = await navigator.serviceWorker.getRegistration(); const sub = await reg?.pushManager.getSubscription(); if (alive) patch({ on: !!sub }); }
      } catch { /* server without alerts: the bell stays hidden */ }
    })();
    return () => { alive = false; };
  }, [supported]);

  // Alerts follow the starred markets.
  useEffect(() => { if (!v.on) return; let t: ReturnType<typeof setTimeout>; const off = onStars(() => { clearTimeout(t); t = setTimeout(() => { void (async () => { try { const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (sub) await fetch('/api/push/subscribe', { method: 'POST', headers: H, body: JSON.stringify({ subscription: sub.toJSON(), markets: loadStars() }) }); } catch { /* sent again with the next change */ } })(); }, 1200); }); return () => { clearTimeout(t); off(); }; }, [v.on]);

  const toggle = useCallback(async () => {
    if (!supported || v.busy) return; patch({ busy: true, message: null });
    try {
      const reg = await navigator.serviceWorker.ready; const existing = await reg.pushManager.getSubscription();
      if (existing) { await fetch('/api/push/unsubscribe', { method: 'POST', headers: H, body: JSON.stringify({ endpoint: existing.endpoint }) }); await existing.unsubscribe(); patch({ on: false, busy: false }); return; }
      const perm = await Notification.requestPermission(); if (perm !== 'granted') { patch({ busy: false, denied: perm === 'denied', message: 'Notifications are blocked in this browser.' }); return; }
      if (!v.key) throw new Error('Alerts are not set up on the server.');
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: toKey(v.key) });
      const r = await fetch('/api/push/subscribe', { method: 'POST', headers: H, body: JSON.stringify({ subscription: sub.toJSON(), markets: loadStars() }) });
      if (!r.ok) { await sub.unsubscribe(); throw new Error(r.status === 409 ? 'Too many devices are subscribed.' : 'The server refused this device.'); }
      patch({ on: true, busy: false });
    } catch (e) { patch({ busy: false, message: e instanceof Error ? e.message : 'Could not turn alerts on.' }); }
  }, [supported, v.busy, v.key]);

  const test = useCallback(async () => {
    try { const reg = await navigator.serviceWorker.ready; const sub = await reg.pushManager.getSubscription(); if (!sub) return;
      const r = await fetch('/api/push/test', { method: 'POST', headers: H, body: JSON.stringify({ subscription: sub.toJSON() }) }); patch({ message: r.ok ? 'Test alert sent.' : 'The test could not be delivered.' });
    } catch { patch({ message: 'The test could not be delivered.' }); }
  }, []);

  return { ...v, toggle, test };
}
