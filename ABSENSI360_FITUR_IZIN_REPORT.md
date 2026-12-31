# Laporan Implementasi Fitur Izin — Absensi360

**Status:** Selesai secara lokal (belum dijalankan migrasi SQL ke Supabase produksi dan belum di-deploy ke Firebase Hosting).

---

## 1. Ringkasan Implementasi

Fitur izin siswa diimplementasikan pada dashboard yang sudah ada tanpa membuat role Auth baru maupun dashboard baru, serta memanfaatkan penugasan Wali Kelas yang sudah tersedia (`kelas.wali_kelas_id`):

1. **Izin Sekolah (`public.izin_sekolah`) — Siswa → Wali Kelas → Admin**
   - Siswa memilih jenis izin: `tidak_masuk` (1 hari penuh), `terlambat` (terlambat masuk sekolah), atau `pulang_awal` (pulang lebih awal), mengisi tanggal, `jam_perkiraan` bila relevan, alasan, serta unggahan bukti opsional.
   - Pengajuan masuk ke Wali Kelas sesuai kelas siswa (`kelas.wali_kelas_id`) untuk disetujui atau ditolak beserta catatan.
   - Admin memantau seluruh pengajuan dan keputusan pada menu **Data Izin** tanpa tombol persetujuan.
   - Izin `tidak_masuk` yang `disetujui` otomatis dihitung sebagai status `izin` di riwayat/statistik Siswa serta statistik `stat-izin` & `loadRekap()` Admin tanpa mengubah atau menyisipkan baris QR palsu ke `attendance_records`. Jenis `terlambat` dan `pulang_awal` tidak menghapus data kehadiran masuk.

2. **Izin Pelajaran (`public.izin_pembelajaran`) — Siswa → Guru Pengampu → Admin & Info Read-Only Wali Kelas**
   - Siswa memilih mata pelajaran (`mapel_id`), guru pengampu (`guru_id` yang memiliki mata pelajaran tersebut di `profiles.subject_ids`), tanggal, jam pelajaran (`jam_pelajaran`), alasan, serta bukti opsional.
   - Pengajuan masuk ke Guru Pengampu untuk disetujui atau ditolak beserta catatan.
   - Setelah diputuskan, Wali Kelas menerima informasi read-only pada bagian **Informasi Izin Pelajaran** dan Admin melihat seluruh data pada rekap **Data Izin**.

3. **Integrasi Dashboard Guru Terpadu**
   - Guru Mapel Biasa melihat **Permintaan Izin Pelajaran** (jika memiliki penugasan `subject_ids`).
   - Guru Wali Kelas melihat **Persetujuan Izin Sekolah** dan **Informasi Izin Pelajaran**.
   - Guru dengan kedua peran melihat seluruh panel relevan di Dashboard Guru yang sama (`applyWaliKelasUI` di `public/js/dashboard-guru.js`).

---

## 2. File yang Dibuat dan Diubah

### File Baru
- `supabase/fitur_izin.sql` — Skema SQL lokal (belum dijalankan di produksi).

### Backup Sebelum Perubahan
- `backup/dashboard-admin.js.before-izin-feature` (115.447 bytes)
- `backup/dashboard-guru.html.before-izin-feature` (34.383 bytes)
- `backup/dashboard-guru.js.before-izin-feature` (53.439 bytes)
- `backup/dashboard-siswa.html.before-izin-feature` (34.003 bytes)
- `backup/dashboard-siswa.js.before-izin-feature` (119.602 bytes)
- `backup/db.js.before-izin-feature` (49.404 bytes)
- `backup/layout.js.before-izin-feature` (39.509 bytes)

### Perubahan Kode Aplikasi
1. `public/js/db.js`
   - Menambahkan helper dan RPC wrapper: `isMissingIzinSchema`, `formatIzinStatusLabel`, `formatJenisIzinSekolahLabel`, `listGuruMapelForIzin`, `getWaliKelasStudents`, `listIzinSekolah`, `ajukanIzinSekolah`, `batalkanIzinSekolah`, `prosesIzinSekolah`, `listIzinPembelajaran`, `ajukanIzinPembelajaran`, `batalkanIzinPembelajaran`, `prosesIzinPembelajaran`, `subscribeIzin` (diekspor melalui `window.DB`).
2. `public/js/layout.js`
   - Menambahkan menu `{ href: '/dashboard-admin.html#izin', label: 'Data Izin', icon: 'clipboard', key: 'izin' }` ke `NAV.admin` dan ikon SVG `clipboard`.
   - Menambahkan helper kompresi gambar bersama `processIzinBuktiFile(file)` (format JPG/PNG maksimal 3 MB menjadi JPEG Data URL terkompresi maksimal 400.000 karakter).
3. `public/dashboard-siswa.html` & `public/js/dashboard-siswa.js`
   - Menambahkan `#nav-pengajuan-izin` (`#nav-izin-badge`), `#section-pengajuan-izin` dengan `#form-izin-sekolah` dan `#form-izin-pelajaran`, `#list-riwayat-izin` (`#izin-riwayat-filters`), notifikasi keputusan `#izin-notif-list` di dalam `#panel-pengumuman`, serta `#izin-bukti-modal`.
   - Menambahkan `initIzinSiswa`, `refreshIzinSiswa`, `populateIzinMapelAndGuru`, `updateIzinGuruOptionsForMapel`, `renderIzinKeputusanNotif`, `renderIzinRiwayat`.
   - Menggabungkan izin `tidak_masuk` berstatus `disetujui` ke tampilan `loadRiwayat()` dan `updateSiswaStats()` tanpa mengubah `attendance_records`.
4. `public/dashboard-guru.html` & `public/js/dashboard-guru.js`
   - Menambahkan `#nav-izin-pelajaran` (`#nav-badge-izin-pelajaran`), memperbarui `#nav-wali-kelas` (`#nav-badge-izin-sekolah`) menjadi **Persetujuan Izin Sekolah**, serta menambahkan `#nav-wali-izin-pelajaran` (**Informasi Izin Pelajaran** read-only).
   - Menambahkan `#section-izin-pelajaran`, memperbarui `#section-wali-kelas`, dan menambahkan `#section-wali-izin-pelajaran`, `#guru-izin-decision-modal`, serta `#guru-izin-bukti-modal`.
   - Menambahkan `initGuruIzin`, `refreshGuruIzin`, pemrosesan keputusan modal, dan `subscribeIzin`.
5. `public/js/dashboard-admin.js`
   - Menambahkan section `izin` (`izinSectionHtml`, `renderIzinAdmin`, `refreshIzinAdminOnly`, `buildUnifiedIzinAdminRows`, filter, modal bukti, dan sinkronisasi realtime tanpa tombol persetujuan).
   - Memperbarui perhitungan `stat-izin` di `refreshAll()` dan penggabungan izin `tidak_masuk` `disetujui` pada `loadRekap(mode)` tanpa menyentuh `attendance_records`.

---

## 3. Rancangan Keamanan SQL (`supabase/fitur_izin.sql`)

- **Tabel & Indeks:** `public.izin_sekolah` dan `public.izin_pembelajaran` dengan status `'menunggu'`, `'disetujui'`, `'ditolak'`, `'dibatalkan'` serta partial unique pending indexes.
- **Helper & RLS:**
  - `public.izin_resolve_kelas()`, `is_izin_active_admin`, `is_izin_active_guru`, `is_izin_wali_of_kelas`.
  - Kebijakan RLS `SELECT`-only untuk role `authenticated`; seluruh penulisan status/pengajuan/pembatalan melewati fungsi `SECURITY DEFINER`.
- **RPC Terkendali:**
  - `list_guru_mapel_for_izin()` & `get_wali_kelas_students()` untuk membaca daftar guru pengampu / siswa kelas wali dengan aman di balik kebijakan `p_profiles_select` pada `public.profiles`.
  - `ajukan_izin_sekolah`, `batalkan_izin_sekolah`, `proses_izin_sekolah`, `ajukan_izin_pembelajaran`, `batalkan_izin_pembelajaran`, `proses_izin_pembelajaran` dengan `REVOKE`/`GRANT` ketat.
  - Blok publikasi `supabase_realtime` idempoten.

---

## 4. Hasil Pengujian

1. **Uji E2E Mock Browser (`test-fitur-izin-e2e.mjs`) — LULUS:**
   - Output akhir: `ALL_FITUR_IZIN_E2E_PASSED {"izinSekolahCount":3,"izinPelajaranCount":1,"attendanceRecordsLength":1,"consoleErrorsCount":0,"pageErrorsCount":0}` (exit code `0`).
   - Memverifikasi alur Siswa (pengajuan & tampilan riwayat/presensi), Guru Mapel Biasa (`#nav-wali-kelas` tersembunyi), Guru Wali Kelas (persetujuan/penolakan & panel read-only **Informasi Izin Pelajaran**), serta Admin (`#izin-admin-tbody`, `#stat-izin === '1'`, `#btn-rekap-harian` dengan `Izin: 1` dan `Hadir: 1`), sementara `attendance_records` tetap berjumlah `1` tanpa data QR palsu dan `0` error konsol/halaman.
2. **Pemeriksaan Sintaks JavaScript (`node --check`):**
   - `TOTAL_JS=17 BAD=0` (seluruh 17 file JS non-vendor di `public/` lulus pemeriksaan sintaks dengan exit code `0`).

---

## 5. Catatan & Langkah Berikutnya

- File `supabase/fitur_izin.sql` **belum dijalankan** ke database Supabase produksi sesuai ketentuan.
- Aplikasi **belum di-deploy** ke Firebase Hosting.
- Tidak ada perubahan akun, password, UID, role, QR, GPS, pengaturan sekolah, maupun data presensi lama.
- Langkah berikutnya sebelum digunakan secara live: tinjau `supabase/fitur_izin.sql` lalu jalankan migrasi tersebut di Supabase SQL Editor (setelah memastikan backup database terbaru), kemudian lakukan pengujian langsung dengan akun uji sebelum deploy Firebase Hosting.
