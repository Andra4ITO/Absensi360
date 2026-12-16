# LAPORAN VERIFIKASI KESIAPAN FIREBASE LIVE (`ab360new`) — FASE 2.5 ABSENSI360

- **Proyek:** `C:\Absensi360`
- **Target Firebase Project:** `ab360new` (Spark Plan)
- **Waktu Pemeriksaan:** 2026-12-06
- **Sifat Pemeriksaan:** 100% *Read-Only* (Tidak mengubah kode aplikasi, tidak membuat/mengubah akun, tidak menyentuh Supabase, dan tidak melakukan deployment).

---

## 1. Ringkasan Status Pemeriksaan

| No | Item Pemeriksaan | Status | Metode Verifikasi & Bukti |
| :-: | :--- | :---: | :--- |
| **1** | Firebase Auth Email/Password aktif | **SIAP (AKTIF)** | Probe *read-only* `identitytoolkit.googleapis.com/v1/accounts:signInWithPassword` terhadap alamat uji non-eksisten mengembalikan `400 INVALID_LOGIN_CREDENTIALS` (bukan `OPERATION_NOT_ALLOWED`), dan `getProjectConfig` mengembalikan `200` dengan `authorizedDomains: ["localhost", "ab360new.firebaseapp.com", "ab360new.web.app"]`. |
| **2** | Konfigurasi `firebase-config.js` menunjuk ke `ab360new` | **SIAP (COCOK)** | Terverifikasi pada `public/js/firebase-config.js` (`projectId: "ab360new"`, `authDomain: "ab360new.firebaseapp.com"`, `storageBucket: "ab360new.firebasestorage.app"`) dan `.firebaserc` (`"default": "ab360new"`). |
| **3** | Cloud Firestore tersedia | **SIAP (AKTIF)** | Probe GET tanpa autentikasi ke `firestore.googleapis.com/v1/projects/ab360new/databases/(default)/documents/settings/school` (serta `profiles/probe-check` & `pengumuman/probe-check`) mengembalikan `403 PERMISSION_DENIED` (*Missing or insufficient permissions*), membuktikan database `(default)` sudah aktif dan tidak terbuka secara anonim. |
| **4** | Security Rules & Composite Indexes terpasang | **BELUM TERVERIFIKASI / PERLU TINDAKAN** | API klien publik tidak dapat membaca isi aktif Rules maupun daftar Indexes di `ab360new`. Selain itu, `firebase` CLI (`firebase.cmd`) dan `node_modules` belum terpasang di mesin ini, serta Rules/Indexes hasil Fase 1 belum pernah di-deploy. Kemungkinan besar `firestore.rules` dan `firestore.indexes.json` (17 indeks termasuk `pengumuman`) **belum terpasang** di live `ab360new`. |
| **5** | Akun Admin ada di Auth & punya profil Admin di Firestore | **PERLU VERIFIKASI MANUAL** | Tidak dapat diperiksa tanpa akses Firebase Console atau kredensial Admin SDK (bacaan publik ditolak `403 PERMISSION_DENIED`). **Tidak ditebak** — wajib dicek manual oleh pemilik proyek di Firebase Console `ab360new`. |
| **6** | Koneksi aplikasi ke Firebase dari `http://localhost:3000` | **TERKENDALA (SERVER 3000 BELUM AKTIF)** | Koneksi keluar dari mesin lokal ke CDN Firebase (`gstatic.com/.../11.6.0/firebase-app.js` → `200`), Identity Toolkit (`200`), dan Firestore (`403`) berjalan normal serta `"localhost"` sudah terdaftar di `authorizedDomains`. Namun `http://localhost:3000/` mengembalikan *fetch failed* karena server lokal pada port `3000` saat ini tidak sedang menyala. |

---

## 2. Detail Kendala yang Ditemukan

1. **Server Pengembangan Lokal `http://localhost:3000` Tidak Berjalan:**
   - Pengujian `fetch('http://localhost:3000/')` gagal (*unreachable*). Untuk menguji halaman login Fase 2 dan dashboard di browser, server statis untuk folder `public/` harus dijalankan pada port `3000`.
2. **Firebase CLI Belum Terpasang & Rules/Indexes Belum Terverifikasi/Terdeploy:**
   - `C:\Absensi360\node_modules` bernilai `False` (`npm install` belum dijalankan) dan `firebase.cmd` tidak ditemukan pada `PATH`.
   - File [firestore.rules](file:///C:/Absensi360/firestore.rules) dan [firestore.indexes.json](file:///C:/Absensi360/firestore.indexes.json) (17 composite index) belum pernah di-deploy ke project `ab360new`. Jika kode Fase 2/3 dijalankan langsung sebelum Rules & Indexes terpasang, operasi berikut akan gagal (`permission-denied` atau `failed-precondition`):
     - Pembuatan akun Guru/Siswa oleh Admin lewat Secondary App (`profiles` `allow create`).
     - Penulisan presensi siswa `ATT_{sesi_id}_{uid}` oleh Siswa pada Spark Plan (`attendance_records` `allow create`).
     - Checkout tiket parkir (`parking_tickets` `updated_at` `snake_case`).
     - Pembacaan koleksi baru `pengumuman`.
     - Kueri komposit (`where` + `orderBy`) pada `profiles`, `kelas`, `mapel`, `attendance_sessions`, `attendance_records`, `parking_tickets`, dan `pengumuman`.
3. **Status Akun Admin & Profil Admin di `ab360new` Belum Terkonfirmasi Secara Independen:**
   - Tanpa login ke Firebase Console `ab360new` (atau memakai Admin SDK / login interaktif), tidak dapat dipastikan apakah akun Admin yang sudah ada di Authentication `ab360new` telah memiliki dokumen pendamping `profiles/{uid}` di Firestore dengan `role: "admin"` dan `status: "aktif"`.

---

## 3. Langkah Manual yang Diperlukan (Oleh Pemilik Proyek)

Mohon periksa dan siapkan hal berikut secara manual di **Firebase Console (`ab360new`)** serta lingkungan lokal:

1. **Cek Firebase Authentication (`ab360new` → Authentication):**
   - Tab **Users**: Pastikan akun Admin lama sudah terdaftar (catat `UID` dan email-nya, misalnya `admin@mupa.local` atau email Admin Anda — **jangan** mengubah password, UID, atau menghapus akun tersebut).
   - Tab **Sign-in method**: Konfirmasikan penyedia **Email/Password** berstatus *Enabled* (dan *Email link / passwordless* sesuai kebutuhan tetap aman).
   - Tab **Settings → Authorized domains**: Sudah terverifikasi memuat `localhost`, `ab360new.firebaseapp.com`, dan `ab360new.web.app`.
2. **Cek Profil Admin di Cloud Firestore (`ab360new` → Firestore Database → Data):**
   - Pastikan ada koleksi `profiles` berisi dokumen dengan **Document ID = UID Admin** di Authentication, serta minimal field berikut:
     - `id`: `<UID Admin>`
     - `uid`: `<UID Admin>`
     - `role`: `"admin"`
     - `status`: `"aktif"`
     - `nama`: `"Admin ..."`
     - `email`: `"<email Admin>"`
   - Pastikan **tidak** ada penghapusan/modifikasi terhadap akun Admin lama.
3. **Pasang Security Rules & Composite Indexes Fase 1 ke `ab360new` (Setelah Anda Menyetujui Deploy):**
   - Salin isi [firestore.rules](file:///C:/Absensi360/firestore.rules) ke **Firestore Database → Rules** lalu klik **Publish** (atau deploy lewat Firebase CLI setelah terpasang dan login).
   - Buat/deploy **17 indeks komposit** dari [firestore.indexes.json](file:///C:/Absensi360/firestore.indexes.json) di **Firestore Database → Indexes** (atau via `firebase deploy --only firestore:rules,firestore:indexes` setelah Anda menyetujui deployment).
4. **Nyalakan Server Lokal di `http://localhost:3000` dan Uji Login Fase 2 Sebelum Fase 3:**
   - Jalankan server statis yang melayani `C:\Absensi360\public` pada `http://localhost:3000`.
   - Uji login Admin di `http://localhost:3000/` untuk memastikan koneksi Auth + pembacaan `profiles/{uid}` di `ab360new` benar-benar berhasil.

---

## 4. Kesimpulan: Apakah Aman Melanjutkan ke Fase 3?

**BELUM AMAN untuk langsung beralih ke pengujian live Fase 3** sebelum prasyarat di atas diselesaikan:
- Pondasi layanan cloud `ab360new` **sudah aktif** (Email/Password Auth aktif, `authorizedDomains` mencakup `localhost`, CDN Firebase 11.6.0 terhubung, dan database Firestore `(default)` tersedia).
- Namun **pengecekan manual akun/profil Admin di `ab360new`**, **pemasangan `firestore.rules` & `firestore.indexes.json` ke `ab360new`**, serta **menjalankan server `http://localhost:3000`** untuk memverifikasi login Admin Fase 2 secara live wajib diselesaikan terlebih dahulu agar implementasi & pengujian **Fase 3 (Dashboard Admin, Guru, Siswa, Presensi, Parkir, dan Pengumuman)** tidak terhambat oleh `permission-denied` maupun missing index.

*(Laporan selesai. Tidak ada file kode, aturan keamanan, akun, maupun database yang diubah selama pemeriksaan Fase 2.5 ini.)*
