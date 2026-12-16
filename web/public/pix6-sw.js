// PIX6 service worker (installable app). Scope: the PIX6 site only, the
// other sites never register it (components/Pix6App.jsx).
// - /api/* is never touched: picks, locks and scores always come live.
// - Hashed build files and the PIX6 icons are cached (they never change).
// - Push (API migration 172): "class locks soon" and "results are in",
//   a tap opens that game day.
// - Pages always come from the network. Offline, a small page says so,
//   so no stale game day or another player's page is ever shown.
const CACHE = 'pix6-shell-v1';
const MAX_FILES = 120;

const OFFLINE_PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>PIX6 · Offline</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0A0A0A;color:#BDBDBD;font:15px/1.5 system-ui,sans-serif;text-align:center;padding:24px}
b{display:block;font-size:28px;color:#fff;letter-spacing:-0.03em;margin-bottom:8px}b span{color:#FFD700}
button{margin-top:20px;font:600 15px system-ui,sans-serif;background:#D8B55E;color:#000;border:0;padding:12px 22px;cursor:pointer;touch-action:manipulation}
button:active{transform:scale(0.97)}</style></head>
<body><div><b>PIX<span>6</span></b>You're offline. PIX6 needs a connection to load game days and save your picks.<br>
<button onclick="location.reload()">Try again</button></div></body></html>`;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.startsWith('pix6-') && k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

const isStaticFile = (url) => url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/pix6/');

async function trim(cache) {
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_FILES)).map((k) => cache.delete(k)));
}

async function cacheFirst(request) {
  const cache = await caches.open(CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok) {
    await cache.put(request, res.clone());
    trim(cache);
  }
  return res;
}

async function networkOrOffline(request) {
  try {
    return await fetch(request);
  } catch {
    return new Response(OFFLINE_PAGE, { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  if (isStaticFile(url)) event.respondWith(cacheFirst(request));
  else if (request.mode === 'navigate') event.respondWith(networkOrOffline(request));
});

self.addEventListener('push', (event) => {
  let msg = {};
  try { msg = event.data ? event.data.json() : {}; } catch { /* not ours */ }
  if (!msg.title) return;
  event.waitUntil(self.registration.showNotification(msg.title, {
    body: msg.body || '', tag: msg.tag, icon: '/pix6/icon-192.png', badge: '/pix6/icon-192.png',
    data: { url: typeof msg.url === 'string' && msg.url.startsWith('/') && !msg.url.startsWith('//') ? msg.url : '/' },
  }));
});

// Tap: reuse an open PIX6 window when there is one, otherwise open the game day.
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || '/', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
    if (win) { await win.focus(); return win.navigate(url); }
    return self.clients.openWindow(url);
  })());
});
