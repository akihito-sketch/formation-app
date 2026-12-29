// 画面のファイルを端末に置き、起動のたびに取り直さない。窓口(GAS)との通信は別サイトなので、ここでは扱わない。
// C は中身から作る版の印。ファイルを変えたら npm run stamp で付け直す(忘れるとテストが止まる)。
const V = '12/29 13:53';   // 見出しに出す版。index.html の VERSION と同じ
const C = 'formation-d9278c70ba';
const FILES = ['./', './manifest.json', './cheer.mp3', ...['Store', 'Book', 'Parser', 'Placement', 'Names', 'Years', 'Cups', 'Minutes', 'Focus', 'History', 'Roster', 'Scan', 'Talk', 'Api'].map(f => `./app/${f}.js`)];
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
// 試合に出るお知らせ。報告アプリ(android/)が送り、中身は暗号になって届く
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data.json(); } catch (err) { /* 中身がなくても、お知らせは出す */ }
  e.waitUntil(Promise.all([
    registration.showNotification(d.t || '🎉 試合出場のお知らせ', { body: d.b || '記録アプリを開いて確かめてください', icon: 'icon-192.png', badge: 'badge.png', tag: 'cheer', renotify: true, vibrate: [200, 100, 200, 100, 400] }),
    clients.matchAll({ type: 'window' }).then(l => l.forEach(c => c.postMessage('news')))
  ]));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: 'window' }).then(l => l.length ? l[0].focus().then(c => c.postMessage('news')) : clients.openWindow('./')));
});
self.addEventListener('fetch', e => {
  // LINEの共有から「試合記録」を選ぶと、ここにトーク履歴が届く。どこにも送らず端末に置き、画面に渡す
  if (e.request.method === 'POST' && e.request.url === new URL('./share', registration.scope).href) {
    e.respondWith(e.request.formData().then(async d => {
      const f = d.get('talk'), text = f && f.text ? await f.text() : d.get('text') || '';
      await (await caches.open('share-inbox')).put('./shared', new Response(text, { headers: { 'x-name': encodeURIComponent(f && f.name || '') } }));
      return Response.redirect('./', 303);
    }));
    return;
  }
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(C).then(c => c.match(e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
