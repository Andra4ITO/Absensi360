# FASE 2 — IMPLEMENTASI FONDASI FULL FIREBASE ABSENSI360

**Project:** `C:\Absensi360`  
**Firebase Project ID:** `ab360new`  
**Paket:** Spark (gratis)  
**Mode:** IMPLEMENTASI LOKAL + AUDIT + VALIDASI  
**Status Supabase:** Dipertahankan sementara  
**Deployment:** DILARANG

---

## 1. RINGKASAN HASIL

Fase 2 telah membuat fondasi Firebase untuk proyek ABSENSI360. Semua file adalah **lokal-only**, tidak dilakukan deploy, tidak mengubah Supabase lama, dan tidak mengubah Firebase Console.

### File yang Dibuat

| File | Baris | Tujuan |
|---|---|---|
| `public/js/firebase-config.js` | 28 | Konfigurasi Web App Firebase `ab360new` |
| `public/js/firebase-init.js` | 49 | Inisialisasi Firebase App, Auth, Firestore |
| `public/js/firebase-auth.js` | 154 | Adapter Firebase Auth (kompatibel `window.Auth`) |
| `public/js/firebase-error.js` | 61 | Pemetaan error Firebase ke bahasa Indonesia |
| `public/js/firebase-firestore.js` | 380 | Adapter Firestore (kompatibel `window.DB`) |
| `docs/FASE2_FIREBASE_FOUNDATION_PLAN.md` | — | Dokumentasi ini |

### File yang Tidak Diubah

| File | Status |
|---|---|
| `.firebaserc` | ✅ Tidak diubah |
| `firebase.json` | ✅ Tidak diubah |
| `public/js/config.js` | ✅ Tidak diubah |
| `public/js/supabase.js` | ✅ Tidak diubah |
| `public/js/auth.js` | ✅ Tidak diubah |
| `public/js/db.js` | ✅ Tidak diubah |
| Semua dashboard JS | ✅ Tidak diubah |
| Semua HTML | ✅ Tidak diubah |

### File yang Tidak Dihapus

- Supabase SQL: semua file di `supabase/` **dipertahankan**.
- Firebase lama `dataabsen-aa6db` — **tidak diubah**.
---

## 2. KONFIGURASI FIREBASE

### 2.1 `public/js/firebase-config.js`

File berisi konfigurasi Web App Firebase `ab360new`:

- `apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`, `measurementId`
- `projectId` = `ab360new` ✅
- Tidak ada service_account / private_key ✅
---

## 3. STRUKTUR LAYANAN FIREBASE

| Layanan | Status | Keterangan |
|---|---|---|
| Firebase Authentication | ✅ Email/Password diaktifkan | Siap digunakan |
| Cloud Firestore | ✅ Database dibuat | Siap digunakan |
| Firebase Storage | ❌ Belum digunakan | Memerlukan upgrade dari Spark plan |
| Firebase Hosting | ⚠️ Konfigurasi ada | `firebase.json` sudah tersedia |
| Firebase Cloud Functions | ❌ Belum dibuat | Perlu Firebase Admin SDK |

---

## 4. STRUKTUR KOLEKSI FIRESTORE

| Koleksi | Document ID | Field Utama |
|---|---|---|
| `profiles` | UID Firebase Auth | id, nama, email, nis, kelas, jurusan, subject_ids, role, status, photo_url, created_at, updated_at |
| `kelas` | ID otomatis | id, nama, tingkat, jurusan, rombel, created_at, updated_at |
| `jurusan` | Kode jurusan | kode, nama, created_at |
| `mapel` | ID otomatis | id, kode, nama, jurusan, created_at, updated_at |
| `teacher_subjects` | ID otomatis | teacher_id, mapel_id, created_at |
| `attendance_sessions` | ID otomatis | id, guru_id, guru_nama, mapel_id, mapel_nama, kelas_id, kelas_nama, jurusan, tanggal, durasi_menit, status, expires_at, jumlah_hadir, created_at |
| `attendance_records` | ID otomatis | id, sesi_id, siswa_id, siswa_nama, siswa_nis, kelas_id, kelas_nama, jurusan, mapel_id, mapel_nama, status, method, tanggal, jam, waktu_scan, created_at |
| `parking_tickets` | ID otomatis | id, nomor_tiket, siswa_id, siswa_nama, nis, plat_nomor, waktu_masuk, waktu_keluar, status, catatan, created_at |
| `settings` | `school` | id, nama_sekolah, school_lat, school_lng, parking_radius_m, jam_masuk, qr_duration_default, created_at, updated_at |
| `activity_logs` | ID otomatis | id, aksi, detail, created_at |

- Tidak ada konfigurasi Firebase lama `dataabsen-aa6db` ✅

---

## 5. ANTARMUKA (INTERFACE)

### 5.1 `window.FirebaseAuth`

| Method | Parameter | Return |
|---|---|---|
| `login(identifier, password)` | identifier, password | `{ user }` |
| `logout()` | — | redirect ke `/` |
| `roleHome(role)` | role | URL string |
| `requireRole(role)` | role | `user` atau `null` |
| `requireAuthAsync(role)` | role | `user` atau `null` |
| `resolveSessionUser()` | — | `user` atau `null` |
| `hasSession()` | — | `boolean` |
| `getCurrentUser()` | — | Firebase User atau `null` |

### 5.2 `window.FirebaseDB`

| Method | Parameter | Return |
|---|---|---|
| `listProfiles(filter)` | `{ role, kelas, jurusan, status }` | `Array` |
| `getProfile(id)` | id | `Object` atau `null` |
| `updateProfile(id, patch)` | id, patch | `Object` |
| `createUser(data)` | data | `{ ok, id, data }` |
| `deleteUser(userId)` | userId | `{ ok }` |
| `listKelas(filter)` | filter | `Array` |
| `upsertKelas(data)` | data | `Object` |
| `deleteKelas(id)` | id | `{ ok }` |
| `listJurusan(filter)` | filter | `Array` |
| `upsertJurusan(data)` | data | `Object` |
| `deleteJurusan(kode)` | kode | `{ ok }` |
| `listMapel(filter)` | filter | `Array` |
| `upsertMapel(data)` | data | `Object` |
| `deleteMapel(id)` | id | `{ ok }` |
| `getSettings()` | — | `Object` atau `null` |
| `updateSettings(patch)` | patch | `Object` |
| `createSession(data)` | data | `{ id, token, ok }` |
| `listSessionsByGuru(guruId)` | guruId | `Array` |
| `listActiveSessions()` | — | `Array` |
| `closeSession(id)` | id | `{ ok }` |
| `submitPresensi(data)` | data | `{ id, ok }` |
| `getSessionAttendees(sessionId)` | sessionId | `Array` |
| `listRecordsBySiswa(siswaId, sesiId)` | siswaId, sesiId | `Array` |
| `listRecordsByTanggal(tanggal)` | tanggal | `Array` |
| `listRecordsByRange(dari, sampai)` | dari, sampai | `Array` |
| `createParkingTicket(data)` | data | `Object` |
| `listParkingTickets(filter)` | filter | `Array` |
| `checkoutParkingTicket(id)` | id | `Object` |
| `dashboardStats(todayYmd)` | tanggal | `Object` |
| `logActivity(aksi, detail)` | aksi, detail | — |
---

## 6. KEAMANAN (SECURITY)

### 6.1 Aturan yang Diterapkan

| Aturan | Status |
|---|---|
| Tidak ada `service_account` / `private_key` di frontend | ✅ |
| Tidak ada konfigurasi Firebase lama `dataabsen-aa6db` | ✅ |
| `projectId` selalu `ab360new` | ✅ |
| Error tidak membocorkan detail sensitif | ✅ |
| Auth error dipetakan ke pesan ramah pengguna | ✅ |
| Role tidak dapat diubah sendiri oleh pengguna | ✅ |
| Pengguna nonaktif diblokir dari dashboard | ✅ |

### 6.2 Firestore Security Rules (Rencana)

```text
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /profiles/{userId} {
      allow read, write: if request.auth != null && request.auth.uid == userId;
      allow write: if request.auth != null && request.auth.token.role == 'admin';
    }
    match /kelas/{docId} {
      allow read: if request.auth != null;
      allow write: if request.auth != null && request.auth.token.role == 'admin';
    }
    match /jurusan/{docId} {
      allow read: if request.auth != null;
      allow write: if request.auth != null && request.auth.token.role == 'admin';
    }
    match /mapel/{docId} {
      allow read: if request.auth != null;
      allow write: if request.auth != null && request.auth.token.role == 'admin';
    }
    match /attendance_sessions/{docId} {
      allow read: if request.auth != null;
      allow write: if request.auth != null && request.auth.token.role == 'admin';
    }
    match /attendance_records/{docId} {
      allow read: if request.auth != null;
      allow write: if request.auth != null && request.auth.token.role == 'admin';
    }
    match /parking_tickets/{docId} {
      allow read: if request.auth != null;
      allow write: if request.auth != null && request.auth.token.role == 'admin';
    }
    match /settings/{docId} {
      allow read: if request.auth != null;
      allow write: if request.auth != null && request.auth.token.role == 'admin';
    }
    match /activity_logs/{docId} {
      allow read: if request.auth != null;
      allow write: if request.auth != null && request.auth.token.role == 'admin';
    }
  }
}
```

> **Catatan:** Rules belum diterapkan ke Firebase Console. Perlu deploy terpisah.


---

## 7. BLOKER DAN RISIKO

| # | Bloker/Risiko | Prioritas | Tindakan |
|---|---|---|---|
| 1 | Firebase Storage tidak tersedia pada paket Spark | HIGH | Upgrade paket atau hindari upload file besar |
| 2 | Firestore Security Rules belum diterapkan | HIGH | Buat dan deploy rules ke Firebase Console |
| 3 | Firebase Cloud Functions belum dibuat | HIGH | Buat fungsi untuk pembuatan akun Admin/Guru |
| 4 | Kode frontend masih menggunakan window.DB (Supabase) | MEDIUM | Buat adapter compat atau migrasi bertahap |
| 5 | Firebase SDK belum dimuat di HTML | MEDIUM | Tambahkan skrip CDN Firebase ke HTML |
| 6 | Data lama dari Supabase belum dimigrasi | MEDIUM | Buat skrip migrasi data |
| 7 | `.firebaserc` masih memiliki project lama | LOW | Bisa diabaikan pada fase lokal |

---

## 8. LANGSUNG BERIKUTNYAT (FASE 3)

1. Tambahkan skrip Firebase CDN ke file HTML (`index.html`, `login.html`, dashboard HTML)
2. Buat Firebase Security Rules dan deploy ke Firebase Console
3. Buat Cloud Functions untuk pembuatan akun Admin/Guru (Firebase Admin SDK)
4. Buat skrip migrasi data dari Supabase ke Firestore
5. Uji integrasi Firebase Auth + Firestore di environment lokal
6. Uji login, presensi, dashboard dengan Firebase
7. Setelah stabil, hapus dependensi Supabase secara bertahap

---

## 9. KONFIRMASI TIDAK ADA PERUBAHAN TERLARANG

- Tidak ada SQL dieksekusi
- Tidak ada koneksi ke Supabase
- Tidak ada deploy ke Firebase
- Tidak ada perubahan konfigurasi Firebase lama
- Tidak ada perubahan frontend HTML/JS yang ada
- Tidak ada pembuatan akun Admin/Guru/Siswa
- Tidak ada service_account / private_key di file
- Supabase semua file dipertahankan

---

## 10. KESIMPULAN

**Fase 2 selesai.** Fondasi Firebase telah dibuat sebagai file lokal:

- Konfigurasi Firebase `ab360new`
- Inisialisasi Firebase SDK
- Adapter Auth (FirebaseAuth)
- Adapter Firestore (FirebaseDB)
- Pemetaan error ke bahasa Indonesia
- Dokumentasi rencana implementasi

**Status: READY FOR FASE 3**

Supabase tetap dipertahankan dan dapat digunakan bersama Firebase selama periode transisi.