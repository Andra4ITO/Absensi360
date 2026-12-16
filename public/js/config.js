/* ============================================================
 * config.js — Konfigurasi Sistem Presensi Digital MUPA
 * ------------------------------------------------------------
 * Nilai di file ini bersifat PUBLIK (aman diekspos ke browser):
 *   - Supabase URL + anon/publishable key  -> dilindungi oleh RLS.
 *   - Pengaturan sekolah (koordinat, radius) -> non-sensitif.
 *
 * service_role key / kredensial admin TIDAK BOLEH ada di sini.
 * service_role hanya dipakai di Supabase Edge Function (secret).
 *
 * Override lokal tanpa Git: buat file "env.js" (sudah gitignored)
 * yang men-set window.__MUPA_ENV__ SEBELUM config.js dimuat, mis:
 *   window.__MUPA_ENV__ = { SUPABASE_URL:'...', SUPABASE_ANON_KEY:'...' };
 * Bila tidak ada, dipakai nilai default di bawah.
 * ============================================================ */

(function () {
  var env = window.__MUPA_ENV__ || {};

  // Nilai default PUBLIK. Ganti bila pindah project Supabase.
  // (anon/publishable key = publik by design, AMAN di frontend dengan RLS aktif)
  var DEFAULT_SUPABASE_URL = 'https://pxgpwmseazppgrtnxxfh.supabase.co';
  var DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_gAX0T0-Je25rInp5TFvWuA_IAfay1wI';

  window.MUPA = {
    appName: 'Sistem Presensi Digital MUPA',
    schoolName: 'SMKS Muhammadiyah Pakem',

    supabase: {
      url: env.SUPABASE_URL || DEFAULT_SUPABASE_URL,
      anonKey: env.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY
    },

    // Domain email virtual untuk Supabase Auth.
    // identifier "admin"  -> admin@mupa.local
    // identifier "2024001"-> 2024001@mupa.local (NIS siswa / NIP guru)
    emailDomain: 'mupa.local',

    // Google Maps (OPSIONAL). Kosong => peta memakai fallback statis.
    googleMapsApiKey: env.GOOGLE_MAPS_API_KEY || 'AIzaSyCdg116ltvhrNOIVSItzptWjwDgfLnP7Tk',

    // Pengaturan sekolah (historis - VERIFIKASI sebelum produksi).
    school: {
      lat: parseFloat(env.SCHOOL_LAT != null ? env.SCHOOL_LAT : -7.663035),
      lng: parseFloat(env.SCHOOL_LNG != null ? env.SCHOOL_LNG : 110.4143683),
      radiusM: parseInt(env.SCHOOL_RADIUS_M != null ? env.SCHOOL_RADIUS_M : 100, 10),
      jamMasuk: '07:00'
    },

    // Durasi default sesi QR (menit) & pilihan durasi.
    qrDurationDefault: 10,
    qrDurationOptions: [5, 10, 15, 30],

    // Batas ukuran foto profil (fallback data URL).
    photoMaxMB: 5,
    photoSize: 512
  };
})();
