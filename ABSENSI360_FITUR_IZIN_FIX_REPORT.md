# LAPORAN PERBAIKAN AUDIT FITUR IZIN — ABSENSI360

**Tanggal:** 23 Desember 2026  
**Proyek:** `C:\Absensi360`  
**Rujukan Audit:** `ABSENSI360_FITUR_IZIN_FINAL_AUDIT.md`  
**Kesimpulan Akhir:** **SIAP UNTUK VALIDASI DATABASE**

---

## 1. File yang Di-Backup dan Diubah

Seluruh backup baru dibuat dengan cap waktu `20261223-132933` tanpa menimpa backup `.before-izin-feature` sebelumnya:

| File Target | Backup Terbaru | Ukuran Backup | Status |
|---|---|---|---|
| [supabase/fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql) | `backup/fitur_izin.sql.before-audit-fix-20261223-132933` | 30.986 bytes | Diubah (Temuan 1–4) |
| [public/js/db.js](file:///C:/Absensi360/public/js/db.js) | `backup/db.js.before-audit-fix-20261223-132933` | 57.769 bytes | Diubah (Temuan 3) |
| [public/js/dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js) | `backup/dashboard-siswa.js.before-audit-fix-20261223-132933` | 146.590 bytes | Diubah (Temuan 5) |
| [public/js/dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js) | `backup/dashboard-admin.js.before-audit-fix-20261223-132933` | 129.049 bytes | Diubah (Temuan 6) |

---

## 2. Rincian Perbaikan Enam Temuan Audit

### Temuan 1 — Prasyarat Kolom `public.kelas.wali_kelas_id`
- **File & Lokasi:** [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L6-L38)
- **Perubahan:**
  - Mendokumentasikan urutan migrasi wajib pada header SQL (`1. schema.sql / complete_missing_tables.sql`, `2. tahap1_wali_kelas.sql`, `3. fitur_izin.sql`).
  - Menambahkan blok `DO $$ ... END $$;` tepat setelah `BEGIN;` sebelum pembuatan tabel/fungsi apa pun untuk memeriksa `information_schema.columns` (`table_schema = 'public' AND table_name = 'kelas' AND column_name = 'wali_kelas_id'`). Jika belum tersedia, migrasi dihentikan dengan `RAISE EXCEPTION` yang jelas tanpa membuat atau mengubah kolom `public.kelas`.

### Temuan 2 — Information Oracle UUID pada Helper `SECURITY DEFINER`
- **File & Lokasi:**
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L247-L287) (`is_izin_active_guru()`, `is_izin_wali_of_kelas(p_kelas_id text)`)
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L320-L345) (`p_izs_select`, `p_izp_select`)
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L396) (`get_wali_kelas_students`), [L617-L638](file:///C:/Absensi360/supabase/fitur_izin.sql#L617-L638) (`proses_izin_sekolah`), [L862](file:///C:/Absensi360/supabase/fitur_izin.sql#L862) (`proses_izin_pembelajaran`)
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L925-L947) (`DROP FUNCTION IF EXISTS` signature lama, `REVOKE`, `GRANT`)
- **Perubahan:** Menghapus parameter `p_uid uuid` dari kedua helper dan membaca `auth.uid()` langsung di dalam badan fungsi, memperbarui seluruh policy & pemanggil RPC ke signature baru, memperbarui `REVOKE`/`GRANT`, serta menambahkan pembersihan signature lama `is_izin_active_guru(uuid)` dan `is_izin_wali_of_kelas(text, uuid)`.

### Temuan 3 — Penanganan `unique_violation` & Pemetaan Pesan Error
- **File & Lokasi:**
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L514-L547) (`ajukan_izin_sekolah`) dan [L759-L793](file:///C:/Absensi360/supabase/fitur_izin.sql#L759-L793) (`ajukan_izin_pembelajaran`)
  - [db.js](file:///C:/Absensi360/public/js/db.js#L25-L29) (`errMsg`)
- **Perubahan:**
  - Membungkus `INSERT INTO public.izin_sekolah` dan `INSERT INTO public.izin_pembelajaran` di dalam blok `BEGIN ... EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION ... END;` dengan pesan bahwa pengajuan izin aktif untuk jenis/periode (atau mapel/tanggal/jam) tersebut sudah ada dan masih menunggu persetujuan. Partial unique index `idx_izin_sekolah_pending_uniq` dan `idx_izin_pembelajaran_pending_uniq` tetap dipertahankan.
  - Menambahkan deteksi `idx_izin_sekolah_pending_uniq` / `idx_izin_pembelajaran_pending_uniq` dan konteks `izin_sekolah` / `izin_pembelajaran` pada `errMsg()` di `db.js` sebelum rule umum `duplicate key|already exists|unique`, tanpa mengubah pemetaan error NIS/identitas untuk fitur lama.

### Temuan 4 — Validasi Ketat Bukti Pendukung `bukti_url`
- **File & Lokasi:**
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L489-L496) (`ajukan_izin_sekolah`)
  - [fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql#L726-L733) (`ajukan_izin_pembelajaran`)
- **Perubahan:** Memperketat regex dari `^(data:image/(jpeg|jpg|png);base64,|https?://)` menjadi `^data:image/(jpeg|jpg|png);base64,[A-Za-z0-9+/]+={0,2}$` dengan batas panjang `450000` karakter (selaras dengan batas kompresi `<= 440000` pada `processIzinBuktiFile()` di `public/js/layout.js`). URL eksternal `http://` / `https://`, SVG, serta string Base64 tidak valid ditolak.

### Temuan 5 — Deduplikasi Riwayat & Statistik Siswa
- **File & Lokasi:**
  - [dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js#L747-L748) (`handleQRDecoded`)
  - [dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js#L2098-L2179) (`getDeduplicatedApprovedFullDayIzin`, `loadRiwayat`)
  - [dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js#L2221-L2264) (`renderRiwayat`)
  - [dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js#L3129-L3160) (`updateSiswaStats`)
- **Perubahan:**
  - Menambahkan helper `getDeduplicatedApprovedFullDayIzin(attendanceRecords)` yang dipakai bersama oleh `loadRiwayat()` dan `updateSiswaStats()` untuk mendepublikasi izin sekolah `tidak_masuk` berstatus `disetujui` terhadap `attendance_records` berstatus `izin` maupun sesama izin pada tanggal yang sama (`YYYY-MM-DD`).
  - Memastikan `renderRiwayat()` hanya merender tabel & kartu mobile (tidak lagi menimpa `stat-total`, `stat-mapel`, atau `stat-bulan`), sementara `updateSiswaStats()` menjadi satu-satunya sumber statistik sehingga `Izin Sekolah (Satu Hari Penuh)` tidak pernah dihitung sebagai mapel (`stat-mapel`) maupun tertimpa setelah scan QR atau ubah filter bulan/tahun.
  - Menampilkan jam `'-'` pada baris `isIzinSekolah` (tidak lagi tampil `07.00`), serta menyelaraskan urutan `await loadRiwayat(); await updateSiswaStats();` di `handleQRDecoded()`.

### Temuan 6 — Deduplikasi Statistik Admin (`refreshAll`, `loadRekap`, `refreshIzinAdminOnly`)
- **File & Lokasi:**
  - [dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js#L10) (`state.todayRecs`)
  - [dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js#L644-L668) (`refreshAll`)
  - [dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js#L923-L970) (`computeTodayIzinTotal`, `refreshIzinAdminOnly`)
  - [dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js#L1827-L1844) (`loadRekap`)
- **Perubahan:**
  - Menyimpan snapshot `state.todayRecs` dan menambahkan helper `computeTodayIzinTotal(todayRecs, izinSekolahList, todayYmd)` dengan kunci deduplikasi `siswa_id|YYYY-MM-DD` (atau `ID|<id>` bila `siswa_id` kosong), menandai kunci tersebut juga saat memproses `izinSekolah` sehingga dua izin `tidak_masuk` `disetujui` pada hari yang sama tetap dihitung 1.
  - Menyamakan aturan pemotongan tanggal `.slice(0, 10)` dan kunci deduplikasi pada `loadRekap()`.
  - Memperbarui `stat-izin` di `refreshIzinAdminOnly()` menggunakan `computeTodayIzinTotal(...)` setiap kali ada event Realtime.

---

## 3. Hasil Pemeriksaan & Pengujian Lokal

### A. Pemeriksaan Sintaks JavaScript
- Perintah: `node --check` terhadap seluruh file JS non-vendor di `public/` (termasuk `db.js`, `dashboard-siswa.js`, `dashboard-admin.js`).
- Hasil: `TOTAL_JS=17 BAD=0` (exit code `0`).

### B. Pemeriksaan SQL Statis (`supabase/fitur_izin.sql`)
- Verifikasi statis melalui skrip Node (tanpa mengeksekusi SQL ke PostgreSQL/Supabase):
  - Blok transaksi `BEGIN;` ... `COMMIT;` lengkap.
  - Jumlah delimiter `$$` berpasangan (`dollarDelimiters: 34`).
  - Tanda kurung seimbang (`depth = 0`) dan literal string tunggal tertutup semua.
  - Blok prasyarat `wali_kelas_id` berada sebelum `CREATE TABLE`, tanpa `ALTER TABLE public.kelas`.
  - Helper `is_izin_active_guru()` dan `is_izin_wali_of_kelas(text)` bebas parameter `p_uid`, disertai `DROP FUNCTION IF EXISTS` signature lama serta `REVOKE`/`GRANT` yang sesuai.
  - Dua handler `EXCEPTION WHEN unique_violation` (`uniqueViolationHandlers: 2`) dan dua cek Base64 ketat (`strictBuktiChecks: 2`) tanpa pola `https?://`.

### C. Hasil Pengujian Skenario (`test-fitur-izin-audit-fixes.mjs` & Regresi `test-fitur-izin-e2e.mjs`)
*Seluruh pengujian fungsional backend/UI di bawah dijalankan secara lokal menggunakan mock Supabase Client/RPC melalui headless Microsoft Edge CDP (`http://localhost:3000`), bukan terhadap database Supabase produksi.*

| No | Skenario Uji (Bagian C) | Metode | Hasil |
|---|---|---|---|
| 1 | `node --check` seluruh JS yang berubah | CLI lokal | **LULUS** (`TOTAL_JS=17 BAD=0`) |
| 2 | Pemeriksaan struktur & sintaks SQL statis | Parser/regex statis (`fitur_izin.sql`) | **LULUS** (`dollarDelimiters: 34`, kurung & literal seimbang) |
| 3 | Dua pengajuan izin bersamaan & pesan error `db.js` | Mock RPC + `DB.errMsg()` di browser | **LULUS** (`[fulfilled, rejected]`, pesan `Pengajuan izin sekolah aktif...`, pesan NIS lama tetap utuh) |
| 4 | Penolakan pemeriksaan UUID orang lain via helper RPC | Cek statis SQL + mock RPC penolakan `p_uid` | **LULUS** (`Could not find the function ... with parameter p_uid`) |
| 5 | Bukti Data URL valid vs URL eksternal `http`/`https`/SVG/Base64 rusak/>450k | Unit test regex SQL (7 kasus) + mock RPC di browser | **LULUS** (`data:image/jpeg;base64,...` diterima; `https://evil.example/img.png` ditolak) |
| 6 | Satu siswa dengan `izin_sekolah` disetujui + `attendance_records` `izin` pada tanggal sama | Browser Siswa & Admin (mock) | **LULUS** (Siswa `rows=1`, Admin `stat-izin` & `rekap` tidak menghitung ganda) |
| 7 | Izin sekolah 1 hari penuh tidak menambah jumlah mapel | Browser Siswa (mock, 0 record hadir + 2 izin `tidak_masuk` disetujui) | **LULUS** (`statMapel='0'`, `statTotal='0'`, `rows=1`, jam `'-'`) |
| 8 | Statistik Siswa konsisten setelah scan QR (`Bahasa Inggris`) & ubah `#filter-bulan` | Browser Siswa (mock `handleQRDecoded` + filter `change`) | **LULUS** (`statTotal='1'`, `statMapel='1'`, `statBulan='1'` tetap konsisten) |
| 9 | Statistik Admin setelah `refreshAll()` & event Realtime (`refreshIzinAdminOnly()`) | Browser Admin (mock Realtime insert/update) | **LULUS** (`statIzin1='1'`, naik ke `'2'` saat siswa ke-2 izin disetujui, tetap `'2'` meski ada record `izin` tumpang-tindih) |
| 10 | Izin pelajaran disetujui tidak mengubah rekap presensi harian | Browser Admin (`rekap-summary` dengan `IZP-DAY-1` disetujui) | **LULUS** (`Total: 2 Hadir: 1 Izin: 1` lalu `Total: 3 Hadir: 1 Izin: 2`, `IZP-DAY-1` tidak dihitung) |

- **Uji Regresi Alur Lengkap (`test-fitur-izin-e2e.mjs`):** `ALL_FITUR_IZIN_E2E_PASSED {"izinSekolahCount":3,"izinPelajaranCount":1,"attendanceRecordsLength":1,"consoleErrorsCount":0,"pageErrorsCount":0}` (exit code `0`).

---

## 4. Temuan / Aspek yang Belum Dapat Diverifikasi Langsung

Karena batasan **tidak menjalankan SQL ke Supabase atau database mana pun** dan **tidak mengakses database produksi**, aspek berikut **belum diuji terhadap PostgreSQL / Supabase live**:
1. Eksekusi nyata `supabase/fitur_izin.sql` di PostgreSQL/Supabase (termasuk verifikasi bahwa `tahap1_wali_kelas.sql` sudah aktif di database produksi sehingga `public.kelas.wali_kelas_id` tersedia).
2. Evaluasi perilaku RLS aktual (`p_izs_select`, `p_izp_select`), Supabase Realtime Postgres Changes event, dan race condition transaksi paralel `INSERT ... EXCEPTION WHEN unique_violation` oleh PostgreSQL nyata.
3. Unggah & pemuatan Data URL bukti gambar hasil `Layout.processIzinBuktiFile()` langsung melalui sesi auth pengguna nyata di Supabase.

---

## 5. Kesimpulan

**SIAP UNTUK VALIDASI DATABASE**

Seluruh 6 temuan audit pada `supabase/fitur_izin.sql`, `public/js/db.js`, `public/js/dashboard-siswa.js`, dan `public/js/dashboard-admin.js` telah diperbaiki dengan perubahan minimal tanpa menyentuh fitur lama (login, QR, GPS, PWA, presensi lama, maupun relasi Wali Kelas). Aplikasi tetap belum di-deploy dan migrasi SQL tetap belum dijalankan ke produksi sesuai ketentuan.
