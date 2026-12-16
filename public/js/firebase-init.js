/* ============================================================
 * firebase-init.js — Inisialisasi Firebase Modular SDK (v11.6.0)
 * ------------------------------------------------------------
 * Memuat SETELAH js/firebase-config.js.
 * Menggunakan Firebase Modular SDK via CDN ESM resmi.
 * Inisialisasi: App, Auth, Firestore (single instance).
 * Namespace publik: window.FB
 * ============================================================ */

import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js';
import { getAuth } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import { getFirestore } from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';

let app = null;
let auth = null;
let db = null;

function performInit() {
  if (!window.FIREBASE_CONFIG || !window.FIREBASE_CONFIG.projectId) {
    return false;
  }

  try {
    // Cegah inisialisasi ganda: periksa getApps() terlebih dahulu
    var existingApps = getApps();
    if (existingApps && existingApps.length > 0) {
      app = getApp();
    } else {
      app = initializeApp(window.FIREBASE_CONFIG);
    }

    // Inisialisasi layanan menggunakan instance aplikasi yang sama
    auth = getAuth(app);
    db = getFirestore(app);

    // Simpan ke namespace window.FB (terisolasi dari window.Auth & window.DB milik Supabase)
    window.FB = {
      app: app,
      auth: auth,
      db: db,
      isReady: function () {
        return !!(window.FB && window.FB.app && window.FB.auth && window.FB.db && window.FIREBASE_READY);
      }
    };

    window.FIREBASE_READY = true;
    window.FIREBASE_ERROR = null;

    console.info('[Firebase] Inisialisasi berhasil untuk project:', app.options && app.options.projectId);
    return true;
  } catch (err) {
    window.FIREBASE_READY = false;
    window.FIREBASE_ERROR = err;
    window.FB = {
      app: null,
      auth: null,
      db: null,
      isReady: function () { return false; }
    };
    console.error('[Firebase] Gagal inisialisasi:', err && (err.message || err));
    return false;
  }
}

// Jalankan langsung jika konfigurasi sudah siap
if (!performInit()) {
  // Tunggu sejenak jika firebase-config.js dimuat asinkron / terpisah
  var checkAttempts = 0;
  var checkTimer = setInterval(function () {
    checkAttempts++;
    if (performInit() || checkAttempts > 50) {
      clearInterval(checkTimer);
      if (!window.FIREBASE_READY && (!window.FIREBASE_CONFIG || !window.FIREBASE_CONFIG.projectId)) {
        var configErr = new Error('Konfigurasi Firebase belum tersedia di window.FIREBASE_CONFIG.');
        window.FIREBASE_READY = false;
        window.FIREBASE_ERROR = configErr;
        window.FB = {
          app: null,
          auth: null,
          db: null,
          isReady: function () { return false; }
        };
        console.warn('[Firebase] Konfigurasi belum tersedia. Melewatkan inisialisasi.');
      }
    }
  }, 25);
}

export { app, auth, db };
