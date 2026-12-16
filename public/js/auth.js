/* ============================================================
 * auth.js — Autentikasi & Otorisasi Terpadu (Supabase + Firebase Bridge)
 * ------------------------------------------------------------
 * Memuat SETELAH js/supabase.js & js/db.js.
 *
 * Arsitektur:
 *   - Supabase Auth = penyedia identitas utama (login dengan username/NIS & password).
 *   - Supabase public.profiles = sumber otoritatif role & status (SSOT server-side).
 *   - Edge Function auth-bridge = penerbit Firebase Custom Token (RS256).
 *   - Firebase Auth = sesi terotentikasi untuk akses Cloud Firestore.
 *
 * Keamanan:
 *   - Password TIDAK disimpan di localStorage.
 *   - Custom Token TIDAK disimpan di localStorage (ditukar langsung di memori).
 *   - Dual logout atomik: membersihkan sesi Supabase, Firebase, dan key sesi lokal.
 *   - Kompatibilitas penuh dengan window.Auth dan dashboard yang ada.
 * ============================================================ */
(function () {
  'use strict';

  var ROLE_HOME = {
    admin: '/dashboard-admin.html',
    guru: '/dashboard-guru.html',
    siswa: '/dashboard-siswa.html'
  };

  // Guard flag mencegah rekursi atau pemanggilan loop bridge berulang
  var isSyncingBridge = false;

  // Menukar sesi aktif Supabase dengan Firebase Custom Token via Edge Function auth-bridge
  async function exchangeAuthBridge(session) {
    if (!session || !session.access_token) return null;
    if (isSyncingBridge) return null;

    // Periksa ketersediaan modul Firebase Auth pada halaman saat ini
    var hasFbAuth = window.FirebaseAuth && typeof window.FirebaseAuth.signInWithCustomToken === 'function';
    var hasRawFb = window.FB && typeof window.FB.isReady === 'function' && window.FB.isReady() && window.FB.auth;

    if (!hasFbAuth && !hasRawFb) {
      // Halaman produksi saat ini belum memuat modul Firebase (masih jalur Supabase murni).
      // Lewati tanpa memblokir alur kerja login/dashboard.
      return null;
    }

    isSyncingBridge = true;
    try {
      // Panggil Supabase Edge Function auth-bridge
      // supabase-js secara otomatis menyertakan header 'Authorization: Bearer <access_token>'
      var res = await window.SB.invokeFunction('auth-bridge');
      if (res.error) {
        console.warn('[AuthBridge] Peringatan respons Edge Function:', res.error.message || res.error);
        return null;
      }

      var data = res.data;
      if (!data || !data.ok || !data.firebase_token) {
        console.warn('[AuthBridge] Respons auth-bridge tidak memuat token yang valid:', data);
        return null;
      }

      // Masuk ke Firebase Auth menggunakan Custom Token yang telah ditandatangani
      var cred = null;
      if (hasFbAuth) {
        cred = await window.FirebaseAuth.signInWithCustomToken(data.firebase_token);
      }

      // Verifikasi integritas: UID Firebase wajib identik dengan UUID Supabase
      var fbUser = (cred && cred.user) || (window.FB && window.FB.auth && window.FB.auth.currentUser);
      var sbUser = session.user;
      if (fbUser && sbUser && fbUser.uid !== sbUser.id) {
        console.error('[AuthBridge] UID Mismatch! Supabase:', sbUser.id, 'Firebase:', fbUser.uid);
        // Ensure Firebase session is cleared to avoid lingering auth
        if (window.FirebaseAuth && typeof window.FirebaseAuth.logout === 'function') {
          try { await window.FirebaseAuth.logout(true); } catch (e) { console.warn('Failed to logout Firebase on UID mismatch', e); }
        }
        throw new Error('Ketidakcocokan identitas otentikasi antarlayanan.');
      }

      return cred;
    } catch (err) {
      console.warn('[AuthBridge] Peringatan sinkronisasi sesi Firebase:', err && err.message);
      return null;
    } finally {
      isSyncingBridge = false;
    }
  }

  // Ambil profil + validasi. Mengembalikan { user } atau melempar Error ramah.
  async function resolveSessionUser() {
    var authUser = await window.SB.getUser();
    // Diagnostic log – apakah Supabase client berhasil memberi user?
    console.log('[Auth] window.SB.getUser() =>', authUser);
    if (!authUser) {
      // Jika sesi Supabase telah berakhir/hilang, pastikan sesi Firebase Auth juga ditutup
      if (window.FB && window.FB.auth && window.FB.auth.currentUser) {
        try {
          if (window.FirebaseAuth && typeof window.FirebaseAuth.logout === 'function') {
            await window.FirebaseAuth.logout(true);
          } else if (typeof window.FB.auth.signOut === 'function') {
            await window.FB.auth.signOut();
          }
        } catch (e) { /* abaikan */ }
      }
      return null;
    }

    // Ambil data profil dari database Supabase (SSOT)
    let profile = null;
    try {
      profile = await window.DB.getProfile(authUser.id);
      console.log('[Auth] DB.getProfile result for UID', authUser.id, ':', profile);
    } catch (e) {
      console.error('[Auth] Error fetching profile for UID', authUser.id, ':', e && e.message ? e.message : e);
      profile = null;
    }
    if (!profile) {
      console.warn('[Auth] No profile found (null) – clearing session');
      await clearSessionWithoutRedirect();
      throw new Error('Profil pengguna tidak ditemukan. Hubungi Admin/Kesiswaan.');
    }
    var normStatus = normalizeStatus(profile.status);
    if (normStatus !== 'aktif') {
      console.warn('[Auth] Profile status not aktif (', profile.status, ') – clearing session');
      await clearSessionWithoutRedirect();
      throw new Error('Akun Anda tidak aktif. Hubungi Admin/Kesiswaan.');
    }
    var validRoles = ['admin', 'guru', 'siswa'];
    var normRole = normalizeRole(profile.role);
    if (!normRole || validRoles.indexOf(normRole) === -1) {
      console.warn('[Auth] Invalid role (', profile.role, ') – clearing session');
      await clearSessionWithoutRedirect();
      throw new Error('Role pengguna tidak valid. Hubungi Admin/Kesiswaan.');
    }
    // Log role and status when profile is valid
    console.log('[Auth] Profile role:', normRole, '| status:', normStatus);

    // Sinkronisasi Sesi Otomatis:
    // Jika sesi Supabase aktif tetapi Firebase Auth belum login (misal setelah refresh halaman),
    // lakukan pertukaran Custom Token secara transparan di latar belakang
    if (window.FirebaseAuth && window.FB && typeof window.FB.isReady === 'function' && window.FB.isReady() && window.FB.auth && !window.FB.auth.currentUser) {
      var s = await window.SB.getSession();
      if (s) {
        await exchangeAuthBridge(s);
      }
    }

    var resolvedKelas = { kelas_id: null, kelas_nama: profile.kelas || null };
    if (profile.kelas || profile.jurusan) {
      var kelasList = [];
      if (window.DB && typeof window.DB.listKelas === 'function') {
        try {
          var fetchedKelas = await window.DB.listKelas();
          if (Array.isArray(fetchedKelas)) kelasList = fetchedKelas;
        } catch (e) { /* non-fatal: lanjutkan tanpa daftar kelas */ }
      }
      resolvedKelas = resolveKelasInfo(profile.kelas, profile.jurusan, kelasList);
    }

    return {
      id: profile.id,
      uid: profile.id,
      email: authUser.email,
      nama: profile.nama,
      role: normRole,
      status: normStatus,
      nis: profile.nis,
      kelas: resolvedKelas.kelas_nama || profile.kelas,
      kelas_id: resolvedKelas.kelas_id || null,
      kelas_nama: resolvedKelas.kelas_nama || null,
      raw_kelas: profile.kelas || null,
      jurusan: profile.jurusan,
      subject_ids: profile.subject_ids || [],
      photo_url: profile.photo_url
    };
  }

  // Login. identifier = 'admin' | NIS | NIP | email ; password.
  async function login(identifier, password) {
    var res = await window.SB.signIn(identifier, password);
    if (res.error) {
      var code = res.error.code || '';
      if (/invalid|credentials|not found/i.test(res.error.message || '') || code === 'invalid_grant') {
        throw new Error('Username/NIS atau password salah.');
      }
      if (/email_not_confirmed/i.test(res.error.message || '')) {
        throw new Error('Akun belum dikonfirmasi. Hubungi Admin/Kesiswaan.');
      }
      throw new Error(window.DB.errMsg(res.error, 'Gagal login. Periksa kredensial Anda.'));
    }

    // Ambil sesi Supabase yang baru terbentuk
    var session = (res.data && res.data.session) || (await window.SB.getSession());

    // Hubungkan ke Firebase Auth via Edge Function auth-bridge jika modul Firebase dimuat
    if (session) {
      await exchangeAuthBridge(session);
    }

    var user = await resolveSessionUser();
    return { user: user };
  }

  // Bersihkan sesi Supabase + key lokal tanpa memicu redirect halaman (dipakai saat login ditolak)
  async function clearSessionWithoutRedirect() {
    var sessionKeys = ['mupa_current_user', 'mupa_session_active', 'token', 'user'];
    sessionKeys.forEach(function (k) {
      try { localStorage.removeItem(k); } catch (e) { /* abaikan */ }
    });

    var tasks = [];
    if (window.SB && typeof window.SB.signOut === 'function') {
      tasks.push(window.SB.signOut());
    }
    if (window.FirebaseAuth && typeof window.FirebaseAuth.logout === 'function') {
      tasks.push(window.FirebaseAuth.logout(true));
    } else if (window.FB && window.FB.auth && typeof window.FB.auth.signOut === 'function') {
      tasks.push(window.FB.auth.signOut());
    }

    try {
      await Promise.allSettled(tasks);
    } catch (e) {
      console.warn('[Auth] Peringatan saat membersihkan sesi:', e);
    }
  }

  // Logout atomik ganda (Supabase + Firebase + pembersihan localStorage)
  async function logout(skipRedirect) {
    await clearSessionWithoutRedirect();
    if (!skipRedirect) {
      window.location.href = '/';
    }
  }

  function normalizeRole(role) {
    return String(role == null ? '' : role).trim().toLowerCase();
  }

  function normalizeStatus(status) {
    return String(status == null ? '' : status).trim().toLowerCase();
  }

  function roleHome(role) {
    return ROLE_HOME[normalizeRole(role)] || '/';
  }

  // Guard dashboard (async). role = role yang dibutuhkan halaman.
  // Mengembalikan user jika lolos; melempar/redirect bila tidak.
  async function requireRole(role) {
    var user = null;
    try {
      user = await resolveSessionUser();
    } catch (e) {
      console.error('[Auth] requireRole error:', e && e.message ? e.message : e);
      // Jika resolveSessionUser gagal (mis. profil tidak ditemukan, status nonaktif),
      // logout sudah dipanggil di dalam resolveSessionUser. Arahkan ke login.
      window.location.href = '/';
      return null;
    }
    if (!user) {
      window.location.href = '/';
      return null;
    }
    var requiredRole = role ? normalizeRole(role) : '';
    if (requiredRole && normalizeRole(user.role) !== requiredRole) {
      if (window.UI && typeof window.UI.toast === 'function') {
        window.UI.toast('Akses ditolak: Anda tidak memiliki hak akses ke halaman ini.', 'error');
      }
      window.location.href = roleHome(user.role);
      return null;
    }
    return user;
  }

  // Guard dashboard (async, konsisten dengan requireRole). role = role yang dibutuhkan halaman.
  // Digunakan oleh dashboard guru & siswa (Auth.requireAuthAsync).
  // Mengembalikan user jika lolos; redirect bila sesi invalid atau role tidak sesuai.
  async function requireAuthAsync(role) {
    return requireRole(role);
  }

  // Cepat (tanpa query): apakah ada session auth? untuk UX awal.
  async function hasSession() {
    var s = await window.SB.getSession();
    return !!s;
  }

  function normalizeClassName(value) {
    return String(value == null ? '' : value)
      .trim()
      .replace(/\s+/g, ' ')
      .toUpperCase();
  }

  function isLikelyKelasId(value) {
    var raw = String(value == null ? '' : value).trim();
    return /^KLS[-_]/i.test(raw);
  }

  // Resolusi kelas berbasis kelas_id (prioritas) atau nama kelas ternormalisasi (tanpa membandingkan ID ke nama).
  function resolveKelasInfo(rawKelas, rawJurusan, kelasList) {
    var raw = String(rawKelas == null ? '' : rawKelas).trim();
    var jur = String(rawJurusan == null ? '' : rawJurusan).trim();
    var list = Array.isArray(kelasList) ? kelasList : [];
    if (!raw && !jur) {
      return { kelas_id: null, kelas_nama: null };
    }

    if (raw && list.length > 0) {
      for (var i = 0; i < list.length; i++) {
        var rowById = list[i];
        if (rowById && rowById.id != null && String(rowById.id).trim() === raw) {
          return {
            kelas_id: String(rowById.id).trim(),
            kelas_nama: String(rowById.nama || raw).trim()
          };
        }
      }
    }

    var normRaw = raw && !isLikelyKelasId(raw) ? normalizeClassName(raw) : '';
    var normCombined = '';
    if (raw && jur && /^(X|XI|XII)$/i.test(raw)) {
      normCombined = normalizeClassName(raw + ' ' + jur);
    }

    if (list.length > 0 && (normRaw || normCombined)) {
      var candidates = normCombined && normRaw ? [normRaw, normCombined] : [normRaw || normCombined];
      for (var c = 0; c < candidates.length; c++) {
        var targetNorm = candidates[c];
        var matched = [];
        for (var j = 0; j < list.length; j++) {
          var row = list[j];
          if (row && row.nama && normalizeClassName(row.nama) === targetNorm) {
            matched.push(row);
          }
        }
        if (matched.length === 1) {
          return {
            kelas_id: matched[0].id != null ? String(matched[0].id).trim() : null,
            kelas_nama: String(matched[0].nama).trim()
          };
        }
      }
    }

    if (isLikelyKelasId(raw)) {
      return { kelas_id: raw, kelas_nama: null };
    }
    var fallbackNama = raw && jur && /^(X|XI|XII)$/i.test(raw)
      ? (raw + ' ' + jur).replace(/\s+/g, ' ').trim()
      : (raw || null);
    return {
      kelas_id: null,
      kelas_nama: fallbackNama
    };
  }

  window.Auth = {
    ROLE_HOME: ROLE_HOME,
    normalizeRole: normalizeRole,
    normalizeClassName: normalizeClassName,
    isLikelyKelasId: isLikelyKelasId,
    resolveKelasInfo: resolveKelasInfo,
    login: login,
    logout: logout,
    roleHome: roleHome,
    requireRole: requireRole,
    requireAuthAsync: requireAuthAsync,
    resolveSessionUser: resolveSessionUser,
    hasSession: hasSession,
    exchangeAuthBridge: exchangeAuthBridge
  };
})();
