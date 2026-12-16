/* ============================================================
 * firebase-error.js — Pemetaan Error Firebase ke Bahasa Indonesia
 * ------------------------------------------------------------
 * Digunakan oleh firebase-auth.js dan firebase-firestore.js.
 * Namespace terisolasi: window.FirebaseError
 * ============================================================ */

(function () {
  'use strict';

  function mapError(error, fallback) {
    if (!error) return fallback || 'Terjadi kesalahan.';
    var code = (error && error.code) || '';
    var msg = (error && error.message) || '';

    // Auth errors (slash di-escape agar regex valid)
    if (/auth\/invalid-credential|auth\/wrong-password|auth\/user-not-found/i.test(code)) {
      return 'Username/NIS atau password salah.';
    }
    if (/auth\/user-disabled/i.test(code)) {
      return 'Akun Anda tidak aktif. Hubungi Admin/Kesiswaan.';
    }
    if (/auth\/invalid-email/i.test(code)) {
      return 'Format email tidak valid.';
    }
    if (/auth\/email-already-in-use/i.test(code)) {
      return 'Email sudah digunakan oleh akun lain.';
    }
    if (/auth\/weak-password/i.test(code)) {
      return 'Password terlalu lemah. Gunakan minimal 6 karakter.';
    }
    if (/auth\/too-many-requests/i.test(code)) {
      return 'Terlalu banyak percobaan gagal. Silakan coba lagi nanti.';
    }
    if (/auth\/network-request-failed/i.test(code)) {
      return 'Gagal terhubung ke server autentikasi. Periksa koneksi internet.';
    }
    if (/auth\/operation-not-allowed/i.test(code)) {
      return 'Metode login ini belum diaktifkan di konsol sistem.';
    }

    // Firestore & General Network errors
    if (/permission-denied/i.test(msg) || /row-level security/i.test(msg)) {
      return 'Anda tidak memiliki izin untuk tindakan ini.';
    }
    if (/not-found/i.test(code)) {
      return 'Data yang diminta tidak ditemukan.';
    }
    if (/already-exists/i.test(code)) {
      return 'Data dengan identitas tersebut sudah terdaftar.';
    }
    if (/failed-precondition/i.test(code)) {
      return 'Kondisi sistem saat ini tidak memungkinkan operasi ini dijalankan.';
    }
    if (/network/i.test(msg) || /fetch/i.test(msg)) {
      return 'Gagal terhubung ke server. Periksa koneksi internet.';
    }

    return msg || fallback || 'Terjadi kesalahan.';
  }

  window.FirebaseError = {
    mapError: mapError
  };
})();
