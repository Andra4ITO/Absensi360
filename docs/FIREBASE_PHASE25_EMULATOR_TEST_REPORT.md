# LAPORAN STATUS PENGUJIAN FIREBASE EMULATOR RESMI — FASE 2.5

**Aplikasi:** Sistem Presensi Digital MUPA  
**Instansi:** SMKS Muhammadiyah Pakem  
**Project ID:** `demo-absensi360` (Mode Terisolasi Luring)  
**Tanggal Evaluasi:** 23 November 2026  
**Status Eksekusi Emulator:** **TERTAHAN (MENUNGGU PERSETUJUAN INSTALASI JAVA)**  

---

## 1. REKAPITULASI STATUS LINGKUNGAN PENGUJIAN

Sesuai instruksi mutlak: *"Jangan mengklaim pengujian berhasil jika emulator tidak benar-benar berjalan. Jika Java belum tersedia, berhenti dan minta persetujuan pengguna untuk instalasi."*

Berikut adalah fakta teknis lingkungan host saat ini:

| Parameter | Nilai / Kondisi | Keterangan |
|---|---|---|
| **Versi Java** | ❌ **Tidak Terpasang** | `where.exe java` mengembalikan `Could not find files`. JRE/JDK belum tersedia di sistem operasi. |
| **Versi Node.js** | ✅ **v24.22.0** | Siap menjalankan Firebase CLI dan skrip pengujian. |
| **Versi npm** | ✅ **11.19.1** | Tersedia di path sistem. |
| **Package Manager** | ✅ **winget.exe** | Tersedia (`C:\Users\ndra mbut\AppData\Local\Microsoft\WindowsApps\winget.exe`). Siap mengeksekusi instalasi JDK 17 atas izin pengguna. |
| **Versi Firebase CLI** | ⚠️ **^13.0.0 (devDependencies)** | Siap diunduh/dijalankan secara lokal via npx. |
| **Project ID Pengujian** | ✅ **`demo-absensi360`** | Menjamin 100% isolasi luring tanpa menyentuh project produksi `ab360new`. |
| **Port Emulator Rencana** | Auth: `9099`, Firestore: `8080`, Functions: `5001`, UI: `4000` | Sudah terkonfigurasi di `firebase.json`. |
| **Bukti Emulator Berjalan** | ❌ **Belum Aktif (Pending)** | Proses emulator belum dapat di-spawn sebelum Java Virtual Machine terpasang. |

---

## 2. MATRIKS 15 SKENARIO PENGUJIAN EMULATOR RESMI

Seluruh skenario pengujian telah dirancang untuk dieksekusi langsung terhadap daemon emulator resmi (`demo-absensi360`):

| ID Uji | Nama Skenario | Target Komponen Emulator | Status Eksekusi |
|---|---|---|---|
| **AUTH-01** | Login Admin Dummy | Auth Emulator (`:9099`) | ⏳ *Pending Java Installation* |
| **AUTH-02** | Login Guru Dummy | Auth Emulator (`:9099`) | ⏳ *Pending Java Installation* |
| **AUTH-03** | Login Siswa Dummy | Auth Emulator (`:9099`) | ⏳ *Pending Java Installation* |
| **SEC-01** | Siswa Dilarang Mengubah Role | Firestore Rules (`:8080`) | ⏳ *Pending Java Installation* |
| **SEC-02** | Guru Dilarang Eskalasi Role ke Admin | Firestore Rules (`:8080`) | ⏳ *Pending Java Installation* |
| **SEC-03** | Siswa Dilarang Baca Profil Siswa Lain | Firestore Rules (`:8080`) | ⏳ *Pending Java Installation* |
| **SEC-04** | Siswa Dilarang Tulis `attendance_records` Langsung | Firestore Rules (`:8080`) | ⏳ *Pending Java Installation* |
| **SEC-05** | Siswa Dilarang Ubah Counter `jumlahHadir` | Firestore Rules (`:8080`) | ⏳ *Pending Java Installation* |
| **FUNC-01** | Token QR Salah Ditolak | Functions Emulator (`:5001`) | ⏳ *Pending Java Installation* |
| **FUNC-02** | QR Kedaluwarsa Ditolak (Waktu Server) | Functions Emulator (`:5001`) | ⏳ *Pending Java Installation* |
| **FUNC-03** | Kelas Tidak Cocok Ditolak | Functions Emulator (`:5001`) | ⏳ *Pending Java Installation* |
| **FUNC-04** | GPS di Luar Radius 100m Ditolak | Functions Emulator (`:5001`) | ⏳ *Pending Java Installation* |
| **FUNC-05** | Presensi Ganda Siswa Ditolak (Atomik) | Functions Emulator (`:5001`) | ⏳ *Pending Java Installation* |
| **FUNC-06** | Pengguna Nonaktif Ditolak | Functions Emulator (`:5001`) | ⏳ *Pending Java Installation* |
| **CONC-01** | Uji Konkurensi 40 Siswa Simultan | Functions Emulator (`:5001`) | ⏳ *Pending Java Installation* |

---

## 3. AUDIT STATUS PROTEKSI ADMIN

1. **Akun Admin Eksisting Supabase:**
   - Admin 1: `a1620c77-7f9d-4c11-87f5-dc73028a7818` (`admin@mupa.local`)
   - Admin 2: `dae72987-2e7b-46b6-a861-950dedcd1daa`
2. **Kemandirian Identitas:**
   - UID Supabase **tidak diasumsikan otomatis menjadi akun Firebase Auth**.
   - Pada lingkungan emulator, bootstrap akun admin pengujian dilakukan secara terisolasi via Auth Emulator REST API lokal.
3. **Proteksi Kode Server:**
   - Di `functions/lib/adminUsers.js`, kedua UID terlindungi di dalam `PROTECTED_ADMIN_IDS`. Fungsi menolak penghapusan maupun penonaktifan terhadap akun tersebut.
4. **Pencegahan Penyusupan Admin:**
   - Fungsi `adminUsers` menolak pembuatan akun dengan role `admin` (hanya whitelist `guru` dan `siswa`).

---

## 4. RISIKO YANG MASIH TERSISA & MITIGASI

| Risiko | Dampak | Status Mitigasi |
|---|---|---|
| **Ketiadaan Java** | Firebase Emulator resmi tidak dapat dijalankan. | **Menunggu persetujuan pengguna** untuk instalasi Microsoft OpenJDK 17 LTS via `winget`. |
| **Konflik Port Lokal** | Port 8080, 9099, 5001, atau 4000 mungkin digunakan proses lain. | Port telah dicek bebas dan dapat diubah jika diperlukan di `firebase.json`. |
| **Interaksi Tak Sengaja ke Cloud** | Resiko perubahan data cloud `ab360new`. | **Telah Diminimalisir:** Flag `--project demo-absensi360` menjamin emulator beroperasi offline secara mutlak. |

---

## 5. KESIMPULAN & TINDAKAN YANG DIBUTUHKAN

Pengujian backend pada Firebase Emulator resmi saat ini berada dalam status **siap dijalankan segera setelah Java terpasang**.

> [!IMPORTANT]
> Sesuai instruksi kerja:  
> **Pekerjaan dihentikan di sini untuk meminta persetujuan eksplisit Anda untuk memasang Java (OpenJDK 17 LTS).**  
> Setelah Anda menyetujui, perintah instalasi akan dijalankan dan seluruh 15 skenario pengujian akan dieksekusi di atas Firebase Emulator resmi.
