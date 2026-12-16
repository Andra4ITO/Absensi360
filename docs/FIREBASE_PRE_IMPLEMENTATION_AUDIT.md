# FIREBASE STAGING PREPARATION & PRE-IMPLEMENTATION AUDIT — ABSENSI360

**Proyek:** `C:\Absensi360` — Sistem Presensi Digital MUPA (SMKS Muhammadiyah Pakem)  
**Target Firebase Produksi:** `ab360new`  
**Target Firebase Staging:** `ab360-staging` (project terpisah, belum dibuat)  
**Paket Target:** Firebase **Spark (Free Plan)**  
**Tanggal Audit:** 5 Desember 2026  

> [!IMPORTANT]
> **PERNYATAAN KEPATUHAN AUDIT (READ-ONLY):**  
> Audit ini disusun murni berdasarkan inspeksi berkas aktual di `C:\Absensi360`. Pada tahap ini **TIDAK ADA** migrasi data, pemanggilan `Auth.importUsers()`, pembuatan/perubahan/penghapusan akun (Firebase maupun Supabase), perubahan kode aplikasi, perubahan Firestore Rules, perubahan konfigurasi produksi, maupun deployment yang dijalankan. Kredensial rahasia (API key, token, password, private key, Service Account) sengaja tidak dicantumkan.

---

## 1. Ringkasan Kondisi Proyek

1. **Sistem Produksi Aktif:** Seluruh halaman produksi (`index.html`, `dashboard-admin.html`, `dashboard-guru.html`, `dashboard-siswa.html`, `forgot-password.html`, `reset-password.html`) saat ini **100% beroperasi di atas Supabase** (`window.SB`, `window.DB`, `window.Auth`) + `localStorage` pada sebagian fitur [dashboard-guru.js](file:///c:/Absensi360/public/js/dashboard-guru.js).
2. **Modul Firebase Terisolasi:** Berkas `firebase-*.js` sudah ada di `public/js/`, namun baru dimuat di halaman uji terisolasi `public/test-firebase.html`.
3. **Kesiapan Staging Saat Ini — BELUM SIAP LANGSUNG DIUJI:**
   - **Belum ada pemisahan konfigurasi Staging vs Produksi:** `public/js/firebase-config.js` me-hardcode `projectId: 'ab360new'`, `.firebaserc` belum memiliki alias `staging`, dan `.gitignore` belum memblokir `env.js` maupun file JSON Service Account.
   - **Konflik Adapter & Rules pada Spark Plan:** `firestore.rules` saat ini masih mengunci penulisan `profiles` (`create: false`) dan `attendance_records` (`write: false`) untuk arsitektur Cloud Functions (Blaze), sedangkan `firebase-firestore.js` memiliki sejumlah bug/ketidakcocokan serius bila langsung dihubungkan ke Dashboard Admin/Guru/Siswa (antara lain `updateProfile` menghapus field `status` untuk Admin, `createSession` memakai nama parameter `snake_case` sementara `dashboard-guru.js` mengirim `camelCase`, `createUser`/`deleteUser` belum diimplementasikan, serta belum adanya `firestore.indexes.json`).
   - **Data Live Supabase Belum Terverifikasi:** Jumlah baris aktual tabel dan format hash `encrypted_password` di `auth.users` berstatus **`BELUM DAPAT DIVERIFIKASI`** karena akses `anon` ditolak RLS (`401 permission denied`).

---

## 2. Daftar File yang Diaudit (Bagian A)

Seluruh file berikut dicari dan diperiksa langsung di `C:\Absensi360`:

| No | File / Lokasi Sebenarnya | Status | Fungsi File | Kondisi Saat Ini & Masalah Ditemukan | Risiko Jika Dipakai untuk Staging |
| :---: | :--- | :---: | :--- | :--- | :--- |
| 1 | `firebase.json` | **Ada** | Konfigurasi Hosting (`public`), `firestore.rules`, `functions`, dan Ports Emulator. | Mendefinisikan `functions` (`source: "functions"`) dan `firestore.rules`. Belum mereferensikan `firestore.indexes.json`. | Jika `firebase deploy` dijalankan tanpa `--only`, CLI akan mencoba men-deploy `functions` (gagal di Spark) dan `firestore.rules` ke project default (`ab360new`). |
| 2 | `.firebaserc` | **Ada** | Pemetaan alias project Firebase CLI. | Hanya memiliki `default` (`ab360new`) dan `legacy` (`dataabsen-aa6db`). **Tidak ada alias `staging` (`ab360-staging`).** | Risiko tinggi salah target CLI menimpa project produksi `ab360new` bila lupa menyertakan flag `--project ab360-staging`. |
| 3 | `firestore.rules` | **Ada** | Aturan keamanan Firestore aktif di repositori. | Dirancang untuk arsitektur Blaze + Cloud Functions: `profiles.create` = `false`; `attendance_sessions` read hanya Guru; `attendance_records.write` = `false`; `parking_tickets` mencantumkan field `updatedAt` (`camelCase`). | Jika di-deploy ke Staging Spark tanpa penyesuaian, fitur tambah user Admin (Secondary App) dan submit presensi siswa (`runTransaction`) akan langsung ditolak (`permission-denied`). |
| 4 | `firestore.indexes.json` | **Tidak Ada** | Definisi composite indexes Firestore. | **File belum dibuat.** | Semua query `where + orderBy` di `firebase-firestore.js` (profil, sesi guru, riwayat presensi, rekap, tiket parkir) akan gagal dengan error `failed-precondition`. |
| 5 | `public/js/firebase-config.js` | **Ada** | Konfigurasi Web App Firebase untuk browser. | Me-hardcode konfigurasi project produksi `ab360new` langsung di `window.FIREBASE_CONFIG`. Tidak ada mekanisme override staging (`window.__MUPA_ENV__`). | **Risiko Kritis:** Menguji halaman HTML yang memuat file ini akan langsung terhubung ke project produksi `ab360new`, bukan `ab360-staging`. |
| 6 | `public/js/firebase-init.js` | **Ada** | Inisialisasi Firebase Modular SDK v11.6.0 (`app`, `auth`, `db`) ke `window.FB`. | **AMAN.** Mencegah inisialisasi ganda via `getApps()` dan terisolasi dari `window.SB`/`window.DB`. | Rendah, namun memakai URL CDN `gstatic.com` v11.6.0 dan belum menyediakan helper Secondary App untuk pendaftaran user oleh Admin. |
| 7 | `public/js/firebase-auth.js` | **Ada** | Adapter `window.FirebaseAuth` (`login`, `signInWithCustomToken`, `requireRole`, `resolveSessionUser`, `logout`). | Membaca `profiles/{uid}` dari Firestore, cek `status === 'aktif'` & whitelist role. **Masalah minor:** konversi `@mupa.local` hanya `toLowerCase()` (tanpa `sanitizeId` seperti `supabase.js`), dan `requireRole` belum punya `try/catch` saat `resolveSessionUser` gagal. | Rendah jika identifier valid; perlu sinkronisasi sanitasi identifier agar konsisten dengan `supabase.js`. |
| 8 | `public/js/firebase-firestore.js` | **Ada** | Adapter `window.FirebaseDB` kompatibel `window.DB`. | **Banyak masalah ditemukan:**<br>1. `createUser`/`deleteUser` masih melempar `Error`.<br>2. `updateProfile` menghapus `role` & `status` dari `patch` **bahkan saat Admin yang memanggil**, sehingga tombol Aktifkan/Nonaktifkan user Admin gagal.<br>3. `createSession` membaca parameter `snake_case` (`data.mapel_id`, `data.kelas_nama`), sedangkan `db.js`/`dashboard-guru.js` mengirim `camelCase` (`mapelId`, `kelasNama`, `durasiMenit`).<br>4. `submitPresensi` memakai `tx.get(sesiRef)`, `tx.update(sesiRef)` (`jumlah_hadir`), dan `tx.set(attRef)` yang semuanya diblokir oleh `firestore.rules` saat ini; juga belum menyertakan field `token` untuk validasi Rules Spark.<br>5. `upsertJurusan`/`upsertMapel` belum menyimpan `status` & `kategori`.<br>6. `logActivity` menulis `actor_uid` & `actor_email`, sedangkan `schema.sql` memakai `actor_id` & `actor_nama`. | **Tinggi:** Tidak dapat langsung menggantikan `window.DB` sebelum bug signature dan field diperbaiki. |
| 9 | `public/js/firebase-error.js` | **Ada** | Pemetaan kode error Firebase Auth & Firestore ke Bahasa Indonesia (`window.FirebaseError`). | **AMAN.** Mendukung auth & firestore error codes standar. | Tidak ada risiko staging berarti. |
| 10 | `functions/index.js` (+ `functions/lib/*.js`) | **Ada** | Cloud Functions v2 (`submitPresensi`, `adminUsers`). | Memakai `firebase-functions/v2/https` (**diblokir di Spark Plan**) dan menulis field `camelCase` (`subjectIds`, `createdAt`, `expiresAt`, `sesiId`, `siswaId`, `jumlahHadir`). | **Tidak dapat di-deploy di Staging Spark Plan** dan skema `camelCase`-nya bertentangan dengan standar `snake_case`. |
| 11 | `docs/FIREBASE_FULL_MIGRATION_PLAN.md` | **Ada** | Rencana migrasi final yang telah direvisi & disetujui 5 keputusannya. | Lengkap: standar `snake_case`, Spark-only, Staging project, 3 guard `importUsers()`, pemulihan password hybrid. | Menjadi acuan utama staging. |
| 12 | `docs/FIREBASE_DATABASE_DESIGN.md` | **Ada** | Dokumen desain database Firestore lama. | **Usang / Tidak Konsisten:** Masih memakai `camelCase` (`subjectIds`, `kelasNama`, `waktuScan`, `updatedAt`, `actorUid`) yang bertentangan dengan keputusan standar `snake_case`. | Berbahaya jika pengembang memakainya sebagai acuan menggantikan `FIREBASE_FULL_MIGRATION_PLAN.md`. |
| 13 | Adapter & Modul Dashboard (`auth.js`, `db.js`, `layout.js`, `login.js`, `dashboard-admin.js`, `dashboard-guru.js`, `dashboard-siswa.js`) | **Ada** | Layer aktif & logika UI seluruh role. | `auth.js`, `db.js`, `layout.js`, `login.js`, dan `dashboard-admin.js` rapi dan terabstraksi ke `window.Auth`/`window.DB`. Namun `dashboard-guru.js` masih mengandalkan `localStorage` untuk baca sesi & daftar hadir; `dashboard-siswa.js` sudah terhubung ke `window.DB` untuk `submitPresensi` & parkir. | `dashboard-guru.js` harus dibersihkan dari `localStorage`-first agar berfungsi lintas perangkat pada staging Firestore. |
| 14 | Konfigurasi Supabase (`public/js/config.js`, `public/js/supabase.js`, `.gitignore`) | **Ada** | Konfigurasi & klien produksi Supabase (`window.SB`). | `config.js` mendukung override `window.__MUPA_ENV__`, namun `.gitignore` **belum mengabaikan `env.js`, `public/env.js`, maupun file `*service-account*.json`**. | **Risiko Kebocoran Rahasia:** File `env.js` atau kredensial Service Account staging berisiko ikut ter-commit ke Git jika `.gitignore` tidak diperketat terlebih dahulu. |

*(Catatan tambahan: Ditemukan pula `firestore.rules.draft` di root yang berbeda dengan `firestore.rules`, masih menyertakan koleksi `teacher_subjects` dan `allow create: if false` pada `profiles`).*

---

## 3. Temuan Pemisahan Staging dan Produksi (Bagian B)

1. **Kondisi Saat Ini — `PERLU PERBAIKAN` (Belum Ada Pemisahan):**
   - Belum ada file/environment terpisah untuk `ab360-staging`.
   - `public/js/firebase-config.js` hanya menyimpan satu objek statis `window.FIREBASE_CONFIG` mengarah ke `ab360new`.
   - `.firebaserc` hanya mencantumkan `default: "ab360new"` dan `legacy: "dataabsen-aa6db"`.
   - `.gitignore` belum mencantumkan pola `env.js`, `public/env.js`, `public/js/env.js`, `*service*account*.json`, `*-firebase-adminsdk-*.json`, dan `migration-checkpoint*.json`.
2. **Rancangan Pemisahan Wajib Sebelum Uji Staging:**
   - **Project Terpisah Mutlak:** Produksi tetap `ab360new`; Staging memakai project terpisah `ab360-staging` (paket Spark).
   - **Isolasi Konfigurasi Frontend Staging:** `firebase-config.js` nantinya mendukung override non-git (`window.__MUPA_ENV__.FIREBASE_CONFIG` atau `env.js` yang di-gitignore) serta banner/badge visual `[STAGING: ab360-staging]` saat berjalan di staging agar penguji sadar lingkungan yang aktif.
   - **Hard Guard `projectId` di Semua Skrip Lokal Staging:**
     - Setiap skrip Node.js staging/migrasi uji **WAJIB** membaca `projectId` dari credential Service Account dan App config lalu menjalankan assertion di baris paling awal:
       - Tolak keras (*exit code 1*) bila `projectId === 'ab360new'` atau bukan `'ab360-staging'`.
     - File Service Account `ab360-staging` dan `ab360new` disimpan di direktori lokal terpisah di luar repositori `C:\Absensi360` (mis. folder khusus admin terenkripsi/lokal), **tidak pernah di `public/` maupun Git**.

---

## 4. Temuan Firestore dan Security Rules (Bagian C)

### 4.1. Audit 9 Koleksi Firestore
Mengacu pada standar tunggal **`snake_case`** yang disetujui pada `FIREBASE_FULL_MIGRATION_PLAN.md`:

| Koleksi | Konsistensi Nama & `snake_case` | Status | Temuan Spesifik |
| :--- | :--- | :---: | :--- |
| `profiles` | `firebase-firestore.js` pakai `updated_at`, `created_at` (kecuali `subject_ids` vs `subjectIds` di docs lama) | **PERLU PERBAIKAN** | `updateProfile` di `firebase-firestore.js:L141-L147` menghapus `status` & `role` **meski pemanggilnya Admin**; `firestore.rules:L51` memblokir `allow create` untuk Secondary App; `allow list` hanya untuk Guru/Admin (cek keunikan `nis` oleh Admin sudah tercakup). |
| `jurusan` | Nama & field `kode`, `nama` cocok; field `status` belum ada di `firebase-firestore.js` | **PERLU PERBAIKAN** | `firebase-firestore.js` belum menyimpan/membaca `status` (`aktif`/`nonaktif`), dan `listJurusan` mengurutkan berdasarkan `nama` alih-alih `kode`. |
| `kelas` | `id`, `nama`, `tingkat`, `jurusan`, `rombel`, `created_at`, `updated_at` konsisten | **AMAN** | Relasi logis `profiles.kelas` wajib selalu menyimpan `kelas.nama` (bukan `kelas.id`). |
| `mapel` | Nama & `id`, `kode`, `nama`, `jurusan` cocok; `kategori` & `status` belum di `firebase-firestore.js` | **PERLU PERBAIKAN** | `firebase-firestore.js` belum menyimpan/membaca field `kategori` (`umum`/`kejuruan`) dan `status` (`aktif`/`nonaktif`). |
| `attendance_sessions` | `firebase-firestore.js` pakai `snake_case`, tapi `createSession()` membaca parameter `snake_case` sementara pemanggil di repo mengirim `camelCase` | **PERLU PERBAIKAN** | 1. Ketidakcocokan parameter di `createSession()` (`durasi_menit` vs `durasiMenit`, `kelas_nama` vs `kelasNama`).<br>2. `firestore.rules` memblokir `read` untuk siswa (**AMAN** agar token QR tidak bocor), namun `listSessionsForKelas()` di `firebase-firestore.js:L422` mencoba meng-query `attendance_sessions` sehingga akan gagal bila dipanggil oleh siswa. |
| `attendance_records` | `firebase-firestore.js` pakai `snake_case` (`sesi_id`, `siswa_id`, `waktu_scan`), sedangkan `submitPresensi.js` lama pakai `camelCase` | **PERLU PERBAIKAN** | 1. `firestore.rules:L106` masih `allow write: if false` (hanya cocok Blaze Cloud Function).<br>2. Untuk Spark: `firestore.rules` perlu mengizinkan `create` hanya bila `recordId == 'ATT_' + sesi_id + '_' + auth.uid`, `!exists(...)`, `token == get(.../attendance_sessions/$(sesi_id)).data.token`, `status == 'aktif'`, `request.time <= expires_at`, dan `kelas_nama == getUserDoc().data.kelas`.<br>3. `firebase-firestore.js` harus berhenti melakukan `tx.get(sesiRef)` dan `tx.update(sesiRef)` dari client siswa, serta menyertakan field `token` saat `create`. |
| `parking_tickets` | `firebase-firestore.js` pakai `snake_case` | **PERLU PERBAIKAN** | `firestore.rules:L122` masih mencantumkan `'updatedAt'` (`camelCase`) pada `affectedKeys().hasOnly(['status', 'waktu_keluar', 'updatedAt'])`; harus diubah ke `'updated_at'`. |
| `settings` | Dokumen tunggal `/settings/school` | **AMAN** | Field perlu diselaraskan konsisten `snake_case` (`school_lat`, `school_lng`, `parking_radius_m`, `jam_masuk`, `qr_duration_default`, `updated_at`). |
| `activity_logs` | Koleksi `activity_logs` (jamak) | **PERLU PERBAIKAN** | `firebase-firestore.js:L721-L728` menulis `actor_uid` & `actor_email`, sedangkan `schema.sql` memakai `actor_id` & `actor_nama`. `firestore.rules:L132` saat ini mengecek `actor_uid`. Perlu diselaraskan satu standar (`actor_id` atau `actor_uid`) antara adapter, migrasi, dan Rules. |

### 4.2. Evaluasi Aspek Keamanan & Query Firestore
- **Composite Indexes (`firestore.indexes.json`):** **PERLU PERBAIKAN** — File belum ada; minimal 14 composite indexes pada `profiles`, `kelas`, `mapel`, `attendance_sessions`, `attendance_records`, dan `parking_tickets` wajib dibuat sebelum uji staging.
- **Validasi Kepemilikan Data & Role (Admin, Guru, Siswa):** **PERLU PERBAIKAN** — Pada `firestore.rules` saat ini:
  - Siswa hanya boleh membaca `attendance_records` & `parking_tickets` miliknya (`siswa_id == request.auth.uid`) — **AMAN**.
  - **Temuan Penting pada `attendance_sessions` & `attendance_records`:** Rule `guru` di `attendance_sessions` (`resource.data.guru_id == request.auth.uid`) sudah membatasi update per guru pemilik (**AMAN**), tetapi `allow get, list: if isUserActive() && isGuru()` mengizinkan seorang guru membaca sesi guru lain (**AMAN** bila guru saling melihat jadwal/rekap, atau bisa diperketat ke `guru_id == auth.uid || isAdmin()`).
  - **Perlindungan Admin di Rules:** `firestore.rules:L49-L62` belum memblokir penghapusan/penonaktifan UID pada `PROTECTED_ADMIN_IDS` secara eksplisit di level Firestore Rules — disarankan ditambahkan pada revisi Rules staging.
- **Validasi Token QR, Masa Berlaku Sesi & Anti-Presensi Ganda:** **PERLU PERBAIKAN (Untuk Spark Plan)** — Saat ini terkunci di `allow write: if false` (menunggu Cloud Function Blaze). Harus dipindahkan ke `firestore.rules` (ID deterministik `ATT_{sesi_id}_{auth.uid}` + `!exists(...)` + `get(...).data.token` + `request.time <= expires_at`).
- **Risiko Akses Lintas Kelas:** **PERLU PERBAIKAN** — Di `firestore.rules` saat ini belum ada validasi `kelas_nama` pada `attendance_records.create` karena penulisan masih `false`. Saat rule Spark diaktifkan, wajib cek `get(.../attendance_sessions/$(sesi_id)).data.kelas_nama == getUserDoc().data.kelas` (atau kosong bila lintas kelas).
- **Operasi yang Masih Membutuhkan Cloud Functions (Jika Memakai Blaze):**
  1. Validasi Haversine GPS secara *server-side* (Spark terbatas pada validasi client JS).
  2. Pembuatan/penghapusan akun Auth secara atomik langsung dari tombol web browser tanpa skrip lokal Admin SDK (di Spark: create satuan pakai Secondary App non-atomik, hapus permanen Auth pakai skrip Admin SDK lokal / Console).

---

## 5. Temuan Migrasi Auth dan Perlindungan Admin (Bagian D)

| Aspek Audit Auth | Status | Temuan & Ketentuan Pengamanan |
| :--- | :---: | :--- |
| **Pemetaan UID Supabase → Firebase** | **AMAN (Secara Rancangan)** | UUID Supabase v4 (36 karakter) valid digunakan sebagai custom `uid` di Firebase Auth (`importUsers` / `createUser`), menjaga ikatan 1:1 ke seluruh koleksi. |
| **Pemetaan Email, Role, & Status** | **PERLU PERBAIKAN** | Email `@mupa.local` di `firebase-auth.js` perlu menerapkan `sanitizeId()` identik dengan `supabase.js` agar tidak gagal jika ada spasi/karakter khusus. Role & status tetap diambil otoritatif dari `/profiles/{uid}`. |
| **Ketersediaan & Format Hash BCrypt Supabase** | **BELUM DAPAT DIVERIFIKASI** | Tidak dapat dibaca via REST `anon`. Format `auth.users.encrypted_password` (`$2a$`/`$2b$`/`$2y$`) dan jumlah akun eksak wajib diverifikasi secara read-only oleh pemilik proyek sebelum menyiapkan payload impor. |
| **Rencana `Auth.importUsers()` & Bahaya Overwrite** | **PERLU PERBAIKAN** | `Auth.importUsers()` **tidak memeriksa duplikasi UID/email** dan langsung **menimpa akun existing dengan `uid` yang sama** (atau membuat email ganda bila `uid` berbeda). Skrip impor belum dibuat di repositori. |
| **3 Pengaman Mutlak Impor Auth** | **PERLU PERBAIKAN (Wajib Diimplementasikan di Skrip)** | 1. **Hard Abort Collision Check:** Baca `auth.listUsers()` target sebelum impor; abort otomatis jika ada 1 saja tabrakan `uid` atau `email`.<br>2. **Allowlist Non-Admin Eksplisit:** Hanya mengizinkan daftar UID/email terverifikasi ber-role `guru` atau `siswa` dari `public.profiles`.<br>3. **Pengecualian Mutlak Seluruh Akun Admin:** Filter keras + assertion menolak batch jika mengandung `role === 'admin'`, UID `PROTECTED_ADMIN_IDS`, atau `admin@mupa.local`. |
| **Idempotensi & Pencatatan Hasil Migrasi** | **PERLU PERBAIKAN** | Wajib ada log audit migrasi terstruktur (JSON/CSV di luar `public/` & tanpa password/hash) yang mencatat `uid`, `role`, `status_hasil`, `timestamp`, serta *checkpoint* agar dapat dilanjutkan dan diaudit tanpa mengulang akun yang sudah sukses (berkat preflight check). |

---

## 6. Temuan Kompatibilitas Firebase Spark Plan

1. **Kuota Gratis Spark Plan:**
   - **Authentication:** Unlimited untuk login Email/Password.
   - **Firestore:** 50.000 reads/hari, 20.000 writes/hari, 20.000 deletes/hari, 1 GiB storage.
   - **Hosting:** 10 GB storage, 360 MB/hari transfer.
   - **Cloud Functions:** **Tidak tersedia di Spark (`BLOCKED`)** — kode di `functions/` tidak boleh di-deploy selama target Spark.
2. **Risiko Boros Kuota Reads di Adapter / Dashboard:**
   - `dashboard-admin.js` memuat penuh `listProfiles()`, `listKelas()`, `listJurusan()`, `listMapel()`, `listRecordsByTanggal()` tiap `refreshAll()`. Untuk ~500–1.000 siswa, 1 refresh memakan ~500–1.000 reads, masih aman (< 20% kuota harian untuk beberapa kali buka), **asalkan** tidak memasang listener `onSnapshot` global pada koleksi besar.
   - `dashboard-siswa.js` tidak boleh memanggil `listProfiles()` penuh; cukup membaca profilnya sendiri + `attendance_records` miliknya + `parking_tickets` miliknya (**AMAN**, hemat kuota).

---

## 7. Daftar Risiko Kritis

1. **Risiko Kritis #1 — Salah Target Project ke Produksi (`ab360new`):** Karena `firebase-config.js` dan `.firebaserc` langsung menunjuk `ab360new` tanpa konfigurasi staging dan tanpa `projectId` guard, pengujian langsung bisa mengotori atau menimpa project produksi.
2. **Risiko Kritis #2 — Overwrite Akun Admin oleh `Auth.importUsers()`:** Jika skrip impor dijalankan tanpa preflight collision check + allowlist non-Admin + eksklusi Admin, akun Admin yang sudah ada ber-UID sama bisa tertimpa.
3. **Risiko Kritis #3 — Kegagalan Operasional Admin & Siswa pada Adapter `firebase-firestore.js`:** Bug `updateProfile` (menghapus `status`), `createSession` (`snake_case` vs `camelCase`), dan `submitPresensi` (diblokir Rules) akan memecahkan fitur inti jika adapter langsung dipasang tanpa perbaikan.
4. **Risiko Kritis #4 — Kebocoran Kredensial Lokal ke Git:** `.gitignore` saat ini belum mengabaikan `env.js`, `public/env.js`, dan `*service*account*.json`.
5. **Risiko Kritis #5 — GPS Client-Side Bypass (Trade-off Spark):** Validasi radius 100m hanya berjalan di browser; wajib dipahami bahwa keamanan utama presensi kelas bergantung pada token QR dinamis di kelas fisik.

---

## 8. Checklist Persiapan Project Staging Spark (`ab360-staging`) (Bagian E)

*(Jangan dieksekusi pada tahap audit ini; disiapkan sebagai panduan langkah demi langkah setelah disetujui)*

### A. Tindakan Manual oleh Pemilik Proyek (Firebase Console)
- [ ] Buat project Firebase baru terpisah bernama `ab360-staging` (**Spark / Free Plan**, JANGAN aktifkan billing).
- [ ] Aktifkan **Authentication** → Sign-in method: **Email/Password**.
- [ ] Buat **Cloud Firestore Database** pada mode produksi (lalu akan diisi Rules staging) di region Asia Tenggara (`asia-southeast2` Jakarta / `asia-southeast1` Singapura).
- [ ] Daftarkan 1 Web App pada `ab360-staging` untuk mendapatkan konfigurasi publik staging (`apiKey`, `authDomain`, `projectId: "ab360-staging"`, dll.) — disimpan **hanya** di file `env.js` lokal ter-gitignore, bukan mengganti `firebase-config.js` produksi.
- [ ] Unduh 1 Service Account key khusus `ab360-staging` untuk skrip Admin SDK lokal — simpan **di luar folder `C:\Absensi360`** (atau di folder yang terblokir `.gitignore`), dilarang masuk `public/` atau Git.
- [ ] Verifikasi read-only pada Supabase oleh pemilik proyek: jumlah baris tiap tabel + konfirmasi format hash BCrypt `auth.users.encrypted_password` (`$2a$`/`$2b$`/`$2y$`).

### B. Penyiapan Konfigurasi, Rules, & Indexes Staging
- [ ] Perbarui `.gitignore` agar memblokir `env.js`, `public/env.js`, `public/js/env.js`, `*-adminsdk-*.json`, `*service*account*.json`, dan `migration-checkpoint*.json`.
- [ ] Tambahkan alias `"staging": "ab360-staging"` ke `.firebaserc` (tanpa mengubah `"default": "ab360new"`).
- [ ] Siapkan `firestore.indexes.json` berisi 14+ composite indexes yang dibutuhkan `firebase-firestore.js` dan deploy **hanya ke `ab360-staging`**.
- [ ] Siapkan rancangan `firestore.rules` versi Spark `snake_case` (mengizinkan Secondary App create `profiles` non-Admin, mengizinkan transaksi presensi `ATT_{sesi_id}_{uid}`, memperbaiki `updated_at`, melindungi `PROTECTED_ADMIN_IDS`) dan deploy **hanya ke `ab360-staging`** (JANGAN ubah Rules `ab360new`).
- [ ] Buat konfigurasi staging lokal aplikasi (`env.js` non-Git) yang memvalidasi `projectId === 'ab360-staging'`.

### C. Pengujian Fungsionalitas Wajib di Staging (`ab360-staging`)
- [ ] **Uji Impor 1 Akun Non-Admin yang Disetujui:** Jalankan skrip `importUsers()` BCrypt ke `ab360-staging` dengan 3 Hard Guards aktif (preflight collision check + allowlist non-Admin + eksklusi mutlak Admin) hanya untuk **1 akun uji non-Admin** yang disetujui; verifikasi `uid` cocok dan login password lama berhasil.
- [ ] **Uji Login 3 Role:** Login akun uji Admin staging, Guru staging, dan Siswa staging; verifikasi routing & isolasi akses masing-masing dashboard.
- [ ] **Uji Secondary Firebase App:** Di Dashboard Admin staging, tambah 1 guru baru dan 1 siswa baru → verifikasi sesi Admin tidak logout, profil tersimpan dengan field `snake_case`, dan akun baru bisa login.
- [ ] **Uji Data Kelas & Mapel:** Verifikasi 6 jurusan (`DPIB`, `ANIMASI`, `TKRO`, `TSM`, `PBS`, `RPL`), tambah/edit/nonaktifkan jurusan, mapel Umum & Kejuruan (`subject_ids`), serta penyimpanan `profiles.kelas` memakai `kelas.nama`.
- [ ] **Uji QR Presensi & Pencegahan Presensi Ganda:** Guru staging membuka sesi QR → Siswa staging scan QR → dokumen `ATT_{sesi_id}_{uid}` tercatat; uji scan ulang kedua kali ditolak (`already-exists` / `!exists` Rules); uji scan kelas berbeda ditolak; uji QR lewat `expires_at` ditolak `request.time`.
- [ ] **Uji GPS & Geofence:** Pastikan `#parking-map`, radius 100m, tombol refresh GPS, buat tiket parkir, dan checkout tiket parkir berfungsi normal.
- [ ] **Uji Password Recovery:** Uji Ubah Password dari dalam dashboard untuk akun `@mupa.local`, reset unik acak oleh Admin via skrip lokal, dan `sendPasswordResetEmail` pada `forgot-password.html` memakai 1 akun email asli uji (serta pesan arahan Admin/TU bila input `@mupa.local`/NIS).
- [ ] **Uji Batasan Spark Plan:** Pantau tab *Firestore Usage* di Console `ab360-staging` selama simulasi E2E; pastikan 0 error `resource-exhausted`, 0 Cloud Function calls, dan konsumsi harian < 20% batas Spark.

---

## 9. Daftar Pekerjaan yang Belum Siap (Blocker Sebelum Uji Staging)

1. Pembuatan project `ab360-staging` (Spark Plan) & penyediaan kredensial staging oleh pemilik proyek.
2. Verifikasi read-only jumlah data Supabase & format hash BCrypt `auth.users.encrypted_password`.
3. Penambahan proteksi `.gitignore` untuk `env.js` & file Service Account JSON.
4. Penambahan alias `staging` di `.firebaserc` & dukungan override staging pada `firebase-config.js` (dengan validasi tolak `ab360new` pada skrip staging).
5. Pembuatan file `firestore.indexes.json`.
6. Revisi `firestore.rules` untuk kompatibilitas penuh Spark Plan & penyeragaman `snake_case`.
7. Perbaikan 6 masalah pada `public/js/firebase-firestore.js` (`createUser` Secondary App, `deleteUser` nonaktif, `updateProfile` untuk Admin, `createSession` parameter mismatch, `submitPresensi` Spark Rules + `token`, `jurusan.status`, `mapel.kategori/status`, `activity_logs` fields).
8. Penghapusan ketergantungan utama `localStorage` pada `dashboard-guru.js` agar sesi & kehadiran tersinkron di Firestore.
9. Pembuatan skrip lokal `importUsers()` ber-3 Hard Guards dan skrip migrasi idempoten (di luar `public/`).
10. Implementasi fitur Ubah Password in-dashboard & pembaruan `forgot-password.html` (hybrid `@mupa.local` vs email asli).

---

## 10. Rekomendasi Urutan Implementasi Bertahap (JANGAN DIKERJAKAN SEBELUM DISETUJUI)

1. **Langkah 1 — Pengamanan Repositori & Persiapan Lingkungan Staging:** Perbarui `.gitignore`, tambah alias `staging` di `.firebaserc`, siapkan mekanisme konfigurasi staging terisolasi + `projectId` guard (`tolak ab360new` pada skrip uji), setelah pemilik proyek membuat project `ab360-staging`.
2. **Langkah 2 — Verifikasi Data & Hash Sumber (Read-Only):** Audit jumlah baris tabel Supabase dan verifikasi format BCrypt `auth.users` secara read-only.
3. **Langkah 3 — Penyelarasan Skema & Rules Staging (`snake_case` + Spark):** Buat `firestore.indexes.json` dan perbarui `firestore.rules` **khusus untuk di-deploy ke `ab360-staging`**.
4. **Langkah 4 — Perbaikan Adapter (`firebase-firestore.js`, `firebase-auth.js`, `firebase-init.js`):** Terapkan Secondary App, perbaiki bug `updateProfile`/`createSession`/`submitPresensi`, dan samakan field `snake_case`.
5. **Langkah 5 — Skrip Impor Uji (1 Akun Non-Admin) & Uji Migrasi Data ke Staging:** Uji `importUsers()` dengan 3 Hard Guards hanya untuk **1 akun non-Admin yang disetujui** dan migrasi sampel/master data ke `ab360-staging`.
6. **Langkah 6 — Uji Integrasi Dashboard Admin, Guru, Siswa & Pemulihan Password di Staging:** Jalankan seluruh checklist Bagian 8C di `ab360-staging`.
7. **Langkah 7 — Evaluasi Hasil Uji & Persetujuan Cutover ke `ab360new`:** Hanya setelah Staging 100% lulus dan pemilik proyek memberi persetujuan eksplisit, barulah migrasi penuh dan cutover ke `ab360new` dijadwalkan (dengan Supabase tetap aktif sebagai cadangan).

---

## 11. Pernyataan Eksplisit Non-Eksekusi

Dokumen ini merupakan **audit dan persiapan dokumentasi semata**:
- Tidak ada kode aplikasi (`.js`, `.html`, `.css`) yang diubah.
- Tidak ada Firestore Rules atau `firestore.indexes.json` yang diubah atau di-deploy.
- Tidak ada project Firebase baru yang dibuat oleh agen.
- Tidak ada migrasi data, pemanggilan `Auth.importUsers()`, pembuatan/penghapusan akun, atau perubahan akun Admin (`ab360new` maupun Supabase) yang dijalankan.
- Tidak ada konfigurasi produksi Firebase maupun Supabase yang diubah atau dihapus.

---

*Audit selesai. Saya berhenti di sini dan menunggu tinjauan serta persetujuan Anda sebelum memulai Langkah 1.*
