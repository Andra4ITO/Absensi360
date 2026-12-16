# LAPORAN AUDIT ARSITEKTUR INTEGRASI SUPABASE AUTH + FIREBASE FIRESTORE
## FASE 3.2.1.16 — READ-ONLY AUDIT DAN PERENCANAAN TEKNIS

**Aplikasi:** Sistem Presensi Digital MUPA (Absensi360)  
**Sekolah:** SMKS Muhammadiyah Pakem  
**Workspace:** `C:\Absensi360`  
**Supabase Target (Sistem Utama Aktif):** `pxgpwmseazppgrtnxxfh`  
**Firebase Target:** `ab360new` (Spark Plan)  
**Tanggal Audit:** 2026-11-15  
**Auditor:** Antigravity AI Engine  
**Mode Operasi:** READ-ONLY AUDIT & ARCHITECTURAL PLANNING (Zero Mutation, Zero Deployment)  
**Kesimpulan Kelayakan:** **FEASIBLE & HIGHLY RECOMMENDED (SANGAT LAYAK DENGAN POLA CUSTOM TOKEN BRIDGE)**

---

## 1. RINGKASAN EKSEKUTIF

Audit arsitektur FASE 3.2.1.16 mengevaluasi skenario integrasi hibrida yang diinginkan:
1. **Supabase Auth:** Sebagai penyedia identitas tunggal (*Single Source of Truth* / SSOT) untuk autentikasi pengguna (Admin, Guru, Siswa).
2. **Firebase Firestore:** Sebagai basis data operasional utama (presensi, sesi, jadwal, log, tiket parkir).
3. **Firebase Hosting:** Sebagai infrastruktur hosting web statis & Progressive Web App (PWA).

### Pertanyaan Kunci:
*Dapatkah Firebase Firestore mengautentikasi dan menegakkan Security Rules terhadap pengguna yang melakukan login melalui Supabase Auth tanpa perlu mengorbankan keamanan atau membocorkan kunci rahasia ke browser?*

### Jawaban Audit:
**YA, SANGAT LAYAK.**  
Mekanisme industri standar yang tepat adalah **"Firebase Custom Token Bridge via Supabase Edge Function"**.
- Browser login ke Supabase Auth seperti biasa.
- Supabase Edge Function memverifikasi sesi Supabase pengguna, mengambil role dan status dari tabel `profiles`, lalu menandatangani *Firebase Custom Token* (RS256) menggunakan kredensial Google Service Account yang tersimpan di *Supabase Secrets*.
- Browser menukar Custom Token tersebut dengan Firebase ID Token menggunakan fungsi resmi `signInWithCustomToken(auth, token)`.
- Firestore SDK menerima ID Token sah dari Firebase Auth, mengenali `request.auth.uid` persis sama dengan Supabase `user.id`, dan dapat langsung membaca `request.auth.token.role` dari Custom Claims.
- **Kunci privat tidak pernah menyentuh browser, biaya Spark Plan tetap Rp 0 (gratis), dan tidak membutuhkan Firebase Blaze Plan / Cloud Functions.**

---

## 2. AUDIT KONDISI BERKAS SAAT INI (GAP ANALYSIS)

Pemeriksaan komparatif terhadap berkas-berkas sistem di `C:\Absensi360`:

| Berkas Target | Status Saat Ini | Analisis Kesenjangan & Kebutuhan Modifikasi |
|---|---|---|
| [public/js/firebase-auth.js](file:///c:/Absensi360/public/js/firebase-auth.js) | Mandiri via Firebase Auth | Saat ini menggunakan `signInWithEmailAndPassword` langsung ke Firebase Auth. **Perlu ditambahkan:** metode `signInWithCustomToken` untuk menerima token dari Supabase bridge. |
| [public/js/firebase-firestore.js](file:///c:/Absensi360/public/js/firebase-firestore.js) | Siap & Terverifikasi (FASE 3.2.1.14A) | Mengambil identitas dari `getAuthUser().uid`. Karena bridge menerbitkan Custom Token dengan UID yang identik dengan Supabase UID, **adapter Firestore tidak memerlukan perubahan struktural**. |
| [public/js/firebase-init.js](file:///c:/Absensi360/public/js/firebase-init.js) | Modular SDK v11.6.0 | Menyediakan `window.FB.auth` dan `window.FB.db`. Kompatibel penuh tanpa modifikasi. |
| [public/js/firebase-config.js](file:///c:/Absensi360/public/js/firebase-config.js) | Konfigurasi Publik `ab360new` | Berisi API Key publik dan Project ID. Aman di browser. Tidak perlu diubah. |
| [firestore.rules.draft](file:///c:/Absensi360/firestore.rules.draft) | RBAC via Firestore `profiles` doc | Saat ini membaca dokumen `/profiles/{uid}` di Firestore untuk validasi role. **Keuntungan Bridge:** Role dan status dapat disuntikkan langsung ke dalam Custom Claims (`request.auth.token.role`), menghemat kuota pembacaan dokumen Firestore hingga 100%! |
| [public/js/config.js](file:///c:/Absensi360/public/js/config.js) | Konfigurasi Supabase | Menyimpan URL Supabase dan Publishable Anon Key. Siap digunakan. |
| [public/js/supabase.js](file:///c:/Absensi360/public/js/supabase.js) | Klien Supabase browser | Mengelola sesi login Supabase (`client.auth.signInWithPassword`). Perlu menyediakan fungsi pemanggil Edge Function bridge. |
| [public/js/auth.js](file:///c:/Absensi360/public/js/auth.js) | Alur Login Supabase | Saat ini hanya mengelola sesi Supabase. Perlu diperluas untuk mengorkestrasi login ganda (Supabase Auth $\rightarrow$ mint token $\rightarrow$ Firebase Auth) secara transparan di balik layar. |
| [supabase/functions/admin-users/index.ts](file:///c:/Absensi360/supabase/functions/admin-users/index.ts) | Edge Function Pembuat Akun | Bukti bahwa Supabase Deno Edge Function beroperasi dengan baik. Pola verifikasi JWT caller di sini dapat direplikasi untuk fungsi bridge `auth-bridge`. |

---

## 3. ARSITEKTUR YANG DIREKOMENDASIKAN: THE AUTH BRIDGE PATTERN

### 3.1. Diagram Alur Kerja Autentikasi (Sequence Flow)

```
[Pengguna / Browser]               [Supabase Edge Function]          [Firebase Auth & Firestore]
        |                                     |                                   |
        |-- 1. Login (NIS/Email + Password) ->|                                   |
        |      (ke Supabase Auth)             |                                   |
        |<-- 2. Supabase JWT (Access Token) --|                                   |
        |                                     |                                   |
        |-- 3. invokeFunction('auth-bridge') -|                                   |
        |      (Header: Bearer Supabase JWT)  |                                   |
        |                                     |-- 4. Verifikasi JWT pemanggil     |
        |                                     |-- 5. Baca role & status di DB     |
        |                                     |-- 6. Tanda tangani RS256 JWT      |
        |                                     |      (Firebase Custom Token)      |
        |<-- 7. Return { firebase_token } ----|                                   |
        |                                                                         |
        |-- 8. signInWithCustomToken(auth, firebase_token) ---------------------->|
        |<-- 9. Firebase ID Token (aktif di browser) -----------------------------|
        |                                                                         |
        |-- 10. Operasi DB: window.FirebaseDB.submitPresensi() ------------------>|
        |       (Mengirim Firebase ID Token, request.auth.uid valid)              |
        |<-- 11. Firestore Rules lulus validasi ----------------------------------|
```

---

## 4. ANALISIS TEKNIS DETAIL

### 4.1. Pemetaan Identitas (UID Mapping)
- **Supabase UID:** Supabase Auth menggunakan UUID v4 acak 36 karakter (misal: `550e8400-e29b-41d4-a716-446655440000`).
- **Firebase UID:** Firebase Auth mendukung string identitas unik hingga 128 karakter alfanumerik dan simbol baku.
- **Strategi Pemetaan:**
  - **1:1 Direct Mapping.** Tidak diperlukan tabel pemetaan konversi.
  - Saat menerbitkan Custom Token, parameter `uid` diisi langsung dengan `supabase_user.id`.
  - Akibatnya:
    - Dokumen profil di Firestore tersimpan di `/profiles/{supabase_uuid}`.
    - Riwayat presensi tersimpan dengan `siswa_id: supabase_uuid`.
    - Kunci anti-duplikasi `ATT_${sesi_id}_${supabase_uuid}` bekerja konsisten di kedua sistem.

### 4.2. Penerbitan Token di Supabase Edge Function (Deno Runtime)
Edge Function tidak memerlukan library berat Node.js `firebase-admin`. Sebuah Firebase Custom Token secara spesifikasi adalah **JWT bertanda tangan RS256** standar dengan format:
- **Header:**
  ```json
  { "alg": "RS256", "typ": "JWT" }
  ```
- **Payload:**
  ```json
  {
    "iss": "firebase-adminsdk-xxxxx@ab360new.iam.gserviceaccount.com",
    "sub": "firebase-adminsdk-xxxxx@ab360new.iam.gserviceaccount.com",
    "aud": "https://identitytoolkit.googleapis.com/google.identity.toolkit.v1.IdentityToolkit",
    "iat": 1731675600,
    "exp": 1731679200,
    "uid": "<SUPABASE_USER_UUID>",
    "claims": {
      "role": "siswa",
      "status": "aktif",
      "kelas": "X RPL 1"
    }
  }
  ```
- **Tanda Tangan (Signature):** Dibuat menggunakan RSA Private Key dari Google Service Account.
- Di lingkungan Deno (Supabase Edge Function), penandatanganan ini dilakukan secara native menggunakan library standar `npm:jose` atau Web Crypto API (`crypto.subtle.sign`).

### 4.3. Keunggulan Custom Claims terhadap Kuota Spark Plan
Dengan menyematkan `claims: { role, status, kelas }` ke dalam token:
- Aturan `firestore.rules` dapat langsung memeriksa:
  ```firestore
  request.auth.token.role == 'guru'
  request.auth.token.status == 'aktif'
  ```
- **Keuntungan Besar:** Menghilangkan kebutuhan pemanggilan `get(/databases/.../profiles/$(request.auth.uid))` di dalam Firestore Rules!
- Setiap transaksi presensi menghemat 1 read per operasi, menjaga penggunaan tetap berada jauh di bawah batas gratis 50.000 read/hari pada Spark Plan.

---

## 5. KEBUTUHAN KREDENSIAL & RAHASIA (SECRETS MANAGEMENT)

### 5.1. Kredensial Firebase yang Dibutuhkan
Untuk menandatangani Custom Token, diperlukan sebuah Google Cloud / Firebase Service Account:
- **Nama:** Service Account dengan role *Firebase Authentication Admin* (atau IAM Token Creator).
- **Format:** Berkas JSON Service Account yang memuat:
  - `client_email` (misal: `firebase-adminsdk-fbsvc@ab360new.iam.gserviceaccount.com`)
  - `private_key` (kunci RSA `-----BEGIN PRIVATE KEY-----\n...`)
  - `project_id` (`ab360new`)

### 5.2. Konfigurasi Rahasia di Supabase (Supabase Secrets)
Kunci rahasia ini **TIDAK BOLEH** dimasukkan ke dalam repositori Git atau berkas JavaScript frontend apa pun.  
Kunci ini disimpan secara terenkripsi di Supabase Secrets menggunakan perintah:
```bash
# Dilakukan saat fase implementasi (BUKAN SEKARANG):
supabase secrets set FIREBASE_SERVICE_ACCOUNT='{"client_email":"...","private_key":"...","project_id":"ab360new"}'
```
Di dalam Edge Function, kredensial ini diakses secara aman via:
```typescript
const serviceAccount = JSON.parse(Deno.env.get('FIREBASE_SERVICE_ACCOUNT') || '{}');
```

---

## 6. SINKRONISASI SESI & PROSEDUR ATOMIK LOGOUT

### 6.1. Alur Saat Membuka / Merefresh Aplikasi (Session Recovery)
1. Browser memuat halaman.
2. `Auth.init()` memeriksa sesi Supabase di `localStorage`.
3. Jika sesi Supabase masih valid:
   - Cek apakah `window.FB.auth.currentUser` di IndexedDB masih sinkron dan aktif.
   - Jika sesi Firebase telah berakhir (Firebase ID Token habis masa berlakunya setelah 1 jam dan refresh token kadaluarsa), panggil Edge Function `auth-bridge` untuk memperbarui sesi Firebase secara transparan (*silent re-auth*).
4. Jika sesi Supabase sudah kedaluwarsa atau pengguna berstatus `nonaktif`:
   - Segera panggil `window.FB.auth.signOut()` agar Firebase tidak tertinggal dalam keadaan login.

### 6.2. Alur Keluar Akun (Atomic Dual Logout)
Mencegah *orphan session* (kondisi di mana pengguna logout dari Supabase tetapi masih dapat membaca Firestore):
```javascript
async function logout() {
  await Promise.allSettled([
    window.SB.signOut(),
    (window.FB && window.FB.auth) ? window.FB.auth.signOut() : Promise.resolve()
  ]);
  window.location.href = '/index.html';
}
```

---

## 7. ANALISIS RISIKO & ANCAMAN KEAMANAN (THREAT MODEL)

| Skenario Ancaman | Vektor Serangan | Mitigasi dalam Arsitektur Bridge | Tingkat Risiko |
|---|---|---|---|
| **Eskalasi Role oleh Siswa** | Siswa mengirim body `{ role: "admin" }` ke Edge Function. | **Dicegah:** Edge Function mengabaikan body input dari client; role diambil langsung dari query database internal `profiles` menggunakan `service_role`. | **SANGAT RENDAH** |
| **Bypass via Akun Nonaktif** | Siswa dinonaktifkan di Supabase, mencoba login ke Firestore. | **Dicegah:** Edge Function memverifikasi `profile.status === 'aktif'`. Jika nonaktif, fungsi menolak menerbitkan token Firebase dengan kode HTTP 403. | **SANGAT RENDAH** |
| **Pencurian Private Key** | Penyerang memeriksa source code browser atau network tab. | **Dicegah:** Service Account Private Key berada 100% di Supabase Edge Function environment variables, tidak pernah dikirim ke klien. | **NOL (TERLINDUNGI)** |
| **Desinkronisasi Sesi** | Pengguna keluar dari aplikasi tapi sesi Firebase masih hidup. | **Dicegah:** Prosedur `logout()` mengeksekusi `signOut()` simultan di kedua SDK secara terpadu. | **RENDAH** |
| **Pemalsuan UID** | Penyerang mencoba membuat custom token untuk UID korban. | **Dicegah:** Hanya pengguna dengan JWT Supabase valid yang dapat meminta custom token untuk dirinya sendiri (`userData.user.id`). | **NOL (TERLINDUNGI)** |

---

## 8. TAHAPAN RENCANA IMPLEMENTASI (ROADMAP FASE BERIKUTNYA)

Pekerjaan implementasi bridge ini direkomendasikan dibagi ke dalam tahapan aman:

1. **FASE 3.2.1.17 (Pembuatan Service Account & Secret Setup):**
   - Menyiapkan Firebase Service Account key untuk `ab360new` di Google Cloud Console.
   - Menyimpan kredensial ke Supabase Secrets (`FIREBASE_SERVICE_ACCOUNT`).
2. **FASE 3.2.1.18 (Pembangunan Edge Function `auth-bridge`):**
   - Membuat direktori `supabase/functions/auth-bridge/index.ts`.
   - Mengimplementasikan verifikasi Supabase JWT dan penandatanganan RS256 token menggunakan `npm:jose`.
3. **FASE 3.2.1.19 (Pembaruan Modul Auth Frontend):**
   - Memperbarui `public/js/firebase-auth.js` untuk menyertakan fungsi `signInWithCustomToken()`.
   - Menghubungkan alur `login()` di `public/js/auth.js` agar memanggil Edge Function setelah Supabase login berhasil.
4. **FASE 3.2.1.20 (Pengujian Terisolasi di `test-firebase.html`):**
   - Menjalankan uji coba end-to-end (Supabase Login $\rightarrow$ Bridge Token $\rightarrow$ Firebase Auth $\rightarrow$ Firestore Write) di halaman uji coba tanpa mengubah halaman login produksi.

---

## 9. KESIMPULAN AUDIT

Arsitektur **Supabase Auth + Firebase Firestore Bridge** dinyatakan:
### **STATUS: FEASIBLE & READY FOR DESIGN IMPLEMENTATION (SANGAT LAYAK)**

- **100% Kompatibel dengan Batasan Spark Plan:** Tidak memerlukan langganan berbayar Blaze Plan karena komputasi penandatanganan token berjalan di Supabase Edge Function.
- **Keamanan Enterprise-Grade:** Mengeliminasi seluruh kerentanan kebocoran kredensial rahasia ke peramban dan mempertahankan Supabase `profiles` sebagai sumber otoritas mutlak (*Single Source of Truth*).
- **Tidak Mengganggu Sistem Aktif:** Desain ini dapat diimplementasikan dan diuji di jalur terisolasi tanpa mempengaruhi Supabase live yang saat ini melayani aplikasi.

