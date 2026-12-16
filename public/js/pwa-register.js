/* ============================================================
 * pwa-register.js — Registrasi & Pembaruan Service Worker PWA
 * ------------------------------------------------------------
 * - Aktif pada protokol http:// (localhost/dev) dan https:// (produksi)
 *   sehingga PWA dapat diuji instalasi & mode standalone di Chrome.
 * - Menggunakan updateViaCache: 'none' agar pembaruan sw.js langsung
 *   terdeteksi setelah deployment tanpa menghapus sesi login (sessionStorage).
 * - Tidak memaksa reload mendadak saat user sedang membuka scanner/form.
 * ============================================================ */
(function () {
  'use strict';

  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;

  var isSecureOrLocal =
    location.protocol === 'https:' ||
    location.hostname === 'localhost' ||
    location.hostname === '127.0.0.1';
  if (!isSecureOrLocal) return;

  var lastUpdateCheckMs = 0;
  var updateNoticeShown = false;

  function notifyUpdateReady() {
    if (updateNoticeShown) return;
    updateNoticeShown = true;
    if (window.UI && typeof window.UI.toast === 'function') {
      window.UI.toast('Versi aplikasi terbaru tersedia. Muat ulang halaman untuk memperbarui.', 'info', 6000);
    }
  }

  function trackRegistration(reg) {
    if (!reg) return;

    if (reg.waiting && navigator.serviceWorker.controller) {
      notifyUpdateReady();
    }

    reg.addEventListener('updatefound', function () {
      var installing = reg.installing;
      if (!installing) return;
      installing.addEventListener('statechange', function () {
        if (installing.state === 'installed' && navigator.serviceWorker.controller) {
          notifyUpdateReady();
        }
      });
    });

    // Cek pembaruan saat tab kembali aktif (dibatasi minimal jeda 60 detik)
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) return;
      var now = Date.now();
      if (now - lastUpdateCheckMs < 60000) return;
      lastUpdateCheckMs = now;
      if (typeof reg.update === 'function') {
        reg.update().catch(function () { /* abaikan error jaringan sementara */ });
      }
    });
  }

  window.addEventListener('load', function () {
    var isLocalhost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
    if (isLocalhost && 'caches' in window) {
      caches.keys().then(function (keys) {
        return Promise.all(keys.map(function (k) {
          if (k.indexOf('mupa-') === 0) return caches.delete(k);
        }));
      }).catch(function () { /* abaikan */ });
    }
    navigator.serviceWorker.register('/sw.js', { scope: '/', updateViaCache: 'none' })
      .then(function (reg) {
        lastUpdateCheckMs = Date.now();
        if (isLocalhost && typeof reg.update === 'function') {
          reg.update().catch(function () { /* abaikan */ });
        }
        trackRegistration(reg);
      })
      .catch(function () {
        // Kegagalan registrasi SW tidak boleh mematahkan aplikasi
      });
  });
})();
