/* ============================================================
 * firebase-auth.js — Adapter Firebase Auth (Modular SDK v11.6.0)
 * ------------------------------------------------------------
 * Memuat SETELAH js/firebase-init.js.
 * Menyediakan antarmuka autentikasi berbasis Firebase Modular SDK.
 * Namespace terisolasi: window.FirebaseAuth (tidak menimpa window.Auth Supabase).
 *
 * Role yang didukung: admin, guru, siswa
 * Status yang diizinkan: aktif
 * ============================================================ */

import {
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js';
import {
  doc,
  getDoc
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';

var ROLE_HOME = {
  admin: '/dashboard-admin.html',
  guru: '/dashboard-guru.html',
  siswa: '/dashboard-siswa.html'
};

var authReadyResolve = null;
var authReadyPromise = new Promise(function (resolve) {
  authReadyResolve = resolve;
});
var unsubscribeAuthObserver = null;

// Inisialisasi observer onAuthStateChanged
function initAuthObserver() {
  if (!window.FB || !window.FB.isReady() || !window.FB.auth) {
    if (authReadyResolve) {
      authReadyResolve(null);
      authReadyResolve = null;
    }
    return;
  }

  if (unsubscribeAuthObserver) {
    unsubscribeAuthObserver();
    unsubscribeAuthObserver = null;
  }

  unsubscribeAuthObserver = onAuthStateChanged(window.FB.auth, function (user) {
    if (authReadyResolve) {
      authReadyResolve(user);
      authReadyResolve = null;
    }
  }, function (err) {
    console.error('[FirebaseAuth] Observer auth error:', err && (err.message || err));
    if (authReadyResolve) {
      authReadyResolve(null);
      authReadyResolve = null;
    }
  });
}

// Menunggu kesiapan autentikasi (pemulihan state dari IndexedDB)
async function waitForAuthReady() {
  if (!window.FB || !window.FB.isReady()) return null;
  return authReadyPromise;
}

// Ambil profil pengguna dari Firestore (profiles/{uid})
async function getProfileFromFirestore(uid) {
  if (!window.FB || !window.FB.isReady() || !window.FB.db || !uid) return null;
  try {
    var ref = doc(window.FB.db, 'profiles', uid);
    var snap = await getDoc(ref);
    if (snap && snap.exists()) {
      return snap.data();
    }
    return null;
  } catch (e) {
    console.warn('[FirebaseAuth] Gagal ambil profil Firestore:', e && (e.message || e));
    return null;
  }
}

// Resolve user session (Firebase Auth + Profil Firestore terverifikasi)
async function resolveSessionUser() {
  if (!window.FB || !window.FB.isReady() || !window.FB.auth) return null;

  // Tunggu hingga observer auth menyelesaikan pengecekan sesi tersimpan
  await waitForAuthReady();

  var authUser = window.FB.auth.currentUser;
  if (!authUser) return null;

  var profile = await getProfileFromFirestore(authUser.uid);
  if (!profile) {
    await logout();
    throw new Error('Profil pengguna tidak ditemukan. Hubungi Admin/Kesiswaan.');
  }

  // Validasi status akun (wajib 'aktif')
  if (profile.status !== 'aktif') {
    await logout();
    throw new Error('Akun Anda tidak aktif. Hubungi Admin/Kesiswaan.');
  }

  // Validasi whitelist role (hanya admin, guru, siswa)
  var validRoles = ['admin', 'guru', 'siswa'];
  if (!profile.role || validRoles.indexOf(profile.role) === -1) {
    await logout();
    throw new Error('Role pengguna tidak valid.');
  }

  return {
    id: profile.id || authUser.uid,
    uid: authUser.uid,
    email: authUser.email,
    nama: profile.nama || authUser.displayName || '',
    role: profile.role,
    status: profile.status,
    nis: profile.nis || null,
    kelas: profile.kelas || null,
    jurusan: profile.jurusan || null,
    subject_ids: profile.subject_ids || [],
    photo_url: profile.photo_url || null
  };
}

// Login dengan identifier (email atau username/NIS virtual) & password
async function login(identifier, password) {
  if (!window.FB || !window.FB.isReady() || !window.FB.auth) {
    throw new Error('Firebase Auth tidak tersedia.');
  }

  if (!identifier) throw new Error('Username/NIS wajib diisi.');
  if (!password) throw new Error('Password wajib diisi.');

  var email = String(identifier).trim();
  if (email.indexOf('@') === -1) {
    email = email.toLowerCase() + '@mupa.local';
  }

  try {
    var cred = await signInWithEmailAndPassword(window.FB.auth, email, String(password));
    var user = await resolveSessionUser();
    return { user: user, credential: cred };
  } catch (err) {
    if (window.FirebaseError && typeof window.FirebaseError.mapError === 'function') {
      throw new Error(window.FirebaseError.mapError(err, 'Gagal login.'));
    }
    var code = (err && err.code) || '';
    var msg = (err && err.message) || 'Gagal login.';
    if (/auth\/invalid-credential|auth\/user-not-found|auth\/wrong-password/i.test(code)) {
      throw new Error('Username/NIS atau password salah.');
    }
    if (/auth\/user-disabled/i.test(code)) {
      throw new Error('Akun Anda tidak aktif. Hubungi Admin/Kesiswaan.');
    }
    if (/auth\/invalid-email/i.test(code)) {
      throw new Error('Format email tidak valid.');
    }
    throw new Error(msg);
  }
}

// Login menggunakan Firebase Custom Token (hasil terbitan Edge Function auth-bridge)
async function signInWithCustom(customToken) {
  if (!window.FB || !window.FB.isReady() || !window.FB.auth) {
    throw new Error('Firebase Auth tidak tersedia atau belum diinisialisasi.');
  }
  if (!customToken) {
    throw new Error('Firebase Custom Token wajib disertakan.');
  }
  try {
    var cred = await signInWithCustomToken(window.FB.auth, customToken);
    return cred;
  } catch (err) {
    if (window.FirebaseError && typeof window.FirebaseError.mapError === 'function') {
      throw new Error(window.FirebaseError.mapError(err, 'Gagal mengotentikasi Firebase dengan Custom Token.'));
    }
    var msg = (err && err.message) || 'Gagal mengotentikasi Firebase dengan Custom Token.';
    throw new Error(msg);
  }
}

// Logout dari Firebase Auth (opsi skipRedirect agar bisa dikoordinasikan oleh window.Auth)
async function logout(skipRedirect) {
  if (window.FB && window.FB.isReady() && window.FB.auth) {
    try {
      await signOut(window.FB.auth);
    } catch (e) {
      console.warn('[FirebaseAuth] Gagal signOut:', e && (e.message || e));
    }
  }
  if (!skipRedirect) {
    window.location.href = '/';
  }
}

// Arahkan ke rute dashboard sesuai role
function roleHome(role) {
  return ROLE_HOME[role] || '/';
}

// Guard halaman berdasarkan role (asinkron)
async function requireRole(role) {
  var user = await resolveSessionUser();
  if (!user) {
    window.location.href = '/';
    return null;
  }
  if (role && user.role !== role) {
    if (window.UI && typeof window.UI.toast === 'function') {
      window.UI.toast('Akses ditolak: Anda tidak memiliki hak akses ke halaman ini.', 'error');
    }
    window.location.href = roleHome(user.role);
    return null;
  }
  return user;
}

// Alias konsistensi dengan arsitektur auth
async function requireAuthAsync(role) {
  return requireRole(role);
}

// Cek apakah ada sesi aktif yang sudah siap
async function hasSession() {
  if (!window.FB || !window.FB.isReady() || !window.FB.auth) return false;
  await waitForAuthReady();
  return !!window.FB.auth.currentUser;
}

// Dapatkan user Firebase Auth aktif secara langsung
function getCurrentUser() {
  return (window.FB && window.FB.auth) ? window.FB.auth.currentUser : null;
}

// Inisialisasi observer saat script dimuat atau saat window.FB siap
if (window.FB && window.FB.isReady()) {
  initAuthObserver();
} else {
  var pollCount = 0;
  var pollTimer = setInterval(function () {
    pollCount++;
    if (window.FB && window.FB.isReady()) {
      clearInterval(pollTimer);
      initAuthObserver();
    } else if (pollCount > 100) { // batas tunggu 5 detik (100 * 50ms)
      clearInterval(pollTimer);
      if (authReadyResolve) {
        authReadyResolve(null);
        authReadyResolve = null;
      }
    }
  }, 50);
}

// Ekspor ke namespace publik window.FirebaseAuth
window.FirebaseAuth = {
  ROLE_HOME: ROLE_HOME,
  login: login,
  signInWithCustomToken: signInWithCustom,
  signInWithCustom: signInWithCustom,
  logout: logout,
  roleHome: roleHome,
  requireRole: requireRole,
  requireAuthAsync: requireAuthAsync,
  resolveSessionUser: resolveSessionUser,
  hasSession: hasSession,
  waitForAuthReady: waitForAuthReady,
  getProfileFromFirestore: getProfileFromFirestore,
  getCurrentUser: getCurrentUser,
  unsubscribe: function () {
    if (unsubscribeAuthObserver) {
      unsubscribeAuthObserver();
      unsubscribeAuthObserver = null;
    }
  }
};

// PENTING: Jangan menimpa window.Auth Supabase.
// window.Auth tetap dipertahankan untuk sistem aktif.

console.info('[FirebaseAuth] Adapter Modular SDK berhasil dimuat.');

export {
  ROLE_HOME,
  login,
  signInWithCustom as signInWithCustomToken,
  logout,
  roleHome,
  requireRole,
  requireAuthAsync,
  resolveSessionUser,
  hasSession,
  waitForAuthReady,
  getProfileFromFirestore,
  getCurrentUser
};
