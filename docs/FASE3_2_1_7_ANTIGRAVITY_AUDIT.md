# LAPORAN AUDIT KEAMANAN & PEMULIHAN FIREBASE MODULAR SDK
## FASE 3.2.1.7 — SISTEM PRESENSI DIGITAL MUPA (ABSENSI360)

**Aplikasi:** Sistem Presensi Digital MUPA  
**Sekolah:** SMKS Muhammadiyah Pakem  
**Workspace:** `C:\Absensi360`  
**Firebase Target:** `ab360new` (Spark Plan)  
**Supabase Target (Sistem Utama):** `pxgpwmseazppgrtnxxfh`  
**Tanggal Audit:** 2026-11-13  
**Auditor:** Antigravity AI Engine  
**Mode Operasi:** READ-ONLY AUDIT  
**Status Audit Keseluruhan:** ❌ **TIDAK LULUS (FAIL)**

---

## 1. STRUKTUR PROYEK

Struktur folder dan file terkait Firebase dan Supabase di `C:\Absensi360`:

```text
C:\Absensi360\
├── .firebaserc                          (Konfigurasi target proyek Firebase)
├── firebase.json                        (Konfigurasi Firebase Hosting)
├── firestore.rules                      (Security Rules Cloud Firestore)
├── docs\
│   ├── FASE2_FIREBASE_FOUNDATION_PLAN.md
│   ├── FASE2_6_FIREBASE_SECURITY_REPORT.md
│   └── FASE3_2_1_7_ANTIGRAVITY_AUDIT.md (Laporan ini)
├── public\
│   ├── index.html                       (Halaman login utama)
│   ├── dashboard-admin.html             (Dashboard Admin)
│   ├── dashboard-guru.html              (Dashboard Guru)
│   ├── dashboard-siswa.html             (Dashboard Siswa)
│   ├── css\theme.css
│   └── js\
│       ├── config.js                    (Konfigurasi Supabase utama)
│       ├── supabase.js                  (Client Supabase)
│       ├── auth.js                      (Auth Manager Supabase - window.Auth)
│       ├── db.js                        (Database Adapter Supabase - window.DB)
│       ├── firebase-config.js           (Konfigurasi Web App Firebase ab360new)
│       ├── firebase-init.js             (Inisialisasi Firebase Modular SDK)
│       ├── firebase-auth.js             (Adapter Auth Firebase - window.FirebaseAuth)
│       ├── firebase-firestore.js        (Adapter Firestore - window.FirebaseDB)
│       ├── firebase-error.js            (Helper pemetaan error Firebase)
│       ├── layout.js                    (Shell & layout dashboard bersama)
│       ├── login.js                     (Controller form login)
│       ├── dashboard-admin.js           (Logic dashboard admin)
│       ├── dashboard-guru.js            (Logic dashboard guru)
│       └── dashboard-siswa.js           (Logic dashboard siswa)
└── supabase\                            (Skrip migrasi dan skema Supabase aktif)
```

---

## 2. FILE YANG DIPERIKSA

Pemeriksaan baris per baris dilakukan secara langsung pada file-file berikut:

| # | File | Ukuran / Baris | Kondisi Verifikasi |
|---|---|---|---|
| 1 | `public/js/firebase-config.js` | 28 baris | Dibaca lengkap |
| 2 | `public/js/firebase-init.js` | 102 baris | Dibaca lengkap |
| 3 | `public/js/firebase-auth.js` | 154 baris | Dibaca lengkap |
| 4 | `public/js/firebase-firestore.js` | 300 baris | Dibaca lengkap (terkorupsi) |
| 5 | `public/js/firebase-error.js` | 61 baris | Dibaca lengkap |
| 6 | `public/index.html` | 116 baris | Dibaca lengkap |
| 7 | `public/dashboard-admin.html` | 32 baris | Dibaca lengkap |
| 8 | `public/dashboard-guru.html` | 31 baris | Dibaca lengkap |
| 9 | `public/dashboard-siswa.html` | 32 baris | Dibaca lengkap |
| 10 | `firebase.json` | 22 baris | Dibaca lengkap |
| 11 | `firestore.rules` | 71 baris | Dibaca lengkap |
| 12 | `.firebaserc` | 8 baris | Dibaca lengkap |
| 13 | `docs/FASE3_2_1_7_FIREBASE_MODULAR_FINAL_AUDIT.md` | Tidak ada | Belum pernah dibuat oleh Cline |

---

## 3. KONDISI SETIAP FILE

### 3.1 `public/js/firebase-config.js`
- **Status:** ✅ **LULUS (VALID)**
- **Kondisi:**
  - Mengonfigurasi `window.FIREBASE_CONFIG` untuk project `ab360new` secara tepat.
  - Nilai `projectId: 'ab360new'`, `authDomain: 'ab360new.firebaseapp.com'`, `storageBucket: 'ab360new.firebasestorage.app'`.
  - Tidak ada kebocoran kunci rahasia (hanya public web app credentials).
  - Menyiapkan flag status `window.FIREBASE_READY = false` dan `window.FIREBASE_ERROR = null`.

### 3.2 `public/js/firebase-init.js`
- **Status:** ❌ **TIDAK LULUS (BERMASALAH)**
- **Kondisi:**
  - **Duplikasi Kode Masif:** Blok IIFE di baris 12–52 terulang identik 100% pada baris 62–102 dalam file yang sama.
  - **Import Modular Ditinggalkan:** Baris 8–10 mengimpor `{ initializeApp }`, `{ getAuth }`, dan `{ getFirestore }` dari CDN ESM (`https://www.gstatic.com/firebasejs/11.6.0/...`), tetapi fungsi-fungsi tersebut **tidak pernah dipakai**.
  - **Ketergantungan Global Semu (`window.firebase`):** Kode di dalam IIFE mengecek `window.firebase.initializeApp`, `window.firebase.getAuth`, dan `window.firebase.getFirestore`. Objek `window.firebase` tidak didefinisikan oleh impor ESM tersebut.
  - **Tanpa Pengaman Single-Instance:** Tidak mengimpor atau menggunakan `getApps()` dan `getApp()` untuk mencegah exception inisialisasi ganda (`[DEFAULT] Firebase App already exists`).
  - **Ketidakcocokan Tipe Modul:** Menggunakan sintaks `import` di tingkat atas tanpa diekspor sebagai ES Module terpadu, yang akan memicu `SyntaxError: Cannot use import statement outside a module` jika dipanggil via `<script src="...">` biasa tanpa `type="module"`.

### 3.3 `public/js/firebase-auth.js`
- **Status:** ❌ **TIDAK LULUS (BERMASALAH)**
- **Kondisi:**
  - **Metode SDK Tidak Valid:** Baris 77 memanggil `window.firebase.signInWithPassword(...)`. Pada Firebase Modular SDK v9/v11, method tersebut **tidak ada** (nama resmi adalah `signInWithEmailAndPassword(auth, email, password)`).
  - **Observer `onAuthStateChanged` Tidak Diimplementasikan:** Tidak ada listener `onAuthStateChanged(auth, callback)`. File hanya memeriksa `window.FB.auth.currentUser` secara sinkron. Pada refresh halaman, `currentUser` bernilai `null` hingga auth state selesai dipulihkan dari IndexedDB, sehingga pengguna akan selalu terlempar keluar (*false logout*).
  - **Fungsi Kritis `waitForAuthReady()` Tidak Ada:** Belum tersedia promise helper untuk menunggu kesiapan autentikasi sebelum guard halaman dieksekusi.
  - **Ketergantungan `window.firebase`:** Memanggil `window.firebase.getDoc`, `window.firebase.doc`, `window.firebase.signOut` yang tidak pernah diinjeksi ke global.
  - **Namespace Bersih:** Mengekspor ke `window.FirebaseAuth` dan baris alias ke `window.Auth` tetap di-comment (`// window.Auth = window.FirebaseAuth;`), sehingga Supabase `window.Auth` tidak tertimpa.

### 3.4 `public/js/firebase-firestore.js`
- **Status:** ❌ **TIDAK LULUS (TERKORUPSI / SINTAKS RUSAK)**
- **Kondisi:**
  - **Kerusakan Struktur File (Syntax Error):**
    - Baris 1–3 mengimpor `initializeApp`, `getAuth`, `getFirestore`.
    - Baris 4 langsung meloncat ke `// ---------- KELAS ----------`.
    - Pembuka `(function () { 'use strict';` hilang terpotong, tetapi penutup `})();` di baris 300 tetap ada. Hal ini menyebabkan **`SyntaxError: Unexpected token ')'`** fatal saat browser memuat skrip.
  - **Fungsi Pembantu Hilang Total:** Fungsi `col()`, `docRef()`, `snapToArray()`, dan `errMsg()` dipanggil puluhan kali di seluruh method, namun definisinya tidak ada di dalam file.
  - **Fungsi Manajemen Pengguna Terpotong:** `listProfiles`, `getProfile`, `updateProfile`, `createUser`, dan `deleteUser` didaftarkan pada baris 282–283 dalam ekspor `window.FirebaseDB`, tetapi implementasi fungsinya lenyap dari kode.
  - **Fungsi Firestore Modular Tidak Diimpor:** Menggunakan `window.firebase.query`, `window.firebase.where`, `window.firebase.orderBy`, `window.firebase.getDocs`, `window.firebase.setDoc`, `window.firebase.updateDoc`, `window.firebase.deleteDoc`, `window.firebase.serverTimestamp` tanpa ada deklarasi atau impor ESM.

### 3.5 `public/js/firebase-error.js`
- **Status:** ✅ **LULUS (VALID)**
- **Kondisi:**
  - Sintaks IIFE bersih dan valid.
  - Memetakan error kode Firebase Auth dan Firestore ke pesan bahasa Indonesia yang ramah pengguna.
  - Mengekspor ke namespace mandiri: `window.FirebaseError`.

### 3.6 Integrasi HTML (`index.html`, `dashboard-admin.html`, `dashboard-guru.html`, `dashboard-siswa.html`)
- **Status:** ⚠️ **BELUM DIVERIFIKASI / BELUM TERHUBUNG**
- **Kondisi:**
  - Keempat file HTML saat ini **100% masih memuat Supabase** (`@supabase/supabase-js@2`, `/js/config.js`, `/js/supabase.js`, `/js/db.js`, `/js/auth.js`).
  - Belum ada skrip Firebase (`firebase-config.js`, `firebase-init.js`, dll.) yang dimuat di dokumen HTML mana pun.
  - Hal ini aman bagi sistem Supabase yang sedang berjalan, namun membuktikan tahap integrasi Firebase pada UI belum dimulai.

### 3.7 `firebase.json`
- **Status:** ✅ **LULUS (VALID)**
- **Kondisi:**
  - Konfigurasi hosting mengarah ke direktori `"public"`.
  - Header cache untuk Service Worker (`/sw.js` no-cache) dan aset statis sudah optimal.

### 3.8 `firestore.rules`
- **Status:** ❌ **TIDAK LULUS (LOCKDOWN TOTAL)**
- **Kondisi:**
  - Koleksi `profiles/{userId}`: hanya mengizinkan `get` jika `request.auth.uid == userId`. Akses `list`, `create`, `update`, `delete` bernilai `false`.
  - Seluruh koleksi lain (`kelas`, `jurusan`, `mapel`, `attendance_sessions`, `attendance_records`, `parking_tickets`, `settings`, `activity_logs`): disetel `allow read: if false; allow write: if false;`.
  - **Dampak Operasional:** Jika adapter Firebase dijalankan sekarang, seluruh pembacaan kelas, pembuatan sesi oleh guru, pengiriman presensi siswa, dan statistik admin akan **langsung ditolak (PERMISSION DENIED)** oleh database.

### 3.9 `.firebaserc`
- **Status:** ⚠️ **PERLU PENYESUAIAN**
- **Kondisi:**
  - Project default tercatat `"default": "dataabsen-aa6db"` (project lama).
  - Project baru tercatat `"new": "ab360new"`.
  - Target default belum dialihkan ke `ab360new`.

---

## 4. KESALAHAN YANG DITEMUKAN (DETAILED DEFECTS)

1. **Defect-01 (Fatal Syntax Error):** File `public/js/firebase-firestore.js` kehilangan blok inisialisasi awal dan pembuka IIFE akibat pemotongan edit sebelumnya, menghasilkan runtime syntax error.
2. **Defect-02 (Missing Internal Helpers):** Fungsi inti Firestore adapter (`col`, `docRef`, `snapToArray`, `errMsg`) serta fungsi profil (`getProfile`, `listProfiles`, `updateProfile`, `createUser`, `deleteUser`) tidak ada di `public/js/firebase-firestore.js`.
3. **Defect-03 (Duplikasi Kode & Dead Code):** File `public/js/firebase-init.js` menduplikasi isi file sebanyak 2 kali dan mengimpor modul CDN yang tidak pernah dipakai.
4. **Defect-04 (Metode Auth Fiktif):** Pemanggilan `signInWithPassword` di `public/js/firebase-auth.js` yang tidak ada pada Firebase SDK v9+.
5. **Defect-05 (Absennya Observer Asinkron & Helper Ready):** Ketiadaan `onAuthStateChanged` dan `waitForAuthReady()` pada `public/js/firebase-auth.js` menyebabkan sesi login hilang setiap refresh.
6. **Defect-06 (Ketergantungan Objek Global Semu `window.firebase`):** `firebase-init.js`, `firebase-auth.js`, dan `firebase-firestore.js` mengandalkan properti pada `window.firebase` yang tidak pernah dibentuk oleh Modular SDK ESM.
7. **Defect-07 (Target Project Default Tidak Sesuai):** `.firebaserc` masih mengarahkan alias default ke proyek lama `dataabsen-aa6db`.

---

## 5. RISIKO KEAMANAN

### 5.1 Kelemahan Kritis pada `submitPresensi()` (`firebase-firestore.js` baris 161–183)
Jika adapter ini diaktifkan:
- **Identitas Dipercaya dari Parameter Klien:** Fungsi menerima `data.siswa_id`, `data.siswa_nama`, `data.siswa_nis`, dan `data.status` langsung dari payload browser tanpa mencocokkannya dengan `window.FB.auth.currentUser.uid` atau dokumen profil Firestore yang sah. Siswa nakal dapat mengirim presensi atas nama teman sekelasnya.
- **Tanpa Validasi Sesi & Transaksi Atomik:** Penulisan presensi menggunakan `setDoc` biasa tanpa transaksi (`runTransaction`). Tidak ada pengecekan:
  - Apakah sesi berstatus `aktif`.
  - Apakah token QR valid dan belum kedaluwarsa (`expires_at > now`).
  - Apakah siswa berada di rombel/kelas yang sesuai dengan sesi presensi.
  - Apakah siswa sudah pernah presensi sebelumnya pada sesi tersebut (pencegahan duplikasi).
- **Inkonsistensi Penghitung Kehadiran:** `jumlah_hadir` pada dokumen sesi tidak diperbarui secara atomik.

### 5.2 Ketiadaan Hak Akses Granular di `firestore.rules`
Saat ini seluruh koleksi berstatus ditutup penuh (`allow read, write: if false`). Membuka akses secara sembarangan tanpa Custom Claims atau helper query berbasis profil Firestore berisiko membuka celah manipulasi data antar-peran.

---

## 6. KONFLIK FIREBASE DAN SUPABASE

Pemeriksaan isolasi namespace:
- **Namespace Global:**
  - Supabase aktif di: `window.supabase`, `window.Auth`, dan `window.DB`.
  - Firebase dirancang menggunakan namespace: `window.FIREBASE_CONFIG`, `window.FB`, `window.FirebaseAuth`, `window.FirebaseDB`, dan `window.FirebaseError`.
- **Status Konflik Saat Ini:**
  - ✅ **AMAN / TIDAK ADA KONFLIK.** File `firebase-auth.js` tidak menimpa `window.Auth` (baris alias dinonaktifkan dalam komentar).
  - ✅ File HTML tidak memuat Firebase, sehingga Supabase di aplikasi live berjalan 100% normal tanpa gangguan.
  - ⚠️ **Peringatan untuk Migrasi:** Jangan pernah mengaktifkan `window.Auth = window.FirebaseAuth` atau `window.DB = window.FirebaseDB` sebelum adapter Firebase terbukti lulus pengujian fungsional dan modular SDK berjalan sempurna.

---

## 7. BAGIAN YANG SUDAH BENAR

1. **Konfigurasi Proyek Publik (`firebase-config.js`):** Benar, aman, dan mengarah tepat ke `ab360new`.
2. **Pemetaan Error Bahasa Indonesia (`firebase-error.js`):** Lengkap dan menangani berbagai kondisi auth dan firestore.
3. **Pemisahan Namespace:** Desain isolasi `window.FB*` mencegah kerusakan pada sistem Supabase yang aktif.
4. **Validasi Role di `firebase-auth.js`:** Pengecekan status `aktif` dan whitelist role (`admin`, `guru`, `siswa`) di `resolveSessionUser()` sudah berorientasi pada profil database, bukan klaim browser mentah.
5. **Hosting Cache Rules (`firebase.json`):** Konfigurasi PWA dan Service Worker sudah tepat.

---

## 8. BAGIAN YANG BELUM SELESAI

1. **Arsitektur Modular ESM yang Konsisten:** Bundling atau loading ESM CDN tunggal yang menyediakan app, auth, dan firestore functions ke dalam wrapper modular tanpa sintaks error.
2. **Rekonstruksi `firebase-firestore.js`:** Menulis ulang fungsi helper (`col`, `docRef`, `snapToArray`, `errMsg`) dan fungsi profil (`getProfile`, `listProfiles`, `updateProfile`).
3. **Mekanisme Auth State Ready:** Implementasi `onAuthStateChanged`, `waitForAuthReady()`, dan listener unsubscribe.
4. **Hardening `submitPresensi`:** Implementasi validasi uid auth dan proteksi duplikasi transaksi.
5. **Penyusunan Rules Firestore:** Desain Security Rules bertingkat yang mengizinkan pembacaan kelas/mapel bagi user terautentikasi dan presensi sesuai peran siswa/guru tanpa memerlukan Cloud Functions atau Custom Claims.
6. **Integrasi Script pada HTML:** Pemuatan script Firebase secara paralel/bertahap tanpa merusak Supabase.

---

## 9. REKOMENDASI PERBAIKAN BERDASARKAN PRIORITAS

Urutan prioritas perbaikan yang wajib dilakukan setelah persetujuan:

```text
Prioritas 1 (Pondasi SDK & Perbaikan Bug Sintaks):
├── 1. Perbaiki `public/js/firebase-init.js`: Bersihkan duplikasi, gunakan getApps/getApp, muat Modular SDK secara tepat.
├── 2. Rekonstruksi `public/js/firebase-firestore.js`: Perbaiki syntax error, pulihkan helper col/docRef/snapToArray/errMsg dan method getProfile/listProfiles.
└── 3. Perbaiki `public/js/firebase-auth.js`: Ganti signInWithPassword -> signInWithEmailAndPassword, tambahkan onAuthStateChanged & waitForAuthReady.

Prioritas 2 (Keamanan Presensi & Validasi Identitas):
├── 4. Rancang ulang `submitPresensi()` di `firebase-firestore.js`: Validasi caller UID wajib sama dengan siswa_id, tolak impersonasi.
└── 5. Perbarui `firestore.rules`: Buat aturan akses minimal yang sah untuk profiles, kelas, mapel, sesi, dan presensi.

Prioritas 3 (Konfigurasi & Pengujian Terisolasi):
├── 6. Sesuaikan `.firebaserc` agar default mengarah ke `ab360new`.
└── 7. Buat halaman uji terisolasi (misal: `public/test-firebase.html`) untuk memverifikasi login dan operasi Firestore tanpa menyentuh halaman utama Supabase.
```

---

## 10. KEPUTUSAN AKHIR

> [!CAUTION]
> ### STATUS: ❌ TIDAK LULUS (FAIL) — STOP / JANGAN EDIT DULU
>
> Ditemukan **1 syntax error fatal** (`firebase-firestore.js`), **1 metode SDK salah** (`signInWithPassword`), **fungsi-fungsi penting yang hilang**, dan **Firestore Rules yang mengunci total seluruh transaksi**.  
> Sesuai batasan operasional: **Proses dihentikan di sini untuk menunggu review dan persetujuan pengguna.**

