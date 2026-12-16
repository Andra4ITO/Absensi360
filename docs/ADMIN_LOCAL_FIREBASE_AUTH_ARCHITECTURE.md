# AUDIT ARSITEKTUR AUTENTIKASI: ADMIN LOKAL + GURU/SISWA FIREBASE (SPARK PLAN) — ABSENSI360

- **Proyek:** `C:\Absensi360`
- **Keputusan Arsitektur Utama:** **Admin/Kesiswaan tetap menggunakan autentikasi lokal (TIDAK dipindahkan ke Firebase Authentication). Guru & Siswa menggunakan Firebase Authentication + Cloud Firestore (`ab360new`, Spark Plan). Supabase dihentikan dan dibiarkan utuh.**
- **Status Dokumen:** Audit *Read-Only* (Belum ada pengeditan kode lanjutan, perubahan akun, atau deployment)

---

## 1. Ringkasan Eksekutif

Berdasarkan audit langsung terhadap kode aktif, arsip `backup/`, konfigurasi `firestore.rules`, dan layanan `ab360new` pada **Firebase Spark Plan (Gratis)**:

1. **Secondary Firebase App di browser TIDAK cukup dan TIDAK aman jika Admin tidak login ke Firebase Authentication.**  
   *Secondary App* (`createUserWithEmailAndPassword`) hanya menghasilkan token Auth milik **Guru/Siswa baru yang baru saja dibuat**, sedangkan sesi utama Admin di browser (`window.FB.auth.currentUser`) bernilai **`null`** apabila Admin hanya login secara lokal. Akibatnya, browser Admin tidak punya `request.auth` untuk menulis `profiles/{uid}`, membaca daftar siswa/guru, menonaktifkan akun, mengelola master data, atau menarik rekap presensi di Firestore.
2. **Firestore Security Rules biasa TIDAK dapat memvalidasi sesi lokal Admin.**  
   Firestore Rules hanya menerima identitas kriptografis dari **Firebase Authentication** (`request.auth`). Rules tidak bisa memverifikasi password lokal, `localStorage`, header kustom, atau sesi buatan JavaScript browser. Melonggarkan Rules agar klien tanpa `request.auth` (atau user baru dari Secondary App) bisa menulis `profiles` akan membuka celah pengambilalihan seluruh database oleh pihak luar.
3. **Solusi yang 100% Aman & Kompatibel dengan Spark Plan (`http://localhost:3000`):**  
   Menjalankan **Server Admin Lokal Node.js pada `http://localhost:3000`** yang mengautentikasi Admin terhadap kredensial lokal (hash password di luar `public/`, bukan Supabase dan bukan Firebase Auth), lalu menggunakan **Firebase Admin SDK** di sisi server lokal (`serviceAccountKey.json` di luar `public/`) untuk mengelola akun Auth & Firestore Guru/Siswa serta master data secara atomik. Sementara itu, **Guru & Siswa tetap memakai Firebase Client SDK + `firestore.rules` ketat tanpa kelonggaran apa pun**.

---

## 2. Hasil Audit *Read-Only* Kondisi Kode & Mekanisme Saat Ini

### 2.1. Audit "Sistem Login Admin Lokal yang Lama"
Penelusuran seluruh file di `public/js/`, `backup/`, dan dokumentasi (`IMPLEMENTATION_STATUS.md`, `auth.js.bak`, `backup/auth-before-nama-nis-login.js`, `backup/supabase-before-restore-original-login.js`, `backup/index-before-nama-nis-login.html`) menunjukkan fakta berikut:
- Di dalam repositori `C:\Absensi360` saat ini **belum terdapat** penyimpanan kredensial Admin murni berbasis lokal (seperti database JSON lokal + Express server atau `mupa_users` *local-only*).
- Sebelum perubahan Fase 2, sistem login lama di `C:\Absensi360` menggunakan **Supabase Auth** (`window.SB.signIn()` memetakan `"admin"` → `admin@mupa.local` + password, dengan verifikasi role dari tabel Postgres `public.profiles`), sedangkan proyek pendahulu di luar repo (`IMPLEMENTATION_STATUS.md` baris 28 & 37) pernah memakai server Express/lowdb lokal di `localhost:3000` atau `DEMO_ACCOUNTS` di JavaScript (yang sudah ditinggalkan karena menyimpan password di kode klien tidak aman).
- Oleh karena itu, karena **Supabase dihentikan** dan **Admin tidak dipindahkan ke Firebase Auth**, lapisan autentikasi Admin lokal yang aman harus disediakan **secara lokal di mesin operator (server Node.js `localhost:3000` dengan kredensial ter-hash di luar `public/`)** — bukan menaruh password Admin di kode frontend `public/js/`.

### 2.2. Audit `login.js` & Alur Masuk Saat Ini (`public/js/login.js`)
- Saat ini [login.js](file:///C:/Absensi360/public/js/login.js#L69-L80) meneruskan seluruh percobaan login dari satu form ke `window.Auth.login(id, pw)` yang terikat langsung ke `window.FirebaseAuth.login` ([firebase-auth.js](file:///C:/Absensi360/public/js/firebase-auth.js#L168-L190)).
- `window.FirebaseAuth.login()` wajib memanggil `signInWithEmailAndPassword` terhadap Firebase Authentication, lalu mengecek dokumen `profiles/{uid}` di Firestore.
- **Implikasi:** Jika akun Admin tidak pernah didaftarkan ke Firebase Authentication `ab360new` (sesuai koreksi arsitektur), maka login `admin` melalui jalur Firebase Auth **pasti ditolak** (`Username/NIS/NIP atau password salah`). `login.js` nantinya perlu memisahkan jalur login **Admin Lokal** vs **Guru/Siswa (Firebase Auth)** sebelum halaman dipindahkan ke produksi.

### 2.3. Audit `firebase-auth.js` (`public/js/firebase-auth.js`)
- `createSecondaryAuthUser(email, password)` ([firebase-auth.js:213-242](file:///C:/Absensi360/public/js/firebase-auth.js#L213-L242)) menginisialisasi instance app sementara (`SecondaryAdminCreator_<ts>`), memanggil `createUserWithEmailAndPassword`, mengambil `{ uid, email }`, lalu langsung `signOut` dan `deleteApp` di blok `finally`.
- **Temuan Kritis:** Fungsi tersebut **hanya berhasil membuat entri di Firebase Authentication**, tetapi **tidak memberikan sesi Admin atau otorisasi pada `window.FB.auth` utama**. Jika Admin tidak login ke Firebase Auth, `window.FB.auth.currentUser` tetap `null`.
- Fungsi `resolveSessionUser()`, `requireRole()`, `logout()`, dan `identifierToEmail()` (`@mupa.local`) sudah baik untuk **Guru dan Siswa** yang terautentikasi ke Firebase, termasuk validasi `profiles/{uid}` (`status === 'aktif'` & `role in ['guru', 'siswa']`).

### 2.4. Audit `firebase-firestore.js` (`public/js/firebase-firestore.js`)
Seluruh operasi Admin di `firebase-firestore.js` saat ini mengasumsikan browser sudah login ke Firebase sebagai `role === 'admin'`:
- `createUser()` ([firebase-firestore.js:236-330](file:///C:/Absensi360/public/js/firebase-firestore.js#L236-L330)): memanggil `getAuthUser()` dan `getCurrentProfile()`, lalu menolak dengan `"Anda belum terautentikasi."` jika `window.FB.auth.currentUser` kosong! Selain itu, penulisan ke `profiles/{newUid}` dilakukan lewat `window.FB.db` (instance utama, yang tidak punya sesi Firebase jika Admin login lokal).
- `deleteUser()` ([firebase-firestore.js:333-367](file:///C:/Absensi360/public/js/firebase-firestore.js#L333-L367)): hanya melakukan *soft-deactivate* (`status: 'nonaktif'`) pada Firestore karena Client SDK tidak dapat menonaktifkan/menghapus user Auth milik Guru/Siswa lain — dan tetap butuh `currentUser` Admin di Firebase.
- `updateProfile()`, `listProfiles()`, `upsertKelas()`, `upsertJurusan()`, `upsertMapel()`, `upsertPengumuman()`, `updateSettings()`, `listRecordsByTanggal()`, `listRecordsByRange()`, `dashboardStats()` semuanya berjalan lewat Client SDK Firestore yang dibatasi oleh `firestore.rules`.

### 2.5. Audit `dashboard-admin.js` (`public/js/dashboard-admin.js`)
- `dashboard-admin.js` memanggil `window.Layout.mount()` → `window.Auth.requireRole('admin')` dan seluruh CRUD memakai `window.DB.*`.
- Pada Fase 2 kemarin, modal `openUserModal()` dan `saveUser()` telah dilengkapi input Password Awal minimal 6 karakter dan proteksi terhadap role `'admin'`.
- Namun bila Admin menggunakan autentikasi lokal (bukan Firebase Auth), maka di `dashboard-admin.html` / `dashboard-admin.js`:
  - Penjaga sesi (`Auth.requireRole('admin')`) **tidak boleh** mengecek Firebase Auth `currentUser`, melainkan harus memeriksa sesi Admin lokal.
  - Operasi tulis & baca Admin (`createUser`, `deleteUser`, `updateProfile`, master data, pengumuman, rekap) **tidak dapat** langsung memanggil Firestore Client SDK dari browser secara aman.

---

## 3. Batas Keamanan: Mengapa Operasi Admin Lokal Tidak Bisa Mengandalkan Secondary App + Firestore Rules Biasa

| Celah / Mekanisme yang Diuji | Mengapa Gagal atau Tidak Aman di Spark Plan |
| :--- | :--- |
| **1. Admin Lokal + Browser Firestore Client Langsung (`request.auth == null`)** | Firestore Rules mengevaluasi token JWT Firebase. Jika Admin login lokal tanpa Firebase Auth, `request.auth` adalah `null` sehingga seluruh bacaan/penulisan `profiles`, `kelas`, `mapel`, `pengumuman`, dan rekap ditolak `403 PERMISSION_DENIED`. |
| **2. Menulis `profiles/{uid}` Memakai Sesi User Baru dari *Secondary App*** | Pertama, jika Rules membolehkan user baru menulis dokumen profilnya sendiri (`request.auth.uid == userId`), maka **siapa pun di internet** bisa memanggil REST API publik Firebase `accounts:signUp` dengan `apiKey` publik dari `firebase-config.js`, mendaftarkan akun baru sendiri, lalu menulis `role: 'guru'` atau `status: 'aktif'`! Kedua, setelah user dibuat, token Secondary App tidak bisa mengelola/menghapus/mengedit akun Guru/Siswa lain maupun data `kelas`/`mapel`/`rekap`. |
| **3. Mengirim "Secret / Kode Admin" dari Browser ke Firestore Rules** | Semua file di `public/` (HTML/JS) dapat dibaca oleh siapa saja di browser DevTools. Secret yang ditaruh di kode klien maupun `localStorage` **bukan otentikasi** (`CWE-798`), dan dapat dipakai penyerang untuk menembak Firestore REST API secara langsung. |
| **4. Menggunakan Anonymous Auth atau Token Sementara di Browser untuk Admin** | Anonymous Auth bersifat publik (siapa saja bisa memanggil `signInAnonymously()` dengan `apiKey` web), sehingga Rules tidak bisa membedakan Admin sah dari pengunjung acak. |
| **5. Mengaktifkan *Email/Password* Creation & Admin Write via Cloud Functions v2** | Cloud Functions Gen 1/Gen 2 (`functions/index.js`) **tidak tersedia di Firebase Spark Plan** (mewajibkan upgrade ke paket berbayar Blaze). |
| **6. Menaruh Firebase Admin SDK / Service Account JSON di Frontend (`public/`)** | Secara teknis SDK Admin hanya berjalan di Node.js/server, dan secara keamanan membocorkan kunci pribadi penuh atas seluruh project `ab360new`. |

> [!CAUTION]
> **Kesimpulan Batas Keamanan:** Pada **Firebase Spark Plan** tanpa Cloud Functions, satu-satunya cara agar **Admin Lokal** (tanpa akun Firebase Auth Admin) dapat membuat, mengubah, menonaktifkan, atau menghapus akun Firebase Auth & Firestore Guru/Siswa secara **aman tanpa melonggarkan Security Rules** adalah mengeksekusi operasi Admin tersebut melalui **Firebase Admin SDK yang berjalan di server lokal / PC operator yang tepercaya** (di luar folder `public/`).

---

## 4. Arsitektur Solusi yang Kompatibel dengan Spark Plan & Ketentuan Proyek

### Arsitektur Target (Direkomendasikan): Pemisahan Jalur Lokal (Admin) & Firebase Client (Guru/Siswa)

```
┌─────────────────────────────────────────────────────────────────────────┐
│ BROWSER PENGGUNA                                                        │
│                                                                         │
│  [1] Admin Login (Form / + Admin Username & Password)                   │
│      └─> POST /api/admin/login  (Server Lokal localhost:3000)           │
│      └─> Cookie Sesi HttpOnly Lokal ──> Dashboard Admin (/api/admin/*)  │
│                                                                         │
│  [2] Guru Login (NIP + Password) / Siswa Login (NIS + Password)         │
│      └─> Firebase Client SDK (signInWithEmailAndPassword -> ab360new)   │
│      └─> Cloud Firestore Client SDK + firestore.rules ketat (isGuru /   │
│          isSiswa — TIDAK ADA write terbuka untuk non-auth/publik!)      │
└──────────────────────────────────┬──────────────────────────────────────┘
                                   │ (Hanya Admin di PC Lokal/Operator)
                                   ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ SERVER LOKAL NODE.JS (http://localhost:3000 — DI LUAR public/)          │
│                                                                         │
│  • Autentikasi Admin Lokal: kredensial/hash scrypt di .env / file lokal │
│    (bukan Supabase, bukan Firebase Auth, tidak pernah dikirim ke client)│
│  • Firebase Admin SDK (`firebase-admin`) + `serviceAccountKey.json`     │
│    (di luar `public/`, masuk `.gitignore`):                             │
│    - Buat akun Auth Guru/Siswa + tulis `profiles/{uid}` secara ATOMIK   │
│      (rollback `deleteUser` jika tulis Firestore gagal)                 │
│    - Nonaktifkan/aktifkan/hapus akun Auth nyata (`updateUser`/`delete`) │
│    - Reset password `@mupa.local` langsung dari Dashboard Admin         │
│    - Kelola `kelas`, `jurusan`, `mapel`, `pengumuman`, `settings`,      │
│      dan baca rekap presensi seluruh kelas                              │
└─────────────────────────────────────────────────────────────────────────┘
                                   │ (Admin SDK melewati client Rules)
                                   ▼
┌─────────────────────────────────────────────────────────────────────────┐
│ FIREBASE `ab360new` (SPARK PLAN — GRATIS)                               │
│  • Firebase Auth : Hanya akun Guru & Siswa (TIDAK ADA akun Admin)       │
│  • Cloud Firestore:                                                     │
│    - `profiles`: `allow create: if false; allow delete: if false;`      │
│    - `kelas`, `jurusan`, `mapel`, `settings`, `pengumuman`:             │
│      `allow write: if false;` (hanya Admin SDK lokal yang menulis)      │
│    - `attendance_sessions`: hanya Guru pembuat (aktif)                  │
│    - `attendance_records`: Siswa hanya menulis `ATT_{sesi_id}_{uid}`    │
│      dengan validasi token QR, kelas, status, expiry, anti-duplikat     │
└─────────────────────────────────────────────────────────────────────────┘
```

### Keunggulan Keamanan & Kesesuaian Spark Plan
1. **Memenuhi Ketentuan 1–10 Secara Penuh:**
   - Admin tetap 100% autentikasi lokal (hash kredensial lokal di luar browser & di luar Firebase Auth).
   - Tidak ada akun Admin baru atau pemindahan akun Admin di Firebase Authentication `ab360new`.
   - Guru dan Siswa menggunakan Firebase Authentication (`ab360new`) & Cloud Firestore (`profiles`, presensi, parkir, pengumuman).
   - 100% berjalan di **Firebase Spark Plan** tanpa Cloud Functions / Blaze.
   - Tidak menyentuh, menghapus, atau mengaktifkan kembali Supabase.
2. **Security Rules Firestore Menjadi Jauh Lebih Ketat:**
   - Karena Admin memakai Admin SDK di server lokal `http://localhost:3000`, `firestore.rules` dapat mengunci:
     - `profiles`: `allow create: if false; allow delete: if false;` (tidak ada celah registrasi diri sendiri dari client).
     - `kelas`, `jurusan`, `mapel`, `settings`, `pengumuman`: `allow read: if isUserActive(); allow write: if false;` (client browser tidak bisa pernah memodifikasi master data maupun pengumuman).
   - Guru dan Siswa tetap login memakai Firebase Auth sehingga `isGuru()` dan `isSiswa()` pada Rules bekerja penuh untuk sesi QR, scan presensi `ATT_{sesi_id}_{uid}`, riwayat, dan parkir.
3. **Menghilangkan Kelemahan Secondary App:**
   - Tidak ada lagi risiko user Auth yatim (tanpa dokumen `profiles`) karena server lokal dapat melakukan *rollback* `adminAuth.deleteUser(uid)` bila penulisan Firestore gagal.
   - Admin dapat **menonaktifkan maupun mengaktifkan kembali login Auth (`disabled: true/false`)**, **menghapus UID Auth permanen**, serta **mereset password akun `@mupa.local`** langsung dari dashboard Admin.

### Risiko & Batasan Jujur dari Solusi Ini (Harus Diketahui Sebelum Disetujui)
1. **Ketergantungan Operasional pada Server Lokal `http://localhost:3000` untuk Admin:**
   - Dashboard Admin **hanya** bekerja saat diakses melalui server Node.js lokal yang memiliki `serviceAccountKey.json` (mis. PC Admin/TU atau server sekolah lokal di `localhost:3000`). Jika aplikasi di-hosting sebagai file statis murni di Firebase Hosting (`ab360new.web.app`) tanpa server Admin tersebut, Guru & Siswa tetap bisa login & presensi normal, tetapi panel Admin tidak bisa diakses dari hosting statis publik. *(Catatan: dari sisi keamanan sekolah, membatasi akses Admin hanya di server lokal operator sebenarnya jauh lebih aman).*
2. **Keamanan File Service Account & Kredensial Admin Lokal:**
   - File `serviceAccountKey.json` dan file konfigurasi password Admin lokal **WAJIB** diletakkan di luar folder `public/` serta tercatat di `.gitignore` agar tidak pernah dapat diunduh dari web server maupun masuk repositori.
3. **Proteksi API Lokal (`/api/admin/*`):**
   - Server lokal wajib mengecek `HttpOnly` session cookie + verifikasi origin/CSRF (hanya menerima request dari `http://localhost:3000`) serta rate limit ringan pada `/api/admin/login`.
4. **Dampak terhadap Pekerjaan Fase 2 Sebelumnya (`login.js`, `index.html`, `dashboard-admin.*`, `firestore.rules`):**
   - Pada Fase 2 kemarin, `index.html`, `login.js`, `dashboard-admin.html`, dan `dashboard-admin.js` sempat disiapkan untuk skenario Admin login via Firebase Auth + Secondary App. Dengan koreksi arsitektur ini, perlu penyesuaian ulang pada:
     - `firestore.rules` (menghapus ketergantungan `isAdmin()` client untuk create/write master data & profiles karena Admin memakai Admin SDK lokal, dan tidak perlu akun Admin di Firebase).
     - Penambahan modul server lokal Node.js di root proyek (mis. `server.js` di luar `public/` yang melayani `public/` di `http://localhost:3000` + endpoint `/api/admin/*` memakai `firebase-admin`).
     - Penyesuaian `login.js` & `auth` adapter Admin agar login Admin memanggil API lokal (`/api/admin/login`), sedangkan Guru/Siswa tetap memanggil `window.FirebaseAuth.login()` ke `ab360new`.
     - Penyesuaian `dashboard-admin.js` / adapter Admin agar memanggil `/api/admin/*` (tanpa mengubah tampilan dashboard Admin).

---

## 5. Alternatif Perbandingan (Mengapa Opsi Lain Kalah Aman / Kurang Layak)

| Pendekatan | Autentikasi Admin | Kelola Guru/Siswa di Browser Admin | Keamanan di Spark Plan | Kelayakan |
| :--- | :--- | :--- | :---: | :---: |
| **A. Server Lokal `localhost:3000` + Firebase Admin SDK (Direkomendasikan)** | **Lokal murni** (hash di server lokal, bukan Firebase/Supabase) | **Ya, penuh & atomik** langsung dari Dashboard Admin | **Tinggi** (Rules Firestore ketat `allow create: false`) | **Layak & Aman** |
| **B. Static Frontend Murni + Skrip CLI Admin SDK Lokal** | Lokal di browser / tanpa backend | **Tidak bisa dari browser Admin** (harus lewat terminal Node.js lokal) | Tinggi (jika Rules tetap ketat) | Kurang praktis untuk Admin/TU |
| **C. Browser Lokal + Secondary App + Longgarkan Firestore Rules** | Lokal di browser | Bisa tulis tapi tidak bisa hapus/reset Auth | **Sangat Berbahaya** (database terbuka bagi publik) | **Ditolak** |
| **D. Akun Admin di Firebase Auth (Hasil Fase 2 Awal)** | Firebase Auth | Bisa via Secondary App (kecuali hapus Auth permanen) | Tinggi | Dibatalkan sesuai koreksi arsitektur user |

---

## 6. Prasyarat & Langkah Berikutnya Sebelum Implementasi (Menunggu Persetujuan)

Sesuai instruksi, audit ini berhenti pada laporan tanpa mengubah kode apa pun. Untuk mengeksekusi arsitektur baru ini dengan aman, diperlukan konfirmasi Anda atas 3 poin berikut:

1. **Persetujuan Penggunaan Server Node.js Lokal (`server.js` di luar `public/` pada `http://localhost:3000`) + `firebase-admin`:**
   - Menjadikan port `3000` menyajikan `public/` sekaligus menyediakan endpoint aman `/api/admin/*` khusus Admin lokal, serta menyetujui pemasangan package `firebase-admin` (dan `express` atau modul HTTP standar Node.js).
2. **Penyediaan Kredensial Lokal di Mesin Anda (Di Luar `public/` & `.gitignore`):**
   - **Service Account JSON** dari Firebase Console (`ab360new` → *Project Settings → Service Accounts → Generate new private key*), disimpan lokal (mis. `C:\Absensi360\.secrets\firebase-service-account.json` yang di-gitignore).
   - **Username & Password Admin Lokal Awal** (disimpan dalam bentuk hash aman `scrypt` di file konfigurasi lokal terproteksi, atau diinisialisasi saat setup lokal pertama tanpa hardcode password di kode sumber).
3. **Izin Penyesuaian Kembali Artefak Fase 1–2 Sebelum Masuk ke Dashboard Guru & Siswa (Fase 3):**
   - Menyesuaikan `firestore.rules` (mengunci `profiles` & master data terhadap penulisan client biasa), menyesuaikan jalur ganda `login.js` (`admin` lokal vs `guru`/`siswa` Firebase), dan menghubungkan `dashboard-admin` ke `/api/admin/*` sebelum beralih ke **Fase 3 (Dashboard Guru & Siswa)**.

*(Audit selesai. Tidak ada file kode, aturan keamanan, akun, maupun database yang diubah selama pemeriksaan ini.)*
