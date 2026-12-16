# RENCANA MIGRASI FIREBASE SEBAGAI BACKEND UTAMA SEMENTARA — ABSENSI360

- **Proyek:** `C:\Absensi360`
- **Target Backend Utama:** Firebase Project `ab360new` — **Firebase Spark Plan (Gratis)**
- **Backend Sebelumnya (Diarsipkan Utuh):** Supabase Project `pxgpwmseazppgrtnxxfh`
- **Status Dokumen:** Audit *Read-Only* & Rencana Implementasi (Belum ada kode aplikasi, rules, database, atau konfigurasi yang diubah)

---

## Ringkasan Eksekutif

Berdasarkan audit langsung terhadap seluruh modul Firebase, Supabase, UI dashboard, Security Rules, dan dokumentasi di repositori `C:\Absensi360`, **pondasi Firebase (`firebase-config.js`, `firebase-init.js`, `firebase-auth.js`, `firebase-firestore.js`, `firebase-error.js`) sudah tersedia secara terisolasi**, namun **100% halaman produksi aplikasi masih menggunakan Supabase** (`window.SB`, `window.DB`, `window.Auth`) dan hanya `public/test-firebase.html` yang memuat modul Firebase.

Selain itu, `firestore.rules` dan folder `functions/` yang ada saat ini **masih berorientasi Firebase Blaze (Cloud Functions v2)** sehingga tidak dapat digunakan langsung pada **Firebase Spark (Gratis)**. Ditemukan pula sejumlah ketidakcocokan kontrak fungsi dan penamaan field (*case mismatch* serta perbedaan signature parameter) antara `window.FirebaseDB` dan pemanggil aktif di `dashboard-admin.js`, `dashboard-guru.js`, serta `dashboard-siswa.js`.

Dokumen ini menyusun rancangan lengkap, aman, dan bertahap untuk memigrasikan Absensi360 ke **Firebase `ab360new` (Spark Plan)** tanpa menghapus data atau akun Supabase, tanpa mengubah akun Admin, tanpa layanan berbayar, dan tanpa merusak tampilan dashboard yang ada.

---

## 1. Kondisi Firebase & Ketergantungan Supabase Saat Ini

### 1.1. Audit Modul & Konfigurasi Firebase Lokal

| Berkas | Kondisi Saat Ini | Temuan & Catatan Teknis |
| :--- | :--- | :--- |
| `public/js/firebase-config.js` | Ada (28 baris) | Memuat konfigurasi publik Web App untuk `projectId: "ab360new"` (`authDomain`, `apiKey`, `storageBucket`, `messagingSenderId`, `appId`, `measurementId`). Belum mendukung override lokal via `window.__MUPA_ENV__` seperti `config.js`. *(Nilai kredensial publik tidak dicetak dalam laporan ini.)* |
| `public/js/firebase-init.js` | Ada (89 baris) | Menggunakan Firebase Modular SDK `v11.6.0` via CDN ESM (`gstatic.com/firebasejs/11.6.0/`). Sudah mencegah inisialisasi ganda via `getApps()`, mengekspos `window.FB = { app, auth, db, isReady }`, dan tidak mengganggu Supabase. |
| `public/js/firebase-auth.js` | Ada (301 baris) | Mengekspos `window.FirebaseAuth` (`login`, `signInWithCustomToken`, `logout`, `roleHome`, `requireRole`, `requireAuthAsync`, `resolveSessionUser`, `hasSession`, `waitForAuthReady`, `getProfileFromFirestore`, `getCurrentUser`). Menggunakan `onAuthStateChanged` (IndexedDB persistence) dan mengecek `profiles/{uid}` (`status === 'aktif'` + whitelist `['admin','guru','siswa']`). **Kekurangan:** `login()` memetakan identifier tanpa memanggil `sanitizeId()` (berbeda dengan `supabase.js`), dan `requireRole()` belum membungkus `resolveSessionUser()` dalam `try/catch` + redirect seperti `auth.js`. |
| `public/js/firebase-firestore.js` | Ada (775 baris) | Mengekspos `window.FirebaseDB` yang terisolasi dari `window.DB`. **Banyak kesenjangan kontrak** terhadap UI aktif (dirinci pada Bagian 2). |
| `public/js/firebase-error.js` | Ada (65 baris) | Mengekspos `window.FirebaseError.mapError(err, fallback)` untuk memetakan kode error Firebase Auth & Firestore ke pesan Bahasa Indonesia. Sudah siap dipakai UI. |
| `.firebaserc` | Ada (8 baris) | Mengarahkan `projects.default` ke `"ab360new"` dan menyimpan alias `"legacy": "dataabsen-aa6db"`. |
| `firebase.json` | Ada | Mengonfigurasi `firestore.rules`, `functions` (`source: "functions"`), `hosting` (`public`, `cleanUrls: true`), dan `emulators` (`9099, 5001, 8080, 5000, 4000`). **Belum** mereferensikan `firestore.indexes.json` dan masih menyertakan konfigurasi `functions`. |
| `firestore.rules` | Ada (144 baris) | **Tidak kompatibel dengan Spark Plan.** Masih mengasumsikan Blaze/Cloud Functions: `profiles` (`allow create: if false; allow delete: if false;`), `attendance_sessions` (`get, list` hanya Guru/Admin), `attendance_records` (`allow write: if false;`), `parking_tickets` (`affectedKeys().hasOnly(['status', 'waktu_keluar', 'updatedAt'])` — campuran `camelCase`), dan `activity_logs` mengecek `actor_uid == request.auth.uid`. |
| `firestore.rules.draft` | Ada (244 baris) | Draf aturan Spark sebelumnya: sudah membuka `attendance_sessions` bacaan siswa & `jumlah_hadir`, serta menyertakan koleksi `teacher_subjects`, namun validasi `attendance_records` belum memeriksa kecocokan `token` QR maupun batas kedaluwarsa `expires_at`, dan `profiles` masih `allow create: if false;`. |
| `firestore.indexes.json` | **Tidak Ada** | Belum tersedia sama sekali di root proyek. Query komposit (`where` + `orderBy`) pada `firebase-firestore.js` akan gagal dengan error *failed-precondition (requires an index)* sebelum file ini dibuat dan di-deploy. |
| `functions/index.js` & `functions/lib/*` | Ada (`firebase-functions/v2/https`) | Berisi Cloud Functions `submitPresensi` & `adminUsers`. **Tidak dapat di-deploy di Firebase Spark Plan** (mewajibkan Blaze Billing) dan memakai skema `camelCase` berbeda dari adapter frontend. |

### 1.2. Audit Ketergantungan Supabase Aktif

Seluruh halaman dan skrip produksi berikut saat ini **masih terikat langsung ke Supabase**:
- **Halaman HTML Produksi:**
  - `public/index.html`, `public/dashboard-admin.html`, `public/dashboard-guru.html`, `public/dashboard-siswa.html` memuat `@supabase/supabase-js@2` + `/js/config.js` + `/js/supabase.js` + `/js/db.js` + `/js/auth.js`. Tidak satu pun memuat `firebase-*.js`.
  - `public/forgot-password.html` dan `public/reset-password.html` memanggil langsung `window.SB.client.auth.resetPasswordForEmail()`, `onAuthStateChange()`, dan `updateUser()`.
  - `public/test-firebase.html` satu-satunya halaman uji yang memuat Supabase dan Firebase bersama untuk pengujian auth-bridge.
- **Lapisan Konfigurasi, Auth, Data, & Service Worker:**
  - `public/js/config.js` menyimpan URL dan `anonKey` publik Supabase `pxgpwmseazppgrtnxxfh` serta `emailDomain: 'mupa.local'`, koordinat sekolah, opsi durasi QR (`[5, 10, 15, 30]`), dan `googleMapsApiKey`.
  - `public/js/supabase.js` menyediakan `window.SB` (`identifierToEmail`, `signIn`, `signOut`, `getUser`, `getSession`, `invokeFunction`).
  - `public/js/auth.js` menggunakan `window.SB` dan `window.DB.getProfile` sebagai SSOT, serta masih menyimpan logika opsional `exchangeAuthBridge(session)` (`window.SB.invokeFunction('auth-bridge')`).
  - `public/js/db.js` menyediakan `window.DB` yang memanggil REST Postgres Supabase, RPC (`submit_presensi`, `get_session_attendees`, `log_activity`), dan Edge Function `admin-users` untuk `createUser` / `deleteUser`.
  - `public/js/dashboard-admin.js`, `public/js/dashboard-guru.js`, dan `public/js/dashboard-siswa.js` memanggil `window.DB.*` secara ekstensif. Selain itu, `dashboard-guru.js` masih memiliki jejak cache `localStorage` (`mupa_attendance_sessions`) sebagai fallback lokal, dan `dashboard-admin.js` / `db.js` memakai metadata `localStorage` (`mupa_jurusan_meta`, `mupa_mapel_meta`) jika kolom `status`/`kategori` belum ada di tabel Postgres.
  - `public/sw.js` memiliki `CACHE = 'mupa-v1'` dengan daftar `NO_CACHE` yang mem-bypass `supabase.co`, `googleapis.com`, `gstatic.com`, `jsdelivr.net`, `cdn.tailwindcss.com`. Untuk Firebase nanti perlu ditambahkan host Firebase (`firebaseapp.com`, `firebaseio.com`, `firebasestorage.app`, `identitytoolkit.googleapis.com`, `securetoken.googleapis.com`, `firestore.googleapis.com`) dan pembaruan versi cache (`mupa-v2`).

### 1.3. Audit Dokumentasi `docs/FIREBASE*.md`

Repositori telah memiliki 20 dokumen audit dan rencana Firebase sebelumnya (termasuk `FIREBASE_PRE_IMPLEMENTATION_AUDIT.md`, `FIREBASE_SPARK_VS_BLAZE_ANALYSIS.md`, dan `FIREBASE_FULL_MIGRATION_PLAN.md`). Inti kesesuaian dari audit terdahulu yang perlu dipertahankan dalam rencana backend utama ini:
1. Keputusan **Spark Plan (Gratis)** meniadakan Cloud Functions (`functions/`) dan memindahkan validasi otorisasi data ke **Firestore Security Rules** + transaksi/operasi Client SDK terstruktur.
2. Pembakuan skema ke **satu standar tunggal `snake_case`** di seluruh koleksi Firestore, `firestore.rules`, `firestore.indexes.json`, dan adapter frontend.
3. Perlindungan mutlak terhadap seluruh akun Admin lama (termasuk dua UID pada `PROTECTED_ADMIN_IDS`) dan pelestarian `uid` akun Supabase agar relasi histori tidak putus.
4. Uji coba terisolasi di lingkungan terpisah (Firebase Staging Project Spark terpisah atau uji terkendali) sebelum memutus ketergantungan Supabase pada `ab360new`.

---

## 2. Analisis Fitur: Sudah Siap vs Belum Siap

### 2.1. Fitur & Modul yang Sudah Siap (Hanya Memerlukan Integrasi Wiring)
- **Inisialisasi Firebase Modular SDK (`firebase-init.js`):** Guard anti-duplikasi `getApps()`, ekspos `window.FB`, dan isolasi namespace sudah baik.
- **Pemetaan Error (`firebase-error.js`):** Pesan error Bahasa Indonesia untuk kode Auth & Firestore sudah lengkap.
- **Fondasi Auth Observer (`firebase-auth.js`):** `onAuthStateChanged`, pengambilan profil dari `profiles/{uid}`, validasi `status === 'aktif'`, whitelist role `['admin','guru','siswa']`, `roleHome`, dan `requireAuthAsync` sudah tersedia.
- **Kerangka UI Dashboard (`layout.js`, HTML Admin/Guru/Siswa):** Tampilan sidebar, modal, tabel, QR generator (`qrcodejs`), QR scanner (`html5-qrcode`), dan peta parkir Google Maps (`#parking-map`) sudah tidak bergantung pada Supabase di sisi tampilan; seluruhnya lewat `window.Auth` dan `window.DB`.
- **Panel Pemberitahuan Siswa (`dashboard-siswa.html` `#panel-pengumuman`):** UI panel informasi sudah ada, namun **saat ini masih berupa HTML statis** tanpa tabel/koleksi backend di Supabase maupun Firestore.

### 2.2. Kesenjangan Kritis / Fitur Belum Siap di `firebase-firestore.js` & Rules

| Area Fitur | Kondisi Saat Ini (`FirebaseDB` / Rules) | Masalah Kontrak dengan Aplikasi Aktif | Dampak Jika Langsung Dipakai |
| :--- | :--- | :--- | :--- |
| **1. `submitPresensi`** | `firebase-firestore.js:438` meminta objek `data = { sesi_id, token, ... }`; `firestore.rules:97` memblokir semua write ke `attendance_records` (`allow write: if false`). | `dashboard-siswa.js:43` memanggil `window.DB.submitPresensi(token)` (**string saja**, tanpa `sesi_id`), sedangkan `dashboard-siswa.js:9-19` sudah mem-parse JSON `{ type: 'MUPA_ATTENDANCE', sessionId, ... }`. Di Firestore, siswa tidak bisa *query* `attendance_sessions` by `token` tanpa membuka daftar sesi aktif ke semua siswa (berisiko membocorkan token QR!). | **Presensi siswa selalu gagal** (`ID sesi presensi tidak valid` dan `permission-denied`). |
| **2. `createUser` & `deleteUser`** | `firebase-firestore.js:159-166` selalu melempar Error bahwa pembuatan/hapus user hanya lewat Console/backend. | `dashboard-admin.js:552` memanggil `window.DB.createUser(payload)` (Guru & Siswa tanpa input password di modal saat ini — harus disesuaikan atau dibuatkan Secondary App + password awal). | **Admin tidak bisa menambah atau menghapus/menonaktifkan Guru & Siswa dari dashboard.** |
| **3. `updateProfile` oleh Admin** | `firebase-firestore.js:141-147` menghapus field `['role', 'status', 'uid', 'id', 'created_at']` untuk **semua** caller termasuk Admin. | Admin di `dashboard-admin.js` perlu mengubah `status` akun (`aktif`/`nonaktif`), `kelas`, `jurusan`, `subject_ids`, dan `nis`. | **Admin gagal mengaktifkan/menonaktifkan pengguna.** |
| **4. `createSession` & `closeSession`** | `createSession` (`firebase-firestore.js:335-355`) membaca `data.mapel_id`, `data.kelas_nama`, `data.durasi_menit` (`snake_case`), tidak mengisi `dibuka_pada`, dan mengembalikan `{ id, token, ok }`. `closeSession` mengembalikan `{ ok: true }`. | `dashboard-guru.js` / `db.js:338-360` mengirim `camelCase` (`guruId`, `guruNama`, `mapelId`, `mapelNama`, `kelasId`, `kelasNama`, `durasiMenit`) dan membaca `expires_at` / objek sesi penuh dari `createSession` serta status `'ditutup'` dari `closeSession`. | Sesi guru tersimpan dengan `mapel_nama` dan `kelas_nama` kosong (`""`), durasi salah, dan UI tutup sesi gagal membaca status terbaru. |
| **5. `listSessionsByGuru` & `listSessionsForKelas`** | `listSessionsByGuru` mengurutkan by `tanggal` (`firebase-firestore.js:370`), sedangkan `db.js` mengurutkan `dibuka_pada`. `firestore.rules:90` memblokir `siswa` membaca `attendance_sessions`. | `dashboard-siswa.js` / Guru membutuhkan data konsisten, serta query komposit `where + orderBy` membutuhkan `firestore.indexes.json`. | Query gagal (`missing index` / `permission-denied`). |
| **6. Master Data `jurusan` & `mapel`** | `upsertJurusan` (`L223`) tidak menyimpan `status`; `listJurusan` mengurutkan by `nama` bukan `kode`; `upsertMapel` (`L264`) tidak menyimpan `kategori` maupun `status`; belum ada auto-seed default bila kosong. | `dashboard-admin.js` menyaring `jurusan.status === 'aktif'` serta memisahkan `mapel.kategori` (`umum` / `kejuruan`). | Dropdown jurusan & mapel kehilangan status nonaktif serta kategori umum/kejuruan. |
| **7. `dashboardStats`** | `firebase-firestore.js:692-712` hanya menghitung `totalSiswa`, `totalGuru`, `totalKelas`, `presensiHariIni`, `hadir/izin/sakit/alpa`. | `dashboard-admin.js` juga menampilkan `totalJurusan` dan `totalMapel`. | Kartu statistik Jurusan & Mapel di Admin selalu tampil `0` / `undefined`. |
| **8. `parking_tickets` & Rules** | `firestore.rules:114` memeriksa `affectedKeys().hasOnly(['status', 'waktu_keluar', 'updatedAt'])` (`camelCase`!). | `firebase-firestore.js:680` mengirim `{ status: 'SUDAH KELUAR', waktu_keluar: serverTimestamp() }` (`snake_case`, tanpa `updatedAt`). | **Checkout parkir siswa/admin ditolak `permission-denied` oleh Firestore Rules.** |
| **9. `activity_logs`** | `firebase-firestore.js:721-728` menulis `actor_uid` & `actor_email`. `firestore.rules:128` memvalidasi `actor_uid == request.auth.uid`. | Di beberapa dokumentasi/rancangan lain tertulis `actor_id`/`actor_nama`. Harus dibakukan satu nama field (`actor_uid`, `actor_nama`, `actor_email`) agar konsisten antara Rules dan adapter. | Risiko inkonsistensi log aktivitas saat audit. |
| **10. Reset Password Web (`forgot/reset-password.html`)** | Masih memanggil `window.SB.client.auth.*`. | Akun `@mupa.local` tidak punya kotak masuk email, sementara akun email asli tetap butuh `sendPasswordResetEmail`. | Halaman Lupa Password tetap menyentuh Supabase jika tidak dimigrasikan ke mekanisme hybrid Firebase. |
| **11. `pengumuman` (Pemberitahuan Siswa)** | HTML statis di `dashboard-siswa.html:445-465`. | Jika ingin dikelola dinamis di Firebase (opsional/disarankan), belum ada koleksi & fungsi `listPengumuman` / `upsertPengumuman`. | Pengumuman tidak bisa diubah tanpa edit HTML manual. |

---

## 3. Struktur Lengkap Koleksi Firestore (`snake_case` Tunggal)

Seluruh koleksi pada `ab360new` dibakukan menggunakan konvensi **`snake_case`** yang selaras dengan kolom Supabase agar proses migrasi, adapter UI, `firestore.rules`, dan `firestore.indexes.json` identik.

### 3.1. Daftar Koleksi & Skema Dokumen

1. **`profiles/{uid}`** (Document ID = **UUID Auth identik dengan `auth.users.id` Supabase**)
   - Field: `id` (string = `{uid}`), `uid` (string = `{uid}`), `email` (string), `username` (string), `nama` (string), `role` (`'admin' | 'guru' | 'siswa'`), `status` (`'aktif' | 'nonaktif'`), `nis` (string, dipakai juga menyimpan NIP untuk Guru), `nip` (string|null), `kelas` (string|null — **nama kelas**, mis. `'X RPL 1'`), `jurusan` (string|null — kode jurusan), `subject_ids` (array of string), `photo_url` (string|null — base64/URL), `must_change_password` (boolean, opsional), `created_at` (Timestamp), `updated_at` (Timestamp).
2. **`kelas/{id}`** (Document ID = `id` kelas, mis. `'KLS-...'`)
   - Field: `id` (string), `nama` (string), `tingkat` (`'X' | 'XI' | 'XII'`), `jurusan` (string|null), `rombel` (number|null), `created_at` (Timestamp), `updated_at` (Timestamp).
3. **`jurusan/{kode}`** (Document ID = `kode` huruf besar, mis. `'RPL'`, `'TKRO'`)
   - Field: `kode` (string), `nama` (string), `status` (`'aktif' | 'nonaktif'`), `created_at` (Timestamp), `updated_at` (Timestamp).
4. **`mapel/{id}`** (Document ID = `id` mapel, mis. `'MPL-BIN'`)
   - Field: `id` (string), `kode` (string|null), `nama` (string), `jurusan` (string|null), `kategori` (`'umum' | 'kejuruan'`), `status` (`'aktif' | 'nonaktif'`), `created_at` (Timestamp), `updated_at` (Timestamp).
5. **`settings/school`** (Single Document ID = `'school'`)
   - Field: `id` (`'school'`), `nama_sekolah` (string), `lat` (number), `lng` (number), `radius_m` (number), `jam_masuk` (string `'HH:MM'`), `updated_at` (Timestamp).
6. **`attendance_sessions/{id}`** (Document ID = `id` sesi, mis. `'SES-...'`)
   - Field: `id` (string), `token` (string rahasia QR `'QR-...'`), `guru_id` (string UID), `guru_nama` (string), `mapel_id` (string), `mapel_nama` (string), `kelas_id` (string|null), `kelas_nama` (string), `jurusan` (string|null), `tanggal` (string `'YYYY-MM-DD'` WIB), `durasi_menit` (number), `status` (`'aktif' | 'ditutup' | 'expired'`), `dibuka_pada` (Timestamp), `ditutup_pada` (Timestamp|null), `expires_at` (Timestamp), `jumlah_hadir` (number).
7. **`attendance_records/{record_id}`** (Document ID deterministik = **`ATT_{sesi_id}_{siswa_id}`**)
   - Mengunci anti-presensi ganda 1 siswa per sesi secara atomik di level database & Rules (`!exists(...)`).
   - Field: `id` (string = `ATT_{sesi_id}_{siswa_id}`), `legacy_id` (string|null — ID lama Supabase jika berasal dari migrasi), `sesi_id` (string), `token` (string — dicocokkan oleh Rules terhadap `attendance_sessions/{sesi_id}.token`), `siswa_id` (string UID), `siswa_nama` (string), `siswa_nis` (string), `kelas_nama` (string), `jurusan` (string|null), `mapel_id` (string|null), `mapel_nama` (string), `guru_id` (string|null), `guru_nama` (string|null), `tanggal` (string `'YYYY-MM-DD'`), `waktu_scan` (Timestamp), `status` (`'hadir' | 'izin' | 'sakit' | 'alpa'`), `metode` (`'qr' | 'manual'`).
8. **`parking_tickets/{id}`** (Document ID = `id` tiket, mis. `'PK-...'`)
   - Field: `id` (string), `nomor_tiket` (string), `siswa_id` (string UID), `siswa_nama` (string), `nis` (string), `plat_nomor` (string), `waktu_masuk` (Timestamp), `waktu_keluar` (Timestamp|null), `status` (`'PARKIR' | 'SUDAH KELUAR'`), `catatan` (string|null), `lat` (number|null), `lng` (number|null), `created_at` (Timestamp), `updated_at` (Timestamp).
9. **`activity_logs/{id}`** (Document ID = `'LOG-...'`)
   - Append-only (`update` & `delete` = `false`).
   - Field: `id` (string), `actor_uid` (string UID), `actor_email` (string), `actor_nama` (string), `aksi` (string), `detail` (string), `created_at` (Timestamp).
10. **`pengumuman/{id}`** *(Koleksi Tambahan Opsional untuk Panel `#panel-pengumuman`)*
    - Field: `id` (string), `judul` (string), `isi` (string), `target_role` (`'semua' | 'siswa' | 'guru'`), `status` (`'aktif' | 'arsip'`), `prioritas` (`'normal' | 'penting'`), `dibuat_oleh` (string UID), `created_at` (Timestamp), `updated_at` (Timestamp).

### 3.2. Rancangan `firestore.rules` (Kompatibel 100% Spark Plan)

Prinsip utama Security Rules pada paket Spark (tanpa Cloud Functions):
- **Fungsi Helper Inti:**
  - `isSignedIn()`: `request.auth != null`
  - `userProfile()`: `get(/databases/$(database)/documents/profiles/$(request.auth.uid)).data`
  - `hasActiveProfile()`: `isSignedIn() && exists(/databases/$(database)/documents/profiles/$(request.auth.uid)) && userProfile().status == 'aktif'`
  - `isAdmin()`: `hasActiveProfile() && userProfile().role == 'admin'`
  - `isGuru()`: `hasActiveProfile() && (userProfile().role == 'guru' || userProfile().role == 'admin')`
  - `isSiswa()`: `hasActiveProfile() && userProfile().role == 'siswa'`
- **Aturan Tiap Koleksi:**
  - `profiles/{uid}`:
    - `get`: diri sendiri (`uid == request.auth.uid`) atau `isGuru()` / `isAdmin()`.
    - `list`: `isAdmin()` atau `isGuru()` (untuk filter profil/daftar kelas). **Siswa dilarang `list` profil pengguna lain.**
    - `create`: `isAdmin() && request.resource.data.role in ['guru', 'siswa'] && request.resource.data.id == uid && request.resource.data.uid == uid` (**Admin creation via Client SDK tetap diblokir mutlak!** Digunakan oleh Secondary App saat Admin menambah Guru/Siswa di browser).
    - `update`: `isAdmin()` (dengan proteksi tambahan agar akun Admin yang ada tidak bisa diturunkan/diubah secara sembarangan melalui whitelist field atau proteksi ID) ATAU pemilik akun (`isSignedIn() && uid == request.auth.uid && !request.resource.data.diff(resource.data).affectedKeys().hasAny(['role', 'status', 'uid', 'id', 'created_at', 'nis', 'nip'])`).
    - `delete`: `isAdmin() && resource.data.role != 'admin'` (**akun Admin tidak pernah boleh dihapus dari client**).
  - `kelas`, `jurusan`, `mapel`, `settings`:
    - `read`: `hasActiveProfile()` (mengganti rule lama agar akun nonaktif tidak bisa membaca master data).
    - `write`: `isAdmin()`.
  - `attendance_sessions/{sesiId}`:
    - `get, list`: `isAdmin() || (isGuru() && (resource.data.guru_id == request.auth.uid || isAdmin()))` — **Siswa DILARANG `list` atau `get` langsung `attendance_sessions`** agar daftar `token` QR seluruh kelas tidak dapat diambil dari DevTools! *(Catatan: validasi saat scan oleh Siswa dilakukan di server Firestore melalui `get()` internal di dalam rule `attendance_records` — hal ini legal di Rules tanpa membuka akses baca langsung ke dokumen sesi! Dashboard Guru menghitung jumlah hadir langsung dari query `attendance_records`, sehingga Siswa juga tidak memerlukan izin `update` ke `attendance_sessions`.)*
    - `create`: `isGuru() && request.resource.data.guru_id == request.auth.uid && request.resource.data.status == 'aktif'`.
    - `update`: `isAdmin() || (isGuru() && resource.data.guru_id == request.auth.uid)`.
    - `delete`: `isAdmin()`.
  - `attendance_records/{recordId}`:
    - `get, list`: `isAdmin() || isGuru() || (isSiswa() && resource.data.siswa_id == request.auth.uid)`.
    - `create`: `isAdmin()` ATAU (`isSiswa()` dengan syarat lengkap):
      1. `recordId == 'ATT_' + request.resource.data.sesi_id + '_' + request.auth.uid`
      2. `request.resource.data.siswa_id == request.auth.uid`
      3. `request.resource.data.status == 'hadir'`
      4. `!exists(/databases/$(database)/documents/attendance_records/$(recordId))` (anti-duplikat atomik)
      5. `let sesi = get(/databases/$(database)/documents/attendance_sessions/$(request.resource.data.sesi_id)).data;`
      6. `sesi.status == 'aktif' && request.resource.data.token == sesi.token` (token QR cocok)
      7. `sesi.expires_at == null || request.time <= sesi.expires_at` (menggunakan `request.time` server Google)
      8. `sesi.kelas_nama == '' || userProfile().kelas == sesi.kelas_nama` (kesesuaian kelas siswa)
    - `update`: `isAdmin() || isGuru()`.
    - `delete`: `isAdmin()`.
  - `parking_tickets/{id}`:
    - `get, list`: `isAdmin() || isGuru() || (isSiswa() && resource.data.siswa_id == request.auth.uid)`.
    - `create`: `isSiswa() && request.resource.data.siswa_id == request.auth.uid && request.resource.data.status == 'PARKIR'`.
    - `update`: `isAdmin() || (isSiswa() && resource.data.siswa_id == request.auth.uid && resource.data.status == 'PARKIR' && request.resource.data.status == 'SUDAH KELUAR' && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'waktu_keluar', 'updated_at']))`.
    - `delete`: `isAdmin()`.
  - `activity_logs/{id}`:
    - `get, list`: `isAdmin()`.
    - `create`: `hasActiveProfile() && request.resource.data.actor_uid == request.auth.uid`.
    - `update, delete`: `false`.
  - `pengumuman/{id}` *(jika diaktifkan)*:
    - `get, list`: `hasActiveProfile()`.
    - `write`: `isAdmin()`.

### 3.3. Kebutuhan `firestore.indexes.json` (Baru — Wajib Dibuat)

Agar seluruh query dengan `where` + `orderBy` di `firebase-firestore.js` berjalan tanpa error index:

| Koleksi | Fields Terindeks | Dipakai Oleh Query |
| :--- | :--- | :--- |
| `profiles` | `(role ASC, nama ASC)` | `listProfiles({ role })` |
| `profiles` | `(role ASC, status ASC, nama ASC)` | Filter daftar user aktif per role |
| `profiles` | `(role ASC, kelas ASC, nama ASC)` | Daftar siswa per kelas |
| `kelas` | `(jurusan ASC, nama ASC)` | `listKelas({ jurusan })` |
| `mapel` | `(jurusan ASC, nama ASC)` | `listMapel({ jurusan })` |
| `attendance_sessions` | `(guru_id ASC, dibuka_pada DESC)` | `listSessionsByGuru(guruId)` |
| `attendance_sessions` | `(status ASC, dibuka_pada DESC)` | `listActiveSessions()` |
| `attendance_records` | `(sesi_id ASC, waktu_scan ASC)` | `getSessionAttendees(sesiId)` |
| `attendance_records` | `(siswa_id ASC, waktu_scan DESC)` | `listRecordsBySiswa(siswaId)` |
| `attendance_records` | `(tanggal ASC, waktu_scan DESC)` | `listRecordsByTanggal(tanggal)` |
| `attendance_records` | `(tanggal ASC, kelas_nama ASC, waktu_scan DESC)` | `listRecordsByTanggal(tanggal, kelas)` & `listRecordsByRange` |
| `parking_tickets` | `(siswa_id ASC, waktu_masuk DESC)` | `listParkingTickets({ siswaId })` |
| `parking_tickets` | `(status ASC, waktu_masuk DESC)` | `listParkingTickets({ status: 'PARKIR' })` |
| `parking_tickets` | `(status ASC, siswa_id ASC, waktu_masuk DESC)` | `listParkingTickets({ status, siswaId })` |
| `activity_logs` | `(created_at DESC)` | Audit log Admin (single-field default, atau komposit bila difilter `actor_uid`) |

---

## 4. Rencana Autentikasi, Perlindungan Admin & Pemulihan Password

### 4.1. Alur Login per Role & Pemetaan Identifier
1. **Admin:** Login menggunakan mekanisme saat ini (`admin` -> `admin@mupa.local` atau email admin asli + password). **Seluruh akun Admin lama (UID, email, password, role, status, termasuk yang masuk dalam perlindungan Admin) wajib dipertahankan 100% utuh.**
2. **Guru (`NIP + Password`) & Siswa (`NIS + Password`):**
   - Form login (`public/index.html` + `public/js/login.js`) tetap menggunakan satu form identik (`#username`, `#password`).
   - Fungsi `identifierToEmail(identifier)` di `firebase-auth.js` disamakan persis dengan `supabase.js`:
     - Jika mengandung `@`: pakai huruf kecil langsung (mendukung email asli).
     - Jika tanpa `@`: sanitasi dengan `sanitizeId(v)` (`trim().toLowerCase().replace(/[^a-z0-9._-]/g, '')`), lalu gabungkan dengan `window.MUPA.emailDomain` (`'mupa.local'`).
   - Login memanggil `signInWithEmailAndPassword(auth, email, password)` dari Firebase Client SDK.
   - **DILARANG mengasumsikan NIS atau NIP adalah password.** Password tidak boleh di-hardcode atau ditebak.
3. **Verifikasi Role, Status & Session Persistence:**
   - Persistence tetap menggunakan default Firebase Web SDK (`browserLocalPersistence` via IndexedDB), sehingga refresh halaman mempertahankan sesi tanpa menyimpan password atau token manual di `localStorage`.
   - Setelah `signInWithEmailAndPassword` atau saat `resolveSessionUser()` di dashboard, `firebase-auth.js` membaca `profiles/{uid}` dari Firestore:
     - Jika dokumen tidak ada → `logout()` otomatis + tolak akses.
     - Jika `status !== 'aktif'` → `logout()` otomatis + pesan akun tidak aktif.
     - Jika `role` bukan `admin | guru | siswa` atau tidak cocok dengan `data-guard` halaman → arahkan ke `roleHome(user.role)`.
4. **Logout:**
   - Membersihkan sisa key kompatibilitas `localStorage` (`mupa_current_user`, `mupa_session_active`, `token`, `user`), memanggil `signOut(window.FB.auth)`, dan mengarahkan ke `/`.
5. **Keamanan Kredensial (Aturan Mutlak):**
   - **Firebase Admin SDK JSON / private key DILARANG KERAS ada di folder `public/`, Git, atau kode frontend.**

### 4.2. Strategi Pemindahan Akun & Password dari Supabase ke Firebase (`importUsers`)
Untuk memigrasikan Guru dan Siswa lama tanpa mengganggu akun Admin dan tanpa memutus relasi `uid`:
1. **Preservasi UID:** UUID Supabase (`auth.users.id` dan `profiles.id`) digunakan langsung sebagai `uid` Firebase Auth (valid karena maksimal 128 karakter; UUID v4 adalah 36 karakter).
2. **Pemeriksaan Prasyarat Read-Only (`REQUIRES VERIFICATION`):** Sebelum fase migrasi auth dimulai, administrator perlu memverifikasi format `auth.users.encrypted_password` di Supabase (apakah memakai BCrypt `$2a$`/`$2b$`/`$2y$` standar yang didukung penuh oleh Firebase `auth.importUsers(..., { hash: { algorithm: 'BCRYPT' } })`).
3. **Tiga Pengaman Wajib Sebelum Menjalankan `importUsers()` (Hard Guards):**
   Karena `importUsers()` Firebase Admin SDK tidak otomatis menolak duplikasi dan dapat menimpa akun ber-`uid` sama:
     1. **Preflight Collision Check (Hard Abort):** Skrip wajib membaca seluruh user di Firebase Auth target (`auth.listUsers()`) terlebih dahulu. Jika ada **satu saja** `uid` atau `email` kandidat yang sudah ada, proses wajib dibatalkan otomatis (*hard abort*).
     2. **Allowlist Akun Non-Admin Ketat:** Skrip hanya menerima daftar akun ber-`role` `guru` atau `siswa` yang lolos verifikasi.
     3. **Pengecualian Mutlak Akun Admin:** Seluruh akun dengan `role === 'admin'`, seluruh UUID Admin terlindungi, dan `admin@mupa.local` wajib disaring keluar (*hard-coded guard*) dan **tidak pernah disentuh oleh batch import maupun reset**.
4. **Uji Terisolasi Sebelum Produksi:** Jika jalur impor BCrypt dipakai, uji coba awal **wajib dilakukan hanya di project Staging terpisah (Spark Plan) dengan tepat 1 akun non-Admin yang disetujui**, memverifikasi `uid` identik dan login password lama berhasil.
5. **Fallback Jika Hash Tidak Dapat Diekspor:** Gunakan `auth.createUser({ uid, email, password })` satu per satu untuk non-Admin dengan **password acak unik per pengguna** (`crypto.randomBytes`, **dilarang** memakai satu password default yang sama untuk semua akun) dan tandai `must_change_password: true`.

### 4.3. Pembuatan & Pengelolaan Akun Baru di Spark Plan
- **Tambah 1 Guru / Siswa oleh Admin di Dashboard (`dashboard-admin.js`):**
  - Tambahkan input opsional/wajib **Password Awal** (atau generator acak aman yang ditampilkan sekali kepada Admin saat pembuatan, minimal 6 karakter sesuai batas minimum Firebase Auth) pada modal `openUserModal()` saat mode Tambah (*create*), karena di Spark Plan tidak ada Cloud Function pembuat password server-side.
  - Gunakan **Secondary Firebase App Instance** (`initializeApp(firebaseConfig, 'SecondaryAdminCreator')`) + `createUserWithEmailAndPassword` pada instance sekunder agar sesi login Admin utama tidak tertimpa, lalu tulis `profiles/{newUser.uid}` menggunakan instance Firestore utama (divalidasi `isAdmin()` di Rules), lalu `signOut()` + `deleteApp()` pada instance sekunder.
  - **Kompromi jujur Secondary App:** Operasi Create Auth + Set Firestore tidak atomik. Jika penulisan `profiles/{uid}` gagal, UI harus memberi pesan jelas agar Admin mengulangi/membersihkan user yatim via skrip Admin SDK lokal; selain itu pendaftaran massal (PPDB ratusan siswa) harus memakai **skrip Admin SDK lokal** (di luar repo) agar tidak terkena rate limit client `auth/too-many-requests`.
- **Hapus Pengguna oleh Admin di Dashboard (`deleteUser`):**
  - Pada mode browser Spark Plan, tombol Hapus non-Admin memutus akses instan dengan mengubah `profiles/{uid}.status = 'nonaktif'` (atau menandai dihapus + pencatatan log) karena Client SDK tidak dapat menghapus user Auth milik orang lain. Penghapusan permanen Auth UID dilakukan berkala lewat **Firebase Console** atau **skrip Admin SDK lokal**. Akun ber-`role === 'admin'` tetap diblokir dari opsi hapus/ubah status di UI dan Rules.

### 4.4. Pemulihan & Ganti Password (Hybrid)
- **Ganti Password Mandiri (Semua Role di Dashboard):** Tambah fitur ubah password memakai `EmailAuthProvider.credential` + `reauthenticateWithCredential` + `updatePassword`. Bekerja untuk akun `@mupa.local` maupun email asli tanpa server.
- **`public/forgot-password.html` (Dipertahankan untuk Email Asli):** Dimigrasikan ke `sendPasswordResetEmail(window.FB.auth, email)`:
  - Jika pengguna memasukkan NIP/NIS atau alamat `@mupa.local`, tampilkan informasi ramah untuk menghubungi Admin/TU (karena domain internal tidak menerima email).
  - Jika pengguna memasukkan alamat email asli valid, `sendPasswordResetEmail` mengirim tautan pemulihan Firebase Auth resmi (menggantikan ketergantungan ke Supabase).
- **`public/reset-password.html`:** Dimigrasikan ke handler `oobCode` Firebase Auth (`verifyPasswordResetCode` + `confirmPasswordReset`) apabila pengguna mengklik tautan dari email reset Firebase, atau dapat diarahkan ke default handler Firebase Hosting jika memakai action URL default.

---

## 5. Daftar Lengkap File Terdampak & Strategi Coexistence Tanpa Konflik

### 5.1. Aturan Isolasi Supabase vs Firebase Selama Transisi
- **Supabase (`pxgpwmseazppgrtnxxfh`) TIDAK dihapus dan tetap utuh sebagai arsip & fallback darurat.**
- Selama implementasi belum mencapai tahap cutover final, **jangan mencampur dua sumber data aktif pada halaman yang sama** (sumber kebingungan SSOT dan error token lintas backend). Sebagai gantinya, kita memakai pola **Adapter Switch Bersih**:
  - `window.DB` dan `window.Auth` tetap menjadi satu-satunya antarmuka publik yang dipanggil oleh `layout.js`, `login.js`, `dashboard-admin.js`, `dashboard-guru.js`, dan `dashboard-siswa.js`.
  - Ketika halaman HTML dialihkan ke Firebase, halaman tersebut memuat `firebase-config.js` → `firebase-init.js` → `firebase-error.js` → `firebase-auth.js` → `firebase-firestore.js` (yang mengekspor `window.FirebaseAuth` & `window.FirebaseDB` **dan** menugaskan alias ke `window.Auth` & `window.DB`), sambil melepas CDN/script `supabase.js` dan `db.js` pada halaman tersebut — dengan seluruh file lama (`supabase.js`, `db.js`, `auth.js`, dan `backup/*`) tetap tersimpan di repositori tanpa dihapus.

### 5.2. Inventaris File yang Perlu Diubah / Dibuat Nantinya (Setelah Disetujui)

| File | Jenis Perubahan | Ringkasan Perubahan |
| :--- | :--- | :--- |
| `firestore.rules` | Ubah (Revisi Spark) | Terapkan skema tunggal `snake_case`, izinkan Admin `create` profil `guru`/`siswa` via Secondary App, izinkan Siswa `create` `attendance_records` dengan validasi `get()` token + kelas + status + `request.time <= expires_at` + `!exists`, perbaiki field `parking_tickets` (`waktu_keluar`, `updated_at`), tambahkan aturan `pengumuman` jika dipakai. |
| `firestore.indexes.json` | **Baru** | Definisikan seluruh composite index (`profiles`, `kelas`, `mapel`, `attendance_sessions`, `attendance_records`, `parking_tickets`). |
| `firebase.json` | Ubah | Daftarkan `"indexes": "firestore.indexes.json"`, hapus/nonaktifkan blok `"functions"` dari target deploy Spark. |
| `public/js/config.js` | Ubah Minimal | Pertahankan `window.MUPA` (sekolah, `emailDomain`, `qrDurationOptions`, `googleMapsApiKey`, `photoMaxMB`); tambahkan penanda `backend: 'firebase'`, tanpa memutus variabel UI yang dipakai dashboard. |
| `public/js/firebase-config.js` | Ubah Minimal | Tambahkan dukungan override `window.__MUPA_ENV__.FIREBASE_CONFIG` (berguna untuk beralih antara project Staging dan produksi `ab360new` tanpa edit kode berulang). |
| `public/js/firebase-auth.js` | Ubah | Samakan `identifierToEmail` menggunakan `sanitizeId()`, tambahkan `try/catch` + redirect pada `requireRole()`, lengkapi `changePassword` (`reauthenticateWithCredential` + `updatePassword`), `sendPasswordReset` untuk email asli, `confirmPasswordReset`, serta opsi mengekspos ke `window.Auth` saat mode Firebase aktif. |
| `public/js/firebase-firestore.js` | Ubah Besar | Penyelarasan kontrak 100% dengan `window.DB`:<br>• Izinkan Admin pada `updateProfile()` mengubah `status`, `kelas`, `jurusan`, `subject_ids`, `nis`/`nip` (blokir penurunan/hapus Admin);<br>• Implementasikan `createUser()` dengan Secondary App + penulisan `profiles/{uid}`;<br>• Implementasikan `deleteUser()` dengan soft-deactivate (`status: 'nonaktif'`) + proteksi akun Admin;<br>• Dukung input `camelCase` & `snake_case` pada `createSession` (`mapelId`/`mapel_id`, `kelasNama`/`kelas_nama`, `durasiMenit`/`durasi_menit`, set `dibuka_pada` & `expires_at` Timestamp, kembalikan dokumen lengkap sesi termasuk `token`);<br>• `closeSession` mengembalikan objek sesi terbaru dengan `status: 'ditutup'`;<br>• `submitPresensi(payloadOrToken)` menerima `{ sesi_id, token }` (atau JSON payload) untuk transaksi ke `ATT_{sesi_id}_{uid}` disertai field `token`;<br>• `upsertJurusan` menyimpan `status`, `listJurusan` urut `kode` + seed 6 jurusan default jika kosong;<br>• `upsertMapel` menyimpan `kategori` & `status` + seed 11 mapel umum jika kosong;<br>• `dashboardStats` melengkapi `totalJurusan` & `totalMapel`;<br>• `logActivity` mengisi `actor_uid`, `actor_email`, `actor_nama`;<br>• Opsional `listPengumuman` / `upsertPengumuman` / `deletePengumuman`;<br>• Ekspor ke `window.FirebaseDB` (dan alias `window.DB` saat Firebase aktif). |
| `public/js/dashboard-admin.js` | Ubah Terbatas | Pastikan modal Tambah Guru/Siswa (`openUserModal` / `saveUser`) menyertakan input **Password Awal** saat membuat akun baru untuk dikirim ke `createUser()` Secondary App, serta sesuaikan notifikasi hapus/nonaktifkan akun pada mode Spark. Pertahankan seluruh tampilan tabel, filter, cetak, ekspor, dan proteksi Admin (`Dilindungi`). |
| `public/js/dashboard-guru.js` | Ubah Terbatas | Hilangkan ketergantungan utama pada fallback `localStorage` (`mupa_attendance_sessions`) ketika operasi Firestore gagal secara izin/validasi; pastikan `mapDbSessionToUi` kompatibel dengan Firestore `Timestamp` (`.toDate()` / `.seconds` maupun ISO string) untuk `dibuka_pada`, `ditutup_pada`, dan `expires_at`; hitung `jumlahHadir` dari `daftarHadir` Firestore. |
| `public/js/dashboard-siswa.js` | Ubah Kritis & Terbatas | Ubah `AttendanceStore.addRecord()` (baris 43) agar mengirim `{ sesi_id: session.sessionId || session.id, token: token }` ke `window.DB.submitPresensi()` alih-alih string token saja; pastikan parsing `Timestamp` pada riwayat scan & tiket parkir; (opsional) hubungkan `#list-pengumuman` ke `listPengumuman` dengan fallback pesan rapi jika kosong. |
| `public/index.html` & `public/dashboard-*.html` | Ubah Script Tags | Ganti tag `<script>` CDN Supabase + `supabase.js` + `db.js` + `auth.js` menjadi loader modul Firebase (`type="module"` atau init loader berurutan yang memastikan `window.Auth` dan `window.DB` siap sebelum `login.js` / `layout.js` / `dashboard-*.js` berjalan). **Perhatian:** Karena `firebase-init.js`, `firebase-auth.js`, dan `firebase-firestore.js` memakai `<script type="module">` (deferred), file non-module (`login.js`, `layout.js`, `dashboard-*.js`) harus menunggu event kesiapan / menggunakan `type="module"` atau wrapper sinkronisasi agar tidak terjadi *race condition* `window.Auth is undefined` saat `DOMContentLoaded`! |
| `public/forgot-password.html` & `public/reset-password.html` | Ubah | Ganti `window.SB.client.auth` ke `window.FirebaseAuth` (hybrid `@mupa.local` vs email asli + `oobCode` Firebase). |
| `public/sw.js` | Ubah | Naikkan `CACHE = 'mupa-v2'`, tambahkan host Google/Firebase Auth & Firestore ke `NO_CACHE`, pertahankan bypass mutlak untuk endpoint API agar tidak terjadi cache data usang. |
| Skrip Migrasi Lokal *(Di luar `public/`)* | **Baru (Sementara, Non-Git)** | Skrip Node.js Admin SDK lokal untuk migrasi satu kali data Supabase (`settings`, `jurusan`, `kelas`, `mapel`, `profiles`, `auth.users` non-Admin, `attendance_sessions`, `attendance_records`, `parking_tickets`, `activity_logs`) secara idempoten. **Tidak pernah masuk folder `public/` atau Git.** |

---

## 6. Risiko Migrasi & Batasan Firebase Spark Plan

### 6.1. Batasan Keras Firebase Spark Plan (Gratis)

| Sumber Daya Spark | Batas Gratis Harian / Aturan | Risiko & Strategi Mitigasi untuk Skala Sekolah |
| :--- | :--- | :--- |
| **Firestore Reads** | **50.000 reads / hari** | Jangan gunakan `onSnapshot` global pada seluruh koleksi siswa atau `dashboardStats` auto-polling tiap detik. Gunakan fetch manual + tombol *Refresh* dan query terfilter (`where('tanggal', '==', todayYmd)`). Estimasi pemakaian sekolah ~1.000–5.000 reads/hari (aman < 10%). |
| **Firestore Writes** | **20.000 writes / hari** | 1 siswa presensi = 1 write (`attendance_records`, tanpa update dokumen sesi). Parkir = 2 writes/hari/siswa. Estimasi aman (< 10%). |
| **Firestore Deletes** | **20.000 deletes / hari** | Hanya operasi cleanup Admin. |
| **Firestore Storage** | **1 GiB** | **Risiko Foto Profil Base64 (`photo_url`):** Karena Cloud Storage juga punya kuota terbatas (atau memerlukan penyiapan bucket rules), jika foto profil tetap disimpan sebagai Data URL terkompresi di dokumen `profiles`, batasi ketat ukuran hasil kompresi di client (mis. maks 50–100 KB, dimensi 256×256 WebP/JPEG) agar tidak membengkakkan dokumen (batas 1 MB/dokumen) dan kuota 1 GiB. |
| **Cloud Functions** | **Tidak Tersedia (0)** | Seluruh file di `functions/` tidak di-deploy. Validasi dipindahkan ke Firestore Rules + transaksi client. |
| **Geofencing GPS Parkir** | Client-side JS saja | Firestore Rules tidak memiliki fungsi trigonometri (`sin`, `cos`, `atan2`, `sqrt`) untuk Haversine server-side. Untuk presensi kelas, keamanan tetap dijamin oleh **QR Token dinamis berdurasi singkat** + validasi kelas & `request.time` di server Rules; untuk parkir, pengecekan GPS di browser diterima sebagai kompromi resmi Spark Plan. |

### 6.2. Risiko Teknis & Mitigasi Wajib
1. **Race Condition `<script type="module">` vs Script Klasik:** Modul ES (`firebase-*.js`) selalu dieksekusi *deferred* secara asinkron setelah parsing HTML. Jika `login.js` atau `dashboard-*.js` tetap dimuat sebagai `<script>` biasa atau `defer` non-module tanpa menunggu inisialisasi Firebase siap, `window.Auth` bisa `undefined`. **Mitigasi:** Gunakan Promise/event kesiapan (mis. `window.__MUPA_READY__` / `type="module"` yang mengimpor modul secara berurutan sebelum menjalankan `Layout.mount`).
2. **Error Kompatibilitas Format Tanggal (`Timestamp` vs String ISO):** Dashboard lama memanggil `new Date(row.dibuka_pada)` atau `.slice(0, 10)`. Firestore mengembalikan objek `Timestamp` (punya `.toDate()` & `.seconds`). **Mitigasi:** Normalisasi di adapter `firebase-firestore.js` saat membaca dokumen (konversi `Timestamp` -> ISO string melalui helper `tsToIso()`, atau sediakan helper seragam) sehingga seluruh kode UI (`dashboard-guru.js`, `dashboard-siswa.js`, `dashboard-admin.js`) tidak error `Invalid Date`.
3. **Data `localStorage` Guru Sebelum Cutover:** Pastikan sebelum pengalihan produksi, sesi yang sempat tersimpan lokal pada browser Guru (jika ada) sudah terekonsiliasi dengan database Supabase sehingga tidak hilang saat beralih ke Firestore.
4. **Ketidaksinkronan `profiles.kelas` Lama vs `kelas.nama`:** Pada data historis Supabase mungkin masih ada siswa yang field `kelas`-nya menyimpan ID kelas (`KLS-...`) alih-alih nama kelas (`X RPL 1`). Skrip migrasi wajib menormalkan ke `kelas.nama` agar aturan Rules `userProfile().kelas == sesi.kelas_nama` bekerja akurat.
5. **Kunci API Google Maps & Firebase Config di `public/`:** API Key Web Firebase dan `googleMapsApiKey` memang publik by design di frontend, namun wajib membatasi *HTTP Referrer restrictions* di Google Cloud Console (hanya `localhost`, domain hosting Firebase `ab360new.web.app` / `ab360new.firebaseapp.com`) agar tidak disalahgunakan pihak luar.

---

## 7. Urutan Implementasi per Fase & Kriteria Lulus

> [!IMPORTANT]
> Selama Fase 1 s.d. Fase 6, **aplikasi produksi tetap berjalan di Supabase** tanpa mengganggu operasional maupun mengubah akun Admin.

| Fase | Nama Fase & Ruang Lingkup | Kriteria Lulus (*Acceptance Criteria*) |
| :---: | :--- | :--- |
| **Fase 0** | **Persetujuan Rencana & Verifikasi Read-Only Data Supabase** | 1. Pemilik proyek menyetujui arsitektur 100% Spark Plan, skema `snake_case`, dan kebijakan password.<br>2. Administrator memverifikasi jumlah baris per tabel Supabase dan format hash password `auth.users` (`REQUIRES VERIFICATION`) secara *read-only* tanpa mengubah data/akun apa pun. |
| **Fase 1** | **Skema Rules & Composite Index (Staging / Target Aman)** | 1. File `firestore.indexes.json` dibuat dan `firestore.rules` direvisi ke `snake_case` kompatibel Spark.<br>2. Diuji di project staging Spark terpisah (atau Firestore Rules Playground/uji terisolasi sebelum data produksi): seluruh index berstatus `Enabled`; Siswa ditolak `list` `attendance_sessions` & `profiles` orang lain; Siswa sukses `create` `attendance_records` untuk token valid dan ditolak jika ganda/kedaluwarsa/beda kelas. |
| **Fase 2** | **Penyeragaman Adapter Auth & Firestore (`firebase-auth.js` & `firebase-firestore.js`)** | 1. Seluruh method kontrak `window.DB` dan `window.Auth` terimplementasi 100% di `window.FirebaseDB` & `window.FirebaseAuth` (termasuk `SecondaryApp` `createUser`, `nonaktif` `deleteUser`, `tsToIso()`, seed master data, `submitPresensi({ sesi_id, token })`, `dashboardStats` lengkap).<br>2. Uji unit / skenario CRUD dasar pada staging lulus tanpa error console. |
| **Fase 3** | **Migrasi Data Master & Profil (`settings`, `jurusan`, `kelas`, `mapel`, `profiles`)** | 1. Skrip lokal mengimpor master data & profil ke Firestore dengan `docRef.set(..., { merge: true })`.<br>2. Dijalankan 2 kali berturut-turut menghasilkan 0 duplikasi; seluruh `profiles/{uid}` cocok UUID Supabase; `profiles.kelas` ternormalisasi ke `kelas.nama`; akun Admin lama identik 100%. |
| **Fase 4** | **Migrasi Akun Autentikasi Non-Admin (`auth.users`)** | 1. **Wajib lolos 3 Hard Guards:** Preflight collision check 0 tabrakan, allowlist ketat `guru`/`siswa`, pengecualian mutlak seluruh Admin.<br>2. Uji awal **1 akun non-Admin yang disetujui** di Staging berhasil login pakai NIS/NIP + password lamanya (atau fallback password acak unik jika non-BCrypt).<br>3. Akun Admin di `ab360new` diverifikasi tetap utuh. |
| **Fase 5** | **Migrasi Data Transaksional (`attendance_sessions`, `attendance_records`, `parking_tickets`, `activity_logs`)** | 1. Rekonsiliasi sisa data `localStorage` Guru selesai.<br>2. Impor ber-checkpoint & idempoten (`ATT_{sesi_id}_{siswa_id}`) selesai dengan 0 duplikasi.<br>3. Total dokumen tiap koleksi Firestore sama persis dengan `COUNT(*)` Supabase + spot-check riwayat siswa/guru cocok. |
| **Fase 6** | **Pengalihan Frontend Dashboard & Halaman Auth (`index`, `admin`, `guru`, `siswa`, `forgot/reset-password`, `sw.js`)** | 1. Race condition `<script type="module">` diselesaikan.<br>2. Semua role (Admin, Guru, Siswa) diuji End-to-End di lingkungan uji: Login, Tambah Guru/Siswa via Secondary App tanpa logout Admin, Buka Sesi QR, Scan QR + Geofencing + Parkir Google Maps, Rekap/Export, Lupa Password email asli.<br>3. Pemakaian baca/tulis Firestore terpantau < 20% kuota harian Spark dan 0 error di Console. |
| **Fase 7** | **Cutover ke Produksi `ab360new` & Arsip Supabase** | 1. Sinkronisasi delta final data terbaru Supabase → `ab360new`, deploy `firestore.rules` & `firestore.indexes.json` ke `ab360new`, naikkan `sw.js` ke `mupa-v2`.<br>2. Aplikasi berjalan stabil di `http://localhost:3000` / Hosting dengan `ab360new` sebagai backend utama.<br>3. Database & akun Supabase **tetap dipertahankan utuh (read-only archive / standby rollback)** selama masa transisi tanpa penghapusan. |

---

## 8. Poin Konfirmasi Sebelum Memulai Implementasi (Stop Gate)

Sesuai aturan tugas, audit dan perencanaan berhenti di sini dan **tidak ada file aplikasi, Security Rules, maupun konfigurasi deployment yang diubah**. Sebelum melangkah ke Fase 1–2, mohon konfirmasi pemilik proyek mengenai:
1. Persetujuan penerapan **100% Firebase Spark Plan** beserta kompromi teknisnya (`Secondary App` untuk tambah user satuan, soft-disable `status: 'nonaktif'` + skrip Admin SDK lokal untuk hapus Auth/batch PPDB, serta geofencing parkir di sisi browser).
2. Apakah UI panel `#panel-pengumuman` di `dashboard-siswa.html` perlu sekalian dijadikan dinamis menggunakan koleksi Firestore `pengumuman` (dikelola Admin), atau tetap statis seperti saat ini?
3. Kesiapan pengecekan *read-only* terhadap akun dan format hash password di Supabase (`auth.users`) serta pembuatan/penunjukan project Staging Spark terpisah sebelum migrasi data dijalankan.
