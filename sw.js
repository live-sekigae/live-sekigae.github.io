/* オフラインでも開けるように、アプリのファイルをこの機械にとっておく */
const CACHE = 'live-sekigae-v1.40';
const FILES = ["./", "index.html", "teacher.html", "board.html", "shim.js", "core.js", "data.js", "license.js", "manifest.webmanifest", "icons/icon-192.png", "icons/icon-512.png", "icons/apple-touch-icon.png", "icons/favicon.png", "icons/icon-maskable-512.png", "bg/top.jpg", "bg/board.jpg", "bg/teacher.jpg"];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// ネットにつながるときは新しいものを使い、つながらないときはとっておいたものを使う
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    // cache: 'no-cache' … ブラウザが10分ほどとっておいた古いファイルを使わず、毎回サーバーに「新しくなった？」と聞く（変わっていなければ小さな返事だけ）
    fetch(e.request, { cache: 'no-cache' }).then(r => {
      if (r && r.ok && new URL(e.request.url).origin === location.origin) {
        const copy = r.clone();
        caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
