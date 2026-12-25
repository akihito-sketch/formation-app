// 画面のファイルを端末に置き、起動のたびに取り直さない。窓口(GAS)との通信は別サイトなので、ここでは扱わない。
// C は中身から作る版の印。ファイルを変えたら npm run stamp で付け直す(忘れるとテストが止まる)。
const C = 'formation-45d67fc93d';
const FILES = ['./', './manifest.json', ...['Store', 'Book', 'Parser', 'Placement', 'Names', 'Years', 'Focus', 'History', 'Roster', 'Scan', 'Api'].map(f => `./app/${f}.js`)];
self.addEventListener('install', e => {
  self.skipWaiting();
  // 新旧が混ざらないよう、版の印を付けて全部取り直す
  e.waitUntil(caches.open(C).then(c => Promise.all(FILES.map(f => fetch(f + '?v=' + C, { cache: 'reload' }).then(r => {
    if (!r.ok) throw new Error(f);
    return c.put(f, r);
  })))));
});
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('formation-') && k !== C).map(k => caches.delete(k)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(C).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
