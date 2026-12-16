# AUDIT PEMULIHAN BACKEND SUPABASE — ABSENSI360

**Proyek:** `C:\Absensi360` — Sistem Presensi Digital MUPA (SMKS Muhammadiyah Pakem)  
**Target Backend Utama:** Supabase (`pxgpwmseazppgrtnxxfh`)  
**Status Dokumen:** TAHAP 1 — Read-Only Audit (**MENUNGGU PERSETUJUAN SEBELUM IMPLEMENTASI**)  
**Tanggal Audit:** 5 Desember 2026  

> [!IMPORTANT]
> **Kepatuhan Audit Read-Only:**  
> Pemeriksaan dilakukan secara *read-only* tanpa mengubah file kode, konfigurasi Firebase/Supabase, tabel, RLS, RPC, akun, maupun melakukan deployment. Seluruh API key, anon key, service-role key, token, dan password tidak dicantumkan dalam laporan ini.

---

## 1. Kondisi Backend Saat Ini

1. **Supabase Masih Menjadi Backend Aktif Utama Produksi:**  
   Seluruh 6 halaman HTML produksi ([index.html](file:///c:/Absensi360/public/index.html), [dashboard-admin.html](file:///c:/Absensi360/public/dashboard-admin.html), [dashboard-guru.html](file:///c:/Absensi360/public/dashboard-guru.html), [dashboard-siswa.html](file:///c:/Absensi360/public/dashboard-siswa.html), [forgot-password.html](file:///c:/Absensi360/public/forgot-password.html), [reset-password.html](file:///c:/Absensi360/public/reset-password.html)) saat ini memuat `@supabase/supabase-js@2` dan berjalan di atas Supabase project `pxgpwmseazppgrtnxxfh` (`window.SB`, `window.DB`, `window.Auth`).
2. **Lokasi Konfigurasi Supabase Sebenarnya:**  
   File bernama `public/js/supabase-config.js` **tidak ada**. Konfigurasi URL/klien Supabase dan domain virtual `@mupa.local` berada di [public/js/config.js](file:///c:/Absensi360/public/js/config.js) dan [public/js/supabase.js](file:///c:/Absensi360/public/js/supabase.js).
3. **Firebase Belum Mengambil Alih Halaman Produksi:**  
   Seluruh modul Firebase (`firebase-*.js`) hanya dimuat pada halaman uji coba terisolasi [public/test-firebase.html](file:///c:/Absensi360/public/test-firebase.html). Tidak ada halaman login atau dashboard produksi yang memuat SDK Firebase.
4. **Celah & Sisa Transisi yang Ditemukan (Penyebab Alur Supabase Tidak Konsisten 100%):**  
   Meskipun halaman produksi sudah terhubung ke Supabase, ditemukan beberapa **bug pemutus alur dan sisa transisi** yang wajib dibenahi untuk memulihkan operasi Supabase secara penuh dan konsisten:
   - [public/js/auth.js](file:///c:/Absensi360/public/js/auth.js) masih menyimpan logika *Auth Bridge* (`exchangeAuthBridge` ke Edge Function `auth-bridge`, pembersihan Firebase di `resolveSessionUser()` & `logout()`, serta duplikasi baris pembersihan `sessionKeys`).
   - [public/js/dashboard-guru.js](file:///c:/Absensi360/public/js/dashboard-guru.js) masih mengandalkan `localStorage` (`mupa_attendance_sessions`, `mupa_presensi_records`, `mupa_users`) untuk membaca sesi aktif, daftar hadir, riwayat sesi, dan statistik, serta menghasilkan **token QR yang tidak sinkron** dengan yang disimpan di Postgres Supabase.
   - [public/js/dashboard-siswa.js](file:///c:/Absensi360/public/js/dashboard-siswa.js) memiliki fitur **Tiket Parkir Digital** (`parkirMasuk`, `karcisKeluar`, `renderKarcis`) yang memanggil method `ParkingTicketStore.createTicket`, `processExit`, dan `getDurasiText` yang **tidak terdefinisi** serta memakai field `camelCase` alih-alih `snake_case` milik Supabase `parking_tickets`.

---

## 2. Daftar File yang Menggunakan Supabase

| File | Cara Penggunaan Supabase | Status Kesiapan untuk Supabase |
| :--- | :--- | :--- |
| [public/js/config.js](file:///c:/Absensi360/public/js/config.js) | Menyimpan `window.MUPA.supabase` (URL project `pxgpwmseazppgrtnxxfh`), `emailDomain: 'mupa.local'`, dan pengaturan sekolah. | **Siap / Aktif** |
| [public/js/supabase.js](file:///c:/Absensi360/public/js/supabase.js) | Menginisialisasi `window.SB.client` via `@supabase/supabase-js@2`, `identifierToEmail()`, `signIn()`, `signOut()`, `getUser()`, `getSession()`, `invokeFunction()`. | **Siap / Aktif** |
| [public/js/db.js](file:///c:/Absensi360/public/js/db.js) | Lapisan data terpusat `window.DB`. Merujuk ke tabel `profiles`, `kelas`, `jurusan`, `mapel`, `attendance_sessions`, `attendance_records`, `parking_tickets`, `settings`; RPC `submit_presensi`, `get_session_attendees`, `log_activity`; Edge Function `admin-users`. | **Aktif (1 catatan di `createSession` token & metadata `localStorage`)** |
| [public/js/auth.js](file:///c:/Absensi360/public/js/auth.js) | `window.Auth`: `login()`, `resolveSessionUser()`, `requireRole()`, `requireAuthAsync()`, `logout()`, `hasSession()`. | **Aktif (memuat sisa kode `auth-bridge` & Firebase logout)** |
| [public/js/layout.js](file:///c:/Absensi360/public/js/layout.js) | Memanggil `window.Auth.requireRole()` dan `window.Auth.logout()`. | **Siap / Aktif** |
| [public/js/login.js](file:///c:/Absensi360/public/js/login.js) | Memanggil `window.Auth.hasSession()`, `resolveSessionUser()`, `login()`, `roleHome()`. | **Siap / Aktif** |
| [public/js/dashboard-admin.js](file:///c:/Absensi360/public/js/dashboard-admin.js) | 19 pemanggilan `window.DB` (`listProfiles`, `listKelas`, `listJurusan`, `listMapel`, `createUser`, `updateProfile`, `deleteUser`, `upsertKelas/Jurusan/Mapel`, `deleteKelas/Jurusan/Mapel`, `listRecordsByTanggal`, `listRecordsByRange`). | **Siap / Aktif (100% via `window.DB`)** |
| [public/js/dashboard-guru.js](file:///c:/Absensi360/public/js/dashboard-guru.js) | `Auth.requireAuthAsync('guru')`, `DB.listMapel`, `DB.listJurusan`, `DB.createSession`, `DB.closeSession` — **namun** pembacaan sesi & daftar hadir masih lewat `localStorage` dan token QR bentrok dengan `db.js`. | **Perlu Pemulihan** |
| [public/js/dashboard-siswa.js](file:///c:/Absensi360/public/js/dashboard-siswa.js) | `Auth.requireAuthAsync('siswa')`, `DB.submitPresensi`, `DB.listRecordsBySiswa`, `DB.listParkingTickets`, `DB.logActivity` — **namun** `parkirMasuk()`, `karcisKeluar()`, `renderKarcis()` rusak (method `ParkingTicketStore` belum lengkap & belum `await`). | **Perlu Pemulihan** |
| [public/index.html](file:///c:/Absensi360/public/index.html), [dashboard-admin.html](file:///c:/Absensi360/public/dashboard-admin.html), [dashboard-guru.html](file:///c:/Absensi360/public/dashboard-guru.html), [dashboard-siswa.html](file:///c:/Absensi360/public/dashboard-siswa.html) | Memuat CDN `@supabase/supabase-js@2` + `config.js` + `supabase.js` + `db.js` + `auth.js`. | **Siap / Aktif** |
| [public/forgot-password.html](file:///c:/Absensi360/public/forgot-password.html), [public/reset-password.html](file:///c:/Absensi360/public/reset-password.html) | Memanggil `window.SB.client.auth.resetPasswordForEmail()`, `onAuthStateChange()`, dan `updateUser()`. | **Aktif (Supabase Auth)** |
| [supabase/functions/admin-users/index.ts](file:///c:/Absensi360/supabase/functions/admin-users/index.ts) | Edge Function untuk create/delete akun guru & siswa dengan proteksi `PROTECTED_ADMIN_IDS` dan verifikasi admin aktif. | **Siap (Backend Supabase)** |
| [supabase/schema.sql](file:///c:/Absensi360/supabase/schema.sql) | Mendefinisikan seluruh 9 tabel, RLS policies, trigger `protect_profile_fields`/`handle_new_user`, dan 3 RPC (`submit_presensi`, `log_activity`, `get_session_attendees`). | **Acuan Skema Aktif** |

---

## 3. Daftar File yang Menggunakan Firebase

*(Sesuai aturan keamanan: konfigurasi Firebase TIDAK akan dihapus, hanya diisolasi agar tidak mengganggu jalur utama Supabase).*

| File | Peran Firebase Saat Ini | Dampak ke Aplikasi Produksi |
| :--- | :--- | :--- |
| [public/test-firebase.html](file:///c:/Absensi360/public/test-firebase.html) | Halaman test harness terisolasi FASE 3.2.1.20 yang memuat `firebase-*.js` + `auth.js` + `supabase.js`. | Tidak dimuat dari menu navigasi utama mana pun. |
| [public/js/firebase-config.js](file:///c:/Absensi360/public/js/firebase-config.js) | Menyimpan `window.FIREBASE_CONFIG` (project `ab360new`). | Tidak dimuat oleh halaman produksi. |
| [public/js/firebase-init.js](file:///c:/Absensi360/public/js/firebase-init.js) | Inisialisasi Firebase Modular SDK v11.6.0 ke `window.FB`. | Tidak dimuat oleh halaman produksi. |
| [public/js/firebase-auth.js](file:///c:/Absensi360/public/js/firebase-auth.js) | Adapter `window.FirebaseAuth`. | Tidak dimuat oleh halaman produksi. |
| [public/js/firebase-firestore.js](file:///c:/Absensi360/public/js/firebase-firestore.js) | Adapter `window.FirebaseDB`. | Tidak dimuat oleh halaman produksi. |
| [public/js/firebase-error.js](file:///c:/Absensi360/public/js/firebase-error.js) | Mapper error `window.FirebaseError`. | Tidak dimuat oleh halaman produksi. |
| [public/js/auth.js](file:///c:/Absensi360/public/js/auth.js) | Berisi `exchangeAuthBridge()` (`invokeFunction('auth-bridge')`) serta blok opsional `window.FirebaseAuth` / `window.FB` pada `resolveSessionUser()` & `logout()`. | Di halaman produksi `exchangeAuthBridge()` selalu return `null`, namun masih menjadi dead/bridge dependency di `auth.js`. |
| `firebase.json`, `.firebaserc`, `firestore.rules`, `firestore.rules.draft`, `functions/` | Konfigurasi infrastruktur Firebase Hosting / Firestore / Functions. | Hanya konfigurasi repositori/hosting (`firebase.json` melayani folder `public/`). |

---

## 4. Potensi Konflik & Masalah Teknis yang Teridentifikasi

### 4.1. Konflik Inisialisasi Supabase vs Firebase
- **Pada halaman produksi:** **Tidak ada konflik inisialisasi** karena skrip `firebase-*.js` tidak di-import di `index.html` maupun ketiga `dashboard-*.html`.
- **Pada `test-firebase.html`:** Namespace sudah terisolasi (`window.SB`/`window.DB`/`window.Auth` untuk Supabase vs `window.FB`/`window.FirebaseDB`/`window.FirebaseAuth` untuk Firebase).

### 4.2. Konflik & Bug Nyata pada Alur Operasional Supabase

1. **Kritis — Token QR Guru Tidak Sama dengan Token di Database Supabase (`dashboard-guru.js` vs `db.js`):**
   - `dashboard-guru.js` baris `61` membangkitkan token lokal `'TKN-XXXXXX'`, mengirimnya ke `DB.createSession({ ..., token: session.token })` (baris `91`), dan merender QR code dengan `s.token` (`TKN-...`, baris `500`).
   - **Namun** `db.js` baris `355` (`createSession`) mengabaikan `data.token` dan selalu membangkitkan token baru `randomToken()` berformat `'QR-...'` sebelum `INSERT` ke `public.attendance_sessions`!
   - **Dampak:** Saat siswa scan QR Guru di halaman `dashboard-siswa.html`, RPC `submit_presensi(p_token)` mencari `where token = 'TKN-...'` di Postgres yang sebenarnya menyimpan `'QR-...'`, sehingga presensi QR **akan selalu gagal (`'QR tidak dikenali.'`)**!

2. **Kritis — `dashboard-guru.js` Masih Berbasis `localStorage` (Tidak Membaca Data Supabase):**
   - Komentar pada baris `297–298` berbunyi `// Supabase Database tidak dipakai lagi untuk data guru/mapel/sesi.`
   - Fungsi `getSessionsByGuru()`, `getRecordsBySession()`, `computeStats()` (`const total = 36;` statis), `loadSesiAktif()`, `loadDaftarHadir()`, `loadRiwayatSesi()`, dan `updateGuruStats()` seluruhnya membaca dari `localStorage` (`mupa_attendance_sessions`, `mupa_presensi_records`, `mupa_users`), bukan dari `window.DB.listSessionsByGuru()` atau `window.DB.getSessionAttendees()`.
   - Akibatnya: daftar siswa yang sudah berhasil presensi via RPC Supabase tidak muncul di Dashboard Guru, dan sesi guru tidak tersinkron antar perangkat.

3. **Kritis — Fitur Tiket Parkir Rusak pada `dashboard-siswa.js` (`ParkingTicketStore`):**
   - `ParkingTicketStore` pada baris `69–88` hanya mendefinisikan `getActiveTicketByStudent` dan `getTicketsByStudent` (keduanya `async`).
   - Pada fungsi `parkirMasuk()`, `karcisKeluar()`, dan `renderKarcis()` (baris `1315–1435`):
     - Memanggil `ParkingTicketStore.createTicket()`, `ParkingTicketStore.processExit()`, dan `ParkingTicketStore.getDurasiText()` yang **belum didefinisikan** (`TypeError` saat tombol ditekan).
     - Memanggil `ParkingTicketStore.getActiveTicketByStudent()` secara sinkron tanpa `await`.
     - Membaca properti `camelCase` (`ticket.plat`, `ticket.studentNama`, `ticket.waktuMasuk`, `ticket.waktuKeluar`) padahal hasil `DB.listParkingTickets()` dari Postgres `parking_tickets` mengembalikan `snake_case` (`plat_nomor`, `siswa_nama`, `waktu_masuk`, `waktu_keluar`).
   - Tambahan: fungsi `submitPresensi()` / presensi parkir di baris `1237` menyimpan `record` parkir ke `localStorage` (`PARKING_KEY`), dan `ParkingTicketStore.getTicketsByStudent()` di baris `81` memfilter `{ status: 'PARKIR' }` sehingga histori tiket `SUDAH KELUAR` tidak ikut diambil saat restore!

4. **Sedang — Duplikasi & Sisa Kode Bridge di `auth.js`:**
   - Baris `184–188` pada `logout()` menjalankan `sessionKeys.forEach(...)` dua kali berturut-turut.
   - `auth.js` masih memuat `exchangeAuthBridge()` dan pengecekan `window.FirebaseAuth`/`window.FB`. (Dapat dipertahankan aman atau dijadikan non-aktif murni tanpa menyentuh file Firebase).

5. **Catatan Skema Tabel vs `db.js`:**
   - Seluruh 9 tabel di `supabase/schema.sql` (`profiles`, `kelas`, `jurusan`, `mapel`, `attendance_sessions`, `attendance_records`, `parking_tickets`, `settings`, `activity_log`) dan seluruh 3 RPC (`submit_presensi`, `get_session_attendees`, `log_activity`) serta Edge Function `admin-users` sudah dirujuk **dengan nama tabel, kolom, dan parameter yang tepat** oleh `public/js/db.js`, kecuali dua poin minor:
     - `jurusan.status` & `mapel.kategori/status` disimpan di `localStorage` (`mupa_jurusan_meta`, `mupa_mapel_meta`) dengan graceful fallback karena kolom belum ada di `schema.sql` (tidak menyebabkan error Supabase).
     - `db.js` tidak menerima `data.token` dari pemanggil luar pada `createSession` (selalu pakai `randomToken()` dari `db.js` — ini bagus untuk keamanan bila `dashboard-guru.js` memakai `result.token` hasil return `await window.DB.createSession()`).

---

## 5. Kondisi Autentikasi, Session, Logout, dan Role

| Alur | Mekanisme Saat Ini ([auth.js](file:///c:/Absensi360/public/js/auth.js), [supabase.js](file:///c:/Absensi360/public/js/supabase.js), [layout.js](file:///c:/Absensi360/public/js/layout.js)) | Kondisi |
| :--- | :--- | :---: |
| **Login (`index.html` + `login.js`)** | `Auth.login(identifier, pw)` → `SB.signIn()` (`identifierToEmail` → `<id>@mupa.local`) → `resolveSessionUser()` → redirect ke `ROLE_HOME[user.role]`. | **Berjalan dengan Supabase Auth** |
| **Session & Role Check** | `Layout.mount()` / `Auth.requireAuthAsync(role)` → `Auth.requireRole(role)` → `SB.getUser()` + `DB.getProfile(uid)` → verifikasi `profile.status === 'aktif'` dan `user.role === role`. | **Berjalan dengan Supabase (SSOT `public.profiles`)** |
| **Proteksi Role Admin/Guru/Siswa** | Jika `user.role !== role`, redirect otomatis ke `roleHome(user.role)`. | **Aman & Konsisten** |
| **Logout** | `Auth.logout()` membersihkan key `localStorage` sesi lama, memanggil `window.SB.signOut()`, lalu redirect ke `/`. | **Berjalan (ada duplikasi loop `sessionKeys` & fallback Firebase no-op)** |
| **Lupa / Reset Password** | `forgot-password.html` & `reset-password.html` memakai `window.SB.client.auth` langsung. | **Berjalan dengan Supabase Auth** *(catatan: akun `@mupa.local` tidak punya inbox email asli)* |

---

## 6. Risiko Pemulihan

| No | Risiko | Dampak | Mitigasi |
| :---: | :--- | :---: | :--- |
| 1 | **Memutus Sesi/Token Saat Menyelaraskan `dashboard-guru.js` & `db.js`** | Tinggi | Pastikan `dashboard-guru.js` menunggu (`await`) respons `DB.createSession()` dan merender QR code menggunakan `created.token` (`QR-...`) yang benar-benar tersimpan di Postgres, bukan token lokal acak sebelum simpan. |
| 2 | **Ketidakcocokan `kelas_nama` Saat Siswa Scan QR (`submit_presensi`)** | Tinggi | `submit_presensi` di `schema.sql` membandingkan `upper(trim(v_profile.kelas)) <> upper(trim(v_sesi.kelas_nama))`. Guru harus mengirim `kelasNama` (`"X RPL 1"`) yang persis sama formatnya dengan `profiles.kelas` siswa (dan pastikan `dashboard-guru.js` tidak memakai data `localStorage` usang). |
| 3 | **Data Guru Lokal (`mupa_attendance_sessions`) Hilang Tampilan Saat Beralih ke Query DB** | Sedang | Sesi baru akan dibaca dari `DB.listSessionsByGuru()`; sediakan backup file sebelum mengubah `dashboard-guru.js`, dan jangan hapus `localStorage` jika masih diperlukan sebagai fallback saat error jaringan saja. |
| 4 | **Error Parkir Digital di `dashboard-siswa.js` Karena Mix `camelCase` vs `snake_case`** | Sedang | Normalisasi adapter `ParkingTicketStore` agar memanggil `await window.DB.createParkingTicket()` dan `await window.DB.checkoutParkingTicket()` serta mendukung field `snake_case` Postgres (`plat_nomor`, `siswa_nama`, `waktu_masuk`, `waktu_keluar`, `nomor_tiket`). |
| 5 | **Tersentuhnya File Firebase atau Akun Admin Secara Tidak Sengaja** | Kritis | File `firebase-*.js`, `test-firebase.html`, `firestore.rules`, dan fungsi Admin (`PROTECTED_ADMIN_IDS`) tidak disentuh sama sekali; semua file yang akan diedit dibuatkan backup terlebih dahulu. |

---

## 7. Urutan Pemulihan Paling Aman (Bertahap)

1. **Tahap 1 — Backup Seluruh File Target:** Cadangkan `public/js/auth.js`, `public/js/db.js`, `public/js/dashboard-guru.js`, dan `public/js/dashboard-siswa.js` ke folder `backup/`.
2. **Tahap 2 — Perapihan `public/js/auth.js`:**
   - Hapus duplikasi baris pembersihan `sessionKeys` pada `logout()`.
   - Nonaktifkan atau jaga agar `exchangeAuthBridge()` tidak memicu panggilan tambahan selama Supabase menjadi backend tunggal produksi (tanpa menghapus file `firebase-*.js`).
3. **Tahap 3 — Pemulihan Sinkronisasi QR & Sesi Guru di `public/js/dashboard-guru.js` (dan `db.js` bila perlu):**
   - Ubah `bukaSesi()` agar menunggu hasil `await window.DB.createSession(...)`, dan gunakan `token` + `id` hasil kembalian Supabase (`QR-...`) untuk membuat QR code.
   - Hubungkan `loadSesiAktif()`, `loadRiwayatSesi()`, `loadDaftarHadir()`, `tutupSesi()`, `renderStats()`, dan `updateGuruStats()` agar membaca sumber kebenaran dari Supabase (`DB.listSessionsByGuru`, `DB.getSessionAttendees`, `DB.closeSession`, serta jumlah siswa kelas dari `DB.listProfiles` jika diizinkan RLS — *catatan: RLS `p_profiles_select` hanya mengizinkan pemilik atau Admin membaca `profiles`, jadi Guru tidak bisa meng-query `profiles` siswa lain secara langsung; gunakan `DB.getSessionAttendees` dan fallback UI yang aman*).
4. **Tahap 4 — Pemulihan Fitur Parkir Digital & QR di `public/js/dashboard-siswa.js`:**
   - Lengkapi `ParkingTicketStore` dengan `async createTicket()` (`DB.createParkingTicket`), `async processExit()` (`DB.checkoutParkingTicket`), `getDurasiText()`, serta perbaikan `getTicketsByStudent()` agar mengambil semua status tiket siswa.
   - Perbarui `parkirMasuk()`, `karcisKeluar()`, dan `renderKarcis()` agar memakai `await` dan membaca properti `snake_case` (`plat_nomor`, `siswa_nama`, `waktu_masuk`, `waktu_keluar`, `nomor_tiket`).
   - Pastikan alur scan QR `handleQRDecoded()` di `dashboard-siswa.js` kompatibel penuh dengan payload `{ type: 'MUPA_ATTENDANCE', sessionId, token }` dan meneruskan `token` (`QR-...`) ke `DB.submitPresensi(token)`.
5. **Tahap 5 — Pengujian End-to-End Jalur Supabase (3 Role):**
   - Verifikasi sintaks JS seluruh berkas.
   - Uji login Admin, Guru, dan Siswa lewat Supabase Auth (`pxgpwmseazppgrtnxxfh`).
   - Uji Admin buat/kelola data, Guru buka sesi QR (`QR-...`) → Siswa scan QR → tercatat di `attendance_records` → muncul di daftar hadir Guru, dan uji karcis parkir masuk/keluar tersimpan di `parking_tickets`.

---

## 8. Daftar File yang Nantinya Perlu Diperbaiki (Setelah Persetujuan)

| File Target | Jenis Perbaikan yang Diperlukan | Prioritas |
| :--- | :--- | :---: |
| [public/js/dashboard-guru.js](file:///c:/Absensi360/public/js/dashboard-guru.js) | Sinkronkan `bukaSesi()` dengan `await DB.createSession()` agar QR memakai token asli dari DB; ubah `loadSesiAktif()`, `loadDaftarHadir()`, `loadRiwayatSesi()`, `tutupSesi()`, dan statistik agar membaca data dari `window.DB` (Supabase), bukan `localStorage`. | **Tinggi** |
| [public/js/dashboard-siswa.js](file:///c:/Absensi360/public/js/dashboard-siswa.js) | Lengkapi `ParkingTicketStore` (`createTicket`, `processExit`, `getDurasiText`), tambahkan `await` pada `parkirMasuk()` & `karcisKeluar()`, normalisasi field `snake_case` pada `renderKarcis()`, dan pastikan konsistensi scan QR ke `DB.submitPresensi(token)`. *(Tanpa mengubah Google Maps, geofencing 100m, maupun layout visual yang sudah selesai).* | **Tinggi** |
| [public/js/auth.js](file:///c:/Absensi360/public/js/auth.js) | Bersihkan duplikasi baris `sessionKeys` di `logout()` dan rapikan sisa jalur `auth-bridge` agar Supabase murni tanpa efek samping. | **Sedang** |
| [public/js/db.js](file:///c:/Absensi360/public/js/db.js) | Opsional/verifikasi: pastikan `createSession()` mengembalikan seluruh kolom sesi (termasuk `token` & `expires_at`) dan `submitPresensi()` menangani respons RPC secara konsisten. | **Rendah** |

*(Catatan: [dashboard-admin.js](file:///c:/Absensi360/public/js/dashboard-admin.js), [config.js](file:///c:/Absensi360/public/js/config.js), [supabase.js](file:///c:/Absensi360/public/js/supabase.js), [layout.js](file:///c:/Absensi360/public/js/layout.js), dan [login.js](file:///c:/Absensi360/public/js/login.js) sudah berjalan langsung di atas Supabase dan **tidak perlu diubah** untuk pemulihan).*

---

*Audit selesai tanpa mengubah satu file pun. Saya berhenti di sini dan menunggu persetujuan Anda sebelum memulai implementasi pemulihan pada daftar file di Bagian 8.*
