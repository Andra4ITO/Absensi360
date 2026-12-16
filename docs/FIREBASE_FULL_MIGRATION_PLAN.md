# RENCANA FINAL MIGRASI PENUH ABSENSI360 KE FIREBASE (SPARK / FREE PLAN)

**Proyek:** `C:\Absensi360` — Sistem Presensi Digital MUPA (SMKS Muhammadiyah Pakem)  
**Target Firebase:** Project `ab360new` (`.firebaserc` default)  
**Target Paket:** Firebase **Spark (Free Plan / Tanpa Billing)**  
**Status Dokumen:** Tahap 1 — Revisi Final Rencana & Audit Kesiapan (**READ-ONLY PLANNING, MENUNGGU PERSETUJUAN**)  
**Tanggal Penyusunan:** 5 Desember 2026  

> [!IMPORTANT]
> **Kejujuran Teknis & Pemisahan Fakta vs Rekomendasi:**  
> Dokumen ini disusun berdasarkan inspeksi langsung (*read-only*) atas seluruh berkas kode, skema SQL, aturan Firestore, dan fungsi backend di `C:\Absensi360`, serta verifikasi dokumentasi resmi Firebase Admin SDK. Seluruh data operasional *live* di Supabase/Firestore yang memerlukan kredensial berhak istimewa ditandai sebagai **`REQUIRES VERIFICATION` (BELUM TERVERIFIKASI)**. Kredensial rahasia (API key, token, password, service account, connection string) dilarang dan tidak dicantumkan dalam dokumen ini.

---

## Ringkasan Eksekutif & Matriks Status Kesiapan

Berdasarkan pemeriksaan kode sumber aktual saat ini, **100% halaman produksi Absensi360 masih berjalan di atas Supabase** (Auth, PostgreSQL, RPC, dan Edge Functions) serta sebagian `localStorage` pada modul Guru. Modul Firebase (`window.FB`, `window.FirebaseAuth`, `window.FirebaseDB`) baru terpasang secara terisolasi pada halaman pengujian `public/test-firebase.html`.

Audit menemukan **empat kondisi kunci** yang menjadi dasar revisi rencana migrasi di atas **Firebase Spark (Free Plan)**:
1. **Ketidakkompatibelan `functions/` dengan Spark Plan:** `functions/index.js` memakai Cloud Functions v2 (`firebase-functions/v2/https`), yang **tidak dapat di-deploy di paket Spark** (mewajibkan paket Blaze). Di bawah target Spark Plan, logika presensi & manajemen user dipisahkan secara jelas antara **Firebase Client SDK + Firestore Security Rules** dan **Firebase Admin SDK (skrip lokal terisolasi)**.
2. **Konflik Penamaan Field (`snake_case` vs `camelCase`):** `public/js/firebase-firestore.js` dan hampir seluruh `firestore.rules` memakai `snake_case`, sedangkan `functions/lib/*`, `docs/FIREBASE_DATABASE_DESIGN.md`, dan satu properti `updatedAt` di `firestore.rules` memakai `camelCase`. Standar tunggal ditetapkan ke **`snake_case`**.
3. **Migrasi Kredensial & Domain Virtual `@mupa.local`:** Sebagian besar user login memakai NIS/NIP (`@mupa.local`) yang tidak memiliki kotak masuk email asli. Pemulihan email (`forgot-password.html`) tetap dipertahankan khusus untuk akun yang memiliki email asli, sedangkan akun `@mupa.local` memakai fitur ganti password in-dashboard dan reset acak unik terkelola oleh Admin/TU.
4. **Pengujian Terisolasi via Firebase Staging Project (Spark Plan):** Pengujian tidak mewajibkan Firebase Emulator Suite; pengujian Rules, index, akun non-Admin uji, dan alur E2E dijalankan pada **Firebase Staging Project terpisah (Spark Plan)** tanpa menyentuh `ab360new` produksi maupun Supabase produksi.

### Ringkasan Status Komponen Saat Ini

| Komponen / Fitur | Lokasi Aktual | Status | Keterangan Faktual |
| :--- | :--- | :---: | :--- |
| Konfigurasi & Init SDK Firebase (`ab360new`) | `public/js/firebase-config.js`, `firebase-init.js`, `firebase-error.js` | **READY** | SDK Modular v11.6.0 terisolasi di `window.FB`; valid secara struktur. |
| Adapter Auth Firebase (`window.FirebaseAuth`) | `public/js/firebase-auth.js` | **READY** | Mendukung `login`, `signInWithCustomToken`, `requireRole`, validasi `profiles/{uid}` (`aktif` & whitelist role). |
| Auth Bridge Supabase → Firebase | `supabase/functions/auth-bridge/index.ts`, `public/js/auth.js` | **READY** | Siap dipakai selama masa koeksistensi/migrasi di halaman uji (`test-firebase.html`), namun belum dimuat di HTML produksi. |
| Adapter Firestore (`window.FirebaseDB`) | `public/js/firebase-firestore.js` | **NEEDS IMPLEMENTATION** | `createUser`/`deleteUser` masih melempar error; `submitPresensi` memakai transaksi client yang ditolak oleh `firestore.rules` saat ini; belum menyimpan `jurusan.status` & `mapel.kategori`; penamaan field `activity_logs` perlu diseragamkan ke `actor_id`/`actor_nama`. |
| Firestore Security Rules | `firestore.rules` | **NEEDS IMPLEMENTATION** | Saat ini mengunci `profiles.create` dan `attendance_records.write` karena mengasumsikan Cloud Functions (Blaze), serta memiliki `updatedAt` di `parking_tickets` (harus `updated_at`). |
| Composite Indexes Firestore | `firestore.indexes.json` *(belum ada)* | **NEEDS IMPLEMENTATION** | Belum dibuat; kueri `where + orderBy` di `firebase-firestore.js` akan gagal tanpa index komposit. |
| Cloud Functions v2 (`submitPresensi`, `adminUsers`) | `functions/index.js`, `functions/lib/*.js` | **BLOCKED** | **Diblokir oleh target Spark Plan** (Cloud Functions v2 mewajibkan Blaze billing) + memakai skema field `camelCase`. |
| Integrasi UI Produksi (Login, Admin, Guru, Siswa) | `public/*.html`, `dashboard-*.js`, `layout.js` | **NEEDS IMPLEMENTATION** | Masih 100% terikat pada `supabase.js`, `db.js`, `auth.js` (dan `localStorage` pada `dashboard-guru.js`). |
| Pemulihan Password (`@mupa.local` vs Email Asli) | `public/forgot-password.html`, `public/reset-password.html` | **NEEDS IMPLEMENTATION** | Saat ini memanggil `window.SB.client.auth` langsung. Pada Firebase: alur email dipertahankan untuk akun ber-email asli (`sendPasswordResetEmail`), sedangkan akun `@mupa.local` memakai fitur ubah password di dashboard & reset acak unik terkelola Admin/TU. |
| Jumlah Data & Format Hash Password Supabase | Postgres `public.*` & `auth.users` | **REQUIRES VERIFICATION** | Akses `anon` ditolak RLS (`401 permission denied`), sehingga jumlah baris aktual & format `encrypted_password` belum dapat diverifikasi dalam mode read-only tanpa akses Admin DB. |

---

## 1. Kondisi Aktual Aplikasi & Seluruh Dependensi Supabase

### 1.1. Inventarisasi File HTML Produksi
Seluruh halaman produksi saat ini memuat CDN `@supabase/supabase-js@2` dan modul Supabase lokal, tanpa memuat modul `firebase-*.js`:

| File HTML | Script Backend yang Dimuat | Status Penggunaan |
| :--- | :--- | :--- |
| `public/index.html` | `config.js`, `ui.js`, `supabase.js`, `db.js`, `auth.js`, `login.js`, `pwa-register.js` | Produksi (Login) |
| `public/dashboard-admin.html` | Sama + `layout.js`, `dashboard-admin.js` | Produksi (Admin) |
| `public/dashboard-guru.html` | Sama + `qrcodejs`, `layout.js`, `dashboard-guru.js` | Produksi (Guru) |
| `public/dashboard-siswa.html` | Sama + `html5-qrcode`, `layout.js`, `dashboard-siswa.js` | Produksi (Siswa) |
| `public/forgot-password.html` | `config.js`, `ui.js`, `supabase.js` + inline `window.SB.client.auth.resetPasswordForEmail()` | Produksi (Reset Password) |
| `public/reset-password.html` | `config.js`, `ui.js`, `supabase.js` + inline `window.SB.client.auth.updateUser()` | Produksi (Update Password) |
| `public/test-firebase.html` | Memuat Supabase + seluruh modul `firebase-*.js` (`config`, `error`, `init`, `auth`, `firestore`) | **Hanya Test Harness (FASE 3.2.1.20)** |

### 1.2. Ketergantungan Modul JS Terhadap Supabase & Storage Lokal

1. **`public/js/config.js` & `public/js/supabase.js` (`window.SB`):**
   - Menginisialisasi klien Supabase (`@supabase/supabase-js@2`).
   - Memetakan identifier login (`admin`, NIS, NIP) ke email virtual `<identifier>@mupa.local` (`identifierToEmail`).
   - Menyediakan `invokeFunction(name, body)` untuk memanggil Edge Functions Supabase (`admin-users`, `auth-bridge`).
2. **`public/js/auth.js` (`window.Auth`):**
   - Login (`SB.signIn`), resolusi profil SSOT (`SB.getUser` + `DB.getProfile`), guard halaman (`requireRole` / `requireAuthAsync`), dan dual logout (`SB.signOut` + opsional `FirebaseAuth.logout` + pembersihan `localStorage`).
   - Fungsi `exchangeAuthBridge(session)` menuju Edge Function `auth-bridge` dilewati otomatis di halaman produksi karena script Firebase tidak dimuat.
3. **`public/js/db.js` (`window.DB`):**
   - Seluruh akses tabel Postgres melalui `SB.client`: `profiles`, `kelas`, `jurusan`, `mapel`, `attendance_sessions`, `attendance_records`, `parking_tickets`, `settings`.
   - Memanggil Edge Function `admin-users` untuk `createUser` dan `deleteUser`.
   - Memanggil Postgres RPC `SECURITY DEFINER`: `submit_presensi`, `get_session_attendees`, dan `log_activity`.
   - Metadata lokal sementara di `localStorage`: `mupa_jurusan_meta` (`status`) dan `mupa_mapel_meta` (`kategori`, `status`) karena kolom tersebut belum ada di `supabase/schema.sql`.
4. **`public/js/dashboard-admin.js` (19 pemanggilan `window.DB`):**
   - Mengelola statistik, pengguna, master jurusan, kelas, mapel, dan rekap presensi sepenuhnya melalui `window.DB`, `window.UI`, dan `window.Layout`.
5. **`public/js/dashboard-guru.js` (12 referensi `window.DB` + `localStorage`):**
   - Autentikasi memakai `Auth.requireAuthAsync('guru')`; membaca mapel/jurusan dari `window.DB`, namun `AttendanceStore` & `UserStore` masih menyimpan/membaca sesi (`mupa_attendance_sessions`), daftar hadir (`mupa_presensi_records`), dan user (`mupa_users`) di `localStorage` dengan sinkronisasi DB *best-effort*.
6. **`public/js/dashboard-siswa.js` (15 referensi `window.DB` + `localStorage`):**
   - Autentikasi memakai `Auth.requireAuthAsync('siswa')`; memanggil `DB.submitPresensi(token)` (RPC), `DB.listRecordsBySiswa`, `DB.createParkingTicket`, `DB.listParkingTickets`, `DB.checkoutParkingTicket`, serta integrasi Google Maps & geofencing GPS 100m di sisi client.
7. **`public/sw.js`:**
   - Daftar `NO_CACHE` sudah mencantumkan `googleapis.com` dan `gstatic.com` (**READY**).

---

## 2. Standarisasi Data & Pemetaan PostgreSQL ke Cloud Firestore (`snake_case`)

### 2.1. Penetapan Standar Penamaan Tunggal: `snake_case`
Seluruh koleksi Firestore, `firestore.rules`, skrip migrasi, dan adapter frontend **wajib menggunakan `snake_case` secara seragam**.

### 2.2. Tabel Pemetaan Seluruh Field Lama → Field Kanonik Baru (`snake_case`)

| Koleksi | Field Lama Tidak Konsisten (`functions/lib/*`, `FIREBASE_DATABASE_DESIGN.md`, `firestore.rules`, `localStorage`) | Field Kanonik Baru (`snake_case`) | Keterangan Migrasi |
| :--- | :--- | :--- | :--- |
| **`profiles`** | `subjectIds` (`adminUsers.js`), `photoUrl`, `createdAt`, `updatedAt` | `id`, `uid`, `nama`, `nis`, `role`, `status`, `kelas`, `jurusan`, `subject_ids`, `photo_url`, `created_at`, `updated_at` | Tambahan opsional: `must_change_password` (boolean) untuk akun yang baru di-reset admin. |
| **`jurusan`** | `createdAt`, `localStorage.mupa_jurusan_meta.status` | `kode`, `nama`, `status`, `created_at`, `updated_at` | Memindahkan status `aktif`/`nonaktif` dari `localStorage` ke dokumen Firestore. |
| **`kelas`** | `createdAt` | `id`, `nama`, `tingkat`, `jurusan`, `rombel`, `created_at`, `updated_at` | Pastikan `profiles.kelas` siswa selalu menyimpan `kelas.nama`. |
| **`mapel`** | `createdAt`, `localStorage.mupa_mapel_meta.{kategori,status}` | `id`, `kode`, `nama`, `kategori`, `jurusan`, `status`, `created_at`, `updated_at` | Memindahkan `kategori` (`umum`/`kejuruan`) & `status` ke Firestore. |
| **`attendance_sessions`** | `guruId`, `guruNama`, `mapelId`, `mapelNama`, `kelasId`, `kelasNama`, `durasiMenit`, `dibukaPada`, `expiresAt`, `ditutupPada`, `jumlahHadir`, `createdAt` | `id`, `token`, `guru_id`, `guru_nama`, `mapel_id`, `mapel_nama`, `kelas_id`, `kelas_nama`, `jurusan`, `tanggal`, `durasi_menit`, `status`, `dibuka_pada`, `expires_at`, `ditutup_pada`, `jumlah_hadir`, `created_at` | Selaras 1:1 dengan `supabase/schema.sql` dan `firestore.rules` (`guru_id`). |
| **`attendance_records`** | `sesiId`, `siswaId`, `siswaNama`, `siswaNis`, `kelasId`, `kelasNama`, `mapelId`, `mapelNama`, `waktuScan`, `createdAt`, `id` lama (`ATT-YYYYMMDD...`) | `id`, `sesi_id`, `siswa_id`, `siswa_nama`, `siswa_nis`, `kelas_id`, `kelas_nama`, `jurusan`, `mapel_id`, `mapel_nama`, `status`, `method`, `tanggal`, `jam`, `waktu_scan`, `token`, `catatan`, `legacy_id`, `created_at` | Document ID dinormalisasi ke `ATT_{sesi_id}_{siswa_id}`; `siswa_id` wajib `snake_case` agar lolos `firestore.rules`. |
| **`parking_tickets`** | `nomorTiket`, `siswaId`, `siswaNama`, `platNomor`, `waktuMasuk`, `waktuKeluar`, `createdAt`, `updatedAt` (`firestore.rules:L122`) | `id`, `nomor_tiket`, `siswa_id`, `siswa_nama`, `nis`, `plat_nomor`, `waktu_masuk`, `waktu_keluar`, `status`, `catatan`, `created_at`, `updated_at` | Memperbaiki `updatedAt` di `firestore.rules` menjadi `updated_at`. |
| **`settings`** | `namaSekolah`, `schoolLat`, `schoolLng`, `parkingRadiusM`, `jamMasuk`, `qrDurationDefault`, `updatedAt` | `id`, `nama_sekolah`, `school_lat`, `school_lng`, `parking_radius_m`, `jam_masuk`, `qr_duration_default`, `updated_at` | Dokumen tunggal `/settings/school`. |
| **`activity_logs`** | Tabel tunggal `activity_log`; `actorUid`, `actorNama`, `createdAt`; `actor_email` (`firebase-firestore.js`) | `id`, `actor_id`, `actor_nama`, `aksi`, `detail`, `created_at` | Nama koleksi jamak `activity_logs`; field diseragamkan ke `actor_id` & `actor_nama`. |

### 2.3. Peta Tabel Postgres → Koleksi Firestore & Preservasi ID

| Tabel Supabase (Postgres) | Koleksi Firestore | Document ID Firestore | Strategi Preservasi ID Lama |
| :--- | :--- | :--- | :--- |
| `public.profiles` (`id uuid`) | `profiles` | `{uid}` (UUID Supabase = Firebase Auth UID) | **100% Dipertahankan** |
| `public.jurusan` (`kode text`) | `jurusan` | `{kode}` (mis. `RPL`, `DPIB`, `ANIMASI`) | **100% Dipertahankan** |
| `public.kelas` (`id text`) | `kelas` | `{id}` (mis. `KLS-001`) | **100% Dipertahankan** |
| `public.mapel` (`id text`) | `mapel` | `{id}` (mis. `MPL-BIN`, `MPL-...`) | **100% Dipertahankan** |
| `public.attendance_sessions` (`id text`) | `attendance_sessions` | `{id}` (mis. `SESI-...`) | **100% Dipertahankan** |
| `public.attendance_records` (`id text`) | `attendance_records` | `ATT_{sesi_id}_{siswa_id}` | **Kunci deterministik** + simpan ID lama di `legacy_id` |
| `public.parking_tickets` (`id text`) | `parking_tickets` | `{id}` | **100% Dipertahankan** |
| `public.settings` (`id = 'school'`) | `settings` | `school` | **100% Dipertahankan** |
| `public.activity_log` (`id text`) | `activity_logs` | `{id}` | **100% Dipertahankan** |

### 2.4. Rancangan Akses, Relasi & Composite Index (`firestore.indexes.json`)
- **Aturan Akses Ringkas:**
  - `profiles`: Pemilik baca/edit field non-sensitif (`nama`, `photo_url`); Guru baca daftar siswa/guru aktif; Admin kelola non-admin (akun `admin` & `PROTECTED_ADMIN_IDS` dilindungi).
  - `jurusan`, `kelas`, `mapel`, `settings`: Semua pengguna `aktif` dapat membaca; hanya `admin` dapat menulis.
  - `attendance_sessions`: Hanya `guru` dan `admin` yang `aktif` dapat membaca (`get`/`list`) agar token QR tidak bocor ke browser siswa; evaluator `firestore.rules` tetap dapat memvalidasi token via `get(...)` server-side saat siswa melakukan `create` pada `attendance_records`.
  - `attendance_records`: Siswa membaca miliknya (`siswa_id == auth.uid`) dan hanya `create` dengan kunci `ATT_{sesi_id}_{auth.uid}`; Guru membaca catatan sesi/kelas; Admin membaca semua & koreksi status.
  - `parking_tickets`: Siswa kelola miliknya (`PARKIR` → `SUDAH KELUAR`); Admin baca/kelola semua.
  - `activity_logs`: Pengguna `aktif` boleh `create` (`actor_id == auth.uid`); hanya `admin` membaca; `update`/`delete` dilarang.
- **Composite Indexes Wajib (`firestore.indexes.json` — `NEEDS IMPLEMENTATION`):**
  1. `profiles`: `(role ASC, nama ASC)`, `(status ASC, nama ASC)`, `(kelas ASC, nama ASC)`, `(jurusan ASC, nama ASC)`
  2. `kelas`: `(jurusan ASC, nama ASC)`
  3. `mapel`: `(jurusan ASC, nama ASC)`
  4. `attendance_sessions`: `(guru_id ASC, tanggal DESC)`, `(kelas_nama ASC, status ASC, dibuka_pada DESC)`
  5. `attendance_records`: `(siswa_id ASC, waktu_scan DESC)`, `(tanggal ASC, waktu_scan DESC)`, `(tanggal ASC, kelas_nama ASC, waktu_scan DESC)`, `(kelas_nama ASC, tanggal DESC)`, `(sesi_id ASC, waktu_scan ASC)`
  6. `parking_tickets`: `(siswa_id ASC, waktu_masuk DESC)`, `(status ASC, waktu_masuk DESC)`, `(siswa_id ASC, status ASC, waktu_masuk DESC)`

---

## 3. Strategi Migrasi Data (Non-Destruktif & Idempoten)

### 3.1. Status Data Sumber (`REQUIRES VERIFICATION`)
Saat audit *read-only* ini, endpoint REST anonim Supabase menolak akses tanpa token autentikasi (`401 permission denied`), dan file backup SQL lokal tidak memuat baris data produksi. Jumlah baris eksak per tabel berstatus **`REQUIRES VERIFICATION`** dan wajib diverifikasi dengan skrip baca-saja berotoritas sebelum eksekusi migrasi.

### 3.2. Transformasi & Pembersihan Integritas Data Saat Migrasi
| Aspek Sumber (Postgres) | Potensi Gap / Inkonsistensi | Transformasi Otomatis Saat Migrasi |
| :--- | :--- | :--- |
| **`timestamptz`** | ISO-8601 string | Konversi ke `Firestore Timestamp`. |
| **`date` (`tanggal`)** | Tanggal Postgres | Pertahankan string `YYYY-MM-DD` (WIB) untuk filter rentang akurat. |
| **`time` (`jam`)** | `HH:MM:SS.ms` | Normalkan menjadi string `HH:MM:SS`. |
| **`profiles.kelas` lama** | Kemungkinan siswa lama masih menyimpan `kelas.id` (sebelum perbaikan Admin) | Lookup ke koleksi `kelas`: jika cocok `kelas.id`, konversi ke `kelas.nama`. |
| **`jurusan.status` & `mapel.kategori`** | Belum ada kolom di Postgres | Isi `jurusan.status = 'aktif'` (kecuali catatan nonaktif Admin) & `mapel.kategori = jurusan ? 'kejuruan' : 'umum'`, `mapel.status = 'aktif'`. |
| **`attendance_records` ID lama** | Format `ATT-YYYYMMDD...` | Simpan sebagai ID `ATT_{sesi_id}_{siswa_id}`, simpan ID lama di `legacy_id`. |
| **`profiles.subject_ids`** | `text[]` array Postgres | Pindah menjadi array string; catat bila ada ID mapel *orphan* untuk audit Admin. |
| **`localStorage` Guru** | Sesi/presensi lokal di browser Guru | Rekonsiliasi sebelum cutover agar tidak ada data lokal tertinggal. |

### 3.3. Mekanisme Pengulangan Aman (Idempoten & Resumable)
1. **Sumber Tetap Utuh:** Skrip migrasi lokal hanya melakukan `SELECT` dari Supabase dan menulis ke Firestore memakai Firebase Admin SDK (**tidak pernah mengubah/menghapus data Supabase**).
2. **Urutan Penulisan:** `settings` → `jurusan` → `kelas` → `mapel` → `profiles` → `attendance_sessions` → `attendance_records` → `parking_tickets` → `activity_logs`.
3. **Anti-Duplikasi Saat Diulang:** Setiap penulisan memakai Document ID deterministik dan `docRef.set(data, { merge: true })` dalam batch maksimal 400 dokumen serta menyimpan *checkpoint* (`migration-checkpoint.json`). Menjalankan ulang skrip setelah putus koneksi maupun sesudah selesai **dijamin menghasilkan 0 duplikasi**.
4. **Rekonsiliasi Otomatis:** Bandingkan `COUNT(*)` setiap tabel Supabase dengan agregasi `count()` setiap koleksi Firestore serta lakukan *spot check* 10 dokumen acak per koleksi.

---

## 4. Strategi Migrasi Autentikasi, Password & Pemulihan Akun

### 4.1. Preservasi UID & Perlindungan Mutlak Akun Admin
- **Preservasi UID Penuh:** Seluruh akun di Supabase `auth.users` wajib dimigrasikan ke Firebase Authentication menggunakan **`uid` yang PERSIS SAMA dengan UUID Supabase** (UUID v4 36 karakter valid sebagai custom UID Firebase Auth). Dengan demikian seluruh ikatan historis di `profiles`, `attendance_sessions`, `attendance_records`, dan `parking_tickets` tetap utuh.
- **Perlindungan Akun Admin:** Seluruh akun Admin lama (termasuk dua UID pada `PROTECTED_ADMIN_IDS`), beserta UID, email, password, role, dan statusnya **wajib dipertahankan identik dan dilarang keras dimodifikasi atau di-reset**.

### 4.2. Verifikasi Impor Hash BCrypt, Risiko `importUsers()` & Pengamanan Mutlak
1. **Dukungan Resmi & Perilaku Kritis `Auth.importUsers()` (Firebase Admin SDK):**  
   - Berdasarkan dokumentasi resmi Firebase Admin SDK (`firebase-admin/auth`), `getAuth().importUsers(users, { hash: { algorithm: 'BCRYPT' } })` mendukung impor hash BCrypt hingga **1.000 akun per batch**. Karena string hash BCrypt (`$2a$`, `$2b$`, `$2y$`) sudah menyertakan salt dan cost rounds, parameter tambahan (`signerKey`, `saltSeparator`, `passwordSalt`) **tidak dibutuhkan**; `passwordHash` dikirim sebagai `Buffer.from(hashString)`.
   - **PERINGATAN KRITIS OVERWRITE & DUPLIKASI (`Auth.importUsers()`):** Operasi `Auth.importUsers()` dioptimalkan untuk kecepatan batch dan **TIDAK memeriksa duplikasi `uid`, `email`, maupun `phoneNumber` sebelum menulis**. Jika sebuah item dalam batch memiliki `uid` yang **sudah ada** di Firebase Authentication project target, `importUsers()` akan **MENIMPA / MENGGANTI akun Firebase yang sudah ada tersebut** secara langsung. Sebaliknya, jika `email` sama tetapi `uid` berbeda, sistem akan membuat **akun ganda ber-email sama**.
2. **Tiga Lapisan Pengamanan Wajib Sebelum `importUsers()` (Hard Guards):**
   - **Preflight Collision Check (Wajib Lolos Sebelum Eksekusi):** Sebelum memanggil `importUsers()`, skrip **wajib melakukan pembacaan penuh daftar user Firebase Authentication target** (`auth.listUsers()`) lalu memeriksa kesamaan `uid` dan `email` terhadap seluruh kandidat impor. Jika ditemukan **satu saja** tabrakan `uid` atau `email`, eksekusi **wajib dibatalkan otomatis (*hard abort*)**.
   - **Allowlist Akun Non-Admin yang Ketat:** Batch impor hanya boleh menerima daftar eksplisit (*allowlist*) akun yang sudah diverifikasi ber-role `guru` atau `siswa` dari `public.profiles` (serta disetujui untuk tahap uji/migrasi). Akun tanpa role jelas atau di luar allowlist wajib ditolak oleh skrip sebelum menyentuh `importUsers()`.
   - **Pengecualian Mutlak Seluruh Akun Admin:** Seluruh akun dengan `role === 'admin'`, seluruh UUID di `PROTECTED_ADMIN_IDS`, dan email/identifier admin (`admin@mupa.local`) **WAJIB dikecualikan secara mutlak (*hard-coded filter + assertion guard*) dari setiap batch `importUsers()`**. Jika filter mendeteksi ada akun Admin masuk ke payload batch, proses harus melempar error dan berhenti sebelum memanggil Firebase Admin SDK — sehingga **mustahil** akun Admin lama tertimpa atau terganti.
3. **Prasyarat Pemeriksaan Format Hash Supabase (`REQUIRES VERIFICATION`):**  
   Sebelum migrasi akun dijalankan, administrator **wajib memeriksa format kolom `auth.users.encrypted_password`** di Supabase secara *read-only* untuk memastikan seluruh akun memakai format BCrypt standar (`$2a$`/`$2b$`/`$2y$`) dan tidak ada yang `null`.
4. **Pengujian Impor Wajib Terisolasi di Staging dengan 1 Akun Non-Admin yang Disetujui:**
   - Pengujian `importUsers()` **HANYA boleh dijalankan pada Firebase Staging Project terpisah (Spark Plan)**, DILARANG dijalankan ke project produksi `ab360new`.
   - Batch uji perdana **wajib dibatasi hanya pada 1 akun non-Admin yang telah disetujui secara eksplisit** (mis. 1 akun Siswa uji coba pada allowlist, dengan preflight collision check aktif dan pengecualian mutlak seluruh Admin).
   - Verifikasi pada Staging bahwa `uid` akun uji sama persis dengan UUID Supabase dan login dengan NIS + **password lamanya** berhasil.
5. **Fallback Jika Format Hash Non-BCrypt / Tidak Dapat Diekspor:**
   - Buat akun non-Admin satu per satu melalui Admin SDK (`auth.createUser({ uid, email, password })`) — yang berbeda dengan `importUsers`, `createUser` menolak `uid`/`email` ganda secara otomatis — dengan tetap menjaga `uid` asli.
   - **DILARANG menggunakan satu password sementara yang sama untuk seluruh pengguna.** Setiap akun non-Admin yang tidak terbawa hash-nya wajib dibuatkan **password sementara acak yang unik per pengguna** (melalui CSPRNG `crypto.randomBytes`) atau disinkronkan secara individual per pengguna saat login transisi selama masa koeksistensi.

### 4.3. Rancangan Pemulihan & Penggantian Password (Hybrid: `@mupa.local` vs Email Asli)
Karena akun NIS/NIP memakai email virtual `@mupa.local` yang tidak memiliki kotak masuk email, sementara akun tertentu dapat memakai alamat email asli:

1. **Fitur Ganti Password dari Dalam Dashboard (Admin, Guru, Siswa):**
   - Sediakan form **"Ubah Password"** di dalam dashboard masing-masing role memakai Firebase Client SDK (`EmailAuthProvider.credential` + `reauthenticateWithCredential` lalu `updatePassword`).
   - Berlaku langsung untuk semua akun (`@mupa.local` maupun email asli) tanpa memerlukan server backend maupun pengiriman email.
2. **Reset Password Terkelola oleh Admin / TU (Untuk Akun `@mupa.local`):**
   - Jika siswa/guru lupa password, reset dilakukan melalui **skrip Admin SDK lokal di PC Admin/TU** (menggunakan Service Account di luar repo) atau **Firebase Console → Authentication → Users**.
   - Setiap reset wajib menghasilkan **password acak unik baru per pengguna** (bukan password massal yang sama) dan dapat menandai `must_change_password: true` di `profiles/{uid}` agar pengguna segera mengganti password melalui menu Ubah Password setelah login.
3. **Pertahankan Pemulihan Email Asli di `public/forgot-password.html`:**
   - **Jangan menghapus fitur pemulihan berbasis email** untuk pengguna yang terdaftar dengan email asli!
   - Migrasikan `forgot-password.html` ke `sendPasswordResetEmail(auth, email)` Firebase Auth:
     - Jika input berakhir dengan `@mupa.local` atau tidak mengandung `@` (NIS/NIP), tampilkan pesan ramah agar menghubungi Admin/TU untuk reset password (karena akun virtual sekolah tidak memiliki email masuk).
     - Jika input berupa alamat email asli valid (`@gmail.com`, domain sekolah asli, dll.), jalankan `sendPasswordResetEmail` secara normal.

---

## 5. Analisis Arsitektur Firebase Spark Plan (Client SDK vs Admin SDK & Batasan Keamanan)

### 5.1. Mengapa `functions/index.js` Saat Ini `BLOCKED`
`functions/index.js` menggunakan `firebase-functions` v5 (`firebase-functions/v2/https`). Cloud Functions (Gen 1 & Gen 2) **tidak tersedia pada paket gratis Spark** dan mewajibkan upgrade ke Blaze Billing. Oleh karena itu, seluruh kode pada `functions/` **dinonaktifkan dari rencana deployment** selama target tetap Firebase Spark Plan.

### 5.2. Pembeda Operasi: Firebase Client SDK vs Firebase Admin SDK (Skrip Lokal)

| Operasi Sistem | Media Eksekusi Resmi (Spark) | Mekanisme & Batasan Teknis |
| :--- | :--- | :--- |
| Login, Logout, `sendPasswordResetEmail` (email asli), Ganti Password Sendiri (`updatePassword`) | **Firebase Client SDK** (Browser) | Berjalan di sisi klien tanpa biaya; dilindungi `reauthenticateWithCredential` saat ubah password. |
| CRUD Master Data, Sesi QR Guru, Rekap Presensi, Tiket Parkir, `activity_logs` | **Firebase Client SDK** (Browser) | Dikontrol penuh oleh `firestore.rules` berbasis `profiles/{request.auth.uid}`. |
| Submit Presensi Siswa (`ATT_{sesi_id}_{uid}`) | **Firebase Client SDK** (Browser) + **Firestore Security Rules** | **Rules menjamin secara server-side:** anti presensi ganda (`!exists`), kecocokan token QR, kesesuaian kelas, status sesi `aktif`, dan kedaluwarsa berbasis `request.time` server Google. |
| Validasi Geofencing GPS (100m Sekolah & Parkir) | **Firebase Client SDK** (Browser JS) | **Keterbatasan GPS Client-Side (Jujur):** Firestore Rules tidak mendukung fungsi trigonometri (`sin`, `cos`, `atan2`, `sqrt`) untuk menghitung rumus Haversine di server. Validasi jarak GPS tetap berjalan di JavaScript browser (`dashboard-siswa.js`) dan secara teknis dapat dimanipulasi oleh pengguna yang memakai Fake GPS atau memodifikasi request browser. Mitigasi utama untuk presensi kelas adalah **Token QR Dinamis berdurasi singkat** yang hanya ditampilkan di kelas fisik; untuk tiket parkir, keterbatasan ini diterima sebagai kompromi Spark Plan tanpa Cloud Functions. |
| Tambah 1 Akun Guru/Siswa oleh Admin di Browser | **Firebase Client SDK via Secondary Firebase App** (`initializeApp(..., 'SecondaryApp')`) | **Evaluasi Keamanan Secondary App:**<br>• *Kelebihan:* Tidak memutus sesi login Admin utama dan berjalan di Spark tanpa server.<br>• *Risiko & Batasan:* (1) Bergantung mutlak pada `firestore.rules` agar hanya `isAdmin()` yang dapat membuat `profiles` ber-role `'guru'`/`'siswa'` (role `'admin'` diblokir Rules); (2) **Tidak atomik** — jika `createUserWithEmailAndPassword` berhasil tetapi penulisan `/profiles/{uid}` gagal karena koneksi/Rules, tercipta user Auth yatim tanpa profil karena Client SDK tidak bisa menghapus user Auth lain; (3) Pendaftaran massal dari satu IP sekolah dapat memicu rate limit `auth/too-many-requests`; (4) Tidak dapat menetapkan `Custom Claims`. |
| Impor Akun Lama (BCrypt + Custom `uid`), Pendaftaran Massal Siswa Baru (PPDB), Hapus Permanen Akun Auth, & Reset Password Akun `@mupa.local` | **Firebase Admin SDK** (Skrip Node.js Lokal Admin/TU / Firebase Console) | Berjalan lokal pada PC terpercaya (gratis tanpa Blaze/Cloud Functions). Mampu melakukan `importUsers` BCrypt, menjaga `uid`, rollback atomik Auth bila Firestore gagal, bebas rate limit client, dan menghapus/mereset akun Auth user lain. |

### 5.3. Keamanan Kredensial Rahasia (Aturan Mutlak)
- File Service Account JSON Admin SDK, private key, connection string Postgres Supabase, dan token administratif **DILARANG keras** disimpan di dalam folder `public/`, repository Git, maupun laporan apa pun.
- Seluruh file kredensial lokal hanya diletakkan di direktori terisolasi di luar repositori (atau folder yang masuk `.gitignore`) selama eksekusi skrip migrasi lokal dan langsung diamankan/dihapus dari workstation setelah selesai.

### 5.4. Pengganti RPC & Edge Functions Supabase di Spark Plan
- **`submit_presensi` (RPC) →** Transaksi client `firebase-firestore.js` ke `/attendance_records/ATT_{sesi_id}_{uid}` yang divalidasi oleh `firestore.rules` (tanpa memberi izin `read` dokumen `attendance_sessions` ke siswa — fungsi `get(...)` di Rules bekerja internal di server Firestore sehingga token QR tetap tersembunyi dari DevTools siswa!). Counter hadir di Dashboard Guru dihitung langsung dari dokumen `attendance_records` agar siswa tidak perlu izin `update` pada `attendance_sessions`.
- **`admin-users` (Edge Function) →** Create satuan via Secondary App Instance (atau Admin SDK lokal untuk batch); nonaktifkan user via update `status: 'nonaktif'` di Firestore (Rules langsung memblokir akses); hapus Auth UID permanen via Admin SDK lokal / Console.
- **`get_session_attendees` & `log_activity` (RPC) →** Query langsung `attendance_records` (khusus Guru/Admin) dan `setDoc` ke `activity_logs` (append-only via Rules).
- **`auth-bridge` (Edge Function) →** Hanya dipakai sementara selama masa transisi koeksistensi; pensiun setelah cutover.

---

## 6. Strategi Pengujian Terisolasi (Staging Project Spark Plan — Tanpa Emulator)

Untuk memenuhi ketahanan operasional tanpa mewajibkan instalasi/eksekusi Firebase Emulator Suite dan **tanpa menguji atau mengubah project produksi (`ab360new`) maupun Supabase produksi**:

1. **Lingkungan Uji Utama: Firebase Staging Project Terpisah (Spark Plan)**
   - Gunakan project Firebase kedua khusus staging (mis. `ab360-staging`, paket Spark 100% gratis).
   - **Larangan Tegas:** Dilarang menguji skrip migrasi, menulis dokumen uji, membuat akun percobaan, atau mengubah `firestore.rules` pada project produksi `ab360new` maupun database Supabase produksi selama tahap pengujian.
2. **Skenario Pengujian Wajib di Staging Sebelum Sentuh Produksi:**
   - **Rules & Indexes:** Deploy `firestore.rules` (`snake_case`) + `firestore.indexes.json` ke Staging; uji query komposit dan pastikan akses ilegal ditolak `permission-denied`.
   - **Uji Impor 1 Akun Non-Admin yang Disetujui (Hanya di Staging):** Impor **hanya 1 akun non-Admin yang sudah disetujui** ke Auth Staging Project terpisah (Spark Plan) dengan `uid` + hash BCrypt, wajib lolos *preflight UID/email collision check*, allowlist non-Admin, dan pengecualian mutlak seluruh akun Admin; lalu uji login password lama.
   - **Uji Per Role:**
     - *Admin:* Login, verifikasi proteksi akun Admin (`Dilindungi`), tambah 1 guru & 1 siswa uji via Secondary App (pastikan sesi Admin tidak terputus), CRUD jurusan/kelas/mapel, cek stat card real-time, filter/export/cetak rekap.
     - *Guru:* Login, cek dropdown mapel hanya memuat `subject_ids` guru tersebut & jurusan aktif, buka sesi QR, verifikasi penyimpanan ke Firestore lintas perangkat, tutup sesi.
     - *Siswa:* Login, scan QR valid (tercatat `hadir`), uji tolak scan ganda (`!exists` di Rules), uji tolak kelas berbeda, uji tolak QR kedaluwarsa (`request.time` server), uji geofencing 100m & tiket parkir di Google Maps `#parking-map`.
   - **Monitoring Kuota Spark:** Pantau tab *Usage* Firestore di Staging Console dan pastikan konsumsi harian tetap jauh di bawah batas Spark (50.000 reads, 20.000 writes/hari).

---

## 7. Rencana Migrasi Bertahap (11 Fase Terstruktur)

> [!CAUTION]
> Selama Tahap 1 s.d. Tahap 10, **Supabase tetap menjadi sistem produksi aktif** dan akun Admin eksisting dipertahankan 100% utuh.

| Tahap | Fokus Pekerjaan | Prasyarat | File / Artefak Terdampak (Nantinya) | Pengujian & Kriteria Lulus | Rollback |
| :---: | :--- | :--- | :--- | :--- | :--- |
| **1** | **Persiapan Staging Spark & Skema Rules/Index** | Persetujuan rencana; dibuat Staging Project Spark terpisah. | `firestore.indexes.json` (baru), revisi `firestore.rules` (`snake_case`, hanya di-deploy ke Staging dulu). | Deploy ke Staging; semua index `Enabled`; uji Rules Admin/Guru/Siswa (positif & negatif) lulus. Rules `ab360new` tetap utuh. | Hapus/revisi di Staging; 0 dampak produksi. |
| **2** | **Penyeragaman Adapter `firebase-firestore.js`** | Tahap 1 lulus. | `public/js/firebase-firestore.js` (Secondary App `createUser`, `nonaktif` user, field `snake_case`, status `jurusan`/`mapel`, `submitPresensi` client transaction). | Uji kontrak method `window.DB` vs `window.FirebaseDB` dan uji CRUD ke Staging Project. | Revert `firebase-firestore.js`. |
| **3** | **Migrasi Master Data** (`settings`, `jurusan`, `kelas`, `mapel`) | Tahap 2 lulus; audit jumlah baris Supabase (`REQUIRES VERIFICATION`). | Skrip migrasi lokal (di luar `public/` & tidak masuk Git). | Uji di Staging (jalankan 2x untuk pastikan 0 duplikasi), lalu ke `ab360new`; `count()` Firestore = `COUNT(*)` Postgres. | Hapus koleksi master Firestore & impor ulang. |
| **4** | **Migrasi Profil Pengguna (`profiles`)** | Tahap 3 lulus; normalisasi `profiles.kelas` ke `kelas.nama`. | Skrip migrasi lokal `profiles`. | Cek 0 profile yatim, seluruh `uid` cocok UUID Supabase, akun Admin lama identik 100%, idempoten. | Hapus dokumen non-admin hasil impor. |
| **5** | **Migrasi Autentikasi (`auth.users`)** | Tahap 4 lulus; format hash BCrypt Supabase terverifikasi (`REQUIRES VERIFICATION`); lolos preflight collision check & allowlist non-Admin. | Skrip `importUsers` lokal (pengecualian mutlak seluruh akun Admin) + `public/forgot-password.html` & `reset-password.html` + UI Ubah Password. | **Wajib uji 1 akun non-Admin yang disetujui hanya di Staging Project** terlebih dahulu; cek `fbUser.uid === supabaseProfile.id`, 0 overwrite/collision, & login password lama berhasil. | Tetap arahkan login produksi ke `window.SB`. |
| **6** | **Migrasi Data Transaksional** (`attendance_sessions`, `attendance_records`, `parking_tickets`, `activity_logs`) | Tahap 3–5 lulus; rekonsiliasi sesi `localStorage` Guru. | Skrip migrasi lokal ber-checkpoint (`migration-checkpoint.json`). | Rerun idempoten 0 duplikasi (`ATT_{sesi_id}_{siswa_id}`); rekonsiliasi total per siswa & tanggal cocok 100%. | Hapus koleksi transaksional & ulangi. |
| **7** | **Migrasi Dashboard Admin** | Tahap 1–6 lulus di Staging. | `public/dashboard-admin.html`, `public/js/auth.js`, `db.js`, `dashboard-admin.js`. | Uji seluruh skenario Role Admin di Staging (termasuk Secondary App tanpa logout Admin). | Kembalikan script loader HTML ke Supabase. |
| **8** | **Migrasi Dashboard Guru** | Tahap 7 lulus di Staging. | `public/dashboard-guru.html`, `public/js/dashboard-guru.js` (hilangkan ketergantungan utama `localStorage`). | Uji buka sesi QR, daftar hadir, riwayat lintas perangkat di Staging. | Kembalikan backup `dashboard-guru.*`. |
| **9** | **Migrasi Dashboard Siswa** | Tahap 8 lulus di Staging. | `public/dashboard-siswa.html`, `public/js/dashboard-siswa.js`. | Uji scan QR, anti-duplikat, tolak kelas/waktu salah, parkir & Google Maps di Staging. | Kembalikan backup `dashboard-siswa.*`. |
| **10** | **Pengujian Integrasi E2E & Kuota Spark (Staging)** | Tahap 7–9 lulus. | `public/index.html`, `login.js`, `layout.js`, `forgot/reset-password.html`. | Uji E2E 3 role lintas perangkat di Staging; pemakaian < 20% kuota harian Spark; 0 error Console. | Revert sebelum cutover. |
| **11** | **Cutover Produksi (`ab360new`) & Observasi** | Tahap 10 lulus + persetujuan pemilik proyek; sinkronisasi delta final Supabase → `ab360new`. | Deploy `firestore.rules` & `firestore.indexes.json` ke `ab360new`, arahkan config ke `ab360new`, naikkan cache `public/sw.js` (`mupa-v2`). | Sekolah berjalan penuh di Firebase 7–14 hari stabil; **Supabase tetap standby aktif ≥ 30 hari**. | Redeploy backup versi Supabase (< 5 menit) + tarik delta data baru dari Firestore ke Postgres. |

---

## 8. Daftar Keputusan yang Membutuhkan Persetujuan Pemilik Proyek

Sebelum masuk ke fase implementasi apa pun, diperlukan persetujuan Anda atas **5 keputusan** berikut:

1. **Kompromi Arsitektur 100% Spark Plan:** Menyetujui penguncian presensi via Firestore Rules, Secondary App untuk pendaftaran satuan, Admin SDK lokal untuk operasi massal/hapus/reset `@mupa.local`, serta menerima keterbatasan bahwa geofencing GPS berjalan di sisi client.
2. **Standar Skema Tunggal `snake_case`:** Menyetujui pembakuan seluruh koleksi Firestore & Rules ke `snake_case`.
3. **Verifikasi & Jalur Migrasi Password (`auth.users`):** Memberikan izin/hasil pengecekan format hash BCrypt dari Supabase agar dapat dilakukan uji impor **1 akun non-Admin** di Staging (Opsi 1), atau memilih mekanisme password acak unik per pengguna (Opsi 2).
4. **Pemulihan Password Hybrid:** Menyetujui penambahan fitur Ubah Password di dalam dashboard + reset acak unik oleh Admin/TU untuk `@mupa.local`, dengan tetap mempertahankan reset email pada `forgot-password.html` untuk akun ber-email asli.
5. **Penggunaan Firebase Staging Project (Spark Plan):** Menyetujui penyiapan 1 project staging terpisah (gratis Spark) untuk seluruh pengujian sebelum menyentuh `ab360new`.

---

## 9. Rekomendasi Fase Implementasi Pertama yang Paling Aman

Langkah awal yang paling aman dan nol risiko terhadap sistem produksi (`ab360new` maupun Supabase live) adalah:

1. **Verifikasi Read-Only Data Sumber Supabase (`REQUIRES VERIFICATION`):**  
   Lakukan pengecekan jumlah baris tiap tabel dan format `auth.users.encrypted_password` (BCrypt) secara *read-only* tanpa mengubah akun Admin maupun data apa pun.
2. **Siapkan 1 Firebase Staging Project Terpisah (Spark Plan) & Uji 1 Akun Non-Admin yang Disetujui:**  
   Uji `firestore.rules` (`snake_case` + Spark-compatible), `firestore.indexes.json`, impor `importUsers` BCrypt **hanya pada Staging Project terpisah menggunakan 1 akun non-Admin yang sudah disetujui** (beserta preflight collision check & pengecualian mutlak akun Admin), Secondary App, dan transaksi presensi terlebih dahulu.

---

*Dokumen revisi selesai disusun. Hanya `docs/FIREBASE_FULL_MIGRATION_PLAN.md` yang diperbarui; tidak ada kode aplikasi, rules, akun, maupun konfigurasi produksi yang diubah. Menunggu persetujuan Anda untuk melangkah ke tahap berikutnya.*
