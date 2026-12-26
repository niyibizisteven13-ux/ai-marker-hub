// App shell cache + phone/desktop push alerts. Live data and API calls are never cached.
const CACHE = 'fidxtrade-shell-v1';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/icon.svg', '/icon-192.png']))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.pathname.startsWith('/api/') || url.pathname.startsWith('/snap/') || url.origin !== location.origin) return;
  e.respondWith(fetch(e.request).then((r) => { if (r.ok && r.type === 'basic') { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request).then((m) => m || caches.match('/'))));
});
self.addEventListener('push', (e) => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch { /* plain text push */ }
  const title = typeof d.title === 'string' ? d.title.slice(0, 120) : 'Fidxtrade';
  e.waitUntil(self.registration.showNotification(title, { body: typeof d.body === 'string' ? d.body.slice(0, 300) : '', tag: typeof d.tag === 'string' ? d.tag : undefined, icon: '/icon-192.png', badge: '/icon-192.png', image: typeof d.image === 'string' && d.image.startsWith(self.location.origin) ? d.image : undefined, data: { url: typeof d.url === 'string' && d.url.startsWith(self.location.origin) ? d.url : '/' }, renotify: true }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => { const w = list.find((c) => 'focus' in c); const url = e.notification.data?.url || '/'; return w ? w.focus().then((c) => { if (url !== '/' && c && 'navigate' in c) return c.navigate(url).catch(() => {}); }) : self.clients.openWindow(url); }));
});
