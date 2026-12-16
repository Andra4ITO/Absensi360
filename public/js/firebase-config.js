/* ============================================================
 * firebase-config.js — Konfigurasi Web App Firebase ABSENSI360
 * ------------------------------------------------------------
 * File ini berisi konfigurasi PUBLIK Firebase Web App.
 * Aman diekspos ke browser (dilindungi oleh Firestore Rules & Auth).
 *
 * Tidak ada service_account / private_key di sini.
 * projectId WAJIB: ab360new
 * ============================================================ */

(function () {
  'use strict';

  window.FIREBASE_CONFIG = {
    apiKey: 'AIzaSyBAq9r9JnPlT39HNdzL7CVnVOk2FIMKkHQ',
    authDomain: 'ab360new.firebaseapp.com',
    projectId: 'ab360new',
    storageBucket: 'ab360new.firebasestorage.app',
    messagingSenderId: '84687652465',
    appId: '1:84687652465:web:d1eec4cddda84467f0bdd0',
    measurementId: 'G-S41V7J9CQB'
  };

  window.FIREBASE_READY = false;
  window.FIREBASE_ERROR = null;

  console.info('[Firebase] Config loaded for project: ab360new');
})();