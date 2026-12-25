// 画面のファイルだけを保存する。窓口(GAS)との通信は別サイトなので、ここでは保存しない。
const C = 'formation-v2';
self.addEventListener('install', e => {
  self.skipWaiting();
  e.waitUntil(caches.open(C).then(c => c.addAll(['./', './manifest.json', ...['Store', 'Book', 'Parser', 'Placement', 'Names', 'Years', 'Focus', 'History', 'Roster', 'Api'].map(f => `./app/${f}.js`)])));
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('formation-') && k !== C).map(k => caches.delete(k)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request.url, { cache: 'no-cache' }).then(r => {
    if (r.ok) { const k = r.clone(); caches.open(C).then(c => c.put(e.request, k)); }
    return r;
  }).catch(() => caches.match(e.request)));
});
