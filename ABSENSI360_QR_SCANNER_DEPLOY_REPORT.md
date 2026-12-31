# Laporan Deployment Perbaikan Kamera QR Scanner — Absensi360

**Tanggal:** 23 Desember 2026  
**Direktori Proyek:** `C:\Absensi360`  
**Firebase Project:** `ab360new`  
**URL Produksi:** `https://ab360new.web.app`  

---

## 1. Status Backup Sebelum Deploy

Seluruh file terkait perbaikan kamera QR dicadangkan ulang dengan timestamp sebelum deploy tanpa menimpa backup perbaikan sebelumnya:

**Backup sebelum perbaikan (dipertahankan utuh):**
- `backup/dashboard-siswa.html.before-scanner-fix` (`33544` byte)
- `backup/dashboard-siswa.js.before-scanner-fix` (`115489` byte)
- `backup/theme.css.before-scanner-fix` (`3112` byte)

**Backup terbaru sebelum deploy (`20261223_105623`):**
- `backup/dashboard-siswa.html.before-scanner-deploy-20261223_105623` (`34003` byte)
- `backup/dashboard-siswa.js.before-scanner-deploy-20261223_105623` (`119602` byte)
- `backup/theme.css.before-scanner-deploy-20261223_105623` (`3707` byte)

---

## 2. Hasil Pemeriksaan Sebelum Deploy

- **Direktori kerja aktif:** `C:\Absensi360`
- **Konfigurasi Firebase (`.firebaserc` & `firebase.json`):**
  - Default project: `ab360new`
  - Hosting directory: `public` (`cleanUrls: true`)
- **Kelengkapan file target & aset:**
  - `public/dashboard-siswa.html` (`34003` byte) — tersedia
  - `public/js/dashboard-siswa.js` (`119602` byte) — tersedia
  - `public/css/theme.css` (`3707` byte) — tersedia
  - `public/assets/Background1.jpeg` (`3189123` byte) — tersedia
- **Pemeriksaan sintaks JavaScript (`node --check` seluruh `.js` di `public`):**
  - `TOTAL_JS=17 BAD=0` (seluruh 17 file JS valid tanpa error sintaks).
- **Status Git (`git status --short`):**
  - Modified (`M`): `public/css/theme.css`, `public/dashboard-guru.html`, `public/dashboard-siswa.html`, `public/index.html`, `public/js/dashboard-admin.js`, `public/js/dashboard-guru.js`, `public/js/dashboard-siswa.js`, `public/js/db.js`, `public/js/layout.js`
  - Untracked (`??`): `public/assets/Background1.jpeg`
  - Tidak ada perubahan tak terduga di luar cakupan deploy.

---

## 3. Hasil Deployment

- **Perintah:** `npx.cmd firebase-tools deploy --only hosting --project ab360new`
- **Firebase Project:** `ab360new`
- **Status Deploy:** `Deploy complete!` (exit code `0`)
- **Jumlah File Hosting:** `43` file ditemukan di folder `public`
- **Jumlah File Diunggah:** `3` file baru/diperbarui diunggah ke versi rilis (`uploading new files [1/3]` hingga `upload complete`)
- **Hosting URL:** `https://ab360new.web.app`

---

## 4. Hasil Verifikasi URL & Aset Live

Pengujian HTTP langsung (`cache: 'no-store'`) dan perbandingan SHA-256 terhadap file lokal:

| URL | HTTP Status | Ukuran (byte) | Kesesuaian Konten (`MATCH`) | Penanda Terverifikasi |
|---|---|---|---|---|
| `https://ab360new.web.app/` | `200` | `7399` | `MATCH=true` | Halaman utama / login |
| `https://ab360new.web.app/dashboard-siswa.html` | `200` | `34003` | `MATCH=true` | `qr-reader-frame` (`HAS_FRAME=true`) |
| `https://ab360new.web.app/dashboard-siswa` | `200` | `34003` | `MATCH=true` | Clean URL aktif |
| `https://ab360new.web.app/js/dashboard-siswa.js` | `200` | `119602` | `MATCH=true` | `computeResponsiveQrBox` (`HAS_QRBOX_FN=true`) |
| `https://ab360new.web.app/css/theme.css` | `200` | `3707` | `MATCH=true` | `#qr-reader-frame` (`HAS_QR_CSS=true`) |
| `https://ab360new.web.app/assets/Background1.jpeg` | `200` | `3189123` | `MATCH=true` | `image/jpeg` tersedia |
| `https://ab360new.web.app/js/firebase-config.js` | `200` | `1007` | — | `HAS_AB360NEW=true` |

---

## 5. Hasil Pemeriksaan Error Browser

- Pemeriksaan headless Edge pada `https://ab360new.web.app/dashboard-siswa.html` (terarah ke `https://ab360new.web.app/dashboard-siswa`):
  - `badResponses`: `[]` (`0` HTTP error `>= 400`)
  - `failedReqs`: `[]` (`0` network error)
  - `consoleErrors`: `[]` (`0` console error)
  - `pageErrors`: `[]` (`0` uncaught exception)
- **Catatan:** Pengujian pemindaian kamera langsung dengan akun siswa produksi terautentikasi di `https://ab360new.web.app` belum dijalankan secara otomatis agar tidak menyentuh akun/sesi produksi, dan siap diuji manual menggunakan perangkat HP/laptop.

---

## 6. Konfirmasi Ruang Lingkup & Keamanan

Deploy ini **hanya menyentuh Firebase Hosting** (`--only hosting --project ab360new`). Tidak ada perubahan pada:
- Database Supabase maupun SQL / migrasi.
- Firebase Authentication, akun Admin/Guru/Siswa, password, email, UID, maupun role.
- Firestore Rules, Cloud Functions, API Key, maupun konfigurasi GPS dan lokasi sekolah.
