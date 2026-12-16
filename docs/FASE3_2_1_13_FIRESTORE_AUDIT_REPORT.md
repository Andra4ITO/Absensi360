# LAPORAN AUDIT STRUKTUR FIREBASE FIRESTORE ABSENSI360
## FASE 3.2.1.13 — READ-ONLY AUDIT

**Aplikasi:** Sistem Presensi Digital MUPA (Absensi360)  
**Sekolah:** SMKS Muhammadiyah Pakem  
**Workspace:** `C:\Absensi360`  
**Firebase Target:** `ab360new` (Spark Plan)  
**Supabase Target (Sistem Utama Aktif):** `pxgpwmseazppgrtnxxfh`  
**Tanggal Audit:** 2026-11-15  
**Auditor:** Antigravity AI Engine  
**Mode Operasi:** READ-ONLY AUDIT  

---

## 1. FILE YANG DITEMUKAN DAN TIDAK DITEMUKAN

Pemeriksaan fisik keberadaan file fondasi Firebase dan konfigurasi:

| # | Berkas Target | Lokasi Fisik | Status | Keterangan |
|---|---|---|---|---|
| 1 | `public/js/firebase-config.js` | `C:\Absensi360\public\js\` | ✅ **DITEMUKAN** | 28 baris. Konfigurasi publik `ab360new`. |
| 2 | `public/js/firebase-init.js` | `C:\Absensi360\public\js\` | ✅ **DITEMUKAN** | 98 baris. Modular SDK v11.6.0, pencegahan inisialisasi ganda, `window.FB`. |
| 3 | `public/js/firebase-auth.js` | `C:\Absensi360\public\js\` | ✅ **DITEMUKAN** | 276 baris. Adapter Modular Auth, `waitForAuthReady`, role sanitization, `window.FirebaseAuth`. |
| 4 | `public/js/firebase-error.js` | `C:\Absensi360\public\js\` | ✅ **DITEMUKAN** | 61 baris. Pemetaan error kode Indonesia, IIFE universal, `window.FirebaseError`. |
| 5 | `public/js/firebase-firestore.js` | `C:\Absensi360\public\js\` | ✅ **DITEMUKAN** | 679 baris. Adapter Modular Firestore, `window.FirebaseDB`. |
| 6 | `firestore.rules` | `C:\Absensi360\` | ✅ **DITEMUKAN** | 71 baris. Security rules saat ini (status lockdown deny-by-default). |
| 7 | `firebase.json` | `C:\Absensi360\` | ✅ **DITEMUKAN** | 22 baris. Konfigurasi hosting statis ke folder `public`. |
| 8 | `.firebaserc` | `C:\Absensi360\` | ✅ **DITEMUKAN** | 8 baris. Alias default mengarah ke `ab360new`. |

**Catatan:** Tidak ada file fondasi yang hilang. Seluruh 8 file target tersedia di workspace lokal.

---

## 2. KETERGANTUNGAN APLIKASI & FUNGSI FIRESTORE YANG DIBUTUHKAN

Berdasarkan penelusuran kode di `public/js/`:

### A. Penggunaan Global Identifiers
1. **`window.FirebaseAuth` / `FirebaseAuth`:**
   - Didefinisikan di `public/js/firebase-auth.js`.
   - Dipakai di `public/test-firebase.html` untuk pengujian login, logout, dan session inspection.
2. **`window.FirebaseDB` / `FirebaseDB`:**
   - Didefinisikan di `public/js/firebase-firestore.js`.
   - Dipakai di `public/test-firebase.html` untuk pengujian integritas adapter.
3. **`window.FB`:**
   - Didefinisikan di `public/js/firebase-init.js`.
   - Menjadi penyedia runtime instance `app`, `auth`, dan `db` untuk adapter Firebase.
4. **`window.Auth` & `window.DB` (Supabase Aktif):**
   - Didefinisikan di `public/js/auth.js` dan `public/js/db.js`.
   - Dipanggil oleh seluruh halaman produksi live:
     - `public/js/login.js` memanggil `window.Auth.login`, `window.Auth.hasSession`, `window.Auth.roleHome`.
     - `public/js/layout.js` memanggil `window.Auth.requireRole`, `window.Auth.logout`.
     - `public/js/dashboard-admin.js` memanggil `window.DB.*` untuk seluruh data statistik, master, pengguna, dan rekap.
     - `public/js/dashboard-guru.js` dan `public/js/dashboard-siswa.js` saat ini masih menggunakan `AttendanceStore`, `UserStore`, dan `ParkingTicketStore` (berbasis `localStorage` warisan) di samping autentikasi `Auth.requireAuthAsync`.

### B. Pemetaan Fungsi Firestore yang Dibutuhkan per Peran

| Peran (Role) | Fitur Aplikasi | Fungsi Adapter yang Dibutuhkan |
|---|---|---|
| **Admin** | Ringkasan Statistik | `dashboardStats(todayYmd)` |
| **Admin** | Manajemen Pengguna | `listProfiles(filter)`, `getProfile(id)`, `updateProfile(id, patch)`, `createUser`, `deleteUser` |
| **Admin** | Data Kelas & Jurusan | `listKelas()`, `upsertKelas(data)`, `deleteKelas(id)`, `listJurusan()`, `upsertJurusan(data)`, `deleteJurusan(kode)` |
| **Admin** | Data Mata Pelajaran | `listMapel(filter)`, `upsertMapel(data)`, `deleteMapel(id)` |
| **Admin** | Rekap Presensi | `listRecordsByRange(from, to, kelas)`, `listRecordsByTanggal(tgl, kelas)` |
| **Admin** | Audit Aktivitas | `logActivity(aksi, detail)` |
| **Guru** | Buka/Tutup Sesi QR | `createSession(data)`, `closeSession(id)`, `randomToken()` |
| **Guru** | Daftar Sesi & Hadir | `listSessionsByGuru(guruId)`, `listActiveSessions()`, `getSessionAttendees(sesiId)` |
| **Siswa** | Lihat Sesi Kelas | `listSessionsForKelas(kelasNama)` |
| **Siswa** | Presensi QR (Scan) | `submitPresensi(data)` (Wajib Transaksional Atomik) |
| **Siswa** | Riwayat Pribadi | `listRecordsBySiswa(siswaId)` |
| **Siswa** | Karcis Parkir | `createParkingTicket(data)`, `listParkingTickets(filter)`, `checkoutParkingTicket(id)` |

---

## 3. PEMETAAN KOLEKSI CLOUD FIRESTORE

Rancangan struktur data pada database Cloud Firestore untuk proyek `ab360new`:

```mermaid
erDiagram
    PROFILES ||--o{ ATTENDANCE_RECORDS : "mempunyai"
    PROFILES ||--o{ ATTENDANCE_SESSIONS : "guru_membuka"
    PROFILES ||--o{ PARKING_TICKETS : "memiliki"
    ATTENDANCE_SESSIONS ||--o{ ATTENDANCE_RECORDS : "memuat"
    KELAS ||--o{ PROFILES : "rombongan_belajar"
    JURUSAN ||--o{ KELAS : "bidang_keahlian"
    MAPEL ||--o{ ATTENDANCE_SESSIONS : "mata_pelajaran"

    PROFILES {
        string id PK "auth.uid"
        string nama
        string role "admin | guru | siswa"
        string status "aktif | nonaktif"
        string nis
        string kelas
        string jurusan
        array subject_ids
        timestamp created_at
        timestamp updated_at
    }

    ATTENDANCE_SESSIONS {
        string id PK "SES-timestamp-random"
        string token
        string guru_id FK
        string guru_nama
        string mapel_id
        string mapel_nama
        string kelas_nama
        string status "aktif | ditutup"
        timestamp expires_at
        int jumlah_hadir
        timestamp created_at
    }

    ATTENDANCE_RECORDS {
        string id PK "ATT_sesiId_siswaUid"
        string sesi_id FK
        string siswa_id FK
        string siswa_nama
        string siswa_nis
        string kelas_nama
        string status "hadir | izin | sakit | alpa"
        timestamp waktu_scan
        timestamp created_at
    }
```

### Rincian Akses per Koleksi

1. **`profiles/{userId}`:**
   - *ID Dokumen:* UID dari Firebase Auth.
   - *Operasi Baca:* 
     - Pemilik dokumen (`auth.uid == userId`): Baca profil saat guard/login.
     - Admin: Baca semua profil untuk daftar pengguna dan statistik.
   - *Operasi Tulis:* 
     - Klien browser biasa: **DILARANG** (create, delete, atau ubah role/status).
     - Admin: Update data akademik terbatas (nama, kelas, jurusan).
2. **`kelas/{docId}`:**
   - *Operasi Baca:* Seluruh pengguna terautentikasi (Admin, Guru, Siswa).
   - *Operasi Tulis:* Hanya Admin (`create`, `update`, `delete`).
3. **`jurusan/{docId}`:**
   - *Operasi Baca:* Seluruh pengguna terautentikasi.
   - *Operasi Tulis:* Hanya Admin.
4. **`mapel/{docId}`:**
   - *Operasi Baca:* Seluruh pengguna terautentikasi.
   - *Operasi Tulis:* Hanya Admin.
5. **`teacher_subjects/{docId}`:**
   - *Operasi Baca:* Guru pengampu dan Admin.
   - *Operasi Tulis:* Hanya Admin.
6. **`attendance_sessions/{docId}`:**
   - *Operasi Baca:* 
     - Guru: Sesi yang dibuatnya.
     - Siswa: Sesi aktif untuk kelasnya (`kelas_nama == profile.kelas`).
     - Admin: Seluruh sesi.
   - *Operasi Tulis:* 
     - Guru: Buka sesi baru (`create`), tutup sesi miliknya (`update status='ditutup'`).
     - Siswa: Update atomik penambahan counter `jumlah_hadir` saat presensi.
     - Admin: Pengelolaan penuh.
7. **`attendance_records/{docId}`:**
   - *Operasi Baca:* 
     - Siswa: Rekaman kehadiran miliknya (`siswa_id == auth.uid`).
     - Guru: Rekaman kehadiran pada sesi yang dibukanya.
     - Admin: Seluruh rekaman untuk rekap.
   - *Operasi Tulis:* 
     - Siswa: `create` satu kali per sesi menggunakan transaksi dengan ID deterministik (`ATT_${sesi_id}_${siswa_uid}`). Update dan delete dilarang bagi siswa.
8. **`parking_tickets/{docId}`:**
   - *Operasi Baca:* Siswa pemilik tiket dan Admin.
   - *Operasi Tulis:* Siswa (buat karcis masuk dan update checkout keluar), Admin (kelola semua).
9. **`settings/school`:**
   - *Operasi Baca:* Seluruh pengguna terautentikasi.
   - *Operasi Tulis:* Hanya Admin.
10. **`activity_logs/{docId}`:**
    - *Operasi Baca:* Hanya Admin.
    - *Operasi Tulis:* Append-only untuk pencatatan log sistem.

---

## 4. MASALAH KOMPATIBILITAS (FIREBASE VS ARSITEKTUR LAMA)

1. **Paket Firebase Spark Plan (Gratis) vs Cloud Functions:**
   - Arsitektur Supabase sebelumnya mengandalkan Edge Function `admin-users` dengan `service_role` key untuk membuat akun pengguna baru (Auth + DB) secara aman dari dashboard admin.
   - Pada Firebase Spark Plan, Cloud Functions **tidak aktif** (memerlukan Blaze Plan berbayar).
   - Admin SDK tidak boleh dijalankan di browser klien karena akan membocorkan private key credential sekolah.
   - **Solusi Kompatibilitas:** Fungsi `createUser` dan `deleteUser` pada adapter browser harus dinonaktifkan dengan melempar pesan edukatif bahwa pembuatan akun dilakukan via konsol Firebase atau skrip admin lokal tepercaya.
2. **Kondisi Lockdown `firestore.rules` Saat Ini:**
   - File [firestore.rules](file:///C:/Absensi360/firestore.rules) baris 21–69 menyetel seluruh koleksi ke `allow read, write: if false;`.
   - Hingga rules diperbarui dengan fungsi otorisasi berbasis profil, adapter Firestore browser akan selalu menerima error `permission-denied` pada operasi selain `get` profil sendiri.
3. **Pemisahan Logika Dashboard Guru & Siswa:**
   - Dashboard guru (`dashboard-guru.js`) dan siswa (`dashboard-siswa.js`) saat ini masih memiliki ketergantungan pada objek lokal `AttendanceStore` dan `UserStore`. Migrasi penuh ke Firebase memerlukan penyelarasan panggilan ke `window.FirebaseDB` agar sejalan dengan pola `dashboard-admin.js`.

---

## 5. RISIKO KEAMANAN & PRINSIP ZERO-TRUST

1. **Integritas Role & Status:**
   - Role (`admin`, `guru`, `siswa`) dan status (`aktif`, `nonaktif`) **tidak boleh dipercaya dari klaim klien** atau `raw_user_meta_data`.
   - Otorisasi di tingkat Security Rules harus membaca dokumen otentik dari `/databases/$(database)/documents/profiles/$(request.auth.uid)`.
2. **Pencegahan Impersonasi Siswa pada Presensi:**
   - Fungsi `submitPresensi()` wajib memvalidasi bahwa `request.resource.data.siswa_id == request.auth.uid`. Klien tidak boleh diizinkan mengirim ID siswa lain.
3. **Pencegahan Presensi Ganda & Manipulasi Sesi:**
   - Penggunaan ID deterministik `ATT_${sesi_id}_${siswa_uid}` memastikan duplikasi tertolak secara otomatis di tingkat database.
   - Rules wajib memverifikasi bahwa sesi yang dituju masih `status == 'aktif'` dan waktu sekarang belum melampaui `expires_at`.
4. **Prinsip Deny-by-Default:**
   - Aturan `match /{document=**} { allow read, write: if false; }` sudah diterapkan dan wajib dipertahankan untuk seluruh endpoint yang tidak didefinisikan secara eksplisit.

---

## 6. REKOMENDASI DESAIN ADAPTER FIRESTORE (`firebase-firestore.js`)

1. **Konsistensi Namespace:**
   - Tetap pertahankan ekspor ke `window.FirebaseDB` dan jangan menimpa `window.DB` milik Supabase selama masa transisi.
2. **Dukungan Modular SDK v11.6.0:**
   - Menggunakan impor resmi `{ collection, doc, getDoc, getDocs, setDoc, updateDoc, deleteDoc, query, where, orderBy, serverTimestamp, runTransaction }`.
3. **Penanganan Transaksional Atomik:**
   - Operasi `submitPresensi` wajib memanfaatkan `runTransaction` yang memvalidasi sesi aktif, mencocokkan kelas siswa, menulis dokumen rekaman, dan meng-increment `jumlah_hadir` dalam satu unit kerja atomik.
4. **Proteksi Mutasi Profil Klien:**
   - Fungsi `updateProfile` pada adapter harus menghapus kunci sensitif (`role`, `status`, `uid`, `created_at`) dari payload patch sebelum dikirim ke Firestore.

---

## 7. RENCANA FASE IMPLEMENTASI BERIKUTNYA

```text
Alur Tahapan Lanjutan:
├── FASE 3.2.1.14: Perancangan Draft `firestore.rules` Berbasis Dokumen Profil (RBAC)
├── FASE 3.2.1.15: Validasi Simulasi Security Rules & Penyelarasan Hak Akses
└── FASE 3.2.1.16: Integrasi Penuh Adapter Firestore pada Antarmuka Dashboard
```

---

*Laporan audit ini disusun secara ketat berdasarkan kode aktual di `C:\Absensi360` per 2026-11-15 tanpa mengubah konfigurasi database live atau sistem Supabase yang sedang berjalan.*

