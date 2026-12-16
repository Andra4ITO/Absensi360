# FASE 2.6 — PERBAIKAN KEAMANAN FIREBASE ABSENSI360

**Project:** `C:\Absensi360`  
**Firebase:** `ab360new`  
**Paket:** Spark  
**Mode:** IMPLEMENTASI LOKAL + VALIDASI  
**Deployment:** DILARANG  

---

## 1. TEMAUAN KEAMANAN AWAL (DARI AUDIT FASE 2.5)

| # | Temuan | Tingkat | Keterangan |
|---|--------|---------|------------|
| 1 | `createUser()` memungkinkan penetapan `role` dari frontend | HIGH | Browser bisa menetapkan role `admin` untuk diri sendiri |
| 2 | `updateProfile()` memungkinkan perubahan `role` dan `status` | HIGH | Tanpa pembatasan, pengguna bisa mengubah role sendiri |
| 3 | `deleteUser()` memungkinkan penghapusan profil dari browser | HIGH | Pengguna bisa menghapus akun lain |
| 4 | `firestore.rules` belum ada | CRITICAL | Tanpa Rules, semua data terbuka untuk siapa pun |
| 5 | `listProfiles()` memungkinkan list seluruh profil | MEDIUM | Data sensitif dapat diekspos |
| 6 | Tidak ada mekanisme Custom Claims | MEDIUM | Role Admin/Guru tidak dapat ditetapkan secara aman |

---

## 2. PERBAIKAN YANG DILAKUKAN

### 2.1 `public/js/firebase-firestore.js`

#### `createUser(data)` — DINONAKTIFKAN

Fungsi pembuatan akun tidak tersedia dari browser. Pembuatan akun Admin/Guru/Siswa harus dilakukan melalui mekanisme backend tepercaya (Firebase Admin SDK).

#### `updateProfile(id, patch)` — DIBATASI

Field terlindungi yang tidak dapat diubah dari frontend: `role`, `status`, `uid`, `id`, `created_at`. Jika ada field terlindungi dalam patch, fungsi melempar error.

#### `deleteUser(userId)` — DINONAKTIFKAN

Fungsi penghapusan akun tidak tersedia dari browser.

