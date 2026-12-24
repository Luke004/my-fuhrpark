/* Offline-Betrieb und (nur Chrome auf Android) Prüfung im Hintergrund */
importScripts('logic.js');
const CACHE = 'my-fuhrpark-v1';
const SHELL = ['./', 'index.html', 'style.css', 'logic.js', 'zip.js', 'ocr.js', 'app.js', 'manifest.webmanifest',
  'icons/motif.svg', 'icons/icon-192.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
  'fonts/barlow-latin-400-normal.woff2', 'fonts/barlow-latin-500-normal.woff2', 'fonts/barlow-latin-600-normal.woff2', 'fonts/barlow-condensed-latin-600-normal.woff2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  // Nur eigene alte Caches löschen: andere GitHub-Pages-Projekte teilen sich dieselbe Domain.
  e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('my-fuhrpark-') && n !== CACHE).map(n => caches.delete(n)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  const fixed = /\/(vendor|fonts|icons)\//.test(u.pathname);
  e.respondWith((async () => {
    const c = await caches.open(CACHE);
    const key = e.request.mode === 'navigate' ? 'index.html' : e.request;
    const hit = await c.match(key, { ignoreSearch: true });
    if (hit && fixed) return hit;
    // App-Dateien: zuerst das Netz, damit Updates ankommen; nach 3 Sekunden die gespeicherte Version.
    const net = fetch(e.request).then(r => { if (r.ok && r.status === 200) c.put(key, r.clone()); return r; });
    if (!hit) return net;
    e.waitUntil(net.catch(() => {}));
    return Promise.race([net.then(r => r.ok ? r : hit), new Promise(r => setTimeout(() => r(hit), 3000))]).catch(() => hit);
  })());
});

async function backgroundCheck() {
  const [vehicles, warned] = await Promise.all([DB.all('vehicles'), DB.get('meta', 'warned')]);
  const w = warned || {}, list = Logic.pendingWarnings(vehicles, w);
  for (const { v, t, i } of list) {
    await self.registration.showNotification(t.name + ' – ' + v.name, {
      body: Logic.dueText(t, i), icon: 'icons/icon-192.png', tag: Logic.warnKey(v, t),
      data: '#/v/' + v.id + '/wartung/' + t.id
    });
    w[Logic.warnKey(v, t)] = Logic.today();
  }
  if (list.length) await DB.put('meta', w, 'warned');
  if (navigator.setAppBadge) {
    const n = vehicles.reduce((s, v) => s + Logic.counts(v).due, 0);
    await (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  }
}
self.addEventListener('periodicsync', e => { if (e.tag === 'wartung') e.waitUntil(backgroundCheck()); });
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL('./' + (e.notification.data || ''), self.registration.scope).href;
  e.waitUntil(clients.matchAll({ type: 'window' }).then(async cs => {
    if (cs[0]) { await cs[0].focus(); cs[0].postMessage({ go: e.notification.data }); } else await clients.openWindow(url);
  }));
});
