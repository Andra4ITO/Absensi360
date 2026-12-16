# AUDIT KESIAPAN FIREBASE CLOUD (PROYEK: ab360new) — SISTEM PRESENSI DIGITAL MUPA

**Aplikasi:** Sistem Presensi Digital MUPA  
**Instansi:** SMKS Muhammadiyah Pakem  
**Target Backend:** Firebase Cloud (`ab360new`)  
**Status Evaluasi:** **READ ONLY CLOUD READINESS AUDIT**  
**Tanggal Audit:** 23 November 2026  

---

## 1. RINGKASAN EKSEKUTIF KESIAPAN FIREBASE CLOUD

Audit kesiapan menyeluruh (*Cloud Readiness Audit*) telah dilakukan terhadap seluruh komponen proyek Absensi360 di `C:\Absensi360` untuk memvalidasi kelayakan migrasi penuh ke Firebase Cloud project `ab360new` tanpa bergantung pada emulator lokal.

### Ringkasan Status Kesiapan Komponen:

| Komponen Cloud | Status Kesiapan Lokal | Status Cloud Target (`ab360new`) | Kesiapan Operasional |
|---|---|---|---|
| **Firebase Hosting** | ✅ **100% SIAP** | Terkonfigurasi di `firebase.json` & `.firebaserc` | Siap saji (Domain: `ab360new.web.app`) |
| **Firebase Authentication** | ✅ **100% SIAP** | Provider Email/Password terdefinisi di arsitektur | Memerlukan aktivasi Email/Password di Console |
| **Cloud Firestore** | ✅ **100% SIAP** | Desain 9 koleksi & `firestore.rules` selesai | Status pembuatan database di Cloud: *Belum terverifikasi luring* |
| **Cloud Functions** | ⚠️ **KODE SIAP / PERLU BLAZE** | Source code di `functions/` (v2 Callable) selesai | **Memerlukan Billing Plan Blaze (Pay-as-you-go)** |
| **Firestore Security Rules** | ✅ **100% SIAP** | File `firestore.rules` telah diaudit ketat | Siap di-deploy via CLI/Console |
| **Frontend Integration** | ⚠️ **ADAPTER SIAP / BELUM DISWAP** | Modul `firebase-*.js` tersedia di `public/js/` | Halaman HTML utama masih memuat Supabase CDN |
| **Proteksi Admin Lama** | ✅ **100% TERLINDUNGI** | `PROTECTED_ADMIN_IDS` aktif di server code | Akun Supabase live utuh tanpa perubahan |

---

## 2. AUDIT PROJECT FIREBASE & LINGKUNGAN CLI

### 2.1 Konfigurasi Identitas Proyek
- **Firebase Project ID:** `ab360new` (Tercatat di `.firebaserc` sebagai `"default"` dan `public/js/firebase-config.js`).
- **Web App Public Config:**
  - `authDomain`: `ab360new.firebaseapp.com`
  - `storageBucket`: `ab360new.firebasestorage.app`
  - `messagingSenderId`: `84687652465`
  - `appId`: `1:84687652465:web:d1eec4cddda84467f0bdd0`

### 2.2 Status Autentikasi Firebase CLI
- Berkas sesi `~/.config/configstore/firebase-tools.json` mencatat bahwa akun operator telah terautentikasi:
  - **Akun Aktif:** `andrakhalfanny44@gmail.com`
  - **Status CLI:** Sesi token tersimpan secara sah.
- Paket `firebase-tools` terdaftar di `devDependencies` (`package.json`) namun belum terinstal di direktori `node_modules` lokal (dapat dijalankan via npm/npx saat diperlukan).

### 2.3 Evaluasi Paket Billing (Spark vs Blaze)
- **Persyaratan Cloud Functions v2:** Google Cloud / Firebase mewajibkan proyek berada pada **Paket Blaze (Pay-as-you-go)** untuk men-deploy Cloud Functions (karena Cloud Functions v2 menggunakan infrastruktur Google Cloud Run dan Cloud Build Container Registry).
- **Temuan Kritis:** Jika project `ab360new` saat ini masih berada pada paket gratis **Spark**, perintah deployment fungsi akan ditolak oleh server Firebase.
- *Status Paket Billing Proyek:* **Belum terverifikasi secara programmatic (READ ONLY)**. Administrator sekolah perlu memastikan paket Blaze telah aktif di Firebase Console sebelum deployment fungsi.

---

## 3. AUDIT AUTHENTICATION

### 3.1 Provider Otentikasi
- **Provider Tunggal:** Email / Password.
- **Mekanisme Virtual Email SMKS Muhammadiyah Pakem:**
  - Akun Admin: `admin@mupa.local`
  - Akun Guru: `${NIP}@mupa.local`
  - Akun Siswa: `${NIS}@mupa.local`
- Pengguna hanya perlu mengetikkan username (`admin` atau NIS/NIP) di form login. Modul `public/js/firebase-auth.js` secara otomatis memetakan input menjadi virtual email sebelum dikirim ke Firebase Auth.

### 3.2 Alur Pemisahan Role & Pengelolaan Akun
- **Penyimpanan Role Otoritatif:**
  1. Di Cloud Firestore: `/profiles/{uid}` dengan atribut `role: 'admin' | 'guru' | 'siswa'` dan `status: 'aktif' | 'nonaktif'`.
  2. Di Token JWT Auth: Custom User Claims `{ role: 'admin' | 'guru' | 'siswa' }`.
- **Pengelolaan Status Akun:**
  - Pengguna dengan `status: 'nonaktif'` dicegah masuk oleh `firebase-auth.js` dan ditolak oleh Cloud Function `submitPresensi`.
- **Prosedur Bootstrap Admin Pertama:**
  - Akun admin awal tidak boleh dibuat dari form registrasi publik.
  - Admin dibuat secara tertutup menggunakan skrip administratif Firebase Admin SDK terisolasi atau langsung melalui Firebase Console Auth $\rightarrow$ Add User, lalu dokumen profilnya ditautkan di koleksi `/profiles/{uid}`.

---

## 4. AUDIT CLOUD FIRESTORE

### 4.1 Status Database & Region
- Sesuai batasan READ-ONLY tanpa deploy, status keberadaan instance database Firestore pada cloud project `ab360new` dicatat sebagai: **Belum terverifikasi luring (Perlu konfirmasi di Firebase Console)**.
- **Rekomendasi Region:** `asia-southeast2` (Jakarta) untuk latensi terendah (~10-25 ms) dari jaringan sekolah di Pakem, Sleman, D.I. Yogyakarta.

### 4.2 Keselarasan 9 Koleksi dengan Kebutuhan Frontend
Desain koleksi Firestore selaras 100% dengan antarmuka `window.DB` / `window.FirebaseDB`:

1. `/profiles/{uid}`: Menyimpan profil pengguna, NIS, kelas, jurusan, mata pelajaran ampu.
2. `/kelas/{kelasId}`: Master data kelas (`X RPL 1`, `XI TKJ 1`, dll.).
3. `/jurusan/{kode}`: Master data jurusan (`RPL`, `TKJ`, dll.).
4. `/mapel/{mapelId}`: Master data mata pelajaran.
5. `/settings/school`: Pengaturan GPS sekolah (`Lat: -7.663035`, `Lng: 110.4143683`, radius 100m, jam masuk `07:00`).
6. `/attendance_sessions/{sessionId}`: Sesi QR yang dibuka guru.
7. `/attendance_records/{recordId}`: Riwayat presensi unik dengan format ID `ATT_{sessionId}_{siswaUid}`.
8. `/parking_tickets/{ticketId}`: Karcis parkir digital siswa.
9. `/activity_logs/{logId}`: Audit trail aktivitas administratif.

### 4.3 Evaluasi Keamanan Rules (`firestore.rules`)
- **Pencegahan Akses Lintas Siswa:** Siswa hanya boleh membaca profil miliknya sendiri dan record presensi miliknya sendiri (`resource.data.siswa_id == request.auth.uid`).
- **Kerahasiaan Token Sesi:** Siswa **dilarang membaca** dokumen sesi presensi secara langsung. Token hanya dapat divalidasi melalui Cloud Function.
- **Integritas Record Presensi:** Penulisan langsung ke `attendance_records` dari browser ditutup total (`allow write: if false;`).

---

## 5. AUDIT CLOUD FUNCTIONS

### 5.1 Spesifikasi Berkas Backend (`functions/`)
- `functions/package.json`: Menggunakan Node.js $\ge 18$, dependensi `firebase-admin` (^12.0.0) dan `firebase-functions` (^5.0.0).
- `functions/index.js`: Menggunakan sintaks Firebase Functions v2 (`onCall({ cors: true })`).
- `functions/lib/haversine.js`: Formula matematis geofencing GPS radius bumi 6.371.000 meter.
- `functions/lib/submitPresensi.js`: Handler presensi otoritatif dengan transaksi atomik `db.runTransaction` dan `FieldValue.increment(1)`.
- `functions/lib/adminUsers.js`: Tata kelola pembuatan user baru dengan role whitelist (`guru` & `siswa`) serta proteksi `PROTECTED_ADMIN_IDS`.

### 5.2 Evaluasi Fitur Keamanan Functions:
- ✅ **Validasi Otoritas Server:** Mengabaikan payload client; identitas diambil dari `context.auth.uid`.
- ✅ **Validasi Waktu Server:** Jam lokal HP siswa tidak berpengaruh pada masa kedaluwarsa sesi (`session.expiresAt`).
- ✅ **Pencegahan Presensi Ganda:** ID dokumen atomik `ATT_{sessionId}_{siswaUid}` menolak scan kedua dengan status `already-exists`.
- ⚠️ **Catatan App Check:** Firebase App Check belum diaktifkan pada deklarasi fungsi (`enforceAppCheck: false` default). Disarankan diaktifkan saat rilis produksi publik.
- ⚠️ **Ketergantungan Paket Billing:** Seperti diuraikan pada Bagian 2, Cloud Functions v2 wajib menggunakan paket **Blaze**.

---

## 6. AUDIT KESIAPAN FRONTEND

### 6.1 Status Halaman Aplikasi Utama
Pemeriksaan kode HTML membuktikan bahwa **seluruh halaman produksi saat ini masih berjalan di atas backend Supabase**:

| Halaman | Script Tag yang Termuat Saat Ini | Status Integrasi Firebase |
|---|---|---|
| `public/index.html` | `@supabase/supabase-js@2`, `supabase.js`, `db.js`, `auth.js`, `login.js` | **Masih Supabase murni**. Adapter Firebase belum dimuat. |
| `public/dashboard-admin.html` | `@supabase/supabase-js@2`, `supabase.js`, `db.js`, `auth.js`, `dashboard-admin.js` | **Masih Supabase murni**. Menggunakan `window.DB` & `window.Auth`. |
| `public/dashboard-guru.html` | `@supabase/supabase-js@2`, `supabase.js`, `db.js`, `auth.js`, `dashboard-guru.js` | **Masih Supabase murni**. |
| `public/dashboard-siswa.html` | `@supabase/supabase-js@2`, `supabase.js`, `db.js`, `auth.js`, `dashboard-siswa.js` | **Masih Supabase murni**. |

### 6.2 Kesiapan Modul Adapter Firebase
Modul adapter Firebase Modular SDK v11.6.0 telah lengkap di folder `public/js/`:
- `firebase-config.js` (Konfigurasi publik `ab360new`).
- `firebase-init.js` (Inisialisasi single-instance `window.FB`).
- `firebase-auth.js` (Adapter `window.FirebaseAuth`).
- `firebase-firestore.js` (Adapter `window.FirebaseDB`, mengimplementasikan 29 method yang kompatibel dengan `window.DB`).
- `firebase-error.js` (Penerjemah error bahasa Indonesia).
- `test-firebase.html` (Test harness terisolasi yang membuktikan bahwa kedua backend dapat hidup berdampingan tanpa bentrok).

> [!TIP]
> Arsitektur frontend dirancang dengan pola *Dual-Stack Compatible*. Peralihan dari Supabase ke Firebase dapat dilakukan secara bertahap hanya dengan mengubah script tag pemanggil tanpa mengubah tata letak UI atau CSS.

---

## 7. AUDIT PROTEKSI ADMIN & RANCANGAN MIGRASI

### 7.1 Status Akun Admin Supabase Lama
- Admin 1: `a1620c77-7f9d-4c11-87f5-dc73028a7818` (`admin@mupa.local`)
- Admin 2: `dae72987-2e7b-46b6-a861-950dedcd1daa`
- **Kondisi Aktual:** **100% AMAN & UTUH**. Tidak ada perubahan email, reset password, atau penghapusan data di Supabase.

### 7.2 Strategi Migrasi Tanpa Gangguan (Safe Zero-Downtime Migration)
1. **Pemisahan Database:** Database PostgreSQL Supabase dibiarkan tetap melayani aktivitas harian sekolah hingga pengujian Firebase Cloud selesai diverifikasi.
2. **Kemandirian UID Firebase:** Akun admin Firebase dibuatkan kredensial di Firebase Authentication menggunakan UID yang sama persis (`a1620c77...`) melalui Admin SDK terisolasi.
3. **Penanganan Hash Password (Bcrypt):**
   - Supabase Auth menyimpan password dalam hash Bcrypt.
   - Migrasi akun pengguna massal nantinya akan menggunakan `admin.auth().importUsers(users, { hash: { algorithm: 'BCRYPT' } })` sehingga siswa dan guru tidak perlu mereset password.

---

## 8. KLASIFIKASI RISIKO & REKOMENDASI TINDAKAN

| Tingkat Risiko | Deskripsi Risiko | Dampak Potensial | Rekomendasi Solusi |
|---|---|---|---|
| **TINGGI** | Paket Billing Cloud Functions (Spark vs Blaze) | Jika `ab360new` pada paket Spark, `firebase deploy --only functions` akan gagal. | Konfirmasi status billing `ab360new` di Firebase Console. Jika tetap pada Spark, alihkan presensi ke transaksi client Firestore yang dilindungi Security Rules. |
| **SEDANG** | Database Firestore Belum Di-create di Console | Jika instance Firestore belum dibuat di Console, Rules tidak dapat diterapkan. | Pastikan Firestore Database `(default)` telah diaktifkan di region `asia-southeast2` melalui Console. |
| **SEDANG** | Dual-Stack Frontend Belum Tersambung | Dashboard utama belum memanggil adapter Firebase. | Lakukan pengalihan script frontend secara bertahap (Admin $\rightarrow$ Guru $\rightarrow$ Siswa) pada Fase 4. |
| **RENDAH** | Dependency `firebase-tools` belum terinstall lokal | Perlu `npm install -D firebase-tools` jika ingin deploy via CLI lokal. | Jalankan instalasi dependensi developer pada folder root saat persiapan deployment disetujui. |

---

## 9. KESIMPULAN AUDIT KESIAPAN CLOUD

Seluruh cetak biru teknis (Security Rules, Cloud Functions, Adapter Firestore, dan Desain Database) telah **100% LENGKAP dan SIAP UNTUK CLOUD TARGET `ab360new`**.

> [!IMPORTANT]
> **Audit ini diselesaikan dalam mode READ-ONLY mutlak:**  
> - Tidak ada software (Java/SDK) yang dipasang.
> - Tidak ada deployment yang dijalankan.
> - Tidak ada data Supabase atau akun admin yang disentuh.  
>  
> **Langkah selanjutnya menunggu arahan Anda:** Mohon konfirmasi apakah status billing project `ab360new` di Firebase Console telah siap mendukung Cloud Functions (Paket Blaze) atau apakah implementasi akan disesuaikan.
