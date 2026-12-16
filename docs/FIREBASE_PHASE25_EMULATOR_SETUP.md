# SETUP & ISOLASI FIREBASE EMULATOR — FASE 2.5

**Aplikasi:** Sistem Presensi Digital MUPA  
**Instansi:** SMKS Muhammadiyah Pakem  
**Project ID Emulator Terisolasi:** `demo-absensi360`  
**Project ID Produksi (Terproteksi):** `ab360new`  
**Status Lingkungan:** **TERKENDALA PRASYARAT (JAVA BELUM TERPASANG)**  
**Tanggal:** 23 November 2026  

---

## 1. STATUS PRASYARAT LINGKUNGAN HOST

Pemeriksaan menyeluruh pada sistem operasi Windows menunjukkan status berikut:

| Komponen | Status Saat Ini | Versi Terdeteksi | Kebutuhan Firebase Emulator |
|---|---|---|---|
| **Node.js** | ✅ Terpasang | v24.22.0 | Minimal Node.js 18+ (Terpenuhi) |
| **npm** | ✅ Terpasang | 11.19.1 | Tersedia |
| **Winget Package Manager** | ✅ Terpasang | Windows Package Manager | Siap digunakan untuk instalasi otomatis |
| **Java Runtime (JRE/JDK)** | ❌ **BELUM TERSEDIA** | `Tidak ditemukan` | **Wajib JDK / JRE 11, 17, atau 21 LTS** |
| **Firebase CLI** | ⚠️ Belum Terpasang Lokal | `devDependencies` ^13.0.0 | Perlu `npm install -D firebase-tools` |

### Mengapa Firebase Emulator Memerlukan Java?
Cloud Firestore Emulator dan Firebase Authentication Emulator didistribusikan oleh Google Firebase dalam bentuk berkas Java Archive (`cloud-firestore-emulator.jar` dan `firebase-auth-emulator.jar`). Kedua emulator ini mengkompilasi aturan keamanan C++ dan mesin NoSQL di atas Java Virtual Machine (JVM). Tanpa Java, proses daemon emulator tidak dapat di-spawn oleh Firebase CLI.

### Matriks Kompatibilitas Versi Java
Firebase CLI versi 13+ kompatibel dengan:
- **Java 11 LTS:** Kompatibel penuh.
- **Java 17 LTS (Sangat Direkomendasikan):** Standar industri saat ini, performa JVM optimal dan stabil untuk Firestore Emulator.
- **Java 21 LTS:** Kompatibel.

**Rekomendasi Paket Instalasi:**
- `Microsoft.OpenJDK.17` (Resmi dari Microsoft, terintegrasi mulus dengan Windows x64).
- Atau `EclipseAdoptium.Temurin.17.JDK` (Komunitas Adoptium / Eclipse).

> [!IMPORTANT]
> Sesuai aturan keamanan mutlak, sistem **TIDAK AKAN** mengunduh atau memasang Java secara sepihak sebelum mendapatkan izin/persetujuan eksplisit dari Pengguna.

---

## 2. ARSITEKTUR ISOLASI EMULATOR (`demo-absensi360`)

Untuk menjamin 100% bahwa pengujian emulator tidak pernah menyentuh atau mengirim data ke project produksi `ab360new`, konfigurasi emulator diisolasi menggunakan **Project ID Awalan Demo**:

```
Project ID: demo-absensi360
```

### Mekanisme Pengamanan Awalan `demo-`:
1. **Offline Mode Mutlak:** Ketika Firebase CLI mendeteksi project ID berawalan `demo-`, emulator secara otomatis beralih ke mode luring murni.
2. **Blokir Akses Cloud Nyata:** Emulator menolak segala bentuk panggilan ke Google Cloud Platform, Google Identity Toolkit, maupun Firestore Cloud nyata.
3. **Pemisahan Kredensial:** Tidak memerlukan Google Login (`firebase login`), service account key, maupun token otentikasi produksi.

### Pemetaan Port Emulator Terisolasi:
Konfigurasi port telah disiapkan di `firebase.json`:
- **Firebase Authentication Emulator:** `127.0.0.1:9099`
- **Cloud Firestore Emulator:** `127.0.0.1:8080`
- **Cloud Functions Emulator:** `127.0.0.1:5001`
- **Firebase Hosting Emulator:** `127.0.0.1:5000`
- **Emulator UI (Web Dashboard):** `127.0.0.1:4000`

---

## 3. RANCANGAN PERLINDUNGAN ADMIN FIREBASE & PROSEDUR BOOTSTRAP

### 3.1 Pemisahan Konsep UID Supabase vs UID Firebase
- **Prinsip Utama:** UID Supabase lama (`a1620c77-7f9d-4c11-87f5-dc73028a7818` dan `dae72987-2e7b-46b6-a861-950dedcd1daa`) berfungsi sebagai **ID Entitas Terlindungi (*Protected Identity Anchor*)**, bukan akun yang diasumsikan otomatis eksis di Firebase Auth.
- Akun admin di Firebase Authentication merupakan entitas baru yang dibuat secara administratif dengan menyematkan UID yang sama secara eksplisit agar referensi relasional di Firestore tetap konsisten.

### 3.2 Prosedur Bootstrap Admin yang Aman (Tanpa Menyentuh Produksi):
1. **Pada Lingkungan Emulator (`demo-absensi360`):**
   - Skrip bootstrap membuat akun admin dummy di Auth Emulator menggunakan endpoint admin lokal `http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/projects/demo-absensi360/accounts`.
   - Mengatur Custom User Claims `{ role: 'admin' }`.
   - Menulis dokumen profil `/profiles/{uid}` di Firestore Emulator (`127.0.0.1:8080`) dengan `role: 'admin'`, `status: 'aktif'`.
2. **Pencegahan Perubahan Tak Sah:**
   - Aturan `firestore.rules` dan kode `adminUsers.js` memastikan bahwa akun admin tidak dapat dimodifikasi atau dihapus oleh siapapun melalui antarmuka client.

---

## 4. PERSIAPAN SKRIP PENGUJIAN KEAMANAN RESMI

Setelah Java terpasang dan emulator berjalan, pengujian akan dijalankan menggunakan skrip otomatis yang mengirimkan payload HTTP resmi ke Auth Emulator (`:9099`), Firestore REST/gRPC (`:8080`), dan Functions Emulator (`:5001`).

Daftar 15 skenario uji yang siap dieksekusi:
1. `AUTH-01`: Login Admin Dummy via Auth Emulator.
2. `AUTH-02`: Login Guru Dummy via Auth Emulator.
3. `AUTH-03`: Login Siswa Dummy via Auth Emulator.
4. `SEC-01`: Siswa mencoba mengubah role dirinya sendiri di Firestore Emulator $\rightarrow$ Ditolak (403).
5. `SEC-02`: Guru mencoba menaikkan role menjadi admin di Firestore Emulator $\rightarrow$ Ditolak (403).
6. `SEC-03`: Siswa membaca profil siswa lain di Firestore Emulator $\rightarrow$ Ditolak (403).
7. `SEC-04`: Siswa menulis langsung ke `attendance_records` $\rightarrow$ Ditolak (403).
8. `SEC-05`: Siswa memanipulasi counter `jumlahHadir` di `attendance_sessions` $\rightarrow$ Ditolak (403).
9. `FUNC-01`: Siswa mengirim token QR salah ke Functions Emulator $\rightarrow$ Ditolak (`invalid-argument`).
10. `FUNC-02`: Siswa mengirim QR yang sudah kedaluwarsa menurut jam server $\rightarrow$ Ditolak (`deadline-exceeded`).
11. `FUNC-03`: Siswa kelas X memindai sesi kelas XI $\rightarrow$ Ditolak (`permission-denied`).
12. `FUNC-04`: Siswa memindai dari koordinat di luar radius 100m $\rightarrow$ Ditolak (`out-of-range`).
13. `FUNC-05`: Siswa memindai dua kali pada sesi yang sama $\rightarrow$ Ditolak (`already-exists`).
14. `FUNC-06`: Pengguna berstatus nonaktif mencoba presensi $\rightarrow$ Ditolak (`permission-denied`).
15. `CONC-01`: Uji konkurensi 40 siswa melakukan presensi simultan ke Functions Emulator $\rightarrow$ Sukses 40/40 dengan penambahan counter tepat +40.

---

## 5. LANGKAH SELANJUTNYA (MENUNGGU PERSETUJUAN PENGGUNA)

Untuk mengaktifkan Firebase Emulator resmi:
1. Pengguna memberikan persetujuan instalasi JDK 17 LTS (dapat dijalankan via winget: `winget install Microsoft.OpenJDK.17`).
2. Setelah Java terpasang, emulator akan di-spawn dengan perintah:
   ```powershell
   npx firebase emulators:start --project demo-absensi360
   ```
3. Seluruh 15 skenario pengujian resmi akan dieksekusi terhadap port emulator lokal.
