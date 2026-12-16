# RENCANA MIGRASI & KESIAPAN IMPLEMENTASI FIREBASE — ABSENSI360

**Project Target:** `ab360new`  
**Target Hosting:** Firebase Hosting  
**Status Evaluasi:** Siap Dilaksanakan (Ready for Execution Phase)  

---

## 1. URUTAN MIGRASI SELESAI & AMAN

```
[FASE 1: Konfigurasi Project Firebase]
    ├── Aktifkan Firebase Auth (Email/Password) di Console `ab360new`
    └── Set Up Firestore Database di mode Spark Plan

[FASE 2: Deploy Cloud Function & Rules]
    ├── Deploy Firestore Security Rules (`firestore.rules`)
    └── Deploy Cloud Function `adminUsers` untuk manajemen pengguna

[FASE 3: Seeding & Migrasi Data]
    ├── Pindahkan Data Master (Kelas, Jurusan, Mapel, Settings)
    └── Seed Akun Admin Terlindungi (`admin@mupa.local`) ke Auth & `/profiles`

[FASE 4: Peralihan Skrip Frontend HTML]
    ├── Ganti CDN Supabase SDK -> Firebase Modular SDK v11.6.0
    └── Ganti script loader: `/js/firebase-config.js`, `firebase-init.js`, `firebase-auth.js`, `firebase-firestore.js`

[FASE 5: Pengujian Terpadu & Deployment]
    ├── Jalankan Test Harness (`public/test-firebase.html`)
    ├── Verifikasi E2E Login & Presensi QR 3 Role (Admin, Guru, Siswa)
    └── Deployment Akhir (`firebase deploy --only hosting`)
```

---

## 2. PENGELOLAAN METODE OPERASI SENSITIF

1. **Pembuatan Akun Baru (User Management):**
   - Dilakukan oleh Admin via Cloud Function `adminUsers` (Firebase Admin SDK).
   - Menghasilkan akun Firebase Auth + membuat dokumen profil di `/profiles/{uid}` dengan role & status terverifikasi.

2. **Submit Presensi QR:**
   - Menggunakan transaksi atomik `runTransaction(db, ...)` pada client-side adapter `firebase-firestore.js`.
   - Mengisi dokumen `/attendance_records/ATT_{sessionId}_{siswaUid}`.
   - Meng-increment `jumlahHadir` pada `/attendance_sessions/{sessionId}` secara simultan.

3. **Karcis Parkir Digital:**
   - Siswa membuat tiket baru di `/parking_tickets/{ticketId}` dengan status `PARKIR`.
   - Saat keluar, siswa meng-update status menjadi `SUDAH KELUAR` dengan timestamp `waktuKeluar`.

---

## 3. MANAGEMENT RISIKO & SOLUSI

| Potensi Risiko | Penyebab | Solusi Teknis |
|---|---|---|
| Permasalahan Kuota Firestore (Spark Plan) | Query `listProfiles` berulang-ulang | Gunakan caching memori pada `window.FirebaseDB` & optimasi Security Rules |
| Perbedaan Identitas UID | Migrasi akun lama tanpa UID asli | Pertahankan UUID Supabase sebagai UID Firebase Auth via Custom Import / Admin SDK |
| Akses Terputus saat Offline | PWA Service Worker menyimpan data usang | Konfigurasi Service Worker `sw.js` agar me-bypass request `firestore.googleapis.com` |

---

## 4. KESIMPULAN KESIAPAN MIGRASI

- **Arsitektur Adapters:** ✅ **100% Siap**. Modul adapter `firebase-config.js`, `firebase-init.js`, `firebase-auth.js`, `firebase-firestore.js` telah teruji valid secara sintaks dan kompatibilitas API.
- **Security Rules:** ✅ **100% Siap**. Aturan RBAC ketat terpotret di `docs/FIREBASE_SECURITY_DESIGN.md`.
- **Dampak pada UI:** ✅ **NOL (0%)**. Perubahan terjadi murni di Data Layer (`window.Auth` & `window.DB`) tanpa menyentuh tampilan HTML/CSS.
