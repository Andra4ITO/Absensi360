# AUDIT FINAL READ-ONLY — FITUR IZIN ABSENSI360

**Tanggal Audit:** 23 Desember 2026  
**Proyek:** `C:\Absensi360`  
**Objek Audit:** `supabase/fitur_izin.sql`, `public/js/db.js`, `public/js/layout.js`, `public/js/dashboard-siswa.js`, `public/js/dashboard-guru.js`, `public/js/dashboard-admin.js`, serta kompatibilitas terhadap `supabase/schema.sql`, `supabase/complete_missing_tables.sql`, `supabase/profiles_security_fix.sql`, `supabase/fix_submit_presensi_kelas.sql`, dan `supabase/tahap1_wali_kelas.sql`.

---

## Kesimpulan Akhir

**PERLU PERBAIKAN**

Rancangan keamanan utama pada fitur izin (RLS `SELECT`-only, mutasi via RPC `SECURITY DEFINER`, row-locking `FOR UPDATE` pada pembatalan dan persetujuan, pemisahan wewenang Siswa/Wali Kelas/Guru Pengampu/Admin, serta isolasi tabel baru tanpa mengubah `attendance_records` maupun `profiles`) sudah berada pada arah yang tepat. Namun ditemukan **6 temuan penting** (ketergantungan migrasi prasyarat `wali_kelas_id`, information oracle UUID pada 2 helper `SECURITY DEFINER`, celah race-condition `unique_violation` yang memicu pesan error salah, validasi `bukti_url` yang terlalu longgar untuk URL eksternal, serta bug penghitungan ganda / inkonsistensi statistik `izin` di frontend Siswa & Admin) yang sebaiknya diperbaiki terlebih dahulu sebelum migrasi SQL dijalankan ke database produksi.

---

## Ringkasan Evaluasi 10 Fokus Pemeriksaan

| No | Fokus Pemeriksaan | Status | Catatan Singkat |
|----|-------------------|--------|-----------------|
| 1 | `supabase/fitur_izin.sql` secara keseluruhan | **Perlu Perbaikan** | Struktur tabel, check constraint, index, dan trigger baik; ada celah pada helper UUID & handling `unique_violation`. |
| 2 | Kecocokan tabel, kolom, FK, RPC, GRANT, REVOKE, RLS dengan skema lama | **Perlu Perbaikan** | Cocok dengan `profiles`, `mapel`, `activity_log`, tetapi bergantung keras pada kolom `kelas.wali_kelas_id` dari `tahap1_wali_kelas.sql`. |
| 3 | Konflik dengan `profiles`, `kelas`, `mapel`, `attendance_records`, & relasi Wali Kelas | **Aman** | Tidak mengubah tabel/trigger/RPC lama (`submit_presensi`, `assign_wali_kelas`, `get_my_wali_kelas`). |
| 4 | Siswa hanya dapat mengajukan izin untuk dirinya sendiri | **Aman** | `ajukan_izin_*` & `batalkan_izin_*` mengambil `auth.uid()` langsung dan memvalidasi `role = 'siswa'` + `status = 'aktif'`. |
| 5 | Wali Kelas hanya dapat menyetujui izin siswa kelasnya | **Aman** | `p_izs_select` & `proses_izin_sekolah` memvalidasi `is_izin_wali_of_kelas(kelas_id, auth.uid())` (aktif & sesuai `kelas.wali_kelas_id`). |
| 6 | Guru hanya dapat menyetujui izin pelajaran yang diampunya | **Aman** | `ajukan_izin_pembelajaran` & `proses_izin_pembelajaran` memvalidasi `guru_id` aktif + `mapel_id = ANY(subject_ids)`. |
| 7 | Admin dapat membaca seluruh pengajuan | **Aman** | `is_izin_active_admin()` memberi hak `SELECT` penuh pada kedua tabel; UI Admin khusus pantau/rekap tanpa tombol persetujuan. |
| 8 | Keamanan upload bukti izin | **Perlu Perbaikan** | Kompresi frontend JPG/PNG aman dan XSS modal sudah aman, tetapi SQL `ajukan_izin_*` masih menerima sembarang URL `https?://` dan tidak memvalidasi isi karakter Base64. |
| 9 | Pengajuan ganda, pembatalan, & keputusan bersamaan | **Perlu Perbaikan** | Pembatalan & keputusan bersamaan aman (`SELECT ... FOR UPDATE`), tetapi pengajuan bersamaan (`ajukan_izin_*`) bisa melempar error `unique_violation` mentah dengan pesan DB yang salah (`db.js:25`). |
| 10 | Integrasi rekap presensi agar tidak menghitung izin dua kali | **Perlu Perbaikan** | `loadRekap()` Admin sudah melakukan deduplikasi `siswa_id|tanggal`, tetapi `refreshAll()` Admin (`stat-izin`) serta `loadRiwayat()`/`updateSiswaStats()` Siswa belum melakukan deduplikasi dan menimpa statistik. |

---

## Detail Temuan Masalah & Solusi yang Disarankan

### 1. Prasyarat Kolom `public.kelas.wali_kelas_id` Belum Dijaga di `supabase/fitur_izin.sql`
- **File & Baris:**
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L147) (`izin_resolve_kelas`)
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L242) (`is_izin_wali_of_kelas`)
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L343) (`get_wali_kelas_students`)
- **Masalah:** Ketiga fungsi tersebut membaca kolom `public.kelas.wali_kelas_id`, sedangkan kolom tersebut hanya dibuat di [tahap1_wali_kelas.sql](file:///C:/Absensi360/supabase/tahap1_wali_kelas.sql#L18-L20) (tidak ada di `schema.sql` maupun `complete_missing_tables.sql`). Jika admin/operator menjalankan `fitur_izin.sql` sebelum `tahap1_wali_kelas.sql` aktif di produksi, transaksi SQL akan langsung gagal (`column "wali_kelas_id" does not exist`).
- **Solusi:** Pastikan `supabase/tahap1_wali_kelas.sql` sudah dijalankan lebih dulu sebelum `supabase/fitur_izin.sql`, dan tambahkan pengecekan prasyarat di awal blok `fitur_izin.sql` (memeriksa keberadaan kolom `wali_kelas_id` di `information_schema.columns`) agar error langsung terdeteksi dengan instruksi yang jelas.

### 2. Information Oracle UUID pada Helper `SECURITY DEFINER` (`is_izin_active_guru` & `is_izin_wali_of_kelas`)
- **File & Baris:**
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L215-L249)
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L915-L920) (`GRANT EXECUTE ... TO authenticated`)
- **Masalah:** Kedua fungsi helper diberi `SECURITY DEFINER` serta `GRANT EXECUTE TO authenticated`, dan menerima parameter bebas `p_uid uuid`. Karena policy `p_profiles_select` pada `public.profiles` membatasi siswa hanya bisa membaca profilnya sendiri, terbukanya dua fungsi ini lewat PostgREST `/rpc/...` memungkinkan pengguna `authenticated` mana pun menanyakan status guru aktif atau wali kelas untuk sembarang UUID akun lain. Padahal di seluruh file `fitur_izin.sql`, kedua fungsi tersebut selalu dipanggil untuk `auth.uid()` sendiri.
- **Solusi:** Hapus parameter `p_uid` pada `is_izin_active_guru()` dan `is_izin_wali_of_kelas(p_kelas_id text)`, lalu gunakan `auth.uid()` langsung di dalam badan fungsi (mengikuti pola `is_izin_active_admin()` pada baris 195 dan `siswa_can_read_informasi()` di `informasi_sekolah.sql`).

### 3. Penanganan Race Condition `unique_violation` & Pesan Error Keliru di `ajukan_izin_*`
- **File & Baris:**
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L66-L68) (`idx_izin_sekolah_pending_uniq`) & [L497-L512](file:///C:/Absensi360/supabase/fitur_izin.sql#L497-L512) (`ajukan_izin_sekolah`)
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L112-L114) (`idx_izin_pembelajaran_pending_uniq`) & [L751-L765](file:///C:/Absensi360/supabase/fitur_izin.sql#L751-L765) (`ajukan_izin_pembelajaran`)
  - [db.js](file:///C:/Absensi360/public/js/db.js#L25) (`errMsg`)
- **Masalah:** Kedua RPC pengajuan hanya melakukan pengecekan `IF EXISTS (...)` tanpa menangkap pengecualian `unique_violation` (`SQLSTATE 23505`). Jika dua request pengajuan yang identik dikirim bersamaan (misalnya dua tab atau retry jaringan), request kedua bisa lolos dari `IF EXISTS` lalu gagal di partial unique index. Pesan error Postgres mentah (`duplicate key value violates unique constraint ...`) kemudian ditangkap oleh `errMsg()` di `db.js:25` dan diubah secara keliru menjadi *"Data dengan NIS/identitas tersebut sudah ada."*
- **Catatan terkait:** Karena index unik hanya mencakup `WHERE status = 'menunggu'`, pengajuan jenis `tidak_masuk` untuk tanggal yang *sudah* `disetujui` juga secara teknis masih dapat diajukan kembali dan disetujui kedua kalinya oleh Wali Kelas.
- **Solusi:** Bungkus blok `INSERT` pada `ajukan_izin_sekolah` dan `ajukan_izin_pembelajaran` dengan `BEGIN ... EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION ...` (seperti pada `submit_presensi` di `complete_missing_tables.sql`), dan pertimbangkan menolak pengajuan baru bila untuk siswa/tanggal/jenis (atau mapel/jam) yang sama sudah ada data berstatus `disetujui`.

### 4. Validasi `p_bukti_url` di SQL Masih Mengizinkan URL Eksternal Sembarang & Tail Base64 Tidak Tervalidasi
- **File & Baris:**
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L473-L479) (`ajukan_izin_sekolah`)
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L715-L721) (`ajukan_izin_pembelajaran`)
  - Bandingkan dengan [layout.js](file:///C:/Absensi360/public/js/layout.js#L740-L788) (`processIzinBuktiFile`) dan [db.js](file:///C:/Absensi360/public/js/db.js#L468) (`updateSettings`).
- **Masalah:** Ekspresi reguler `v_bukti !~* '^(data:image/(jpeg|jpg|png);base64,|https?://)'` hanya memeriksa prefiks string. Sisi frontend sendiri tidak pernah mengunggah URL eksternal — seluruh bukti dikirim sebagai Data URL terkompresi (`data:image/jpeg;base64,...`). Membiarkan `https?://` dan karakter bebas setelah `;base64,` di RPC membuka peluang siswa nakal menyisipkan URL tracker eksternal (yang akan dimuat otomatis oleh browser Guru/Admin saat klik **Lihat Bukti**) atau string Base64 rusak.
- **Solusi:** Ketatkan validasi di kedua RPC menjadi:
  `IF v_bukti !~* '^data:image/(jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$' THEN ...`
  *(Apabila suatu saat memakai Supabase Storage, batasi hanya ke prefix URL Storage project yang sah.)*

### 5. Potensi Penghitungan Ganda & Timpa-Menimpa Statistik Siswa (`dashboard-siswa.js`)
- **File & Baris:**
  - [dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js#L290-L298) (`DOMContentLoaded` & event filter bulan/tahun)
  - [dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js#L746-L748) (`handleQRDecoded`)
  - [dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js#L2131-L2149) (`loadRiwayat`)
  - [dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js#L2212-L2218) (`renderRiwayat`)
  - [dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js#L3117-L3142) (`updateSiswaStats`)
- **Masalah:**
  1. **Belum ada deduplikasi izin di Siswa:** `loadRiwayat()` (baris 2131) dan `updateSiswaStats()` (baris 3117) tidak memeriksa apakah tanggal izin `tidak_masuk` `disetujui` sudah memiliki baris `attendance_records` berstatus `'izin'` di tanggal yang sama, maupun jika terdapat >1 izin `tidak_masuk` `disetujui` pada tanggal yang sama.
  2. **Dua fungsi menimpa `stat-total`, `stat-mapel`, dan `stat-bulan` dengan definisi berbeda:** `renderRiwayat()` (dipanggil di akhir `loadRiwayat()`) menghitung `stat-total`, `stat-mapel`, dan `stat-bulan` dari `normalized` — sehingga `'Izin Sekolah (Satu Hari Penuh)'` ikut terhitung sebagai *Mapel diikuti* dan *Total Kehadiran*. Pada `DOMContentLoaded` (L290-291) dan `subscribeIzin` (L2091-2093), `updateSiswaStats()` menimpa ulang ketiga angka tersebut hanya dari `attendance_records`. Namun pada `handleQRDecoded()` (L746-748), `loadRiwayat()` justru dipanggil *setelah* `updateSiswaStats()`, dan listener filter `filter-bulan`/`filter-tahun` (L297-298) hanya memanggil `loadRiwayat()`, sehingga statistik kartu atas berubah membengkak (termasuk menghitung izin sekolah sebagai mapel).
  3. **Tampilan jam izin:** `loadRiwayat()` mengisi `waktuScan` dengan `iz.tanggal + 'T07:00:00'`, sehingga kolom Waktu di tabel/kartu siswa menampilkan pukul `07.00` meski `jam` bernilai `null`.
- **Solusi:**
  - Terapkan deduplikasi berdasarkan `tanggal` (cocokkan dengan `attendance_records` berstatus `'izin'` maupun entri `izin_sekolah` yang sudah dimasukkan) baik di `loadRiwayat()` maupun di `updateSiswaStats()`.
  - Hentikan penulisan `stat-total`, `stat-mapel`, `stat-bulan` dari dalam `renderRiwayat()` (serahkan satu sumber kebenaran penuh ke `updateSiswaStats()`, dan gunakan `item.jam === null` untuk menampilkan `'-'` pada kolom Waktu).

### 6. Deduplikasi `stat-izin` pada `refreshAll()` Admin Belum Konsisten dengan `loadRekap()` (`dashboard-admin.js`)
- **File & Baris:**
  - [dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js#L657-L674) (`refreshAll`)
  - [dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js#L928-L944) (`refreshIzinAdminOnly`)
  - Bandingkan dengan [dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js#L1796-L1809) (`loadRekap`).
- **Masalah:** Di `loadRekap()`, `existingIzinKey[dedupKey] = true` ditambahkan di dalam loop `approvedIzinList` sehingga maksimal hanya 1 izin `tidak_masuk` per `(siswa_id, tanggal)` yang masuk ke rekap. Sebaliknya pada `refreshAll()` (L661-664), `todayIzinSeen` hanya diisi dari `todayRecs` dan tidak diperbarui di dalam filter `izinSekolah`. Bila ada >1 izin `tidak_masuk` `disetujui` milik siswa yang sama di hari ini, `stat-izin` menghitung lebih dari satu sementara `loadRekap('harian')` hanya menghitung satu. Selain itu, saat event Realtime memperbarui data lewat `refreshIzinAdminOnly()`, kartu `stat-izin` belum ikut diperbarui.
- **Solusi:** Tandai `todayIzinSeen[String(iz.siswa_id)] = true` di dalam iterasi `izinSekolah` pada `refreshAll()`, dan panggil pembaruan `stat-izin` di akhir `refreshIzinAdminOnly()`.

---

## Pemeriksaan Lapisan Frontend Tambahan

- **[db.js](file:///C:/Absensi360/public/js/db.js):**
  - Wrapper RPC dan query (`listGuruMapelForIzin`, `getWaliKelasStudents`, `listIzinSekolah`, `ajukanIzinSekolah`, `batalkanIzinSekolah`, `prosesIzinSekolah`, `listIzinPembelajaran`, `ajukanIzinPembelajaran`, `batalkanIzinPembelajaran`, `prosesIzinPembelajaran`, `subscribeIzin`) cocok 100% dengan nama fungsi dan parameter di `supabase/fitur_izin.sql`.
  - Catatan optimasi non-kritis: `listIzinSekolah()` (L1104) dan `listIzinPembelajaran()` (L1160) masih memakai `.select('*')`, sehingga kolom `bukti_url` (hingga ~440 KB per baris) ikut terunduh pada pemuatan daftar. Untuk jangka panjang, sebaiknya pemuatan daftar memakai kolom ringkas dan `bukti_url` diambil saat tombol **Lihat Bukti** diklik (atau dipindahkan ke Storage).
- **[layout.js](file:///C:/Absensi360/public/js/layout.js):**
  - Menu Admin `Data Izin` (`NAV.admin`, baris 20) sudah terpasang benar tanpa mengganggu navigasi Guru dan Siswa.
  - `processIzinBuktiFile()` (L740-L788) memvalidasi tipe JPG/JPEG/PNG <= 3 MB dan mengompres ke JPEG Data URL <= 440.000 karakter (sesuai batas SQL 450.000 karakter). Catatan minor: karena memanggil `validateProfilePhotoFile`, pesan error masih berbunyi *"Format foto..."* / *"Ukuran file foto maksimal 3 MB."*
- **[dashboard-guru.js](file:///C:/Absensi360/public/js/dashboard-guru.js):**
  - `applyWaliKelasUI()` (L224-280) memisahkan panel berdasarkan peran aktual (`subject_ids` untuk **Permintaan Izin Pelajaran** dan `getMyWaliKelas()` untuk **Persetujuan Izin Sekolah** + **Informasi Izin Pelajaran** read-only). Guru pengampu sekaligus wali kelas melihat seluruh panel di Dashboard Guru yang sama tanpa membuat role atau dashboard baru.
  - Tombol modal keputusan memiliki guard ganda (`isSubmittingGuruDecision` & wajib catatan saat menolak).
  - Seluruh output dinamis dibungkus `escGuru()`.

---

## Ringkasan Keamanan Data & Kepatuhan Audit

- Audit dilakukan secara **read-only** tanpa mengubah file kode, konfigurasi, skema SQL, database produksi, Firebase Hosting, akun pengguna, maupun data presensi.
- Pekerjaan Wali Kelas sebelumnya (`tahap1_wali_kelas.sql`, `applyWaliKelasUI`, form Admin Guru/Wali Kelas) tetap utuh dan digunakan kembali dengan konsisten.
