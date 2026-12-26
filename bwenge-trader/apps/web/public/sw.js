// The app itself lives on the device: it opens from here at once and looks for a newer version behind the scenes. Prices and API calls are never
// kept here. Also shows phone and desktop push alerts.
const CACHE = 'fidxtrade-shell-v2', LIST = '/shell.json', HERE = { cacheName: CACHE, ignoreVary: true };
const usable = (r) => r && r.ok && !r.redirected && r.type === 'basic'; // a redirect means signed out: the login page is never kept as the app
let running = null;
/** Fetches a new version completely before it takes the place of the old one, so a weak connection can never leave half an app. */
async function look() {
  const c = await caches.open(CACHE), got = await fetch(LIST, { cache: 'no-store' }); if (!usable(got)) return false;
  const text = await got.text(), kept = await c.match(LIST), before = kept ? await kept.text() : ''; if (text === before) return false;
  const next = JSON.parse(text), page = await fetch('/', { cache: 'no-store' }); if (!usable(page)) return false;
  if (!(await page.clone().text()).includes(next.entry)) return false; // a deploy is under way: next time
  await Promise.all(next.files.map(async (f) => { if (await c.match(f)) return; const r = await fetch(f); if (!usable(r)) throw new Error(f); await c.put(f, r); }));
  await c.put('/', page); await c.put(LIST, new Response(text, { headers: { 'Content-Type': 'application/json' } }));
  // The version before this one stays too: a window that is still open may need a piece of it.
  const keep = new Set([...next.files, ...(before ? JSON.parse(before).files : [])]);
  for (const k of await c.keys()) { const p = new URL(k.url).pathname; if (p.startsWith('/assets/') && !keep.has(p)) await c.delete(k); }
  return true;
}
const update = () => (running ??= look().catch(() => false).finally(() => { running = null; }));
self.addEventListener('install', (e) => { e.waitUntil(update()); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('message', (e) => { if (e.data === 'look') e.waitUntil(update()); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url), path = url.pathname;
  if (e.request.method !== 'GET' || path.startsWith('/api/') || path.startsWith('/snap/') || url.origin !== location.origin) return;
  if (e.request.mode === 'navigate') {
    if (path !== '/') return; // signing in and out always goes to the server
    e.respondWith(caches.match('/', HERE).then((m) => m || fetch(e.request))); e.waitUntil(update()); return;
  }
  if (path.startsWith('/assets/')) { e.respondWith(caches.match(path, HERE).then((m) => m || fetch(e.request).then((r) => { if (usable(r)) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(path, copy))); } return r; }))); return; }
  if (path === LIST || !/\.(png|svg|ico|webmanifest)$/.test(path)) return;
  e.respondWith(fetch(e.request).then((r) => { if (usable(r)) { const copy = r.clone(); e.waitUntil(caches.open(CACHE).then((c) => c.put(path, copy))); } return r; }).catch(() => caches.match(path, HERE).then((m) => m || Response.error())));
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
