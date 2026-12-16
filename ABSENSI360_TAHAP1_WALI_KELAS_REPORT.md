# LAPORAN IMPLEMENTASI TAHAP 1 — PENUGASAN GURU DAN WALI KELAS ABSENSI360

**Tanggal:** 11 Desember 2026  
**Status:** Implementasi Lokal Selesai (Belum dijalankan ke SQL produksi / Belum di-deploy)  
**Rujukan Audit:** [ABSENSI360_AUDIT_WALI_KELAS_DAN_PENGAJUAN.md](file:///c:/Absensi360/ABSENSI360_AUDIT_WALI_KELAS_DAN_PENGAJUAN.md)

---

## 1. File yang Diubah dan Ditambahkan

### File Diubah (Frontend & Edge Function)
- [public/js/db.js](file:///c:/Absensi360/public/js/db.js#L68-L120) & [L590-L680](file:///c:/Absensi360/public/js/db.js#L590-L680):
  - Memperbaiki `DB.updateProfile()` agar memetakan `subjectIds` → `subject_ids` dan memfilter hanya kolom valid tabel `public.profiles` (`nama`, `nis`, `role`, `kelas`, `jurusan`, `subject_ids`, `status`, `photo_url`), sehingga tidak mengirim `nip`/`password`/`subjectIds` ke PostgreSQL.
  - Memperbaiki `DB.createUser()` agar mengirim `subjectIds` dan `subject_ids`.
  - Menambahkan `DB.assignWaliKelas(guruId, kelasId, opts)` dan `DB.getMyWaliKelas(optionalGuruId)` pada `window.DB` (dengan fallback aman bila migrasi SQL belum dijalankan).
- [supabase/functions/admin-users/index.ts](file:///c:/Absensi360/supabase/functions/admin-users/index.ts#L161-L212):
  - Mendukung `body.subjectIds` maupun `body.subject_ids` saat pembuatan akun guru (`action === 'create'`).
- [public/js/dashboard-admin.js](file:///c:/Absensi360/public/js/dashboard-admin.js#L108-L115), [L263-L320](file:///c:/Absensi360/public/js/dashboard-admin.js#L263-L320), [L490-L695](file:///c:/Absensi360/public/js/dashboard-admin.js#L490-L695), [L935-L980](file:///c:/Absensi360/public/js/dashboard-admin.js#L935-L980):
  - Menambahkan kontrol **Jenis Penugasan Guru** (`Guru Mapel Biasa` vs `Guru Wali Kelas`) dan dropdown **Kelas Tanggung Jawab** (bersumber dari master `state.kelas`, menandai & menonaktifkan kelas yang sudah diampu guru aktif lain) di modal Tambah dan Edit Guru.
  - Menampilkan badge `Wali Kelas: [Nama Kelas]` pada tabel Manajemen Pengguna dan kolom `Wali Kelas` pada tabel Data Kelas.
  - Memperbaiki bug payload Edit Guru agar mengirim `subject_ids` (snake_case), tidak mengirim `nip`/`subjectIds`, dan menjaga NIP serta mapel tetap utuh.
  - Menjaga konsistensi saat guru dinonaktifkan (otomatis melepas penugasan wali kelas) serta mencegah penghapusan kelas yang masih memiliki wali kelas aktif.
- [public/dashboard-guru.html](file:///c:/Absensi360/public/dashboard-guru.html#L120-L175) & [L535-L580](file:///c:/Absensi360/public/dashboard-guru.html#L535-L580):
  - Menambahkan badge `#sidebar-wali-badge`, tautan navigasi `#nav-wali-kelas`, dan section `#section-wali-kelas` (**Panel Wali Kelas**) di dalam Dashboard Guru yang sama (`default hidden`).
- [public/js/dashboard-guru.js](file:///c:/Absensi360/public/js/dashboard-guru.js#L1-L5), [L200-L270](file:///c:/Absensi360/public/js/dashboard-guru.js#L200-L270), [L495-L515](file:///c:/Absensi360/public/js/dashboard-guru.js#L495-L515):
  - Menambahkan `loadWaliKelasStatus()` dan `applyWaliKelasUI()` yang memeriksa status wali kelas dari backend (`DB.getMyWaliKelas()`) dan hanya membuka menu & identitas Wali Kelas bila akun terverifikasi `role='guru'`, `status='aktif'`, dan ditugaskan pada `kelas.wali_kelas_id`.

### File Baru (Migrasi SQL Lokal — Belum Dijalankan)
- [supabase/tahap1_wali_kelas.sql](file:///c:/Absensi360/supabase/tahap1_wali_kelas.sql)

---

## 2. Backup yang Dibuat

Seluruh backup tersimpan utuh di folder [backup](file:///c:/Absensi360/backup):
- `db.js.before-tahap1-wali-kelas`
- `dashboard-admin.js.before-tahap1-wali-kelas`
- `dashboard-guru.html.before-tahap1-wali-kelas`
- `dashboard-guru.js.before-tahap1-wali-kelas`
- `admin-users-index.ts.before-tahap1-wali-kelas`

---

## 3. Perubahan Database yang Direncanakan (`supabase/tahap1_wali_kelas.sql`)

File migrasi lokal siap dijalankan ke Supabase SQL Editor setelah disetujui:
1. **`ALTER TABLE public.kelas ADD COLUMN IF NOT EXISTS wali_kelas_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;`**
   - Data kelas lama dibiarkan `NULL` (tidak ada penetapan otomatis).
   - Menjamin secara struktural **1 kelas maksimal memiliki 1 wali kelas aktif**.
2. **`CREATE UNIQUE INDEX idx_kelas_wali_unique ON public.kelas(wali_kelas_id) WHERE wali_kelas_id IS NOT NULL;`**
   - Menjamin di level PostgreSQL bahwa **1 guru maksimal hanya dapat mengampu 1 kelas aktif**.
3. **Trigger `trg_validate_kelas_wali_kelas`:** Memverifikasi hanya `is_admin()` (atau `service_role`) yang boleh mengubah `wali_kelas_id`, serta memvalidasi bahwa target di `public.profiles` harus memiliki `role = 'guru'` dan `status = 'aktif'`.
4. **Trigger `trg_sync_wali_kelas_on_profile`:** Otomatis melepas `wali_kelas_id` pada `public.kelas` bila akun guru dinonaktifkan atau berubah role.
5. **RPC `SECURITY DEFINER`:**
   - `public.assign_wali_kelas(p_guru_id uuid, p_kelas_id text DEFAULT NULL, p_pindah boolean DEFAULT false)`
   - `public.get_my_wali_kelas()`
   - Keduanya dibatasi `REVOKE ALL ... FROM PUBLIC, anon; GRANT EXECUTE ... TO authenticated;`.

---

## 4. Perbaikan Bug Edit Guru

- **Masalah Sebelumnya ([dashboard-admin.js](file:///c:/Absensi360/backup/dashboard-admin.js.before-tahap1-wali-kelas)):** Saat Admin mengedit guru, form memasukkan `payload.subjectIds` dan `payload.nip` ke `DB.updateProfile(existing.id, payload)`. Kolom sebenarnya di PostgreSQL adalah `subject_ids` dan `nis`, sehingga `PATCH /rest/v1/profiles` gagal dengan error kolom tidak ditemukan pada schema cache PostgREST.
- **Perbaikan:**
  - `saveUser()` di [dashboard-admin.js](file:///c:/Absensi360/public/js/dashboard-admin.js#L600-L680) kini memisahkan `createPayload` (untuk Edge Function) dengan `editPatch` (`{ nama, status, subject_ids }` untuk guru; `{ nama, status, kelas, jurusan }` untuk siswa) tanpa mengirim `nip`, `password`, maupun `subjectIds`.
  - `DB.updateProfile()` di [db.js](file:///c:/Absensi360/public/js/db.js#L68-L82) memfilter kolom sah `public.profiles` dan memetakan `subjectIds` → `subject_ids`.
  - [admin-users/index.ts](file:///c:/Absensi360/supabase/functions/admin-users/index.ts#L161-L212) menerima baik `subjectIds` maupun `subject_ids`.

---

## 5. Hasil Pengujian

Seluruh pengujian dijalankan **setelah edit kode terakhir**:

1. **Uji E2E Tahap 1 (`test-tahap1-wali-kelas.mjs` — Chrome headless + server mock Supabase stateful yang menerapkan skema `profiles` & constraint `tahap1_wali_kelas.sql`, `exit code 0`):**
   - **Skenario 1:** Menambahkan guru mapel biasa → tersimpan tanpa `wali_kelas_id`, mapel lengkap, badge `Guru Mapel Biasa`.
   - **Skenario 2:** Menambahkan guru wali kelas (`X RPL 1`) → tersimpan pada `kelas.wali_kelas_id`, tampil di tabel pengguna dan tabel kelas Admin.
   - **Skenario 3:** Edit penugasan wali kelas (pindah ke `XI RPL 1` + ubah nama + update mapel) → kelas lama otomatis `NULL`, kelas baru terisi, payload `PATCH /profiles` terverifikasi bebas dari key `nip`/`subjectIds`.
   - **Skenario 4:** Mengubah guru wali kelas menjadi guru mapel biasa → `wali_kelas_id` dilepas menjadi `NULL`.
   - **Skenario 5:** Mencegah 1 guru ditugaskan ke 2 kelas aktif secara bersamaan (ditolak backend).
   - **Skenario 6:** Mencegah 2 wali kelas aktif pada 1 kelas yang sama (dropdown opsi terisi `disabled` di UI Admin dan panggilan RPC ditolak backend).
   - **Skenario 7:** Memastikan `subject_ids` (mapel) dan `nis` (NIP) guru tetap utuh setelah edit.
   - **Skenario 8:** Guru biasa login ke Dashboard Guru → `#nav-wali-kelas`, `#section-wali-kelas`, dan `#sidebar-wali-badge` tetap tersembunyi; dropdown mapel/fitur QR tetap bekerja.
   - **Skenario 9:** Guru wali kelas login ke Dashboard Guru → identitas `Wali Kelas • X RPL 1` dan menu/section **Panel Wali Kelas** tampil, fitur mengajar & daftar mapel tetap berjalan, `overflow: 0`.
   - **Skenario 10:** Dashboard Siswa normal dan percobaan akses non-Admin ke `assign_wali_kelas` ditolak backend (`Akses ditolak`).

2. **Pemeriksaan Sintaks & Regresi Fitur Lama (`task-6575`, `exit code 0` — `ALL_TAHAP1_SYNTAX_AND_REGRESSIONS_OK`):**
   - `node --check`: [db.js](file:///c:/Absensi360/public/js/db.js), [dashboard-admin.js](file:///c:/Absensi360/public/js/dashboard-admin.js), [dashboard-guru.js](file:///c:/Absensi360/public/js/dashboard-guru.js), [dashboard-siswa.js](file:///c:/Absensi360/public/js/dashboard-siswa.js), [layout.js](file:///c:/Absensi360/public/js/layout.js).
   - `test-audio-siswa.mjs` → `ALL_TAHAP4_AUDIO_AND_TOAST_TESTS_PASSED`
   - `test-role-scan.mjs` → `ALL_ROLE_SCAN_QR_TESTS_PASSED`
   - `test-tab-isolation.mjs` → `ALL_PER_TAB_ISOLATION_TESTS_PASSED`
   - `test-guru-header.mjs` → `GURU_BERANDA_HEADER_CHECK_OK`
   - `test-guru-qr-layout.mjs` → `ALL_QR_LAYOUT_AND_REALTIME_TESTS_PASSED`
   - `test-pwa-stabilization.mjs` → `ALL_PWA_STABILIZATION_TESTS_PASSED`

---

## 6. Hasil Pemeriksaan Keamanan

- Penetapan/perubahan wali kelas dikunci hanya untuk Admin aktif (`public.is_admin()` pada RPC `assign_wali_kelas` dan trigger `trg_validate_kelas_wali_kelas`).
- Guru biasa dan Siswa yang mencoba memanggil RPC `assign_wali_kelas` langsung dari browser ditolak server dengan `Akses ditolak`.
- UI Dashboard Guru tidak memakai `localStorage` untuk menentukan status wali kelas; visibilitas menu dikendalikan dari respons server (`DB.getMyWaliKelas`), dan otoritas sesungguhnya tetap berada di backend.
- Tidak ada pelemahan RLS pada `profiles`, `kelas`, `attendance_sessions`, atau `attendance_records`.

---

## 7. Masalah / Catatan yang Belum Terselesaikan

1. **Migrasi SQL Belum Diterapkan ke Supabase Produksi:** [supabase/tahap1_wali_kelas.sql](file:///c:/Absensi360/supabase/tahap1_wali_kelas.sql) masih berupa file migrasi lokal sesuai ketentuan. Hingga file SQL tersebut dijalankan di Supabase SQL Editor produksi, kolom `kelas.wali_kelas_id` dan RPC `assign_wali_kelas` / `get_my_wali_kelas` belum tersedia di server live (UI Guru tetap aman dan tidak error, sementara aksi menyimpan wali kelas di Admin akan memberi pesan agar migrasi dijalankan terlebih dahulu).
2. **Edge Function `admin-users` Belum Di-deploy Ulang:** Perubahan minor pada [supabase/functions/admin-users/index.ts](file:///c:/Absensi360/supabase/functions/admin-users/index.ts) (dukungan `subjectIds` / `subject_ids`) masih lokal; fungsi live saat ini tetap kompatibel karena `DB.createUser()` tetap menyertakan `subjectIds`.
3. **Fitur Lanjutan Panel Wali Kelas (Daftar Siswa, Persetujuan Izin/Sakit, dan Rekap Kelas):** Sesuai batasan Tahap 1, Panel Wali Kelas saat ini baru menampilkan struktur menu, badge kelas tanggung jawab, dan ringkasan awal; fitur transaksional izin/sakit akan dibangun pada Tahap 2–5 setelah persetujuan.
