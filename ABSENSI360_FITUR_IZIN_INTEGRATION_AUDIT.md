# AUDIT INTEGRASI FITUR IZIN — ABSENSI360

**Tanggal Audit:** 23 Desember 2026  
**Proyek:** `C:\Absensi360`  
**Target Supabase:** `pxgpwmseazppgrtnxxfh` (`https://pxgpwmseazppgrtnxxfh.supabase.co`)  
**Status Akhir:** **SIAP UJI LOKAL**

---

## 1. Ringkasan Eksekutif

Berdasarkan probe HTTP read-only ke PostgREST Supabase produksi (`pxgpwmseazppgrtnxxfh`), analisis statis seluruh file SQL/HTML/JS, pemeriksaan sintaks JavaScript, serta hasil uji mock E2E lokal sebelumnya, **skema database `tahap1_wali_kelas.sql` dan `fitur_izin.sql` terkonfirmasi sudah terpasang di database produksi**, seluruh kontrak RPC dan kolom di `public/js/db.js` selaras dengan database serta UI Siswa, Guru, dan Admin, dan tidak ditemukan konflik dengan sistem presensi QR/GPS maupun autentikasi Admin yang sudah berjalan. Aplikasi **SIAP UJI LOKAL** menggunakan akun nyata pada server lokal (`http://localhost:3000`).

---

## 2. Daftar File yang Diperiksa

1. [public/js/config.js](file:///C:/Absensi360/public/js/config.js) — konfigurasi target Supabase produksi `pxgpwmseazppgrtnxxfh`.
2. [supabase/tahap1_wali_kelas.sql](file:///C:/Absensi360/supabase/tahap1_wali_kelas.sql) — prasyarat kolom `public.kelas.wali_kelas_id` dan RPC Wali Kelas.
3. [supabase/fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql) — definisi tabel `izin_sekolah`, `izin_pembelajaran`, RLS, dan 8 RPC izin.
4. [public/js/db.js](file:///C:/Absensi360/public/js/db.js) — integrasi `window.DB` dan pemetaan pesan error `errMsg()`.
5. [public/js/layout.js](file:///C:/Absensi360/public/js/layout.js) — menu Admin `Data Izin` dan helper kompresi bukti `processIzinBuktiFile()`.
6. [public/dashboard-siswa.html](file:///C:/Absensi360/public/dashboard-siswa.html) & [public/js/dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js) — pengajuan izin, riwayat, notifikasi keputusan, dan deduplikasi statistik.
7. [public/dashboard-guru.html](file:///C:/Absensi360/public/dashboard-guru.html) & [public/js/dashboard-guru.js](file:///C:/Absensi360/public/js/dashboard-guru.js) — UI terpadu Guru Pengampu + Wali Kelas.
8. [public/dashboard-admin.html](file:///C:/Absensi360/public/dashboard-admin.html) & [public/js/dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js) — monitoring `Data Izin`, `stat-izin`, dan `loadRekap()`.
9. [public/sw.js](file:///C:/Absensi360/public/sw.js) — perilaku cache Service Worker terhadap aset `.js`/`.html` dan endpoint `supabase.co`.

---

## 3. Hasil Setiap Pemeriksaan (Poin 1–12)

### 1. Kecocokan `fitur_izin.sql` dengan Database Produksi (`pxgpwmseazppgrtnxxfh`)
- **Terhubung dan terkonfirmasi lewat probe read-only (`GET ...?limit=0` & RPC `STABLE` sebagai `anon`):**
  - `public.kelas` dengan kolom `(id, nama, wali_kelas_id)` → HTTP `401` (`42501: permission denied for table kelas`), membuktikan kolom `wali_kelas_id` kini **tersedia** di schema cache produksi (sebelumnya `400 42703: column does not exist`).
  - `public.izin_sekolah` (seluruh 23 kolom: `id` s.d. `updated_at`) → HTTP `401` (`42501: permission denied for table izin_sekolah`).
  - `public.izin_pembelajaran` (seluruh 25 kolom: `id` s.d. `updated_at`) → HTTP `401` (`42501: permission denied for table izin_pembelajaran`).
  - Tabel prasyarat `profiles(id, role, nama, nis, kelas, jurusan, subject_ids, status)` (`200 []`), `mapel(id, nama)` (`401 42501`), `activity_log(id, actor_id, actor_nama, aksi, detail)` (`401 42501`), dan `attendance_records(id, siswa_id, status, tanggal)` (`401 42501`) seluruhnya tersedia.
  - Fungsi RPC read-only & helper (`get_my_wali_kelas`, `list_guru_mapel_for_izin`, `get_wali_kelas_students`, `is_izin_active_admin`, `izin_resolve_kelas`, `is_izin_active_guru()`, `is_izin_wali_of_kelas(p_kelas_id)`) mengembalikan HTTP `401` (`42501: permission denied for function ...`), membuktikan fungsi-fungsi tersebut **ada** di database dan `REVOKE FROM PUBLIC, anon` aktif.
  - Signature helper lama yang rentan oracle UUID (`is_izin_active_guru(p_uid)` dan `is_izin_wali_of_kelas(p_kelas_id, p_uid)`) mengembalikan HTTP `404` (`PGRST202`), membuktikan perbaikan terbaru telah diterapkan.

### 2. Pemeriksaan `public/js/db.js` & Integrasi Pemanggilan RPC
- **Lulus 100% (`RPC_AUDIT`):** Kedelapan fungsi RPC izin (`list_guru_mapel_for_izin`, `get_wali_kelas_students`, `ajukan_izin_sekolah`, `batalkan_izin_sekolah`, `proses_izin_sekolah`, `ajukan_izin_pembelajaran`, `batalkan_izin_pembelajaran`, `proses_izin_pembelajaran`) beserta seluruh parameter `p_*`-nya di `db.js` cocok tepat dengan definisi `supabase/fitur_izin.sql`.
- `listIzinSekolah`, `listIzinPembelajaran`, `subscribeIzin`, serta `errMsg()` (termasuk pemetaan error unique index izin tanpa mengubah pesan NIS lama) terpasang lengkap di `window.DB`.

### 3. Halaman & JavaScript Dashboard Siswa, Guru, dan Admin
- **Lulus (`MISSING_SISWA_IDS = []`, `MISSING_GURU_IDS = []`):** Seluruh ID elemen DOM yang direferensikan oleh `dashboard-siswa.js` dan `dashboard-guru.js` ada di HTML masing-masing.
- `layout.js` menayangkan item navigasi Admin `Data Izin` (`key: 'izin'`), dan `dashboard-admin.js` merender section `#izin` lengkap dengan filter, ringkasan status, modal pratinjau bukti, dan sinkronisasi Realtime.

### 4. Guru Wali Kelas Mendapat Menu Wali Kelas Sekaligus Menu Guru Tanpa Dashboard Terpisah
- **Lulus (`GURU_USES_SAME_DASHBOARD = true`, `GURU_INIT_OK = true`):**
  - Tidak ada file dashboard terpisah untuk Wali Kelas.
  - `applyWaliKelasUI()` di `dashboard-guru.js` menampilkan/menyembunyikan `#nav-izin-pelajaran`/`#section-izin-pelajaran` berdasarkan kepemilikan `subject_ids`, serta `#nav-wali-kelas`/`#section-wali-kelas` dan `#nav-wali-izin-pelajaran`/`#section-wali-izin-pelajaran` berdasarkan hasil `DB.getMyWaliKelas()`.

### 5. Pembatasan Jenis Pengajuan Izin Siswa
- **Lulus:**
  - `Izin Sekolah` hanya menyediakan 3 pilihan (`tidak_masuk`, `terlambat`, `pulang_awal`) pada `#izs-jenis` (`dashboard-siswa.html`) dan ditegakkan oleh `CHECK (jenis_izin IN (...))` + validasi RPC `ajukan_izin_sekolah` (wajib `jam_perkiraan` bila `terlambat`/`pulang_awal`).
  - `Izin Pelajaran` terpisah pada form `#form-izin-pelajaran` melalui RPC `ajukan_izin_pembelajaran`.

### 6. Penyaluran Izin Pelajaran ke Guru Mapel yang Benar
- **Lulus:**
  - Siswa hanya memilih guru hasil `list_guru_mapel_for_izin()` yang difilter per `mapel_id` oleh `updateIzinGuruOptionsForMapel()`.
  - Di sisi database, `ajukan_izin_pembelajaran` dan `proses_izin_pembelajaran` memverifikasi `p_mapel_id = ANY(COALESCE(v_guru.subject_ids, '{}'::text[]))` serta status guru aktif.

### 7. Otorisasi Persetujuan & Penolakan
- **Lulus:**
  - `proses_izin_sekolah` memverifikasi `is_izin_active_guru()` dan `is_izin_wali_of_kelas(v_row.kelas_id)` dengan penguncian baris `FOR UPDATE`.
  - `proses_izin_pembelajaran` memverifikasi `is_izin_active_guru()`, `v_row.guru_id = auth.uid()`, dan kepemilikan mapel dengan penguncian `FOR UPDATE`.
  - `batalkan_izin_*` hanya mengizinkan pemilik (`siswa_id = auth.uid()`) saat status masih `'menunggu'`.
  - Admin tidak memiliki tombol maupun RPC persetujuan (`ADMIN_HAS_APPROVE_BTN = false`).

### 8. Pemantauan Semua Pengajuan oleh Admin
- **Lulus:** Policy `p_izs_select` dan `p_izp_select` mengizinkan `is_izin_active_admin()` membaca semua pengajuan, dan `dashboard-admin.js` menampilkannya di section `#izin` lengkap dengan filter pencarian, kategori, kelas, dan status.

### 9. Integrasi Notifikasi dengan Sistem Informasi Sekolah yang Sudah Ada
- **Lulus (`SISWA_NOTIF_IN_PENGUMUMAN = true`):**
  - Keputusan izin terbaru Siswa dirender oleh `renderIzinKeputusanNotif()` pada elemen `#izin-notif-list` di dalam `#panel-pengumuman` (`dashboard-siswa.html`), disertai badge `#nav-izin-badge`, toast `window.UI.toast()`, serta `playNotificationDingSound()` saat pembaruan Realtime tiba — tanpa mengubah tabel `informasi_sekolah` maupun `informasi_sekolah_reads`.

### 10. Integrasi Izin Sehari Penuh ke Rekap Presensi Tanpa Mengubah `attendance_records`
- **Lulus:**
  - Baik `dashboard-siswa.js` (`getDeduplicatedApprovedFullDayIzin`, `loadRiwayat`, `updateSiswaStats`) maupun `dashboard-admin.js` (`computeTodayIzinTotal` di `refreshAll`/`refreshIzinAdminOnly` dan `loadRekap`) menggabungkan izin `tidak_masuk` berstatus `disetujui` secara virtual dengan deduplikasi kunci `siswa_id|YYYY-MM-DD`, tanpa memodifikasi `attendance_records`, tanpa menghitung izin sebagai mapel (`stat-mapel`), dan tanpa mengikutkan `izin_pembelajaran` ke hitungan kehadiran harian.

### 11. Pemeriksaan Error JavaScript, Parameter RPC, & Konflik Fitur Lama
- **Lulus:**
  - Pemeriksaan `node --check` pada seluruh file JS non-vendor di `public/`: `TOTAL_JS=17 BAD=0`.
  - Uji mock E2E (`test-fitur-izin-e2e.mjs`) dan uji skenario audit (`test-fitur-izin-audit-fixes.mjs`) sebelumnya lulus dengan `0` error konsol dan `0` error halaman, dengan `attendance_records` & `submit_presensi` tidak terpengaruh.
  - Service Worker ([sw.js](file:///C:/Absensi360/public/sw.js)) menggunakan strategi Network-First (`cache: 'no-cache'`) untuk aset `.js`/`.html` lokal serta mem-bypass seluruh host `supabase.co`.

### 12. Keamanan Upload Bukti Izin & Validasi Data
- **Lulus:**
  - Frontend `processIzinBuktiFile()` di `layout.js` menerima JPG/JPEG/PNG <= 3 MB dan mengompresinya menjadi JPEG Data URL <= 440.000 karakter.
  - SQL `ajukan_izin_sekolah` dan `ajukan_izin_pembelajaran` membatasi panjang `<= 450000` karakter dan regex `^data:image/(jpeg|jpg|png);base64,[A-Za-z0-9+/]+={0,2}$` (menolak `http://`, `https://`, SVG, maupun Base64 tidak valid).
  - Pratinjau modal bukti di Siswa/Guru (`img.src = url`) dan Admin (`U.esc(found.buktiUrl)`) aman terhadap injeksi HTML.

---

## 4. Ketidaksesuaian & Risiko yang Masih Ada

1. **Ketidaksesuaian non-runtime pada metadata CLI lokal:** File `supabase/.temp/project-ref` masih merujuk ke project lama (`zdxsgytbahvmlpocwnlm`), sedangkan aplikasi di `public/js/config.js` menggunakan project produksi **`pxgpwmseazppgrtnxxfh`**. Hal ini **tidak** mengganggu pengujian web lokal di `http://localhost:3000`, namun perlu diperhatikan agar tidak memakai perintah CLI Supabase secara keliru.
2. **Bagian yang belum dapat dibuktikan lewat probe `anon` (tanpa mutasi produksi):**
   - Tujuh RPC mutasi (`assign_wali_kelas`, `ajukan_izin_sekolah`, `batalkan_izin_sekolah`, `proses_izin_sekolah`, `ajukan_izin_pembelajaran`, `batalkan_izin_pembelajaran`, `proses_izin_pembelajaran`) sengaja tidak dipanggil terhadap database produksi demi mematuhi larangan mutasi; pengujian fungsional autentik perlu dilakukan saat uji lokal menggunakan akun uji terautentikasi.
   - Status publikasi `supabase_realtime` dan isi detail trigger/RLS internal tidak dapat diinspeksi lewat kunci publik `anon` (baru akan terkonfirmasi otomatis saat uji lokal dengan akun Siswa, Guru/Wali Kelas, dan Admin).
3. **Catatan performa masa depan (non-blocker):** `DB.listIzinSekolah()` dan `DB.listIzinPembelajaran()` masih memakai `.select('*')` sehingga `bukti_url` ikut dimuat dalam daftar. Aman untuk uji lokal dan pemakaian awal, namun bila jumlah pengajuan dengan lampiran gambar membesar, pemuatan `bukti_url` sebaiknya dipisah secara lazy.

---

## 5. Kesimpulan

**SIAP UJI LOKAL**

Seluruh komponen backend (`tahap1_wali_kelas.sql` & `fitur_izin.sql`) telah terdeteksi aktif di database Supabase produksi `pxgpwmseazppgrtnxxfh`, kontrak kode frontend (`db.js`, `layout.js`, dashboard Siswa/Guru/Admin) sinkron, dan fitur lama tetap aman. Langkah berikutnya yang dapat langsung Anda lakukan adalah menjalankan pengujian interaktif secara lokal melalui `http://localhost:3000` menggunakan akun Siswa, Guru Mapel, Guru Wali Kelas, dan Admin sebelum memutuskan deployment ke Firebase Hosting.
