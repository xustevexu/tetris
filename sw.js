// sw.js — offline service worker for Tetris.
// Cache-first for same-origin GETs: the game (and its audio) must run with no
// network at all. Bump CACHE when core files change so clients refresh.
const CACHE = 'tetris-v2';

const CORE = [
  './',
  './index.html',
  './css/style.css',
  './js/main.js',
  './js/pieces.js',
  './js/board.js',
  './js/input.js',
  './js/audio.js',
  './js/render.js',
  './manifest.webmanifest',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/icon-maskable-512.png',
  './assets/audio/music_korobeiniki.ogg',
  './assets/audio/sfx_drop_soft.ogg',
  './assets/audio/sfx_piece_lock.ogg',
  './assets/audio/sfx_hard_drop.ogg',
  './assets/audio/sfx_line_clear.ogg',
  './assets/audio/sfx_tetris.ogg',
  './assets/audio/sfx_game_over.ogg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(CORE)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // HTML + code files: network-first so updates reach players immediately,
  // falling back to the cache when offline (everything is pre-cached at
  // install, so offline play never needs the network).
  const accept = req.headers.get('accept') || '';
  const isCode = /\.(css|js|mjs)$/.test(url.pathname);
  if (req.mode === 'navigate' || accept.includes('text/html') || isCode) {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
          return res;
        })
        .catch(() =>
          caches.match(req, { ignoreSearch: true }).then((hit) => hit || caches.match('./index.html'))
        )
    );
    return;
  }

  // Everything else (js, css, audio, icons): cache-first, fetch fills the cache.
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      });
    })
  );
});