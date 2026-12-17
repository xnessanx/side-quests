// Enkel service worker: nätverk först, cache som reserv (offline-skal).
const CACHE = 'sq-v2';
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(['/', '/manifest.webmanifest', '/icon.svg', '/icon-192.png'])));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request).then(r => r || caches.match('/')))
  );
});
// Klick på notis: fokusera öppen flik eller öppna appen.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    .then(cs => cs.find(c => 'focus' in c)?.focus() || self.clients.openWindow('/')));
});

// Push från Cloud Functions (data-meddelanden: title, body, tag).
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data?.json()?.data || {}; } catch {}
  e.waitUntil(self.registration.showNotification(d.title || 'Side Quests', { body: d.body || '', icon: '/icon-192.png', badge: '/icon-192.png', tag: d.tag }));
});
