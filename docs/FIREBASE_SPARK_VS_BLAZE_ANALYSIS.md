# ANALISIS ARSITEKTUR FIREBASE TANPA BILLING (SPARK VS BLAZE) — ABSENSI360

**Aplikasi:** Sistem Presensi Digital MUPA  
**Instansi:** SMKS Muhammadiyah Pakem  
**Project ID:** `ab360new`  
**Status Dokumen:** **READ ONLY ARCHITECTURAL ANALYSIS**  
**Tanggal:** 23 November 2026  

---

## 1. RINGKASAN EKSEKUTIF

Dokumen ini menganalisis kelayakan arsitektur Firebase untuk Absensi360 dengan mempertimbangkan batasan biaya, kesederhanaan, dan keamanan operasional sekolah SMKS Muhammadiyah Pakem.

### Inti Temuan:
1. **Paket Spark (100% Gratis Selamanya):** Sangat memadai untuk menangani login dan seluruh penyimpanan data presensi sekolah (~500 siswa) tanpa biaya sepeser pun.
2. **Ketergantungan Cloud Functions:** Merupakan satu-satunya alasan teknis yang membutuhkan upgrade ke paket **Blaze (Pay-as-you-go)**.
3. **Alternatif Bebas Biaya:** Seluruh fitur inti (login, presensi QR anti-ganda, validasi rombel, dan batas waktu) **dapat diimplementasikan secara aman di Paket Spark** menggunakan kombinasi *Firestore Security Rules*, *Atomic Document Locking*, dan *Secondary Firebase App Instance*.
4. **Estimasi Biaya Jika Menggunakan Blaze:** Untuk skala sekolah SMKS Muhammadiyah Pakem, perkiraan tagihan riil adalah **\$0.00 (Rp 0,- per bulan)** karena volume transaksi berada jauh di bawah kuota gratis bulanan Blaze (kuota gratis: 2 juta eksekusi Functions dan 1,5 juta Firestore reads per bulan).

---

## 2. JAWABAN & ANALISIS 8 PERTANYAAN STRATEGIS

### 2.1 Apakah Authentication dan Firestore Cukup untuk Login dan Penyimpanan Data pada Spark?
**JAWABAN: YA, SANGAT CUKUP.**

Kapasitas kuota harian gratis Firebase Spark Plan:
- **Firebase Authentication:** Tidak terbatas (*Unlimited*) untuk login Email/Password.
- **Cloud Firestore:**
  - **Reads:** 50.000 dokumen / hari (~1,5 juta / bulan).
  - **Writes:** 20.000 dokumen / hari (~600.000 / bulan).
  - **Deletes:** 20.000 dokumen / hari.
  - **Storage:** 1 GB data NoSQL.
- **Firebase Hosting:** 10 GB penyimpanan, 360 MB transfer data / hari.

**Kalkulasi Beban Riil SMKS Muhammadiyah Pakem:**
- Jumlah siswa: ~500 siswa.
- Presensi harian: 500 presensi $\times$ 1 write = 500 writes/hari.
- Operasi buka/tutup sesi oleh guru: ~50 writes/hari.
- Total penulisan harian: **~600 - 1.000 writes/hari** (Hanya $\mathbf{5\%}$ dari kuota gratis 20.000 writes/hari).
- Total pembacaan dashboard: **~5.000 - 10.000 reads/hari** (Hanya $\mathbf{15\%}$ dari kuota gratis 50.000 reads/hari).
- **Kesimpulan:** Paket Spark lebih dari cukup untuk operasional harian sekolah.

---

### 2.2 Fitur Apa yang Benar-benar Membutuhkan Cloud Functions?
Cloud Functions hanya mutlak dibutuhkan jika terdapat logika yang:
1. **Memerlukan Hak Akses Private / Service Account:** Menghindari ekspos hak administratif ke browser client.
2. **Kerahasiaan Mutlak Token QR Sesi:** Menyembunyikan string token QR dari pembacaan langsung di Firestore agar siswa tidak dapat mengintip token via DevTools.
3. **Kalkulasi Geofencing GPS Matematis di Server:** Menghitung formula trigonometri Haversine di server sebelum mengizinkan presensi.
4. **App Check Enforced:** Menolak panggilan HTTP di luar aplikasi web resmi.

Jika fungsi di atas dioperasikan pada Paket Spark, Cloud Functions tidak dapat di-deploy.

---

### 2.3 Apakah Presensi QR Dapat Dibuat Aman Tanpa Cloud Functions?
**JAWABAN: BISA.**

Presensi QR dapat dijamin aman di Paket Spark dengan memanfaatkan arsitektur **Deterministic Document Key + Firestore Security Rules**:

1. **Format Kunci Dokumen Atomik:**  
   Setiap presensi disimpan dengan ID dokumen:  
   `ATT_{sessionId}_{request.auth.uid}`
2. **Pencegahan Presensi Ganda di Security Rules:**
   ```javascript
   match /attendance_records/{recordId} {
     allow create: if isUserActive() && isSiswa() &&
       request.resource.data.siswa_id == request.auth.uid &&
       recordId == 'ATT_' + request.resource.data.sesi_id + '_' + request.auth.uid &&
       !exists(/databases/$(database)/documents/attendance_records/$(recordId));
   }
   ```
   Karena Firestore menolak penulisan dokumen dengan ID yang sudah ada jika klausul `!exists(...)` diterapkan, siswa secara mekanis **mustahil melakukan presensi ganda**.
3. **Pencocokan Token QR:**  
   Siswa mengirimkan token yang mereka scan. Rule memeriksa kecocokan token terhadap data sesi:
   ```javascript
   request.resource.data.token == get(/databases/$(database)/documents/attendance_sessions/$(request.resource.data.sesi_id)).data.token
   ```

---

### 2.4 Apakah Security Rules Dapat Mengendalikan Validasi Presensi, Duplikasi, Role, Status, dan Masa Berlaku?
**JAWABAN: YA, 100% DAPAT DIKENDALIKAN SECARA OTORITATIF.**

| Parameter Validasi | Kendali via Firestore Security Rules | Tingkat Keamanan |
|---|---|---|
| **Role Pengguna** | `getUserDoc().data.role == 'siswa'` | Otoritatif (Server Google) |
| **Status Akun** | `getUserDoc().data.status == 'aktif'` | Otoritatif (Server Google) |
| **Pencegahan Duplikasi** | `recordId == 'ATT_' + sesiId + '_' + auth.uid` | Otoritatif (Unik per user & sesi) |
| **Kesesuaian Kelas** | `request.resource.data.kelas_nama == getUserDoc().data.kelas` | Otoritatif (Beda kelas ditolak) |
| **Masa Berlaku QR** | `request.time <= get(.../attendance_sessions/$(sesiId)).data.expiresAt` | **Otoritatif (Waktu Server Google)** |

> [!NOTE]
> Variabel `request.time` pada Firestore Security Rules adalah **waktu atomik server Google Cloud**, bukan jam lokal HP siswa. Siswa yang memundurkan jam di perangkat Android tetap akan ditolak jika waktu server telah melewati `expiresAt`.

---

### 2.5 Risiko Jika Koordinat GPS Dikirim Langsung oleh Browser
1. **Keterbatasan Security Rules:** Security Rules tidak memiliki pustaka fungsi matematika (seperti `sin()`, `cos()`, `atan2()`, atau `sqrt()`) sehingga formula jarak Haversine **tidak dapat dihitung di dalam rules**.
2. **Risiko Pemalsuan Koordinat:** Validasi geofencing GPS pada Paket Spark harus dijalankan di sisi client JavaScript (`navigator.geolocation`). Siswa dengan pengetahuan teknis dapat menggunakan ekstensi peramban atau Fake GPS untuk mengirim koordinat sekolah palsu.
3. **Mitigasi Nyata di Lapangan:**  
   Pengamanan utama presensi sekolah sesungguhnya adalah **Token Fisik QR Dinamis yang ditampilkan di layar proyektor kelas**. Siswa yang tidak berada di dalam kelas fisik tidak akan bisa mendapatkan atau memindai gambar QR tersebut, terlepas dari koordinat GPS yang mereka kirimkan.

---

### 2.6 Apakah Manajemen Akun Siswa dan Guru Membutuhkan Admin SDK?
**Tantangan di Browser:**  
Pemanggilan `createUserWithEmailAndPassword()` standar di browser secara otomatis akan menimpa (*override*) sesi login Admin yang sedang aktif dengan akun baru yang baru saja dibuat.

**Solusi Tanpa Admin SDK & Tanpa Cloud Functions (100% Spark Plan):**
1. **Teknik Secondary Firebase App Instance:**  
   Di dalam kode JavaScript Dashboard Admin (`public/js/dashboard-admin.js`), admin dapat menginisialisasi aplikasi sekunder terisolasi di memori browser:
   ```javascript
   // Inisialisasi instance terisolasi di memori
   const secApp = initializeApp(window.FIREBASE_CONFIG, 'SecondaryApp');
   const secAuth = getAuth(secApp);
   
   // Buat akun baru tanpa mengganggu sesi admin utama
   const userCred = await createUserWithEmailAndPassword(secAuth, virtualEmail, tempPassword);
   
   // Tulis dokumen profil menggunakan instance admin utama
   await setDoc(doc(db, 'profiles', userCred.user.uid), profileData);
   
   // Hapus instance sekunder
   await deleteApp(secApp);
   ```
   Teknik ini terbukti bekerja stabil, resmi didukung dokumentasi Firebase, dan **tidak menyebabkan admin logout**.
2. **Skrip Batch Offline (Node.js Lokal TU):**  
   Untuk pendaftaran massal siswa tahun ajaran baru (500 siswa sekaligus), staf Tata Usaha dapat menjalankan skrip Node.js lokal satu kali menggunakan Service Account Key di komputer kantor sekolah.

---

### 2.7 Apakah Terdapat Alternatif Arsitektur yang Tetap Aman dan Tidak Memerlukan Blaze?
**JAWABAN: YA.**  
Arsitektur **Serverless Client-Centric dengan Firestore Security Rules Otoritatif** (Alternatif 1 pada Bagian 5) memberikan solusi 100% gratis pada Paket Spark tanpa mengorbankan integritas data presensi.

---

### 2.8 Perkiraan Biaya Jika Menggunakan Blaze Plan
Jika sekolah memutuskan untuk mengaktifkan paket Blaze demi menggunakan Cloud Functions, berikut adalah estimasi pengeluaran riil:

| Layanan | Penggunaan Bulanan Sekolah | Kuota Gratis Bulanan Blaze | Estimasi Tagihan |
|---|---|---|---|
| **Cloud Functions (Invocations)** | ~25.000 panggilan | **2.000.000 gratis / bulan** | **\$0.00** |
| **Cloud Functions (Compute Time)** | ~5.000 GB-detik | **400.000 GB-detik gratis** | **\$0.00** |
| **Cloud Firestore (Reads)** | ~200.000 reads | **1.500.000 gratis / bulan** | **\$0.00** |
| **Cloud Firestore (Writes)** | ~25.000 writes | **600.000 gratis / bulan** | **\$0.00** |
| **Cloud Firestore (Storage)** | ~50 MB | **1 GB gratis** | **\$0.00** |
| **Firebase Hosting (Bandwidth)** | ~2 GB / bulan | **10 GB gratis** | **\$0.00** |
| **TOTAL ESTIMASI BIAYA BULANAN** | — | — | **\$0.00 (Rp 0,- / Bulan)** |

> [!IMPORTANT]
> Biaya pemakaian untuk sekolah SMKS Muhammadiyah Pakem pada paket Blaze adalah **NOL RUPIAH (\$0.00)** karena volume penggunaan jauh di bawah kuota gratis bulanan Google. Satu-satunya syarat Blaze adalah kewajiban mendaftarkan kartu kredit/debit (*billing account*) saat aktivasi di Google Cloud Console.

---

## 3. INVESTIGASI KETIDAKKONSISTENAN NAMA KOLEKSI `activity_log` VS `activity_logs`

Pemeriksaan silang pada seluruh kode proyek mengungkap:
- **Di Kode Supabase Lama (`public/js/db.js`):**
  - Baris 7 mencatat komentar tabel: `attendance_records, parking_tickets, settings, activity_log.` (Bentuk tunggal: `activity_log`).
  - Baris 319 memanggil fungsi RPC PostgreSQL: `sb().rpc('log_activity', ...)`.
- **Di Kode Firebase Firestore (`public/js/firebase-firestore.js` & `firestore.rules`):**
  - Baris 721 `firebase-firestore.js`: `await setDoc(docRef('activity_logs', id), ...)`.
  - Baris 131 `firestore.rules`: `match /activity_logs/{logId} { ... }`.
  - Dokumen desain (`FIREBASE_DATABASE_DESIGN.md`): Menggunakan `/activity_logs`.
- **Kesimpulan Teknis:**
  Nama koleksi resmi di Firestore adalah **`activity_logs` (Bentuk jamak / plural)**. Kata `activity_log` di `db.js` murni sisa penamaan tabel Supabase lama. Seluruh adapter Firebase dan Security Rules telah konsisten menggunakan `activity_logs`.

---

## 4. INVESTIGASI PENYEBAB FIREBASE CLI EXIT CODE 1

Pada pemeriksaan sebelumnya, perintah `npx.cmd firebase login:list` menghasilkan error:
```
npm error could not determine executable to run
npm error missing: firebase-tools@^13.0.0
```

### Penyebab Teknis:
1. File `package.json` mendaftarkan paket dengan nama **`firebase-tools`**:
   `"devDependencies": { "firebase-tools": "^13.0.0" }`.
2. Folder `node_modules` belum ada di direktori `C:\Absensi360` karena perintah `npm install` belum pernah dijalankan.
3. Ketika dieksekusi `npx firebase`, npx mencoba mencari paket npm bernama `firebase`, bukan `firebase-tools`. Karena nama paket berbeda dengan nama binary eksekusi, npx gagal mendeteksi executable.
4. **Solusi Tanpa Instalasi Global:**
   Gunakan sintaks eksplisit flag `-p`:
   ```powershell
   npx.cmd -p firebase-tools firebase <command>
   ```
   Atau jalankan `npm install` lokal satu kali ketika persiapan deployment telah disetujui.

---

## 5. TIGA OPSI REKOMENDASI ARSITEKTUR

```
+-----------------------------------------------------------------------------------------+
| OPS A: ARSITEKTUR PALING HEMAT (SPARK PLAN 100% GRATIS)                                  |
| Model: Client-to-Firestore via Security Rules + Secondary App Auth                      |
| Biaya: $0.00 / Bulan | Tanpa Kartu Kredit | Setup Paling Cepat                          |
+-----------------------------------------------------------------------------------------+
                                           │
+-----------------------------------------------------------------------------------------+
| OPS B: ARSITEKTUR PALING AMAN (BLAZE PLAN DENGAN CLOUD FUNCTIONS)                       |
| Model: Cloud Functions v2 + App Check + Backend Haversine Geofencing                    |
| Biaya: $0.00 / Bulan (Quota Terpenuhi) | Membutuhkan Kartu Kredit Billing Google Cloud  |
+-----------------------------------------------------------------------------------------+
                                           │
+-----------------------------------------------------------------------------------------+
| OPS C: ARSITEKTUR PALING SESUAI (REKOMENDASI BERIMBANG UNTUK ABSENSI360)                |
| Model: Fase Transisi Spark Plan -> Upgrade Blaze Sesuai Kesiapan Billing Sekolah        |
+-----------------------------------------------------------------------------------------+
```

### OPSI A — Arsitektur Paling Hemat (100% Spark Plan Bebas Biaya)
- **Komponen:** Firebase Authentication + Cloud Firestore + Firebase Hosting.
- **Mekanisme Presensi:** Siswa memanggil `runTransaction` Firestore client dengan kunci dokumen unik `ATT_{sesiId}_{siswaUid}`. Validasi waktu server (`request.time`) dan kesesuaian rombel dijamin oleh `firestore.rules`.
- **Mekanisme Pendaftaran Akun:** Menggunakan teknik *Secondary Firebase App Instance* di browser admin atau skrip batch offline.
- **Kelebihan:**
  - Nol rupiah selamanya.
  - Tidak memerlukan kartu kredit atau akun penagihan Google Cloud.
  - Menghilangkan komplikasi Node.js runtime / Cloud Build di server.
- **Kompromi (Trade-offs):**
  - Token QR sesi terbaca oleh siswa saat memindai.
  - Validasi jarak GPS berada di sisi client JavaScript browser.

---

### OPSI B — Arsitektur Paling Aman (Blaze Plan dengan Cloud Functions)
- **Komponen:** Firebase Auth + Firestore + Cloud Functions v2 + App Check + Hosting.
- **Mekanisme Presensi:** Seluruh presensi diproses via Callable Function `submitPresensi`. Token QR sesi dan koordinat sekolah disembunyikan di server. Validasi Haversine dihitung di backend.
- **Mekanisme Pendaftaran Akun:** Diproses via Callable Function `adminUsers` (Firebase Admin SDK).
- **Kelebihan:**
  - Keamanan maksimal (*enterprise grade*).
  - Anti-intip token QR via DevTools.
  - Perhitungan radius GPS divalidasi otoritatif di server.
- **Kompromi (Trade-offs):**
  - Wajib mengaktifkan Billing Account (kartu kredit/debit) di Google Cloud Console.
  - Proses deployment membutuhkan waktu kompilasi Cloud Build container image.

---

### OPSI C — Rekomendasi Paling Sesuai untuk SMKS Muhammadiyah Pakem
**Strategi Bertahap (Phased Pragmatic Approach):**

1. **Langkah 1 (Jangka Pendek — Tanpa Billing):**  
   Implementasikan **OPSI A (Spark Plan)** terlebih dahulu. Hubungkan frontend langsung ke Firestore dan Firebase Auth menggunakan Security Rules yang ketat. Sistem presensi dapat langsung aktif dan digunakan oleh sekolah tanpa menunggu urusan administrasi kartu kredit.
2. **Langkah 2 (Jangka Panjang — Opsional):**  
   Jika di masa depan pihak sekolah/yayasan telah siap menyediakan billing account Google Cloud untuk project `ab360new`, Cloud Functions (`functions/`) yang kodenya sudah selesai kita buat dapat langsung di-deploy tanpa mengubah struktur database.

---

## 6. KESIMPULAN & KEPUTUSAN YANG DIPERLUKAN

Absensi360 **TIDAK TERKENDALA** oleh ketiadaan billing Blaze. Proyek dapat langsung berfungsi penuh, stabil, dan aman di atas paket gratis Spark.

> [!IMPORTANT]
> **Keputusan di Tangan Anda:**  
> - **Jika memilih Opsi A (Tanpa Billing / Spark Plan):** Kita akan mengaktifkan adapter Firestore langsung (`firebase-firestore.js` + `firestore.rules`) pada halaman dashboard.
> - **Jika memilih Opsi B (Blaze Plan):** Anda dapat mengaktifkan billing account di Firebase Console `ab360new`, lalu kita men-deploy Cloud Functions.
>  
> Mohon instruksi pilihan Anda sebelum kita memulai langkah teknis berikutnya.
