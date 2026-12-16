# AUDIT MIGRASI SUPABASE KE FIREBASE — SISTEM PRESENSI DIGITAL MUPA

**Aplikasi:** Sistem Presensi Digital MUPA  
**Sekolah:** SMKS Muhammadiyah Pakem  
**Project Firebase Target:** `ab360new`  
**Status Backend Saat Ini:** Active Live Supabase (`pxgpwmseazppgrtnxxfh`)  
**Tanggal Audit:** 23 November 2026  

---

## 1. STATUS KONDISI SAAT INI

1. **Frontend App Shell:**
   - Aplikasi berbasis frontend statis (HTML5, Tailwind CSS, Vanilla JS) yang disajikan via Firebase Hosting.
   - Halaman live (`index.html`, `dashboard-admin.html`, `dashboard-guru.html`, `dashboard-siswa.html`) saat ini menggunakan SDK Supabase CDN (`@supabase/supabase-js@2`) dan modul `public/js/supabase.js`, `public/js/db.js`, `public/js/auth.js`.

2. **Kesiapan Firebase Adapters (Kompatibel Terisolasi):**
   - Modul adapter Firebase berbasis Modular SDK v11.6.0 telah tersedia secara terisolasi di folder `public/js/`:
     - `public/js/firebase-config.js` (Target project: `ab360new`).
     - `public/js/firebase-init.js` (Inisialisasi App, Auth, Firestore).
     - `public/js/firebase-auth.js` (Adapter Auth: `window.FirebaseAuth`).
     - `public/js/firebase-firestore.js` (Adapter Firestore: `window.FirebaseDB`).
     - `public/js/firebase-error.js` (Mapper Error Bahasa Indonesia).
     - `public/test-firebase.html` (Test Harness Diagnostik Terisolasi).
   - Skrip Firebase tersebut **belum dihubungkan ke halaman HTML produksi** sehingga sistem Supabase live tetap aman dan tidak terganggu.

---

## 2. INVENTARISASI FILE BERGANTUNG PADA SUPABASE

Berikut adalah berkas-berkas frontend dan backend yang memiliki ketergantungan langsung pada Supabase dan harus disesuaikan saat migrasi total:

| No | Berkas / Komponen | Ketergantungan Supabase | Perubahan yang Diperlukan saat Migrasi |
|---|---|---|---|
| 1 | `public/js/config.js` | Menyimpan URL Supabase & Anon Key | Ganti referensi atau gunakan `firebase-config.js` |
| 2 | `public/js/supabase.js` | `window.SB` client, `signInWithPassword`, `invokeFunction` | Digantikan penuh oleh `firebase-init.js` & `firebase-auth.js` |
| 3 | `public/js/auth.js` | Menyambung ke `window.SB` & `window.DB.getProfile()` | Alihkan panggilan `window.Auth` ke `window.FirebaseAuth` |
| 4 | `public/js/db.js` | `window.DB` wrapper untuk 29 query SQL Supabase | Alihkan panggilan `window.DB` ke `window.FirebaseDB` |
| 5 | `public/index.html` | Memuat CDN `@supabase/supabase-js@2`, `supabase.js`, `db.js` | Ganti tag `<script>` ke Firebase SDK & adapter |
| 6 | `public/dashboard-admin.html` | Memuat CDN Supabase dan `db.js` | Ganti tag `<script>` ke Firebase Modular SDK & adapter |
| 7 | `public/dashboard-guru.html` | Memuat CDN Supabase, `db.js`, dan legacy stores | Ganti tag `<script>` dan hubungkan penuh ke `window.FirebaseDB` |
| 8 | `public/dashboard-siswa.html` | Memuat CDN Supabase, `db.js`, `html5-qrcode` | Ganti tag `<script>` dan hubungkan penuh ke `window.FirebaseDB` |
| 9 | `supabase/functions/admin-users` | Edge Function (Deno) untuk buat/hapus user auth | Digantikan oleh Firebase Cloud Function `adminUsers` |
| 10 | `supabase/functions/auth-bridge` | Edge Function penerbit Custom Token | Tidak diperlukan lagi jika Auth murni menggunakan Firebase Auth |
| 11 | `supabase/schema.sql` | DDL Postgres, RLS Policies, RPC Functions | Digantikan oleh Cloud Firestore Data Model & `firestore.rules` |

---

## 3. AUDIT KETERGANTUNGAN RPC SUPABASE

Supabase saat ini menangani 3 operasi terproteksi via PL/pgSQL RPC:

1. **RPC `submit_presensi(p_token)`:**
   - *Fungsi:* Menerima presensi QR siswa dengan validasi status sesi, expiry, kesesuaian kelas, dan pencegahan duplikasi (`UNIQUE(sesi_id, siswa_id)`).
   - *Pengganti Firestore:* Ditangani oleh transaksi atomik client-side (`runTransaction` di `firebase-firestore.js`) yang dijamin aman oleh aturan `firestore.rules` (kunci dokumen atomik `ATT_{sesi_id}_{siswa_uid}`).

2. **RPC `log_activity(p_aksi, p_detail)`:**
   - *Fungsi:* Mencatat log audit aktivitas pengguna.
   - *Pengganti Firestore:* Ditangani oleh penulisan dokumen ke koleksi `/activity_logs` dengan `addDoc` / `setDoc`.

3. **RPC `get_session_attendees(p_sesi_id)`:**
   - *Fungsi:* Mengambil daftar siswa yang hadir pada suatu sesi.
   - *Pengganti Firestore:* Ditangani oleh query `getDocs(query(collection(db, 'attendance_records'), where('sesiId', '==', sesiId)))`.

---

## 4. KESIMPULAN AUDIT
Aplikasi Absensi360 memiliki arsitektur terpisah (*decoupled*) antara UI dan Data Layer. Dengan adanya adapter Firebase yang sudah diuji pada Test Harness (`public/test-firebase.html`), migrasi penuh ke Firebase `ab360new` dapat dilaksanakan secara mulus tanpa mengubah struktur antarmuka maupun alur kerja pengguna.
