/* ============================================================
 * sw.js — Service Worker PWA Sistem Presensi Digital MUPA
 * ------------------------------------------------------------
 * STRATEGI STABIL & ANTI-REDIRECT / ANTI-STALE:
 *   1. Versi cache eksplisit (`CACHE = 'mupa-pwa-20261208-v5'`).
 *      Semua cache lama otomatis dihapus saat event `activate`.
 *   2. APP_SHELL memakai clean URLs (`'/'`, `'/offline'`) agar
 *      selaras dengan Firebase Hosting `"cleanUrls": true` (200 OK).
 *   3. Bypass penuh (network-only):
 *      - Request non-GET
 *      - Request lintas-origin (Supabase Auth/DB/RPC, Google Maps, CDN)
 *      - File Service Worker `/sw.js` itu sendiri
 *   4. Navigasi HTML (`req.mode === 'navigate'`):
 *      - Setiap respons hasil redirect dikonversi menjadi Response bersih
 *        (`redirected: false`) via `toCleanResponse()` agar Chrome / Android
 *        tidak pernah menerima redirected Response (mencegah ERR_FAILED).
 *      - Fallback offline aman berantai: cache halaman -> `'/'` -> `'/offline'`
 *        -> HTML darurat minimal (selalu Response valid).
 *   5. Aset kode internal (`.js`, `.css`, `.html`, `.webmanifest`):
 *      - Network-First dengan `cache: 'no-cache'` agar update pasca-deploy
 *        langsung aktif, fallback ke SW cache bila offline.
 *   6. Aset gambar/ikon statis (`/assets/*`):
 *      - Stale-While-Revalidate.
 * ============================================================ */
var CACHE_VERSION = '20261208-v5';
var CACHE = 'mupa-pwa-' + CACHE_VERSION;
var IS_LOCALHOST = typeof self !== 'undefined' && self.location &&
  (self.location.hostname === 'localhost' || self.location.hostname === '127.0.0.1');

var APP_SHELL = [
  '/',
  '/offline',
  '/favicon.ico',
  '/manifest.webmanifest',
  '/css/theme.css',
  '/assets/logo1.png',
  '/assets/favicon-32x32.png',
  '/assets/favicon-192x192.png',
  '/assets/favicon.ico',
  '/assets/icon-192.png',
  '/assets/icon-512.png',
  '/assets/apple-touch-icon.png'
];

var NO_CACHE_HOSTS = [
  'supabase.co',
  'googleapis.com',
  'gstatic.com',
  'jsdelivr.net',
  'cdn.tailwindcss.com',
  'cdnjs.cloudflare.com'
];

function shouldBypassUrl(urlStr) {
  try {
    var parsed = new URL(urlStr);
    if (parsed.origin !== self.location.origin) return true;
    if (parsed.pathname === '/sw.js') return true;
  } catch (e) {
    return true;
  }
  return NO_CACHE_HOSTS.some(function (h) { return urlStr.indexOf(h) !== -1; });
}

function isFreshCodeAsset(pathname) {
  return /\.(?:js|css|html|webmanifest)$/i.test(pathname);
}

function isSameOriginStaticCacheable(res) {
  return res && res.status === 200 && res.type !== 'opaque' && res.type !== 'opaqueredirect' && res.type !== 'error';
}

function normalizeNavKey(pathname) {
  if (!pathname || pathname === '/' || pathname === '/index.html') return '/';
  if (pathname.slice(-5).toLowerCase() === '.html') {
    return pathname.slice(0, -5) || '/';
  }
  return pathname;
}

// Konversi redirected Response menjadi Response baru (redirected = false)
// agar FetchEvent.respondWith() untuk navigasi tidak memicu ERR_FAILED di Chrome.
function toCleanResponse(res) {
  if (!res || !res.redirected) return Promise.resolve(res);
  if (typeof Response === 'undefined' || typeof res.arrayBuffer !== 'function') {
    return Promise.resolve(res);
  }
  return res.arrayBuffer().then(function (buf) {
    var hdrs = typeof Headers !== 'undefined' ? new Headers(res.headers) : res.headers;
    return new Response(buf, {
      status: res.status || 200,
      statusText: res.statusText || 'OK',
      headers: hdrs
    });
  });
}

function buildOfflineEmergencyResponse() {
  if (typeof Response === 'undefined') return undefined;
  return new Response(
    '<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"><title>Offline — Presensi MUPA</title></head><body style="font-family:sans-serif;padding:24px;text-align:center;background:#EAF1F7;color:#172F4D"><h2>Koneksi Internet Terputus</h2><p>Silakan periksa koneksi internet lalu muat ulang halaman.</p><button onclick="location.reload()" style="padding:10px 18px;border:0;border-radius:8px;background:#1E3A5F;color:#fff">Muat Ulang</button></body></html>',
    { status: 503, statusText: 'Service Unavailable', headers: { 'Content-Type': 'text/html; charset=utf-8' } }
  );
}

function resolveOfflineNavigation(navKey) {
  return caches.match(navKey).then(function (pageHit) {
    if (pageHit) return toCleanResponse(pageHit);
    return caches.match('/').then(function (homeHit) {
      if (homeHit) return toCleanResponse(homeHit);
      return caches.match('/offline').then(function (offlineHit) {
        if (offlineHit) return toCleanResponse(offlineHit);
        return buildOfflineEmergencyResponse();
      });
    });
  });
}

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (cache) {
      return Promise.all(
        APP_SHELL.map(function (assetUrl) {
          var req = new Request(assetUrl, { cache: 'no-cache', credentials: 'same-origin' });
          return fetch(req).then(toCleanResponse).then(function (cleanRes) {
            if (isSameOriginStaticCacheable(cleanRes)) {
              return cache.put(assetUrl, cleanRes);
            }
          }).catch(function () { /* jangan gagalkan install bila 1 aset opsional gagal */ });
        })
      );
    }).then(function () {
      return self.skipWaiting();
    })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(
        keys.map(function (key) {
          if (key !== CACHE) return caches.delete(key);
        })
      );
    }).then(function () {
      return self.clients.claim();
    })
  );
});

self.addEventListener('message', function (e) {
  if (e && e.data && e.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  if (shouldBypassUrl(req.url)) return;

  var url = new URL(req.url);
  var navKey = normalizeNavKey(url.pathname);

  // Lingkungan development (localhost/127.0.0.1): selalu ambil live dari server lokal (no-store)
  // agar perubahan HTML/CSS/JS langsung terlihat tanpa tertahan cache lama.
  if (IS_LOCALHOST) {
    e.respondWith(
      fetch(req.url, { cache: 'no-store', credentials: 'same-origin' })
        .then(toCleanResponse)
        .catch(function () {
          if (req.mode === 'navigate') {
            return resolveOfflineNavigation(navKey);
          }
          return caches.match(req).then(function (hit) { return hit ? toCleanResponse(hit) : buildOfflineEmergencyResponse(); });
        })
    );
    return;
  }

  // Navigasi HTML: Network-First + anti-redirect agar aman terhadap cleanUrls 301 Firebase Hosting.
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' })
        .then(toCleanResponse)
        .then(function (cleanRes) {
          if (isSameOriginStaticCacheable(cleanRes)) {
            var copy = cleanRes.clone();
            caches.open(CACHE).then(function (cache) {
              cache.put(navKey, copy);
            });
          }
          return cleanRes;
        })
        .catch(function () {
          return resolveOfflineNavigation(navKey);
        })
    );
    return;
  }

  // File JS/CSS/HTML/manifest same-origin: Network-First + cache:'no-cache'.
  if (isFreshCodeAsset(url.pathname)) {
    e.respondWith(
      fetch(new Request(req.url, { cache: 'no-cache', credentials: 'same-origin' }))
        .then(toCleanResponse)
        .then(function (cleanRes) {
          if (isSameOriginStaticCacheable(cleanRes)) {
            var copy = cleanRes.clone();
            caches.open(CACHE).then(function (cache) {
              cache.put(url.pathname, copy);
            });
          }
          return cleanRes;
        })
        .catch(function () {
          return caches.match(url.pathname).then(function (hit) {
            return hit ? toCleanResponse(hit) : caches.match(req);
          });
        })
    );
    return;
  }

  // Aset statis lainnya (gambar/ikon/svg): Stale-While-Revalidate.
  e.respondWith(
    caches.match(req).then(function (hit) {
      var networkFetch = fetch(req).then(toCleanResponse).then(function (cleanRes) {
        if (isSameOriginStaticCacheable(cleanRes)) {
          var copy = cleanRes.clone();
          caches.open(CACHE).then(function (cache) {
            cache.put(req, copy);
          });
        }
        return cleanRes;
      }).catch(function () {
        return hit;
      });
      return hit || networkFetch;
    })
  );
});
