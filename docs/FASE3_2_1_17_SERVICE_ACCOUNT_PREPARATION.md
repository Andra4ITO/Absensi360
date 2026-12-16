# DOKUMEN PERSIAPAN FIREBASE SERVICE ACCOUNT UNTUK SUPABASE AUTH BRIDGE
## FASE 3.2.1.17 (REVISI) — AUDIT & PANDUAN PERSIAPAN LOKAL TANPA DEPLOYMENT

**Aplikasi:** Sistem Presensi Digital MUPA (Absensi360)  
**Sekolah:** SMKS Muhammadiyah Pakem  
**Workspace:** `C:\Absensi360`  
**Firebase Target Aktif:** `ab360new` (Project Number: `84687652465`)  
**Firebase Legacy (DILARANG DIPAKAI):** `dataabsen-aa6db`  
**Supabase Target (Sistem Utama Aktif):** `pxgpwmseazppgrtnxxfh`  
**Tanggal Revisi:** 2026-11-15  
**Auditor:** Antigravity AI Engine  
**Mode Operasi:** READ-ONLY AUDIT & SECURE PREPARATION GUIDELINE (Zero Deployment, Zero Mutation)  
**Kesiapan ke Fase Berikutnya:** **READY (SIAP KE FASE 3.2.1.18)**

---

## 1. PENDAHULUAN

Untuk mewujudkan arsitektur jembatan di mana pengguna melakukan login melalui **Supabase Auth** dan mengakses basis data **Firebase Firestore** secara terotentikasi, backend tepercaya (**Supabase Edge Function**) harus dapat menerbitkan **Firebase Custom Token**.

Penerbitan Custom Token memerlukan tanda tangan kriptografi berbasis algoritma **RS256** menggunakan kunci privat (**Private Key**) dari sebuah **Firebase Service Account**.

Dokumen ini disusun sebagai panduan teknis yang aman bagi pengembang/administrator untuk:
1. Memperoleh kredensial Service Account secara resmi dari Firebase Console untuk proyek **`ab360new`**.
2. Menyimpan kredensial ke **Supabase Edge Function Secrets** (bukan Vault database) tanpa pernah mengeksposnya ke repositori kode, frontend, atau riwayat chat.
3. Memastikan parsing dan validasi JSON di server berjalan aman tanpa mencetak private key ke log.
4. Menyiapkan spesifikasi pustaka `jose` dan payload klaim token sesuai standar resmi Firebase Auth.
5. Memahami sifat statis *Custom Claims* selama masa aktif token.

---

## 2. AUDIT PROYEK FIREBASE: `ab360new` VS `dataabsen-aa6db`

Berdasarkan pemeriksaan berkas [.firebaserc](file:///c:/Absensi360/.firebaserc):
```json
{
  "projects": {
    "default": "ab360new",
    "legacy": "dataabsen-aa6db"
  }
}
```
Dan berkas [public/js/firebase-config.js](file:///c:/Absensi360/public/js/firebase-config.js):
- **Project ID Sah:** `ab360new`
- **Project Number:** `84687652465`
- **Auth Domain:** `ab360new.firebaseapp.com`
- **Storage Bucket:** `ab360new.firebasestorage.app`

> [!CAUTION] **PERINGATAN KRITIS: JANGAN GUNAKAN PROJECT LAMA**  
> Proyek `dataabsen-aa6db` adalah proyek *legacy* yang sudah ditinggalkan.  
> Jika Service Account dibuat dari proyek `dataabsen-aa6db`, token yang diterbitkan akan ditolak oleh Firebase Auth pada aplikasi web dengan error `auth/invalid-custom-token` atau `auth/project-mismatch`.  
> **Sebelum mengunduh, pastikan field `"project_id"` di dalam JSON bernilai persis `"ab360new"`.**

---

## 3. INFORMASI SERVICE ACCOUNT YANG DIBUTUHKAN

Sebuah berkas Service Account JSON standar Google Cloud berisi struktur berikut:
```json
{
  "type": "service_account",
  "project_id": "ab360new",
  "private_key_id": "<hex_string>",
  "private_key": "-----BEGIN PRIVATE KEY-----\nMIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQC...\n-----END PRIVATE KEY-----\n",
  "client_email": "firebase-adminsdk-xxxxx@ab360new.iam.gserviceaccount.com",
  "client_id": "<numeric_string>",
  "auth_uri": "https://accounts.google.com/o/oauth2/auth",
  "token_uri": "https://oauth2.googleapis.com/token",
  "auth_provider_x509_cert_url": "https://www.googleapis.com/oauth2/v1/certs",
  "client_x509_cert_url": "https://www.googleapis.com/robot/v1/metadata/x509/firebase-adminsdk-xxxxx%40ab360new.iam.gserviceaccount.com"
}
```

Bidang (*fields*) yang secara khusus dibutuhkan oleh Supabase Edge Function untuk menandatangani JWT:
1. **`client_email`**: Digunakan sebagai penerbit (`iss`) dan subjek (`sub`) pada klaim token.
2. **`private_key`**: Kunci privat RSA PEM yang digunakan oleh algoritma RS256 untuk menandatangani token.
3. **`project_id`**: Wajib bernilai `"ab360new"`.

---

## 4. PANDUAN MANUAL: CARA MENGUNDUH SERVICE ACCOUNT JSON

Ikuti langkah-langkah resmi berikut secara mandiri melalui peramban:

### Langkah 1: Masuk ke Firebase Console
Buka tautan: [https://console.firebase.google.com/](https://console.firebase.google.com/)

### Langkah 2: Pilih Proyek Target
Klik pada kartu proyek dengan nama **`ab360new`** (Periksa Project ID di bawah judul proyek adalah `ab360new`).

### Langkah 3: Masuk ke Menu Pengaturan Proyek
1. Klik ikon **Gear (⚙️ Settings)** di samping "Project Overview" di menu navigasi sebelah kiri atas.
2. Pilih **Project settings** (Pengaturan proyek).

### Langkah 4: Buka Tab Service Accounts
1. Pada bilah tab di bagian atas halaman pengaturan, klik tab **Service accounts**.
2. Anda akan melihat informasi mengenai "Firebase Admin SDK".
3. Pastikan pilihan bahasa konfigurasi berada pada **Node.js**.
4. Terlihat alamat email Service Account default:  
   `firebase-adminsdk-xxxxx@ab360new.iam.gserviceaccount.com`.

### Langkah 5: Buat Kunci Privat Baru (Generate Key)
1. Klik tombol biru **Generate new private key** (Buat kunci privat baru).
2. Sebuah jendela popup konfirmasi keamanan akan muncul dengan peringatan bahwa kunci ini memberikan akses administratif penuh ke proyek Firebase Anda.
3. Klik tombol **Generate key**.
4. Peramban akan mengunduh berkas JSON (misalnya: `ab360new-firebase-adminsdk-xxxxx.json`).

> [!IMPORTANT] **ATURAN KEAMANAN FILE KUNCI**  
> 1. **DILARANG KERAS** memindahkan atau menyimpan berkas JSON ini ke dalam folder `public/`, root project `C:\Absensi360`, atau folder Git mana pun!  
> 2. **DILARANG KERAS** mengunggah berkas ini ke repositori Git publik maupun privat!  
> 3. **DILARANG KERAS** menempelkan isi `private_key` ke dalam percakapan chat prompt asisten AI.  
> 4. **JANGAN MENGHAPUS** berkas JSON sebelum penyimpanan secret di Supabase berhasil diverifikasi secara visual!

---

## 5. PANDUAN PENYIMPANAN: MENYIMPAN KE SUPABASE EDGE FUNCTION SECRETS

> [!NOTE] **KOREKSI TEMPAT PENYIMPANAN: EDGE FUNCTION SECRETS (BUKAN VAULT)**  
> Supabase Edge Functions mengakses variabel lingkungan melalui mekanisme **Edge Function Secrets** menggunakan API `Deno.env.get()`. Ini terpisah dari Supabase Database Vault.

Kunci Service Account yang telah diunduh harus disimpan ke rahasia Edge Function proyek Supabase **`pxgpwmseazppgrtnxxfh`**:

### Opsi A: Melalui Supabase Dashboard (Direkomendasikan)
1. Buka halaman resmi Supabase Edge Function Secrets:  
   **[https://supabase.com/dashboard/project/pxgpwmseazppgrtnxxfh/functions/secrets](https://supabase.com/dashboard/project/pxgpwmseazppgrtnxxfh/functions/secrets)**
2. Klik tombol **New secret** (atau **Add new secret**).
3. Isi kolom:
   - **Name:** `FIREBASE_SERVICE_ACCOUNT`
   - **Value:** Buka berkas JSON Service Account yang telah diunduh menggunakan Text Editor (Notepad/VS Code), salin seluruh isinya secara lengkap (mulai dari kurung kurawal buka `{` hingga kurung kurawal tutup `}`), dan tempel ke kolom Value ini.
4. Klik **Save**.
5. **Verifikasi Keberhasilan Penyimpanan:**  
   Periksa daftar secrets pada halaman tersebut. Pastikan baris dengan nama `FIREBASE_SERVICE_ACCOUNT` sudah muncul dalam daftar aktif.
6. **Pembersihan Berkas Lokal:**  
   HANYA setelah rahasia terkonfirmasi aktif di daftar secrets Supabase, barulah berkas JSON di komputer lokal (folder Downloads) dihapus secara permanen (*Shift+Delete*).

### Opsi B: Melalui Supabase CLI
Jika pengembang telah menghubungkan terminal dengan Supabase CLI:
```bash
# Minify isi JSON menjadi satu baris string, lalu upload ke secrets:
supabase secrets set FIREBASE_SERVICE_ACCOUNT='{"type":"service_account","project_id":"ab360new",...}' --project-ref pxgpwmseazppgrtnxxfh
```

---

## 6. MEKANISME AKSES & VALIDASI AMAN DI SERVER (DENO EDGE FUNCTION)

Di dalam Supabase Edge Function (`auth-bridge`), rahasia dibaca dan divalidasi dengan aman:

### 6.1. Pengambilan Nilai
```typescript
const rawSecret = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");
if (!rawSecret) {
  console.error("[auth-bridge] Secret FIREBASE_SERVICE_ACCOUNT belum dikonfigurasi.");
  return json({ ok: false, message: "Konfigurasi server otentikasi tidak lengkap." }, 500);
}
```

### 6.2. Parsing dan Validasi Struktur di Server
```typescript
let serviceAccount: { client_email?: string; private_key?: string; project_id?: string };
try {
  serviceAccount = JSON.parse(rawSecret);
} catch (e) {
  // PENTING: Catat error parsing tanpa mencetak rawSecret atau private_key ke log!
  console.error("[auth-bridge] Gagal melakukan parsing JSON Service Account.");
  return json({ ok: false, message: "Kredensial server tidak valid." }, 500);
}

// Validasi keberadaan bidang penting dan pencocokan project_id
if (!serviceAccount.client_email || !serviceAccount.private_key) {
  console.error("[auth-bridge] Bidang client_email atau private_key hilang dari Service Account.");
  return json({ ok: false, message: "Kredensial server tidak lengkap." }, 500);
}

if (serviceAccount.project_id !== "ab360new") {
  console.error("[auth-bridge] Project ID tidak cocok. Diharapkan: ab360new, Didapat:", serviceAccount.project_id);
  return json({ ok: false, message: "Konfigurasi project ID tidak sesuai." }, 500);
}
```

> [!CAUTION] **KEAMANAN LOGGING**  
> Fungsi dilarang keras memanggil `console.log(rawSecret)` atau `console.log(serviceAccount.private_key)`. Log Supabase dapat diakses oleh siapa pun yang memiliki akses ke dasbor tim. Kunci privat tidak boleh tercetak ke stdout/stderr.

---

## 7. SPESIFIKASI STANDAR RESMI FIREBASE CUSTOM TOKEN

Berdasarkan [Dokumentasi Resmi Firebase Identity Toolkit](https://firebase.google.com/docs/auth/admin/create-custom-tokens), struktur JWT Custom Token wajib memenuhi parameter berikut:

### 7.1. Header JWT
```json
{
  "alg": "RS256",
  "typ": "JWT"
}
```

### 7.2. Payload JWT Resmi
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

### 7.3. Aturan Bidang Klaim Resmi:
1. `iss` & `sub`: Wajib diisi `client_email` dari Service Account.
2. `aud`: Wajib bernilai tetap `"https://identitytoolkit.googleapis.com/google.identity.toolkit.v1.IdentityToolkit"`.
3. `iat`: Waktu penerbitan token dalam detik (Unix epoch).
4. `exp`: Waktu kedaluwarsa token dalam detik (maksimal `iat + 3600`, tepat 1 jam).
5. `uid`: String unik identitas pengguna (1–128 karakter alfanumerik; UUID v4 Supabase 36 karakter memenuhi syarat ini).
6. `claims`: Objek JSON opsional untuk Custom Claims.  
   **DILARANG** menggunakan kata kunci cadangan (*reserved claims*) di dalam objek `claims`:  
   `acr`, `amr`, `at_hash`, `aud`, `auth_time`, `azp`, `cnf`, `c_hash`, `exp`, `iat`, `iss`, `jti`, `nbf`, `nonce`, `sub`, `firebase`.

---

## 8. SIFAT STATIS CUSTOM CLAIMS & PENANGANAN PERUBAHAN PERAN

> [!WARNING] **PENTING: CUSTOM CLAIMS TIDAK OTOMATIS BERUBAH SECARA REAL-TIME**  
> Ketika peramban memanggil `signInWithCustomToken(auth, customToken)`:
> 1. Firebase Auth menukar Custom Token dengan **Firebase ID Token**.
> 2. Klaim `role`, `status`, dan `kelas` disalin ke dalam ID Token tersebut dan di-cache di peramban selama **1 jam**.
> 3. **Jika Admin mengubah role siswa di database Supabase (misal dari `siswa` menjadi `guru`, atau mengubah status menjadi `nonaktif`), ID Token Firebase di peramban siswa TIDAK OTOMATIS BERUBAH.**
> 4. Perubahan klaim baru akan berlaku jika:
>    - Pengguna keluar (*logout*) dan masuk kembali (*re-login*), ATAU
>    - Peramban meminta Custom Token baru ke Edge Function `auth-bridge` untuk memperbarui sesi, ATAU
>    - Aturan `firestore.rules` menyertakan pemeriksaan langsung ke dokumen Firestore untuk tindakan sensitif.

---

## 9. SPESIFIKASI LIBRARY `jose` DI DENO EDGE FUNCTION

Library **`npm:jose@5`** digunakan untuk menandatangani token secara native tanpa dependensi eksternal:

```typescript
import * as jose from 'npm:jose@5.9.6';

// 1. Impor Private Key PEM PKCS#8
const privateKey = await jose.importPKCS8(serviceAccount.private_key, 'RS256');

// 2. Tandatangani JWT
const now = Math.floor(Date.now() / 1000);
const customToken = await new jose.SignJWT({
  uid: supabaseUser.id,
  claims: {
    role: profile.role,
    status: profile.status,
    kelas: profile.kelas || null
  }
})
  .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
  .setIssuer(serviceAccount.client_email)
  .setSubject(serviceAccount.client_email)
  .setAudience('https://identitytoolkit.googleapis.com/google.identity.toolkit.v1.IdentityToolkit')
  .setIssuedAt(now)
  .setExpirationTime(now + 3600)
  .sign(privateKey);
```

---

## 10. KESIMPULAN & STATUS KESIAPAN FASE 3.2.1.18

### Status Revisi: **LENGKAP, TERVERIFIKASI, DAN SIAP LANJUT**

1. **Koreksi Lokasi Secret:** Instruksi telah dialihkan ke **Supabase Edge Function Secrets** pada URL `https://supabase.com/dashboard/project/pxgpwmseazppgrtnxxfh/functions/secrets`.
2. **Koreksi Akses Variabel:** Pengambilan secret didefinisikan menggunakan `Deno.env.get("FIREBASE_SERVICE_ACCOUNT")`.
3. **Keamanan Logging:** Parsing JSON divalidasi ketat tanpa mencetak private key ke konsol.
4. **Keamanan Berkas:** Pengguna diinstruksikan tidak menghapus file JSON sebelum secret diverifikasi di dashboard, dan dilarang menempatkan file di folder `public/` atau Git.
5. **Standar Token:** Format Custom Token telah diselaraskan dengan spesifikasi resmi Google Identity Toolkit.
6. **Perilaku Sesi:** Penjelasan bahwa Custom Claims tidak ter-update real-time telah didokumentasikan dengan jelas.

Sistem siap melanjutkan ke **FASE 3.2.1.18: PEMBUATAN SUPABASE EDGE FUNCTION `auth-bridge`**.
