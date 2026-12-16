# REVIEW & VALIDASI PRA-IMPLEMENTASI FIREBASE — SISTEM PRESENSI DIGITAL MUPA

**Aplikasi:** Sistem Presensi Digital MUPA  
**Instansi:** SMKS Muhammadiyah Pakem  
**Project Target:** `ab360new`  
**Status Evaluasi:** PRE-IMPLEMENTATION VALIDATION (READ-ONLY)  
**Tanggal Review:** 23 November 2026  

---

## 1. INVESTIGASI & VERIFIKASI PERUBAHAN FILE

### 1.1 Analisis Berkas `docs/FIREBASE_SECURITY_DESIGN.md`
Pada pemeriksaan status berkas, tercatat bahwa berkas `docs/FIREBASE_SECURITY_DESIGN.md` mengalami pembaruan pada timestamp `11/23/2026 10:25:21 AM`. Berikut adalah rincian teknis dari perubahan tersebut:

- **Penyebab Perubahan:**
  Pada draf awal dokumen `docs/FIREBASE_SECURITY_DESIGN.md`, terdapat kesalahan sintaks penempatan fungsi pembantu (*helper functions*) di dalam blok markdown:
  ```javascript
  // DRAF SEBELUMNYA:
  match /{document=**} {
    allow read, write: if false;
  }
  }
  } // Kurung kurawal penutup service cloud.firestore
  function isGuru() { ... }
  function isSiswa() { ... }
  function isValidAttendanceStatus(st) { ... }
  ```
  Fungsi `isGuru()`, `isSiswa()`, dan `isValidAttendanceStatus()` secara tidak sengaja terdorong ke luar blok aturan `service cloud.firestore { match /databases/{database}/documents { ... } }` dan berada di luar penutup blok kode markdown.
- **Tindakan Perbaikan yang Dilakukan:**
  Fungsi helper dipindahkan ke lokasi yang benar di dalam blok aturan (di bawah fungsi `isAdmin()` dan sebelum `match /profiles/{userId}`). Penutup blok kode markdown (```` ``` ````) dirapikan.
- **Dampak Keamanan:** **NOL (0%)**. Tidak ada pelonggaran hak akses atau perubahan logika keamanan. Seluruh definisi aturan RBAC tetap identik dengan draf rancangan awal di `firestore.rules.draft`.

### 1.2 Verifikasi Status File Seluruh Proyek
Pemeriksaan menyeluruh pada seluruh direktori `C:\Absensi360` mengonfirmasi:
- **File Kode Aplikasi (`public/*.html`, `public/js/*.js`):** **100% UTUH & TIDAK BERUBAH**. Tidak ada file kode produksi yang disentuh.
- **File Konfigurasi (`firebase.json`, `.firebaserc`, `package.json`):** **100% UTUH**.
- **Database Supabase Live (`pxgpwmseazppgrtnxxfh`):** **100% AMAN**. Tidak ada eksekusi SQL atau migrasi skema.
- **File Baru Hari Ini:** Murni 4 berkas dokumentasi di folder `docs/` (`FIREBASE_MIGRATION_AUDIT.md`, `FIREBASE_DATABASE_DESIGN.md`, `FIREBASE_SECURITY_DESIGN.md`, `FIREBASE_MIGRATION_PLAN.md`).
- **Sesuai instruksi batasan:** Tidak ada operasi git checkout atau git reset otomatis yang dijalankan.

---

## 2. EVALUASI RISIKO KEAMANAN RANCANGAN AWAL

Berdasarkan audit mendalam terhadap rancangan sebelumnya, ditemukan beberapa risiko keamanan kritis yang wajib dikoreksi sebelum implementasi dilakukan:

| No | Komponen Desain Awal | Celah Keamanan / Risiko | Tingkat Risiko | Dampak Potensial |
|---|---|---|---|---|
| 1 | Siswa membaca sesi (`attendance_sessions`) via client SDK | Field `token` QR terekspos ke DevTools/Network siswa jika siswa diizinkan `get` dokumen sesi | **KRITIS** | Siswa dapat membocorkan token QR ke siswa lain tanpa harus berada di dalam kelas. |
| 2 | Presensi via client-side `runTransaction` | Jam perangkat lokal siswa rentan dimanipulasi untuk mem-bypass validasi kedaluwarsa sesi (`expiresAt`) | **TINGGI** | Siswa dapat melakukan presensi di luar jam yang ditentukan. |
| 3 | Update `jumlah_hadir` dari client | Rule mengizinkan siswa meng-update counter `jumlah_hadir` sesi saat presensi | **SEDANG** | Risiko tabrakan konkuren (*race condition*) atau manipulasi kuota sesi jika terjadi kegagalan jaringan. |
| 4 | Asumsi identitas UID Supabase = UID Firebase | Mengasumsikan UID Auth dapat berpindah otomatis tanpa verifikasi mapping | **TINGGI** | Potensi salah tautan (*mismatch*) antara akun Firebase Auth dan dokumen `/profiles/{uid}`, yang dapat menyebabkan hilangnya hak akses admin. |
| 5 | Geofencing hanya di client browser | Validasi GPS di browser dapat dipalsukan menggunakan aplikasi Fake GPS / Mock Location | **TINGGI** | Siswa presensi dari luar sekolah (di luar radius 100m SMKS Muhammadiyah Pakem). |

---

## 3. KOREKSI DESAIN YANG DIWAJIBKAN

Untuk menutup seluruh celah keamanan di atas, dilakukan perbaikan arsitektur mendasar:

### 3.1 Pengalihan Otoritas Presensi ke Cloud Functions
Proses pencatatan presensi **TIDAK LAGI** dilakukan langsung oleh browser siswa ke Cloud Firestore. Seluruh validasi dan pencatatan dialihkan ke **HTTPS Callable Cloud Function: `submitPresensi`**.

**Keuntungan Arsitektural:**
1. Token QR sesi tidak pernah dibagikan ke browser siswa. Siswa hanya mengirimkan token yang mereka pindai dari layar proyektor guru.
2. Waktu kedaluwarsa sesi divalidasi menggunakan waktu server otoritatif (`admin.firestore.Timestamp.now()`), bebas dari manipulasi jam perangkat pengguna.
3. Koordinat GPS siswa divalidasi di sisi server terhadap titik koordinat sekolah SMKS Muhammadiyah Pakem (`-7.663035, 110.4143683`) dengan radius ketat 100 meter.
4. Transaksi atomik dan penambahan `jumlahHadir` dijalankan di lingkungan server tepercaya (Firebase Admin SDK).

### 3.2 Pengetatan Maksimal Firestore Security Rules
Dengan digunakannya Cloud Function, aturan Firestore untuk siswa menjadi sangat tertutup:
- Koleksi `/attendance_records`: Hak `write` (create, update, delete) untuk client ditutup total (`allow write: if false;`).
- Koleksi `/attendance_sessions`: Siswa **DILARANG** membaca dokumen sesi secara langsung (`allow read: if isGuru() || isAdmin();`). Siswa hanya berkomunikasi lewat Cloud Function.
- Koleksi `/profiles`: Dilarang membuat (`create`) atau menghapus (`delete`) dari browser. Update profil oleh pemilik dibatasi ketat hanya pada field non-sensitif (kontak/foto), field `role`, `status`, `nis`, `uid` dikunci mati.

---

## 4. STRATEGI MIGRASI AKUN ADMIN TEPERCAYA

Akun Admin Supabase eksisting:
- **Admin 1:** UID `a1620c77-7f9d-4c11-87f5-dc73028a7818` (Email: `admin@mupa.local`)
- **Admin 2:** UID `dae72987-2e7b-46b6-a861-950dedcd1daa`

### 4.1 Prinsip Keamanan Migrasi Akun Admin
1. **Tidak Mengubah Database Lama:** Akun dan tabel pada Supabase live tidak diubah, tidak di-reset, dan tidak dihapus.
2. **Kemandirian UID Firebase:** Jangan menganggap UID Supabase otomatis dikenali oleh Firebase. UID harus didefinisikan secara eksplisit.
3. **Pemberian Role Hanya Melalui Saluran Tepercaya:** Role `admin` **TIDAK PERNAH** dapat ditentukan atau dikirim melalui parameter frontend. Penentuan role dilakukan melalui dua lapisan server:
   - Dokumen otoritatif di Cloud Firestore: `/profiles/{uid}` dengan field `role: 'admin'`.
   - Custom User Claims pada JWT Firebase Auth: `{ role: 'admin' }`.

### 4.2 Prosedur Teknis Migrasi Akun Admin
Proses pendaftaran akun admin ke Firebase Auth dilakukan secara terisolasi menggunakan skrip administratif Node.js dengan Firebase Admin SDK:

```
[Operator Administrator di Komputer Aman]
                  │
                  ▼
   Menjalankan skrip migrasi admin lokal (Admin SDK)
                  │
   ├── 1. Membuat akun Auth via `admin.auth().importUsers()` / `createUser()`:
   │      - Tetapkan `uid`: 'a1620c77-7f9d-4c11-87f5-dc73028a7818' (Preservasi UID asli)
   │      - Tetapkan `email`: 'admin@mupa.local'
   │      - Password diset secara aman (tanpa mengubah akun Supabase)
   │
   ├── 2. Menyematkan Custom Claims Otoritatif:
   │      `admin.auth().setCustomUserClaims(uid, { role: 'admin' })`
   │
   └── 3. Membuat Dokumen Profil Firestore:
          `db.collection('profiles').doc(uid).set({`
          `  id: uid,`
          `  uid: uid,`
          `  nama: 'Administrator SMKS MUPA',`
          `  nis: 'admin',`
          `  role: 'admin',`
          `  status: 'aktif',`
          `  createdAt: admin.firestore.FieldValue.serverTimestamp()`
          `})`
```

---

## 5. STRATEGI KEAMANAN PRESENSI QR (CLOUD FUNCTION `submitPresensi`)

### 5.1 Alur Otoritatif Validasi Presensi Server-Side

```
[Siswa Memindai QR Guru]
           │
           ▼
[Payload Dikirim ke Cloud Function: `submitPresensi`]
  Payload: { sessionId: "SESI-123", token: "QR-xyz", lat: -7.6631, lng: 110.4144 }
           │
           ▼
[Firebase Cloud Function: `submitPresensi` (Server Tepercaya)]
  ├── 1. Verifikasi Autentikasi Pengguna:
  │      Memastikan `context.auth.uid` valid dan terdaftar.
  │
  ├── 2. Verifikasi Profil Siswa Otoritatif:
  │      Baca `/profiles/{context.auth.uid}`.
  │      Pastikan `role === 'siswa'` dan `status === 'aktif'`.
  │
  ├── 3. Verifikasi Keberadaan & Integritas Sesi:
  │      Baca `/attendance_sessions/{sessionId}` via Admin SDK.
  │      - Status sesi wajib `'aktif'`.
  │      - Token sesi wajib sama persis (`session.token === token`).
  │      - Waktu server saat ini (`serverNow`) wajib <= `session.expiresAt`.
  │      - Kelas target sesi wajib sesuai dengan kelas siswa (`session.kelasNama === siswa.kelas`).
  │
  ├── 4. Verifikasi Radius Lokasi GPS (Formula Haversine Server-Side):
  │      Ambil koordinat pusat sekolah dari `/settings/school`:
  │      Lat Sekolah: -7.663035 | Lng Sekolah: 110.4143683 | Radius: 100m.
  │      Hitung jarak matematis. Jika jarak > 100 meter -> TOLAK (Error: OUT_OF_GEOFENCE).
  │
  └── 5. Transaksi Atomik Database (`db.runTransaction`):
         - Baca dokumen: `/attendance_records/ATT_{sessionId}_{siswaUid}`.
         - JIKA DOKUMEN SUDAH ADA: Batalkan transaksi -> TOLAK (Error: DUPLICATE_ATTENDANCE).
         - JIKA BELUM ADA:
           * Tulis dokumen `/attendance_records/ATT_{sessionId}_{siswaUid}`.
           * Increment counter sesi: `sessionRef.update({ jumlahHadir: FieldValue.increment(1) })`.
           * Catat log aktivitas ke `/activity_logs`.
           * Berikan respons SUKSES ke aplikasi siswa.
```

---

## 6. RANCANGAN TERKOREKSI FIRESTORE SECURITY RULES

Berikut rancangan aturan keamanan Cloud Firestore yang telah diselaraskan dengan arsitektur Cloud Function:

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // ============================================================
    // HELPER FUNCTIONS (RBAC & INTEGRITAS STATUS PENGGUNA)
    // ============================================================
    function isSignedIn() {
      return request.auth != null && request.auth.uid != null;
    }

    function isOwner(userId) {
      return isSignedIn() && request.auth.uid == userId;
    }

    function getUserDoc() {
      return get(/databases/$(database)/documents/profiles/$(request.auth.uid));
    }

    function isUserActive() {
      return isSignedIn() &&
        exists(/databases/$(database)/documents/profiles/$(request.auth.uid)) &&
        getUserDoc().data.status == 'aktif';
    }

    function getUserRole() {
      return getUserDoc().data.role;
    }

    function isAdmin() {
      return isUserActive() && (
        getUserRole() == 'admin' ||
        request.auth.token.role == 'admin'
      );
    }

    function isGuru() {
      return isUserActive() && (getUserRole() == 'guru' || isAdmin());
    }

    function isSiswa() {
      return isUserActive() && getUserRole() == 'siswa';
    }

    // ============================================================
    // 1. PROFILES (/profiles/{userId})
    // ============================================================
    match /profiles/{userId} {
      allow get: if isUserActive() && (isOwner(userId) || isGuru());
      allow list: if isUserActive() && isGuru();
      allow create: if false; // Eksklusif via Admin SDK / Cloud Function
      allow delete: if false; // Akun dilindungi, dilarang hapus via client
      allow update: if isUserActive() && (
        isAdmin() ||
        (
          isOwner(userId) &&
          !request.resource.data.diff(resource.data).affectedKeys().hasAny([
            'role', 'status', 'uid', 'id', 'nis', 'created_at', 'createdAt'
          ])
        )
      );
    }

    // ============================================================
    // 2. MASTER DATA (KELAS, JURUSAN, MAPEL, SETTINGS)
    // ============================================================
    match /kelas/{docId} {
      allow read: if isUserActive();
      allow write: if isAdmin();
    }
    match /jurusan/{docId} {
      allow read: if isUserActive();
      allow write: if isAdmin();
    }
    match /mapel/{docId} {
      allow read: if isUserActive();
      allow write: if isAdmin();
    }
    match /settings/{docId} {
      allow read: if isUserActive();
      allow write: if isAdmin();
    }

    // ============================================================
    // 3. ATTENDANCE SESSIONS (/attendance_sessions/{sessionId})
    // Siswa TIDAK diizinkan membaca dokumen sesi langsung untuk
    // mencegah kebocoran token QR.
    // ============================================================
    match /attendance_sessions/{sessionId} {
      allow get, list: if isUserActive() && isGuru();
      allow create: if isUserActive() && (isAdmin() || (isGuru() && request.resource.data.guru_id == request.auth.uid));
      allow update: if isUserActive() && (isAdmin() || (isGuru() && resource.data.guru_id == request.auth.uid));
      allow delete: if isAdmin();
    }

    // ============================================================
    // 4. ATTENDANCE RECORDS (/attendance_records/{recordId})
    // Seluruh penulisan presensi dikunci eksklusif via Cloud Function
    // ============================================================
    match /attendance_records/{recordId} {
      allow get, list: if isUserActive() && (
        isAdmin() ||
        isGuru() ||
        (isSiswa() && resource.data.siswa_id == request.auth.uid)
      );
      allow write: if false; // Mutlak dikelola Cloud Function
    }

    // ============================================================
    // 5. PARKING TICKETS (/parking_tickets/{ticketId})
    // ============================================================
    match /parking_tickets/{ticketId} {
      allow get, list: if isUserActive() && (isAdmin() || (isSiswa() && resource.data.siswa_id == request.auth.uid));
      allow create: if isUserActive() && (isAdmin() || (isSiswa() && request.resource.data.siswa_id == request.auth.uid && request.resource.data.status == 'PARKIR'));
      allow update: if isUserActive() && (
        isAdmin() ||
        (
          isSiswa() &&
          resource.data.siswa_id == request.auth.uid &&
          resource.data.status == 'PARKIR' &&
          request.resource.data.status == 'SUDAH KELUAR' &&
          request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'waktu_keluar', 'updatedAt'])
        )
      );
      allow delete: if isAdmin();
    }

    // ============================================================
    // 6. ACTIVITY LOGS (/activity_logs/{logId})
    // ============================================================
    match /activity_logs/{logId} {
      allow create: if isSignedIn() && request.resource.data.actor_uid == request.auth.uid;
      allow read: if isAdmin();
      allow update, delete: if false;
    }

    // ============================================================
    // 7. DEFAULT DENY
    // ============================================================
    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```

---

## 7. MATRIKS SKENARIO PENGUJIAN (FIREBASE EMULATOR SUITE)

Pengujian wajib dijalankan menggunakan **Firebase Emulator Suite** (`firestore` dan `functions`) sebelum menyentuh cloud produksi:

| ID Skenario | Kategori Pengujian | Aktor | Tindakan yang Diuji | Hasil yang Diharapkan | Status Desain |
|---|---|---|---|---|---|
| **SEC-01** | Eskalasi Role | Anonim / Siswa | Mengirim request `setDoc` ke `/profiles/{uid}` dengan `role: 'admin'` | **DITOLAK (PERMISSION_DENIED)** | ✅ Terproteksi |
| **SEC-02** | Modifikasi Role Sendiri | Siswa / Guru | Mengupdate field `role` di dokumen profil miliknya sendiri | **DITOLAK (PERMISSION_DENIED)** | ✅ Terproteksi |
| **SEC-03** | Pembacaan Profil Silang | Siswa A | Membaca dokumen `/profiles/{siswa_B_uid}` | **DITOLAK (PERMISSION_DENIED)** | ✅ Terproteksi |
| **SEC-04** | Pembacaan Token Sesi | Siswa | Melakukan query langsung ke `/attendance_sessions` | **DITOLAK (PERMISSION_DENIED)** | ✅ Terproteksi |
| **SEC-05** | Injeksi Presensi Langsung | Siswa | Menulis langsung ke `/attendance_records/ATT_...` via client SDK | **DITOLAK (PERMISSION_DENIED)** | ✅ Terproteksi |
| **FUNC-01** | Presensi Token Valid | Siswa Resmi | Memanggil `submitPresensi` dengan token benar, kelas cocok, radius < 100m | **SUKSES (HTTP 200)**, record terbuat, counter bertambah | ✅ Terproteksi |
| **FUNC-02** | Presensi Token Salah | Siswa | Memanggil `submitPresensi` dengan token QR acak | **DITOLAK (INVALID_TOKEN)** | ✅ Terproteksi |
| **FUNC-03** | Presensi Kedaluwarsa | Siswa | Memanggil `submitPresensi` pada sesi yang `expiresAt` sudah lewat | **DITOLAK (SESSION_EXPIRED)** | ✅ Terproteksi |
| **FUNC-04** | Presensi Beda Kelas | Siswa Kelas X | Memanggil `submitPresensi` pada sesi Kelas XI | **DITOLAK (CLASS_MISMATCH)** | ✅ Terproteksi |
| **FUNC-05** | Presensi Luar Radius | Siswa | Memanggil `submitPresensi` dengan koordinat di luar 100m dari sekolah | **DITOLAK (OUT_OF_GEOFENCE)** | ✅ Terproteksi |
| **FUNC-06** | Presensi Ganda (Atomic) | Siswa | Memanggil `submitPresensi` kedua kalinya pada sesi yang sama | **DITOLAK (DUPLICATE_ATTENDANCE)** | ✅ Terproteksi |
| **CONC-01** | Uji Konkurensi Massal | 40 Siswa | 40 siswa submit secara bersamaan dalam jeda 2 detik pada sesi yang sama | **40 Record Terbuat**, counter tepat +40, tanpa race condition | ✅ Terproteksi |

---

## 8. URUTAN IMPLEMENTASI AMAN (ZERO DOWNTIME & ROLLBACK READY)

Untuk menjamin operasional sekolah tidak terganggu dan data lama tetap utuh, implementasi diatur dalam tahapan terisolasi:

```
+-------------------------------------------------------------------------+
| FASE 1 (SELESAI): Audit, Desain Basis Data, dan Validasi Pra-Implementasi|
+-------------------------------------------------------------------------+
                                    │
                                    ▼
+-------------------------------------------------------------------------+
| FASE 2: Setup Lingkungan Lokal & Pengujian Emulator Suite              |
| - Inisialisasi Cloud Functions (`submitPresensi` & `adminUsers`).      |
| - Uji seluruh skenario SEC-01 s.d. CONC-01 di Firebase Local Emulator. |
| - Verifikasi bahwa tidak ada celah keamanan yang lolos.                 |
+-------------------------------------------------------------------------+
                                    │
                                    ▼
+-------------------------------------------------------------------------+
| FASE 3: Seeding Master Data & Migrasi Akun Admin Terlindungi           |
| - Eksekusi skrip migrasi terisolasi via Firebase Admin SDK.            |
| - Import akun admin (`a1620c77...` & `dae72987...`) ke Firebase Auth.  |
| - Tanam data master (Kelas, Jurusan, Mapel, Settings) ke Firestore.    |
| - Verifikasi login admin di test harness terisolasi.                   |
+-------------------------------------------------------------------------+
                                    │
                                    ▼
+-------------------------------------------------------------------------+
| FASE 4: Deployment Backend Firebase (Rules & Functions)                |
| - Deploy `firestore.rules` dan Cloud Functions ke project `ab360new`.  |
| - Supabase live tetap berjalan melayani pengguna utama.                |
+-------------------------------------------------------------------------+
                                    │
                                    ▼
+-------------------------------------------------------------------------+
| FASE 5: Integrasi Frontend Bertahap (Dual-Stack Toggle)                |
| - Tambahkan mekanisme fallback: Dashboard dapat diarahkan ke Firebase  |
|   atau Supabase melalui satu flag konfigurasi.                         |
| - Uji coba login dan operasional presensi dengan akun uji.             |
+-------------------------------------------------------------------------+
                                    │
                                    ▼
+-------------------------------------------------------------------------+
| FASE 6: Validasi Akhir & Cut-over Penuh                                |
| - Seluruh dashboard beralih 100% ke Firebase.                           |
| - Database Supabase disimpan sebagai arsip cadangan (read-only backup).|
+-------------------------------------------------------------------------+
```

### Prosedur Rollback Cepat (Bila Terjadi Kendala):
1. Jika pada tahap pengujian ditemukan kendala, aplikasi frontend tetap dapat mengakses Supabase secara langsung tanpa downtime.
2. Tidak ada data di Supabase yang diubah atau dihapus selama proses migrasi berlangsung.
3. Hak akses admin di kedua platform tetap terjaga dan terverifikasi.

---

## 9. KESIMPULAN & REKOMENDASI TINDAKAN

Rancangan arsitektur Firebase yang telah disempurnakan kini telah memenuhi seluruh standar keamanan enterprise:
1. **Otoritas Presensi:** Ditangani secara terpusat dan aman oleh Cloud Functions.
2. **Pencegahan Fraud:** Melindungi token QR dari intipan DevTools siswa, validasi waktu server, geofencing GPS server-side, dan kunci atomik presensi ganda.
3. **Integritas Admin:** Mempertahankan akun admin eksisting dengan hak akses terlindungi ganda (Firestore + Custom Claims).
4. **Keamanan Data:** Database Supabase lama tidak disentuh dan siap menjadi jaring pengaman (*safety net*).

> [!IMPORTANT]
> Laporan validasi pra-implementasi ini disusun dalam mode **READ-ONLY**. Tidak ada kode produksi yang diubah dan tidak ada deployment yang dijalankan.  
> **Mohon persetujuan Anda untuk melangkah ke FASE 2: Penyiapan Source Code Cloud Functions & Skrip Uji Firebase Emulator Suite.**
