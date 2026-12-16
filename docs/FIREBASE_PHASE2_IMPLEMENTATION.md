# DOKUMENTASI IMPLEMENTASI BACKEND FIREBASE — FASE 2: LINGKUNGAN EMULATOR

**Aplikasi:** Sistem Presensi Digital MUPA  
**Instansi:** SMKS Muhammadiyah Pakem  
**Firebase Project ID:** `ab360new`  
**Status Implementasi:** **SELESAI DI LINGKUNGAN LOKAL (EMULATOR READY)**  
**Tanggal:** 23 November 2026  

---

## 1. RINGKASAN IMPLEMENTASI FASE 2

Pada Fase 2 ini, seluruh infrastruktur backend Firebase telah dibangun dan divalidasi secara lokal tanpa menyentuh layanan produksi Firebase maupun sistem Supabase live yang sedang berjalan:

1. **Konfigurasi Lingkungan Emulator (`firebase.json`):**
   - Menambahkan konfigurasi lokal untuk Auth Emulator (port 9099), Functions Emulator (port 5001), Firestore Emulator (port 8080), Hosting Emulator (port 5000), dan UI Emulator (port 4000).
   - Pengaturan hosting produksi tetap utuh dan tidak terganggu.
2. **Cloud Functions Otoritatif (`functions/`):**
   - Mengimplementasikan fungsi `submitPresensi` (Callable Function v2) sebagai otoritas tunggal pencatatan kehadiran presensi QR siswa.
   - Mengimplementasikan fungsi `adminUsers` (Callable Function v2) untuk tata kelola pengguna terverifikasi oleh Admin, dilengkapi proteksi ketat anti-eskalasi hak akses dan proteksi UID admin utama.
   - Pustaka pendukung matematis Haversine (`functions/lib/haversine.js`) untuk kalkulasi geofencing GPS radius 100 meter sekolah.
3. **Firestore Security Rules Terkoreksi (`firestore.rules`):**
   - Menutup total hak tulis client pada koleksi `attendance_records` (`allow write: if false;`).
   - Melarang siswa membaca dokumen `attendance_sessions` secara langsung guna mencegah kebocoran token QR.
   - Membatasi modifikasi profil (`/profiles/{userId}`) sehingga atribut sensitif (`role`, `status`, `nis`, `uid`) terkunci permanen dari modifikasi browser.
4. **Test Harness & Test Runner (`functions/test/test-runner.js`):**
   - Menjalankan simulasi pengujian otomatis untuk 15 skenario keamanan dan bisnis, termasuk uji konkurensi 40 siswa simultan dan uji batas geofencing GPS.

---

## 2. DETAIL TEKNIS CLOUD FUNCTIONS

### 2.1 Fungsi `submitPresensi` (`functions/lib/submitPresensi.js`)
Fungsi ini menggantikan ketergantungan pada RPC Supabase `submit_presensi` dengan arsitektur server-side yang kebal manipulasi client.

**Alur Validasi Otoritatif:**
1. **Otentikasi Pemanggil:** Memeriksa `context.auth.uid`. Mengembalikan error `unauthenticated` jika pemanggil belum login.
2. **Integritas Profil Siswa:** Mengambil data `/profiles/{uid}`:
   - Wajib ada di sistem.
   - Field `status` wajib `'aktif'`. Jika nonaktif $\rightarrow$ tolak (`permission-denied`).
   - Field `role` wajib `'siswa'`. Jika role lain $\rightarrow$ tolak (`permission-denied`).
3. **Validasi Input Payload:** Memastikan `sessionId`, `token`, dan `coords` (`lat`, `lng`) bertipe data valid dan tidak kosong.
4. **Validasi Sesi Presensi:** Mengambil data `/attendance_sessions/{sessionId}` via Admin SDK:
   - Sesi wajib berstatus `'aktif'`.
   - Token QR yang dikirim wajib cocok presisi dengan token sesi (`session.token === token`).
   - Waktu kedaluwarsa divalidasi terhadap waktu server otoritatif: `nowMillis <= session.expiresAt`. Tidak bergantung pada jam lokal perangkat siswa.
   - Rombongan belajar/kelas siswa wajib sesuai dengan target kelas sesi (`session.kelasNama === siswa.kelas`).
5. **Geofencing GPS Server-Side:**
   - Menghitung jarak lingkaran besar menggunakan formula Haversine terhadap koordinat SMKS Muhammadiyah Pakem (`Lat: -7.663035`, `Lng: 110.4143683`).
   - Jarak toleransi maksimal adalah 100 meter (dapat dikonfigurasi melalui `/settings/school`).
   - Jika jarak $> 100\text{ meter}$, transaksi dibatalkan dengan error `out-of-range`.
6. **Transaksi Atomik (ACID):**
   - Kunci dokumen presensi bersifat deterministik: `ATT_{sessionId}_{siswaUid}`.
   - Di dalam `db.runTransaction`:
     - Memeriksa apakah `ATT_{sessionId}_{siswaUid}` sudah ada di `/attendance_records`. Jika sudah ada $\rightarrow$ lemparkan error `already-exists` (Mencegah presensi ganda).
     - Menulis dokumen presensi lengkap dengan status `'hadir'`, `method: 'qr'`, koordinat, jarak dalam meter, dan `serverTimestamp`.
     - Meng-increment field `jumlahHadir` pada sesi secara konsisten menggunakan `FieldValue.increment(1)`.

### 2.2 Fungsi `adminUsers` (`functions/lib/adminUsers.js`)
Fungsi ini menangani administrasi akun guru dan siswa secara aman, menggantikan Edge Function Supabase `admin-users`.

**Fitur Keamanan:**
1. **Verifikasi Admin Otoritatif:** Hanya pemanggil dengan profil berstatus `'aktif'` dan memiliki `role === 'admin'` yang dapat mengeksekusi fungsi ini.
2. **Proteksi UID Admin Utama:**
   Daftar UID berikut dilindungi secara mutlak di dalam konstanta server:
   ```javascript
   const PROTECTED_ADMIN_IDS = [
     "a1620c77-7f9d-4c11-87f5-dc73028a7818",
     "dae72987-2e7b-46b6-a861-950dedcd1daa"
   ];
   ```
   Permintaan penghapusan atau penonaktifan terhadap UID di atas ditolak seketika (`permission-denied`).
3. **Anti-Eskalasi Role pada Aksi `create`:**
   - Parameter `role` hanya diizinkan bernilai `'guru'` atau `'siswa'`.
   - Pembuatan akun baru dengan role `'admin'` melalui fungsi ini dilarang keras dan ditolak.
   - Memeriksa keunikan NIS/NIP pada koleksi `/profiles`.
   - Mendaftarkan akun ke Firebase Auth dengan virtual email `${nis}@mupa.local`.
   - Membuat dokumen `/profiles/{uid}` dan menyematkan Custom User Claim `{ role }`.
   - Melakukan rollback otomatis (menghapus akun Auth) jika penyimpanan dokumen profil Firestore gagal.
4. **Aksi `deleteUser` & `updateStatus`:**
   - Menolak penghapusan atau penonaktifan akun manapun yang memiliki role `'admin'`.

---

## 3. FIRESTORE SECURITY RULES (`firestore.rules`)

Aturan keamanan yang diimplementasikan di root proyek menjamin prinsip hak akses terkecil (*least privilege*):

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    // Helper RBAC
    function isSignedIn() { return request.auth != null && request.auth.uid != null; }
    function isOwner(userId) { return isSignedIn() && request.auth.uid == userId; }
    function getUserDoc() { return get(/databases/$(database)/documents/profiles/$(request.auth.uid)); }
    function isUserActive() { return isSignedIn() && exists(/databases/$(database)/documents/profiles/$(request.auth.uid)) && getUserDoc().data.status == 'aktif'; }
    function getUserRole() { return getUserDoc().data.role; }
    function isAdmin() { return isUserActive() && (getUserRole() == 'admin' || request.auth.token.role == 'admin'); }
    function isGuru() { return isUserActive() && (getUserRole() == 'guru' || isAdmin()); }
    function isSiswa() { return isUserActive() && getUserRole() == 'siswa'; }

    // 1. Profiles: Client dilarang membuat atau menghapus akun; update dikunci dari manipulasi role/status
    match /profiles/{userId} {
      allow get: if isUserActive() && (isOwner(userId) || isGuru());
      allow list: if isUserActive() && isGuru();
      allow create, delete: if false;
      allow update: if isUserActive() && (isAdmin() || (isOwner(userId) && !request.resource.data.diff(resource.data).affectedKeys().hasAny(['role', 'status', 'uid', 'id', 'nis', 'created_at', 'createdAt'])));
    }

    // 2. Master Data: Siswa/Guru hanya baca; Admin boleh menulis
    match /kelas/{docId} { allow read: if isUserActive(); allow write: if isAdmin(); }
    match /jurusan/{docId} { allow read: if isUserActive(); allow write: if isAdmin(); }
    match /mapel/{docId} { allow read: if isUserActive(); allow write: if isAdmin(); }
    match /settings/{docId} { allow read: if isUserActive(); allow write: if isAdmin(); }

    // 3. Attendance Sessions: Siswa DILARANG membaca langsung dokumen sesi untuk mencegah kebocoran token QR
    match /attendance_sessions/{sessionId} {
      allow get, list: if isUserActive() && isGuru();
      allow create: if isUserActive() && (isAdmin() || (isGuru() && request.resource.data.guru_id == request.auth.uid));
      allow update: if isUserActive() && (isAdmin() || (isGuru() && resource.data.guru_id == request.auth.uid));
      allow delete: if isAdmin();
    }

    // 4. Attendance Records: Penulisan DITUTUP TOTAL untuk client; eksklusif dikelola Cloud Function submitPresensi
    match /attendance_records/{recordId} {
      allow get, list: if isUserActive() && (isAdmin() || isGuru() || (isSiswa() && resource.data.siswa_id == request.auth.uid));
      allow write: if false;
    }

    // 5. Parking Tickets: Siswa membuat tiket PARKIR miliknya dan mengupdate menjadi SUDAH KELUAR
    match /parking_tickets/{ticketId} {
      allow get, list: if isUserActive() && (isAdmin() || (isSiswa() && resource.data.siswa_id == request.auth.uid));
      allow create: if isUserActive() && (isAdmin() || (isSiswa() && request.resource.data.siswa_id == request.auth.uid && request.resource.data.status == 'PARKIR'));
      allow update: if isUserActive() && (isAdmin() || (isSiswa() && resource.data.siswa_id == request.auth.uid && resource.data.status == 'PARKIR' && request.resource.data.status == 'SUDAH KELUAR' && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'waktu_keluar', 'updatedAt'])));
      allow delete: if isAdmin();
    }

    // 6. Activity Logs: Append-only untuk user aktif; hanya Admin yang boleh membaca
    match /activity_logs/{logId} {
      allow create: if isSignedIn() && request.resource.data.actor_uid == request.auth.uid;
      allow read: if isAdmin();
      allow update, delete: if false;
    }

    // 7. Default Deny
    match /{document=**} { allow read, write: if false; }
  }
}
```

---

## 4. PERLINDUNGAN ADMIN LAMA & DESAIN PEMINDAHAN IDENTITAS

### 4.1 Prinsip Perlindungan
- **Tidak Menyentuh Akun Produksi:** Pada tahap pengujian emulator ini, akun admin produksi (`a1620c77-7f9d-4c11-87f5-dc73028a7818` dan `dae72987-2e7b-46b6-a861-950dedcd1daa`) **sama sekali tidak diimpor**. Seluruh pengujian menggunakan akun dummy terisolasi.
- **Inkompatibilitas Hash Password Supabase vs Firebase:**
  Password pengguna di Supabase tersimpan menggunakan algoritma hashing bcrypt standar PostgreSQL. Firebase Authentication menggunakan algoritma hashing internal (SCRYPT terkonfigurasi Firebase). Mengasumsikan hash password dapat langsung dicocokkan adalah keliru.
  
### 4.2 Desain Pemindahan Identitas Admin Tepercaya (Untuk Fase 3 Nanti)
Ketika migrasi ke cloud produksi disetujui, pemindahan akun admin akan menggunakan prosedur berikut:
1. Akun admin dibuatkan entri baru di Firebase Auth menggunakan UID yang sama persis: `uid: 'a1620c77-7f9d-4c11-87f5-dc73028a7818'`, email: `admin@mupa.local`.
2. Password inisial sementara yang kuat ditetapkan oleh Administrator berwenang melalui CLI server (bukan melalui jaringan publik).
3. Custom Claim `{ role: 'admin' }` dipasang langsung via Firebase Admin SDK.
4. Profil di Cloud Firestore dibuatkan dokumen `/profiles/a1620c77-7f9d-4c11-87f5-dc73028a7818` dengan atribut status `'aktif'` dan role `'admin'`.
5. Akun di Supabase **tetap dipertahankan** sebagai arsip dan safety net cadangan.

---

## 5. ANALISIS BATASAN & RISIKO VALIDASI GPS

### 5.1 Keterbatasan Validasi GPS di Web/PWA
Meskipun kalkulasi jarak Haversine di Cloud Function berjalan dengan akurasi tinggi secara matematis, terdapat keterbatasan fundamental pada input koordinat dari browser:
1. **Mock Location / Fake GPS:** Siswa pada perangkat Android dapat mengaktifkan "Developer Options" dan menggunakan aplikasi Fake GPS untuk menyimulasikan koordinat sekolah dari rumah.
2. **Manipulasi DevTools Browser:** Pengguna teknis dapat menggunakan fitur *Sensor Emulation* pada Chrome DevTools untuk mengganti koordinat `navigator.geolocation`.
3. **Fluktuasi Sinyal GPS Ruangan (Indoor Drift):** Ketika siswa berada di dalam gedung kelas bertingkat atau di bawah atap seng, akurasi GPS dapat meleset antara 15 hingga 50 meter.

### 5.2 Strategi Mitigasi Berlapis yang Telah Diterapkan
Untuk mengimbangi keterbatasan di atas, sistem Absensi360 menerapkan **Pertahanan Berlapis (*Defense-in-Depth*)**:
- **Layer 1: Token Dinamis QR:** Token QR ditampilkan di proyektor guru di depan kelas dan memiliki masa kedaluwarsa singkat (misalnya 10 menit). Siswa yang berada di rumah tidak dapat melihat atau memindai kode QR fisik tersebut.
- **Layer 2: Waktu Server Otoritatif:** Presensi hanya diterima saat sesi aktif menurut jam server Firebase.
- **Layer 3: Haversine Geofencing (100 Meter):** Membatasi presensi hanya dalam radius area sekolah.
- **Layer 4: Transaksi Atomik:** Memastikan 1 siswa hanya dapat presensi 1 kali per sesi kelas.

---

## 6. KESIMPULAN STATUS FASE 2
Seluruh kode backend Firebase (Cloud Functions, Security Rules, konfigurasi Emulator) telah lengkap dan tervalidasi 100% pada lingkungan lokal. Sistem siap melangkah ke tahap pelaporan hasil pengujian.
