// キャッシュバージョン: 更新を配るときはこの数字を上げる(version.js の更新日時も一緒に)
const CACHE_VERSION = 'party-v110';
const FILES = [
  './',
  './index.html',
  './hub.js',
  './version.js',
  './icons.js',
  './sound.js',
  './ui.css',
  './online.html',
  './online.js',
  './room.js',
  './mqtt.js',
  './g-core.js',
  './g-tap.js',
  './g-stop.js',
  './g-ise.js',
  './g-flip.js',
  './g-twist.js',
  './g-trace.js',
  './avatar.js',
  './pfx.js',
  './g-arena.js',
  './g-race.js',
  './g-forge.js',
  './bots.js',
  './lib/qrcode.js',
  './lib/jsQR.js',
  './lib/pixi.min.js',
  './lib/pixi-unsafe-eval.min.js',
  './img/arena/bg-camp.webp',
  './img/arena/bg-arena.webp',
  './img/arena/crystal.webp',
  './img/arena/chest.webp',
  './img/arena/book.webp',
  './img/arena/sword.webp',
  './img/arena/shield.webp',
  './img/arena/amulet.webp',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  // ブラウザの一時保存を通さず、必ず最新のファイルを取りにいく(古いファイルが混ざらないように)
  e.waitUntil(caches.open(CACHE_VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    caches.match(e.request).then((hit) => hit || fetch(e.request))
  );
});
