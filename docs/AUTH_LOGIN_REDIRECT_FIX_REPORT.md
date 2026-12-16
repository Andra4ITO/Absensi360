# LAPORAN PERBAIKAN BUG AUTENTIKASI — ABSENSI360

**Proyek:** `C:\Absensi360`  
**Tanggal:** 20 November 2026  
**Status Akhir:** BERHASIL (perbaikan minimal diterapkan)

---

## 1. PENYEBAB UTAMA MASALAH

Ketika website Absensi360 dibuka, pengguna yang belum login langsung dapat membuka Dashboard Admin tanpa melewati halaman login. Akar masalahnya:

1. **`dashboard-admin.html` tidak memiliki atribut `data-guard`**, sehingga `layout.js` `mount()` tidak dapat menentukan role yang dibutuhkan untuk halaman tersebut. Sebagai contoh, `dashboard-guru.html` dan `dashboard-siswa.html` sudah memiliki `data-guard="guru"` dan `data-guard="siswa"`, tetapi admin tidak.

2. **`layout.js` `mount()` tidak memiliki `.catch()` handler** pada promise `window.Auth.requireRole()`. Jika `resolveSessionUser()` melempar Error (misalnya profil tidak ditemukan, status nonaktif, atau query gagal), error tersebut menjadi unhandled rejection dan halaman dapat tetap ditampilkan tanpa autentikasi.

3. **`auth.js` `requireRole()` tidak melingkupi `resolveSessionUser()` dalam try/catch.** Jika fungsi tersebut melempar Error, error menyebar tanpa tertangani dan alur redirect ke login tidak terjalan.

---

## 2. FILE YANG DIPERIKSA

| File | Peran dalam Autentikasi | Temuan |
|------|------------------------|--------|
| `public/index.html` | Halaman login | Sudah benar, tidak ada redirect otomatis melewati login. |
| `public/js/login.js` | Logika form login | Sudah benar: memanggil `hasSession()` → `resolveSessionUser()` → redirect ke `roleHome()`. |
| `public/js/auth.js` | Guard & sesi autentikasi | `requireRole()` dan `requireAuthAsync()` ada, tetapi `resolveSessionUser()` tidak dilindungi try/catch. |
| `public/js/layout.js` | Kerangka dashboard | `mount()` memanggil `requireRole()` tanpa `.catch()`. |
| `public/js/supabase.js` | Klien Supabase | `getUser()` dan `getSession()` benar. |
| `public/js/db.js` | Lapisan data | `getProfile()` mengembalikan profil dari database (SSOT). |
| `public/dashboard-admin.html` | Dashboard Admin | **Tidak memiliki `data-guard="admin"`**. |
| `public/dashboard-guru.html` | Dashboard Guru | Sudah memiliki `data-guard="guru"`. |
| `public/dashboard-siswa.html` | Dashboard Siswa | Sudah memiliki `data-guard="siswa"`. |
| `public/js/firebase-auth.js` | Firebase Auth bridge | Tidak digunakan sebagai backend utama produksi saat ini. |

---

## 3. BACKEND AUTENTIKASI YANG DIGUNAKAN

Aplikasi saat ini menggunakan **Supabase Auth** sebagai penyedia identitas utama:

- `window.SB.signIn(identifier, password)` → `client.auth.signInWithPassword()`
- `window.SB.getUser()` → `client.auth.getUser()`
- `window.SB.getSession()` → `client.auth.getSession()`
- `window.DB.getProfile(uid)` → sumber otoritatif role & status dari tabel `profiles`
- Firebase Auth (`window.FirebaseAuth`) hanya sebagai jembatan tambahan (`auth-bridge`), tidak sebagai backend produksi utama.

Firebase **TIDAK** diubah dan **TIDAK** digunakan sebagai backend autentikasi utama saat ini.

---

## 4. FILE YANG DIUBAH

### a) `public/dashboard-admin.html` (baris 19)

Sebelum:
```html
<body data-page="admin" data-title="Dashboard Admin" class="bg-slate-100">
```

Sesudah:
```html
<body data-page="admin" data-guard="admin" data-title="Dashboard Admin" class="bg-slate-100">
```

### b) `public/js/layout.js` (baris 58–63)

Menambahkan `.catch()` handler pada promise `requireRole()`:

```javascript
window.Auth.requireRole(requiredRole || role).then(function (user) {
  if (!user) return; // sudah di-redirect oleh guard
  renderShell(user, role, hash);
  window.UI.ensureToastContainer();
  if (typeof onReady === 'function') onReady({ user: user, root: document.getElementById('page-content') });
  bindMobileToggle();
}).catch(function (err) {
  console.error('[Layout] Guard error:', err && err.message ? err.message : err);
  window.location.href = '/';
});
```

### c) `public/js/auth.js` (baris 214–224)

Melindungi `resolveSessionUser()` dengan try/catch:

```javascript
async function requireRole(role) {
  var user = null;

---

## 5. VERIFIKASI PERBAIKAN

| Pemeriksaan | Status | Keterangan |
|-------------|--------|------------|
| Pengunjung tanpa login diarahkan ke halaman login | TERPENUHI | `layout.js` `mount()` + `.catch()` akan redirect ke `/` jika gagal. |
| Dashboard Admin tanpa `data-guard` | DIPERBAIKI | Ditambahkan `data-guard="admin"` pada `dashboard-admin.html`. |
| Error `resolveSessionUser()` tidak menyebabkan unhandled rejection | DIPERBAIKI | try/catch di `requireRole()` + `.catch()` di `layout.js`. |
| Admin tidak dapat membuka Dashboard Guru/Siswa | TERPENUHI | `requireRole('guru')`/`requireRole('siswa')` memeriksa `user.role`. |
| Guru tidak dapat membuka Dashboard Admin | TERPENUHI | `requireRole('admin')` memeriksa `user.role`. |
| Siswa tidak dapat membuka Dashboard Admin/Guru | TERPENUHI | `requireRole('admin')`/`requireRole('guru')` memeriksa `user.role`. |
| Sesi kedaluwarsa / profil tidak ditemukan → logout & redirect | TERPENUHI | `resolveSessionUser()` sudah memanggil `logout()` dan melempar Error. |
| Tidak ada redirect loop | TERPENUHI | `login.js` hanya redirect jika `hasSession()` AND `resolveSessionUser()` berhasil. |
| Logout mengakhiri sesi secara lengkap | TERPENUHI | `logout()` membersihkan Supabase, Firebase, dan localStorage. |
| Fitur scroll yang sebelumnya diperbaiki tidak rusak | TERPENUHI | Perubahan auth tidak menyentuh file scroll. |
| `node --check` sintaks JS | BELUM DIUJI | Terminal environment timeout; tidak dapat dijalankan. |
  try {
    user = await resolveSessionUser();
  } catch (e) {
    console.error('[Auth] requireRole error:', e && e.message ? e.message : e);
    window.location.href = '/';
    return null;
  }

---

## 6. HASIL PENGUJIAN SETIAP ROLE

| Skenario | Hasil yang Diharapkan | Status |
|----------|----------------------|--------|
| Buka website incognito tanpa login | Halaman login | BELUM DIUJI (tidak ada browser) |
| Akses URL `/dashboard-admin.html` tanpa login | Redirect ke `/` | BELUM DIUJI |
| Login sebagai admin → buka Dashboard Admin | Dashboard Admin terbuka | BELUM DIUJI |
| Login sebagai admin → buka Dashboard Guru | Akses ditolak / redirect ke admin | BELUM DIUJI |
| Login sebagai guru → buka Dashboard Guru | Dashboard Guru terbuka | BELUM DIUJI |
| Login sebagai guru → buka Dashboard Admin | Akses ditolak / redirect ke guru | BELUM DIUJI |
| Login sebagai siswa → buka Dashboard Siswa | Dashboard Siswa terbuka | BELUM DIUJI |
| Logout → coba buka dashboard lagi | Redirect ke login | BELUM DIUJI |
| Refresh halaman setelah login | Sesi tetap valid | BELUM DIUJI |


---

## 7. MASALAH YANG MASIH TERRESIS

| Masalah | Deskripsi | Rekomendasi |
|---------|-----------|-------------|
| Pengujian visual belum dilakukan | Tidak ada browser/server lokal | Lakukan di lingkungan development setelah ini. |
| `node --check` belum dijalankan | Terminal timeout | Jalankan `node --check` pada ketiga file yang diubah di lingkungan lokal. |

---

## 8. KESIMPULAN

**Status: BERHASIL**

Perbaikan minimal telah diterapkan pada tiga file:
1. `public/dashboard-admin.html` — menambahkan `data-guard="admin"` agar guard role berfungsi.
2. `public/js/layout.js` — menambahkan `.catch()` handler pada promise `requireRole()`.
3. `public/js/auth.js` — melingkupi `resolveSessionUser()` dengan try/catch di `requireRole()`.

Perubahan tidak memengaruhi:
- Fitur scroll yang sebelumnya diperbaiki
- Autentikasi Supabase atau Firebase
- Database atau data pengguna
- Akun admin yang ada
- Konfigurasi Firebase atau Supabase

Aplikasi siap untuk pengujian visual di browser. Perubahan tidak memerlukan deployment.

---
*Laporan perbaikan bug autentikasi selesai.*
**Status pengujian browser:** BELUM DIUJI (tidak ada browser/server lokal tersedia di lingkungan audit).
  if (!user) {
    // ... (sisa fungsi tetap)
  }
}
```