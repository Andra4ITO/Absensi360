# AUDIT & RENCANA PEMULIHAN ABSENSI360 KE SATU BACKEND STABIL (SUPABASE)

- **Proyek:** `C:\Absensi360`
- **Status Saat Ini:** **TAHAP 1 SELESAI (Audit Read-Only & Rencana Tahap 2)** — **Belum ada file kode yang dipulihkan/diubah atau di-deploy; menunggu persetujuan sebelum masuk Tahap 3.**
- **Backend Stabil Terakhir:** **Supabase (`pxgpwmseazppgrtnxxfh`)** — Auth + Postgres + RLS + RPC + Edge Function `admin-users`.

---

## 1. Ringkasan Audit (TAHAP 1)

Sebelum perubahan **Fase 1** dan **Fase 2**, seluruh sistem Absensi360 (**Admin, Guru, Siswa, serta Lupa/Reset Password**) berjalan konsisten di atas **satu backend tunggal: Supabase (`pxgpwmseazppgrtnxxfh`)**.

Saat ini terjadi **perpecahan backend antarhalaman** akibat penerapan Fase 2 sebelum Fase 3:
- **Halaman Login, Lupa/Reset Password, dan Dashboard Admin** (`index.html`, `login.js`, `dashboard-admin.html`, `dashboard-admin.js`, `forgot-password.html`, `reset-password.html`) sudah dialihkan ke **Firebase (`ab360new`)**.
- **Dashboard Guru & Dashboard Siswa** (`dashboard-guru.html`, `dashboard-guru.js`, `dashboard-siswa.html`, `dashboard-siswa.js`) serta **lapisan inti Supabase** (`supabase.js`, `db.js`, `auth.js`, `config.js`) **masih 100% memakai Supabase**.
- Dampak konflik saat ini: Guru atau Siswa yang login di `index.html` (Firebase) diarahkan ke dashboard yang masih mengecek sesi **Supabase** (sehingga langsung tertendang kembali ke `/`), sementara Admin yang masuk lewat Firebase tidak memiliki sesi Supabase jika perlu mengakses data lama di Supabase.

Probe *read-only* juga mengonfirmasi bahwa backend **Supabase (`pxgpwmseazppgrtnxxfh`) tetap aktif dan utuh** (`auth/v1/health` → `200`, `rest/v1/jurusan` tanpa token → `401` sesuai proteksi RLS/JWT).

---

## 2. Perbandingan Kondisi Backup vs File Aktif

### 2.1. Halaman & Skrip yang Terdampak Fase 2 (Sumber Konflik Dual-Backend)

| File Aktif Saat Ini | Backend Aktif Saat Ini | Backup Pra-Fase 2 (`backup/`) | Backend pada Backup | Perbandingan |
| :--- | :---: | :--- | :---: | :--- |
| [public/index.html](file:///C:/Absensi360/public/index.html) | Firebase | [index-before-fase2.html](file:///C:/Absensi360/backup/index-before-fase2.html) | **Supabase** | Berbeda (6.852 → 6.995 byte); tag `<script>` diubah dari `supabase-js`/`supabase.js`/`db.js`/`auth.js` ke `firebase-*.js` ESM. |
| [public/js/login.js](file:///C:/Absensi360/public/js/login.js) | Firebase (ESM `window.Auth`) | [login-before-fase2.js](file:///C:/Absensi360/backup/login-before-fase2.js) | **Supabase** (`window.Auth`) | Berbeda (2.584 → 3.124 byte); ditambahkan wrapper `document.readyState` dan handler `pageshow` untuk ESM module. |
| [public/dashboard-admin.html](file:///C:/Absensi360/public/dashboard-admin.html) | Firebase | [dashboard-admin-before-fase2.html](file:///C:/Absensi360/backup/dashboard-admin-before-fase2.html) | **Supabase** | Berbeda (1.434 → 1.538 byte); skrip loader dialihkan dari Supabase ke Firebase ESM. |
| [public/js/dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js) | Terikat ke `dashboard-admin.html` | [dashboard-admin-before-fase2.js](file:///C:/Absensi360/backup/dashboard-admin-before-fase2.js) | **Supabase** | Berbeda (49.816 → 52.141 byte); versi aktif menambahkan input `#u-password` pada modal Tambah Guru/Siswa, pemblokiran edit role `admin` di modal, inisialisasi `startAdmin()`, serta penyesuaian pesan hapus/nonaktifkan. |
| [public/forgot-password.html](file:///C:/Absensi360/public/forgot-password.html) | Firebase | [forgot-password-before-fase2.html](file:///C:/Absensi360/backup/forgot-password-before-fase2.html) | **Supabase** | Berbeda (3.614 → 4.088 byte); diubah dari `window.SB.client.auth.resetPasswordForEmail` ke `window.FirebaseAuth.sendPasswordReset`. |
| [public/reset-password.html](file:///C:/Absensi360/public/reset-password.html) | Firebase | [reset-password-before-fase2.html](file:///C:/Absensi360/backup/reset-password-before-fase2.html) | **Supabase** | Berbeda (4.960 → 5.404 byte); diubah dari `window.SB.client.auth.onAuthStateChange` / `updateUser` ke `verifyResetCode` / `confirmResetPassword`. |

### 2.2. Halaman & Skrip Supabase Inti (Tidak Berubah Selama Fase 1–2)

| File | Status Saat Ini | Hasil Pemeriksaan |
| :--- | :---: | :--- |
| [public/js/supabase.js](file:///C:/Absensi360/public/js/supabase.js) | **Utuh (Supabase)** | Memetakan `identifierToEmail` (`admin` → `admin@mupa.local`, NIS/NIP → `<id>@mupa.local`, email asli langsung) dan `signInWithPassword`. Zero referensi Firebase. |
| [public/js/db.js](file:///C:/Absensi360/public/js/db.js) | **Utuh (Supabase)** | Memanggil Supabase REST, RPC (`submit_presensi`, `get_session_attendees`, `log_activity`), dan Edge Function `admin-users` untuk `createUser`/`deleteUser`. Zero referensi Firebase. |
| [public/js/auth.js](file:///C:/Absensi360/public/js/auth.js) | **Utuh (Supabase + Guard Bridge Nonaktif)** | Memakai `window.SB.signIn`, `window.SB.getUser()`, dan `window.DB.getProfile()`. Berisi helper opsional `exchangeAuthBridge()`, namun aman **terlewati otomatis (`return null`)** selama skrip Firebase tidak dimuat di halaman produksi (`hasFbAuth === false && hasRawFb === false`). Tetap memiliki catatan minor: saat login akun berstatus `nonaktif` ([auth.js:121-125](file:///C:/Absensi360/public/js/auth.js#L121-L125)), `await logout()` memicu redirect ke `/` sebelum pesan error tampil di `login.js` *(perlu dicermati saat uji Tahap 3)*. |
| [public/dashboard-guru.html](file:///C:/Absensi360/public/dashboard-guru.html) & [dashboard-guru.js](file:///C:/Absensi360/public/js/dashboard-guru.js) | **Utuh (Supabase)** | Memuat `@supabase/supabase-js@2`, `supabase.js`, `db.js`, `auth.js`, `layout.js`. Zero referensi Firebase. |
| [public/dashboard-siswa.html](file:///C:/Absensi360/public/dashboard-siswa.html) & [dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js) | **Utuh (Supabase)** | Memuat `@supabase/supabase-js@2`, `supabase.js`, `db.js`, `auth.js`, `layout.js`. Zero referensi Firebase. |

### 2.3. Modul & Konfigurasi Firebase dari Fase 1 (`*-before-fase1*`)
Ketujuh file di bawah berubah pada Fase 1 (plus `firestore.indexes.json` baru) dan **tidak dimuat oleh halaman produksi** apabila halaman Fase 2 dikembalikan ke Supabase (hanya `public/test-firebase.html` yang memuat Firebase):
- [firebase-config.js](file:///C:/Absensi360/public/js/firebase-config.js) vs [firebase-config-before-fase1.js](file:///C:/Absensi360/backup/firebase-config-before-fase1.js)
- [firebase-init.js](file:///C:/Absensi360/public/js/firebase-init.js) vs [firebase-init-before-fase1.js](file:///C:/Absensi360/backup/firebase-init-before-fase1.js)
- [firebase-auth.js](file:///C:/Absensi360/public/js/firebase-auth.js) vs [firebase-auth-before-fase1.js](file:///C:/Absensi360/backup/firebase-auth-before-fase1.js)
- [firebase-firestore.js](file:///C:/Absensi360/public/js/firebase-firestore.js) vs [firebase-firestore-before-fase1.js](file:///C:/Absensi360/backup/firebase-firestore-before-fase1.js)
- [firebase-error.js](file:///C:/Absensi360/public/js/firebase-error.js) vs [firebase-error-before-fase1.js](file:///C:/Absensi360/backup/firebase-error-before-fase1.js)
- [firestore.rules](file:///C:/Absensi360/firestore.rules) vs [firestore-before-fase1.rules](file:///C:/Absensi360/backup/firestore-before-fase1.rules)
- [firebase.json](file:///C:/Absensi360/firebase.json) vs [firebase-before-fase1.json](file:///C:/Absensi360/backup/firebase-before-fase1.json)
- [firestore.indexes.json](file:///C:/Absensi360/firestore.indexes.json) *(baru dibuat di Fase 1)*

### 2.4. Temuan Teknis Penting: Input Password pada Modal Tambah Guru/Siswa (`dashboard-admin.js` & `admin-users`)
- Pada [dashboard-admin-before-fase2.js](file:///C:/Absensi360/backup/dashboard-admin-before-fase2.js), modal Tambah Guru/Siswa **tidak memiliki** kolom Password Awal, sehingga `DB.createUser()` mengirim payload tanpa `password`.
- Sementara itu, di [supabase/functions/admin-users/index.ts](file:///C:/Absensi360/supabase/functions/admin-users/index.ts#L116-L134), jika `body.password` tidak dikirim, server menghasilkan **password acak 24-byte (`generateInternalSecretPassword(24)`) yang tidak ditampilkan ke Admin maupun pengguna**, sedangkan jika `body.password` (`>= 6` karakter) dikirim, server langsung memakai password tersebut untuk akun `signInWithPassword`!
- **Kesimpulan Audit:** Memulihkan `dashboard-admin-before-fase2.js` memang mengembalikan kondisi persis sebelum Fase 2, **namun** untuk pembuatan akun Guru/Siswa baru agar bisa login dengan `NIP/NIS + password`, tetap mempertahankan input `#u-password` opsional/wajib (kompatibel penuh dengan `db.js` baris 112–114: `if (data.password) body.password = data.password;`) perlu menjadi keputusan sadar di Tahap 3.

---

## 3. Rencana Pemulihan Satu Backend (TAHAP 2 — Menunggu Persetujuan)

Karena **Supabase (`pxgpwmseazppgrtnxxfh`)** adalah backend tunggal terakhir yang stabil, mempertahankan seluruh akun Admin lama (UID, email, password, role, `PROTECTED_ADMIN_IDS`), dan masih aktif dipakai oleh Dashboard Guru & Siswa, rencana pemulihannya adalah:

### 3.1. Ruang Lingkup Pemulihan File (Hanya Setelah Disetujui)
1. **Pulihkan 6 File Fase 2 ke Baseline Supabase (`backup/*-before-fase2.*`):**
   - `backup/index-before-fase2.html` → `public/index.html`
   - `backup/login-before-fase2.js` → `public/js/login.js`
   - `backup/dashboard-admin-before-fase2.html` → `public/dashboard-admin.html`
   - `backup/dashboard-admin-before-fase2.js` → `public/js/dashboard-admin.js` *(dengan opsi mempertahankan field `#u-password` agar `admin-users` dapat menetapkan password login Guru/Siswa baru secara eksplisit, atau murni identik backup bila diminta)*
   - `backup/forgot-password-before-fase2.html` → `public/forgot-password.html`
   - `backup/reset-password-before-fase2.html` → `public/reset-password.html`
2. **Penanganan File Fase 1 & Arsip Firebase:**
   - Pulihkan [firebase.json](file:///C:/Absensi360/firebase.json), [firestore.rules](file:///C:/Absensi360/firestore.rules), dan file `public/js/firebase-*.js` dari `backup/*-before-fase1.*` bila diinginkan agar kondisi kode identik 100% sebelum Fase 1 & Fase 2, **tanpa menghapus** `public/js/firebase-*.js`, `firebase.json`, `firestore.indexes.json`, project Firebase `ab360new`, maupun folder `backup/`.
3. **Pengecekan Integritas Alur Auth Supabase (`public/js/auth.js` & `public/js/login.js`):**
   - Pastikan **tidak ada** halaman produksi (`index.html`, `dashboard-admin.html`, `dashboard-guru.html`, `dashboard-siswa.html`, `forgot-password.html`, `reset-password.html`) yang memuat skrip Firebase atau mencampur dua backend.
   - Pastikan alur akun `nonaktif` pada `auth.js` tidak memblokir tampilan pesan error di `login.js` (mis. gunakan `window.SB.signOut()` tanpa redirect paksa saat `resolveSessionUser()` dipanggil dari halaman login, sedangkan `requireRole()` tetap redirect ke `/`).
4. **Tidak Mengubah Data/Akun & Tidak Memperkenalkan Auth Lokal Baru:**
   - Zero SQL, zero reset database, zero modifikasi akun Admin/Guru/Siswa di Supabase, zero server autentikasi baru.

### 3.2. Kriteria Pengujian Nyata pada Tahap 3 (Setelah Pemulihan)
Sesuai aturan (*"Jangan menyatakan login berhasil jika hanya diuji menggunakan mock"*):
- Jalankan aplikasi di server lokal `http://localhost:3000` terhubung langsung ke Supabase `pxgpwmseazppgrtnxxfh` dan uji langsung di browser (Chrome/Edge):
  1. Login Admin (`admin` + password Admin asli) → masuk ke `/dashboard-admin.html`, data profil/kelas/jurusan/mapel/rekap lama tampil utuh.
  2. Login Guru (NIP + password Guru asli) → masuk ke `/dashboard-guru.html`.
  3. Login Siswa (NIS + password Siswa asli) → masuk ke `/dashboard-siswa.html`.
  4. Percobaan password salah → ditolak dengan pesan error jelas.
  5. Percobaan akun `nonaktif` (jika ada di data uji/eksisting tanpa merusak akun aktif) → ditolak.
  6. Uji guard role lintas dashboard (akses `/dashboard-admin.html` memakai sesi Siswa/Guru, dst.) → ditolak & diarahkan ke dashboard role masing-masing.
  7. Refresh (`F5`) setelah login di setiap dashboard → sesi tetap bertahan.
  8. Akses langsung `/dashboard-admin.html`, `/dashboard-guru.html`, `/dashboard-siswa.html` tanpa login → diarahkan kembali ke `/`.
  9. Klik **Keluar / Logout** → sesi Supabase berakhir, refresh tidak masuk kembali ke dashboard.

---

## 4. Konfirmasi yang Diperlukan Sebelum Memulai Tahap 3

Sesuai **ATURAN BERHENTI**, audit berhenti di sini tanpa memulihkan atau mengedit file apa pun. Sebelum menjalankan Tahap 3, mohon konfirmasi Anda atas 2 poin berikut:
1. Apakah **6 file Fase 2** (`index.html`, `login.js`, `dashboard-admin.html`, `dashboard-admin.js`, `forgot-password.html`, `reset-password.html`) serta **7 file Fase 1** (`*-before-fase1*`) boleh dipulihkan ke kondisi persis sebelum Fase 1 & Fase 2?
2. Untuk [dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js) pada modal **Tambah Guru/Siswa**: apakah ingin dikembalikan persis seperti `dashboard-admin-before-fase2.js` (tanpa input password), atau tetap menyertakan input **Password Awal** agar Admin bisa langsung menetapkan password login bagi Guru/Siswa baru saat memanggil Edge Function `admin-users`?
