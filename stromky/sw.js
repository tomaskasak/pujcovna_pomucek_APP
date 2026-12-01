// Pokladna: rychlé načítání z mezipaměti. Data z databáze se nikdy neukládají.
const CACHE = 'pokladna-v2';
const SHELL = ['./', 'index.html', 'app.js', 'manifest.webmanifest', 'icon.svg', 'icon-192.png',
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
function cacheable(url) {
  return (url.origin === self.location.origin && !url.pathname.endsWith('sw.js')) ||
    url.hostname === 'cdn.jsdelivr.net' || url.hostname === 'cdnjs.cloudflare.com' ||
    url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com';
}
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (!cacheable(url)) return;
  e.respondWith(caches.open(CACHE).then(async c => {
    const sameOrigin = url.origin === self.location.origin;
    const hit = await c.match(req, { ignoreSearch: sameOrigin });
    const net = fetch(req).then(res => { if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()); return res; });
    if (!sameOrigin) return hit || net;            // knihovny a písma: z mezipaměti
    if (!hit) return net;                           // vlastní soubory: nejdřív síť (aby byla vždy nová verze),
    const slow = new Promise(r => setTimeout(() => r(hit), 2500)); // při pomalém signálu po 2,5 s uložená verze
    return Promise.race([net.catch(() => hit), slow]);
  }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then(ws => {
    for (const w of ws) { if ('focus' in w) { w.navigate && w.navigate('./#rezervace'); return w.focus(); } }
    return self.clients.openWindow('./#rezervace');
  }));
});

self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Nová rezervace', {
    body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: d.tag, vibrate: [200, 100, 200],
    data: { url: d.url || './#rezervace' },
  }));
});
