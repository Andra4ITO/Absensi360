# AUDIT MENYELURUH — FITUR WALI KELAS, IZIN PEMBELAJARAN, DAN IZIN SEKOLAH ABSENSI360

**Tanggal Audit:** 11 Desember 2026  
**Status:** READ-ONLY AUDIT (Tidak ada perubahan kode aplikasi, SQL produksi, RLS, akun, maupun deployment)  
**Backend Aktif:** Supabase (Auth, PostgreSQL, PostgREST, Edge Functions)  
**Hosting:** Firebase Hosting (`ab360new` → folder `public`)

---

## 1. Kondisi Implementasi Saat Ini

Sistem Absensi360 saat ini beroperasi dengan arsitektur **multi-page PWA statis** pada Firebase Hosting dan **Supabase** sebagai sumber kebenaran tunggal (*Single Source of Truth*) untuk autentikasi dan basis data:

- **Autentikasi & Otorisasi:** Setiap pengguna masuk melalui `index.html` menggunakan identifier (`admin`, `NIP`, atau `NIS` yang dipetakan ke `@mupa.local` di [supabase.js](file:///c:/Absensi360/public/js/supabase.js#L150-L158)) via Supabase Auth. Sesi diisolasi per tab menggunakan `sessionStorage` (`mupa_tab_id`). Guard halaman ([auth.js](file:///c:/Absensi360/public/js/auth.js#L89-L175), `L249-280`) memverifikasi JWT ke server dan membaca baris profil dari `public.profiles`.
- **Pemisahan Role Saat Ini:** Hanya terdapat tiga role statis di ENUM `user_role`: `'admin'`, `'guru'`, dan `'siswa'`. Belum ada konsep penugasan wali kelas maupun modul perizinan siswa.
- **Alur Presensi Berjalan:**
  1. Guru membuka sesi QR presensi per mata pelajaran & kelas di Dashboard Guru ([dashboard-guru.js](file:///c:/Absensi360/public/js/dashboard-guru.js#L539-L609)) → `DB.createSession()` menyimpan sesi ke `public.attendance_sessions` dengan durasi 5/10/15/30 menit dan token `QR-...`.
  2. Siswa memindai QR di Dashboard Siswa ([dashboard-siswa.js](file:///c:/Absensi360/public/js/dashboard-siswa.js#L188-L202)) → memanggil RPC `submit_presensi(p_token)` yang divalidasi di sisi database ([fix_submit_presensi_kelas.sql](file:///c:/Absensi360/supabase/fix_submit_presensi_kelas.sql#L117-L305)) → menyisipkan baris ke `public.attendance_records` dengan `UNIQUE(sesi_id, siswa_id)`.
- **Pusat Pemberitahuan Saat Ini:** Dashboard Siswa sudah memiliki panel `#panel-pengumuman` ([dashboard-siswa.html](file:///c:/Absensi360/public/dashboard-siswa.html#L482-L499)) berisi informasi statis jadwal presensi; belum terhubung ke tabel notifikasi atau pengumuman dinamis di database.

---

## 2. File HTML, CSS, dan JavaScript yang Berkaitan

### Halaman HTML (`public/`)
- [index.html](file:///c:/Absensi360/public/index.html) — Halaman login terpadu untuk Admin, Guru, dan Siswa.
- [dashboard-admin.html](file:///c:/Absensi360/public/dashboard-admin.html) — Kerangka minimal Dashboard Admin; seluruh shell di-render oleh `Layout.mount()`.
- [dashboard-guru.html](file:///c:/Absensi360/public/dashboard-guru.html) — Dashboard Guru (sidebar kiri `#sidebar-guru`, statistik 4 kartu, form `#form-buka-sesi`, kartu QR aktif `#qr-sesi-card`, riwayat `#section-riwayat-sesi`).
- [dashboard-siswa.html](file:///c:/Absensi360/public/dashboard-siswa.html) — Dashboard Siswa (sidebar kiri `#sidebar-siswa`, statistik presensi, `#area-presensi`, `#section-riwayat`, `#section-parkir`, dan `#panel-pengumuman`).

### CSS
- [css/theme.css](file:///c:/Absensi360/public/css/theme.css) — Token warna navy, `.mupa-card`, `.mupa-table`, `.mupa-input`, `.mupa-sidebar`, aturan `@media print`, serta konfigurasi Tailwind CDN inline pada masing-masing HTML dashboard.

### JavaScript (`public/js/` & Edge Functions)
- [js/config.js](file:///c:/Absensi360/public/js/config.js) — Konfigurasi publik Supabase, domain email virtual `@mupa.local`, koordinat sekolah, durasi QR (`[5, 10, 15, 30]`).
- [js/supabase.js](file:///c:/Absensi360/public/js/supabase.js) — Inisialisasi klien Supabase dengan isolasi sesi per tab (`sessionStorage`).
- [js/auth.js](file:///c:/Absensi360/public/js/auth.js) — `resolveSessionUser()`, `requireRole()`, `requireAuthAsync()`, `resolveKelasInfo()`, `normalizeRole()`.
- [js/db.js](file:///c:/Absensi360/public/js/db.js) — Seluruh helper Query/RPC (`listProfiles`, `getProfile`, `updateProfile`, `createUser`, `listKelas`, `listMapel`, `createSession`, `listSessionsByGuru`, `listSessionsForKelas`, `submitPresensi`, `listRecordsBySiswa/Tanggal/Range`, `logActivity`).
- [js/ui.js](file:///c:/Absensi360/public/js/ui.js) — `toast()`, `confirm()`, `statusBadge()`, `showLoading()`/`hideLoading()`, `avatarImg()`, `esc()`.
- [js/layout.js](file:///c:/Absensi360/public/js/layout.js) — Shell & navigasi sidebar Dashboard Admin (`NAV.admin`) serta komponen modal foto profil.
- [js/dashboard-admin.js](file:///c:/Absensi360/public/js/dashboard-admin.js) — Manajemen pengguna (Tambah/Edit Siswa & Guru), Master Data Jurusan, Kelas, Mapel, dan Rekap Presensi Harian/Bulanan/CSV.
- [js/dashboard-guru.js](file:///c:/Absensi360/public/js/dashboard-guru.js) — Pemilihan mapel/kelas/jurusan, pembuatan sesi QR, auto-refresh daftar hadir live (`4000 ms`), penutupan sesi, riwayat & export CSV guru.
- [js/dashboard-siswa.js](file:///c:/Absensi360/public/js/dashboard-siswa.js) — Scanner QR (`html5-qrcode`), validasi kelas, statistik & riwayat siswa, parkir & GPS, serta panel pemberitahuan.
- [supabase/functions/admin-users/index.ts](file:///c:/Absensi360/supabase/functions/admin-users/index.ts) — Edge Function `create` dan `delete` pengguna menggunakan `service_role` setelah memverifikasi caller Admin aktif.

---

## 3. Tabel Database dan Kolom yang Relevan

Berdasarkan [schema.sql](file:///c:/Absensi360/supabase/schema.sql), [complete_missing_tables.sql](file:///c:/Absensi360/supabase/complete_missing_tables.sql), dan [fix_submit_presensi_kelas.sql](file:///c:/Absensi360/supabase/fix_submit_presensi_kelas.sql):

| Tabel | Kolom Utama | Catatan Audit |
|---|---|---|
| `public.profiles` | `id (uuid PK -> auth.users)`, `role (user_role)`, `nama`, `nis (unique)`, `kelas`, `jurusan`, `subject_ids (text[])`, `status (user_status)`, `photo_url`, `created_at`, `updated_at` | `nis` menyimpan NIS siswa maupun NIP guru. Belum ada kolom penugasan wali kelas. |
| `public.kelas` | `id (text PK)`, `nama`, `tingkat`, `jurusan`, `rombel`, `created_at` | Master kelas (contoh ID `KLS-...`). Belum ada kolom `wali_kelas_id`. |
| `public.jurusan` | `kode (text PK)`, `nama`, `created_at` | Daftar kompetensi keahlian. |
| `public.mapel` | `id (text PK)`, `kode`, `nama`, `jurusan`, `created_at` | Master mata pelajaran (`kategori`/`status` di `db.js` punya fallback lokal bila kolom belum ada di Postgres). |
| `public.attendance_sessions` | `id (text PK)`, `token (unique)`, `guru_id (uuid FK)`, `guru_nama`, `mapel_id (FK)`, `mapel_nama`, `kelas_id (FK)`, `kelas_nama`, `jurusan`, `tanggal (date)`, `durasi_menit`, `status ('aktif'\|'ditutup'\|'expired')`, `dibuka_pada`, `expires_at`, `ditutup_pada`, `jumlah_hadir` | Sudah mengaitkan `guru_id`, `mapel_id`, dan `kelas_id`/`kelas_nama`. |
| `public.attendance_records` | `id (text PK)`, `sesi_id (text NOT NULL FK)`, `siswa_id (uuid NOT NULL FK)`, `siswa_nama`, `siswa_nis`, `kelas_id`, `kelas_nama`, `jurusan`, `mapel_id`, `mapel_nama`, `status ('hadir'\|'izin'\|'sakit'\|'alpa'\|'terlambat')`, `method`, `tanggal`, `jam`, `waktu_scan`, `catatan`, `UNIQUE(sesi_id, siswa_id)` | **`sesi_id` bersifat `NOT NULL`**, sehingga tidak bisa diisi izin harian tanpa sesi presensi! |
| `public.activity_log` | `id`, `actor_id`, `actor_nama`, `aksi`, `detail`, `created_at` | Siap digunakan ulang untuk audit trail persetujuan via `log_activity()`. |

---

## 4. Relasi Guru, Siswa, Kelas, Mapel, dan Sesi Pembelajaran

```
auth.users (id)
   └── 1:1 ── public.profiles (id, role, nis/nip, kelas, jurusan, subject_ids[])
                  │
                  ├── (Guru) subject_ids[] ──▶ public.mapel(id) [referensi array ID]
                  ├── (Guru) membuka 1:N ──▶ public.attendance_sessions (guru_id, mapel_id, kelas_id, tanggal, status)
                  ├── (Siswa) kelas / jurusan ──(resolve_kelas_info)──▶ public.kelas(id, nama)
                  └── (Siswa) memindai 1:N ──▶ public.attendance_records (sesi_id NOT NULL, siswa_id)
```

**Temuan Penting pada Relasi & Kode Eksisting:**
1. **Penyimpanan Kelas Siswa Belum Seragam:** `profiles.kelas` dapat berisi `kelas.nama` (mis. `"X RPL 1"`, disimpan oleh `dashboard-admin.js:443`) atau `kelas.id` (`"KLS-..."`). Fungsi database `resolve_kelas_info(p_raw, p_jurusan)` dan helper frontend `Auth.resolveKelasInfo()` sudah menangani resolusi ke `(kelas_id, kelas_nama)` secara aman.
2. **Bug pada Edit Guru Eksisting ([dashboard-admin.js](file:///c:/Absensi360/public/js/dashboard-admin.js#L620-L629)):**
   - Saat **Tambah Guru**, `DB.createUser()` mengirim `{ subjectIds, nip }` ke Edge Function `admin-users`, yang memetakannya ke kolom database `subject_ids` dan `nis`.
   - Saat **Edit Guru**, `saveUser()` langsung memanggil `DB.updateProfile(existing.id, payload)` dengan key `payload.subjectIds` dan `payload.nip` (bukan `subject_ids`), padahal `DB.updateProfile()` meneruskan objek langsung ke `.from('profiles').update(patch)`. Key `subjectIds` dan `nip` tidak ada di skema tabel `public.profiles`! Pemetaan edit guru perlu diperbaiki pada Tahap 1.

---

## 5. Kondisi RLS dan Keamanan Saat Ini

Seluruh tabel utama sudah mengaktifkan RLS:
- **`public.profiles`:**
  - `SELECT` (`p_profiles_select`): hanya pemilik baris (`id = auth.uid()`) atau `is_admin()`. **Konsekuensi:** Guru biasa maupun Wali Kelas saat ini **tidak bisa `SELECT` baris `profiles` milik siswa di kelasnya** secara langsung lewat PostgREST. Daftar siswa kelas tanggung jawab Wali Kelas nantinya harus dilayani lewat policy `SELECT` terbatas atau lebih aman via RPC `SECURITY DEFINER` yang memvalidasi status wali kelas aktif.
  - `UPDATE` (`p_profiles_update_self`, `p_profiles_update_admin`): trigger `trg_protect_profile_fields` (`protect_profile_fields()`) mengunci `role`, `status`, `nis` untuk non-admin, namun (sesuai temuan di [PROFILE_TRIGGER_SECURITY_FINDINGS.md](file:///c:/Absensi360/docs/PROFILE_TRIGGER_SECURITY_FINDINGS.md)) kolom `nama`, `kelas`, `jurusan`, `subject_ids` belum dikunci pada trigger jika REST API diakses langsung di luar UI.
- **`public.attendance_sessions`:**
  - `p_sesi_guru`: Guru (`current_role() = 'guru' AND guru_id = auth.uid()`) mengelola sesinya sendiri.
  - `p_sesi_admin`: Admin mengelola semua sesi.
  - `p_sesi_siswa_read` (telah diperbaiki di [fix_submit_presensi_kelas.sql](file:///c:/Absensi360/supabase/fix_submit_presensi_kelas.sql#L308-L334)): Siswa aktif hanya dapat membaca sesi yang cocok dengan kelasnya melalui `resolve_kelas_info()`.
- **`public.attendance_records`:**
  - Hanya memiliki policy `SELECT` (`p_rec_read`: siswa pemilik, guru pemilik sesi, dan Admin). Tidak ada policy `INSERT`/`UPDATE`/`DELETE` untuk klien; penulisan dikunci 100% lewat RPC `SECURITY DEFINER` (`submit_presensi`).
- **`public.kelas`, `public.jurusan`, `public.mapel`, `public.settings`:**
  - Semua user login (`auth.uid() IS NOT NULL`) boleh `SELECT`; hanya `is_admin()` yang boleh `INSERT`/`UPDATE`/`DELETE`.
- **Supabase Storage:** Pengecekan live sebelumnya (`GET /storage/v1/bucket`) mengembalikan `200 []` — belum ada bucket Storage yang aktif.

---

## 6. Fitur yang Sudah Tersedia dan Dapat Digunakan Kembali

1. **Infrastruktur Auth & Role Guard:** `Auth.requireRole()`, `Auth.resolveSessionUser()`, `Auth.resolveKelasInfo()`, dan isolasi sesi antar-tab di [supabase.js](file:///c:/Absensi360/public/js/supabase.js).
2. **Helper Resolusi Kelas Database:** `public.normalize_kelas_text()` dan `public.resolve_kelas_info()` di SQL ([fix_submit_presensi_kelas.sql](file:///c:/Absensi360/supabase/fix_submit_presensi_kelas.sql#L16-L114)) siap dipakai ulang di RLS maupun RPC baru agar pencocokan kelas siswa vs wali kelas vs sesi KBM bebas dari bug ID-vs-nama.
3. **Helper UI & Komponen Bersama:** `UI.toast()`, `UI.confirm()`, `UI.statusBadge()`, `UI.esc()`, `UI.formatTanggal()`, pola modal di [dashboard-admin.js](file:///c:/Absensi360/public/js/dashboard-admin.js) & [layout.js](file:///c:/Absensi360/public/js/layout.js), serta pipeline kompresi/pratinjau gambar di `layout.js` (bila memakai fallback kompresi bukti).
4. **Master Data & Form Guru/Siswa:** Dropdown `kelas`, `jurusan`, `mapel`, serta multi-select mata pelajaran guru pada `openUserModal()` Admin.
5. **Sesi Pembelajaran Aktif/Harian & Panel Pemberitahuan Siswa:** `DB.listSessionsForKelas()` (perlu disesuaikan pencocokan `kelas_id` + rentang tanggal hari ini), `DB.logActivity()`, dan panel `#panel-pengumuman` / `#list-pengumuman` di Dashboard Siswa.

---

## 7. Fitur yang Belum Tersedia

1. **Skema & Penugasan Wali Kelas:** Kolom/relasi wali kelas (`1 kelas = 1 wali kelas aktif`), UI pemilihan jenis penugasan (`Guru Mapel Biasa` vs `Guru Wali Kelas` + pilih kelas) di modal Tambah/Edit Guru Admin, serta validasi keunikan wali kelas aktif di server & UI.
2. **Hak Akses & Menu Wali Kelas di Dashboard Guru:** Deteksi penugasan wali kelas pada profil guru, daftar siswa kelas tanggung jawab, daftar pengajuan izin/sakit sekolah kelas tersebut, aksi setujui/tolak dengan catatan, riwayat keputusan, dan rekap presensi kelas perwalian.
3. **Modul Izin Pembelajaran (Siswa & Guru Mapel):** Tabel `public.izin_pembelajaran`, RPC pengajuan siswa & persetujuan guru pengampu sesi, menu & form Izin Pembelajaran + riwayat di Dashboard Siswa, daftar pengajuan masuk & riwayat persetujuan di Dashboard Guru (untuk guru mapel biasa maupun wali kelas).
4. **Modul Izin & Sakit Sekolah (Siswa & Wali Kelas):** Tabel `public.izin_sekolah`, RPC pengajuan rentang tanggal siswa (anti-bentrok & anti-duplikasi) dan persetujuan wali kelas, penyimpanan bukti pengajuan (Storage privat atau alternatif disetujui), menu Pengajuan Izin/Sakit & Riwayat Pengajuan + integrasi informasi ke `#panel-pengumuman` di Dashboard Siswa.
5. **Monitoring & Rekap Admin:** Bagian monitoring pengajuan izin pembelajaran dan izin/sakit sekolah (filter kelas, status, periode) serta daftar guru beserta kelas perwalian di Dashboard Admin.
6. **Integrasi Rekap Presensi:** Penggabungan status `izin`/`sakit` yang disetujui ke tampilan Rekap Presensi tanpa menduplikasi atau merusak `attendance_records`.

---

## 8. Potensi Konflik dengan Sistem Presensi Saat Ini

1. **Konflik `attendance_records.sesi_id NOT NULL` vs Izin/Sakit Harian:**
   - Tabel `attendance_records` mewajibkan `sesi_id NOT NULL REFERENCES attendance_sessions(id)`. Jika persetujuan izin/sakit sekolah mencoba melakukan `INSERT` ke `attendance_records` tanpa `sesi_id`, PostgreSQL akan menolak (constraint error). Jika membuat sesi dummy di `attendance_sessions`, maka metrik jumlah sesi Guru, `Riwayat Sesi Guru`, dan logika sesi aktif akan rusak.
   - **Pencegahan:** Jangan menyentuh `submit_presensi()` atau memaksa baris tanpa `sesi_id` ke `attendance_records`; simpan izin/sakit pada tabel tersendiri (`izin_sekolah`) lalu gabungkan di query/RPC Rekap Presensi.
2. **Konflik Durasi QR Sesi (5–30 Menit) vs Jam Pembelajaran (45–135 Menit):**
   - Sesi QR di `attendance_sessions` biasanya `expired` setelah 10 menit, padahal KBM di kelas masih berlangsung dan saat itulah siswa mungkin butuh izin meninggalkan kelas (ke UKS, toilet, OSIS, atau dispensasi).
   - **Pencegahan:** Pada RPC dan query Izin Pembelajaran, jangan mensyaratkan QR harus masih dapat di-scan (`expires_at > now()`), melainkan izinkan memilih sesi milik kelas siswa pada **tanggal hari ini (`Asia/Jakarta`)** yang berstatus `'aktif'` atau `'expired'` (berakhir QR-nya pada hari ini dan belum dibatalkan) — **namun** tetap pastikan `sesi.guru_id` benar-benar guru pengampu sesi tersebut. *(Perlu konfirmasi kebijakan batas waktu jam pelajaran).*
3. **Konflik Siswa Sudah Scan `hadir` QR lalu Mengajukan Izin/Sakit Sekolah di Hari yang Sama:**
   - Jika siswa sudah melakukan scan QR `hadir` pada suatu tanggal lalu mengajukan `izin`/`sakit` tidak masuk sekolah pada tanggal yang sama (atau sebaliknya), rekap harian menjadi ambigu.
   - **Pencegahan:** Pada RPC pengajuan & persetujuan `izin_sekolah`, cek apakah siswa sudah memiliki `attendance_records` berstatus `'hadir'`/`'terlambat'` di rentang tanggal tersebut (tolak pengajuan atau tandai bentrok secara eksplisit).
4. **Konflik Cache `DB.listProfiles()` vs Performa Admin:**
   - `DB.listProfiles()` baru saja dioptimasi untuk tidak menarik `photo_url`. Penambahan relasi wali kelas ke Admin tidak boleh mengembalikan `select('*')` pada daftar besar atau menyisipkan gambar bukti Base64 besar ke query daftar ringkasan.
5. **Konflik Sisa `localStorage` Legacy pada `dashboard-guru.js` & `dashboard-siswa.js`:**
   - Di `dashboard-guru.js`, `UserStore` / `AttendanceStore` masih menyimpan fallback `localStorage`. Fitur wali kelas dan perizinan baru **tidak boleh** membaca atau menulis hak akses dari `localStorage` karena mudah dimanipulasi di browser; seluruh status wali kelas dan keputusan izin wajib berasal dari Supabase Auth + RLS + RPC.

---

## 9. Rancangan Struktur Database yang Direkomendasikan

Seluruh rancangan berikut mempertahankan 100% tabel & constraint yang ada tanpa mengubah `submit_presensi` maupun data akun eksisting.

### A. Penugasan Wali Kelas — Penambahan Kolom pada `public.kelas` (atau Tabel Relasi)
Menambahkan kolom pada `public.kelas` adalah opsi paling minimal dan kuat secara struktural karena menjamin **1 kelas maksimal 1 wali kelas**:

```sql
ALTER TABLE public.kelas
  ADD COLUMN IF NOT EXISTS wali_kelas_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;

-- Opsional bila 1 guru maksimal mengampu 1 kelas perwalian aktif:
CREATE UNIQUE INDEX IF NOT EXISTS idx_kelas_wali_unique
  ON public.kelas(wali_kelas_id)
  WHERE wali_kelas_id IS NOT NULL;
```

- **Keunggulan:** Tidak mengubah `profiles.role` (`role` tetap `'guru'`), tidak mengubah Edge Function pembuatan akun Admin secara besar-besaran, mudah di-edit kapan saja oleh Admin, dan langsung terbaca di Master `Data Kelas` maupun UI `Edit Guru`.
- **Validasi Server:** Tambahkan trigger `BEFORE INSERT OR UPDATE OF wali_kelas_id ON public.kelas` (hanya `is_admin()`, dan memvalidasi target `profiles.role = 'guru'` serta `profiles.status = 'aktif'`).

### B. Tabel `public.izin_pembelajaran` (Izin Meninggalkan Kelas saat KBM)

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | `text PRIMARY KEY` | Format `'IZP-' || timestamp || rand` |
| `siswa_id` | `uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | Pemilik pengajuan (`auth.uid()`) |
| `siswa_nama`, `siswa_nis` | `text` | Snapshot identitas saat pengajuan |
| `kelas_id`, `kelas_nama` | `text` | Hasil resolusi kelas siswa |
| `sesi_id` | `text NOT NULL REFERENCES public.attendance_sessions(id) ON DELETE CASCADE` | Sesi KBM spesifik yang sedang berlangsung |
| `guru_id` | `uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | Diisi paksa dari `sesi.guru_id` oleh RPC (bukan dari browser) |
| `guru_nama`, `mapel_id`, `mapel_nama` | `text` | Snapshot guru & mapel sesi |
| `tanggal` | `date NOT NULL` | Tanggal KBM (WIB) |
| `alasan` | `text NOT NULL` | Alasan meninggalkan kelas (wajib, min. 5 karakter, dibatasi mis. 500 karakter) |
| `jam_keluar` | `timestamptz NOT NULL DEFAULT now()` | Waktu pengajuan diajukan |
| `perkiraan_kembali` | `text` | Opsional (mis. 10 menit / keterangan) |
| `status` | `text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','disetujui','ditolak'))` | Status pengajuan |
| `catatan_guru` | `text` | Alasan/catatan keputusan guru mapel |
| `decided_by` | `uuid REFERENCES public.profiles(id)` | Diisi oleh server (`auth.uid()`) saat diputuskan |
| `decided_at`, `created_at`, `updated_at` | `timestamptz` | Timestamp keputusan & audit |

- **Constraint anti-duplikat:** Partial unique index `UNIQUE (sesi_id, siswa_id) WHERE status = 'pending'` agar siswa tidak spam pengajuan pending di sesi yang sama.

### C. Tabel `public.izin_sekolah` (Izin & Sakit Tidak Masuk Sekolah)

| Kolom | Tipe | Keterangan |
|---|---|---|
| `id` | `text PRIMARY KEY` | Format `'IZS-' || timestamp || rand` |
| `siswa_id` | `uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE` | Pemilik pengajuan (`auth.uid()`) |
| `siswa_nama`, `siswa_nis` | `text` | Snapshot identitas |
| `kelas_id`, `kelas_nama`, `jurusan` | `text` | Diisi dari `resolve_kelas_info()` oleh server |
| `wali_kelas_id` | `uuid REFERENCES public.profiles(id) ON DELETE SET NULL` | Diisi oleh server dari `kelas.wali_kelas_id` saat pengajuan (tetap juga divalidasi live terhadap `kelas.wali_kelas_id` saat approval agar guru yang sudah dicabut penugasannya tidak bisa menyetujui!) |
| `jenis` | `text NOT NULL CHECK (jenis IN ('izin','sakit'))` | Jenis ketidakhadiran |
| `tanggal_mulai` | `date NOT NULL` | Awal izin/sakit |
| `tanggal_selesai` | `date NOT NULL CHECK (tanggal_selesai >= tanggal_mulai)` | Akhir izin/sakit |
| `alasan` | `text NOT NULL` | Keterangan izin/sakit |
| `bukti_path` / `bukti_url` | `text` | Path objek di bucket privat `izin-bukti` (atau Data URL terkompres sesuai keputusan) |
| `status` | `text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','disetujui','ditolak'))` | Status pengajuan |
| `catatan_keputusan` | `text` | Catatan dari wali kelas/admin |
| `decided_by` | `uuid REFERENCES public.profiles(id)` | `auth.uid()` pemutus |
| `decided_at`, `created_at`, `updated_at` | `timestamptz` | Audit timestamp |

### D. Kebijakan RLS & RPC `SECURITY DEFINER` yang Direkomendasikan
- **Prinsip Utama:** Jangan berikan izin `INSERT` atau `UPDATE` langsung lewat REST API ke tabel `izin_pembelajaran` / `izin_sekolah` untuk `siswa` maupun `guru`! Gunakan RLS `SELECT` yang ketat + seluruh operasi tulis melalui **RPC `SECURITY DEFINER`** dengan `REVOKE ALL FROM PUBLIC, anon` dan `GRANT EXECUTE TO authenticated`:
  1. **RLS `SELECT` `izin_pembelajaran`:** `siswa_id = auth.uid()` OR `guru_id = auth.uid()` OR `is_admin()`.
  2. **RLS `SELECT` `izin_sekolah`:** `siswa_id = auth.uid()` OR `is_admin()` OR `(current_role() = 'guru' AND EXISTS (SELECT 1 FROM public.kelas k WHERE k.id = izin_sekolah.kelas_id AND k.wali_kelas_id = auth.uid()))`.
  3. **RPC `ajukan_izin_pembelajaran(p_sesi_id, p_alasan, p_perkiraan_kembali)`:** Validasi role `siswa` + `status='aktif'`, sesi tanggal hari ini & kelas cocok via `resolve_kelas_info()`, cek anti-pending ganda, isi `guru_id` dari `attendance_sessions`.
  4. **RPC `proses_izin_pembelajaran(p_izin_id, p_keputusan, p_catatan)`:** Lock row `FOR UPDATE`, validasi `current_role()='guru'`, `v_izin.guru_id = auth.uid()`, `status = 'pending'` (tidak bisa ubah keputusan final), update status ke `'disetujui'`/`'ditolak'` + catat `activity_log`.
  5. **RPC `ajukan_izin_sekolah(p_jenis, p_tanggal_mulai, p_tanggal_selesai, p_alasan, p_bukti)`:** Validasi role `siswa` + `status='aktif'`, resolusi kelas & `wali_kelas_id` aktif, tolak rentang tanggal tidak valid / bentrok dengan pengajuan `pending`/`disetujui` di tanggal tumpang-tindih atau jika siswa sudah `hadir` QR di tanggal tersebut.
  6. **RPC `proses_izin_sekolah(p_izin_id, p_keputusan, p_catatan)`:** Lock row `FOR UPDATE`, validasi `current_role()='guru'`, pastikan pemanggil saat ini adalah `wali_kelas_id` **aktif** untuk `kelas_id` pengajuan tersebut (`SELECT 1 FROM public.kelas WHERE id = v_izin.kelas_id AND wali_kelas_id = auth.uid()`), pastikan `status = 'pending'`, cek tidak ada `attendance_records` `hadir` yang bentrok, simpan keputusan + catat `activity_log`.
  7. **RPC `get_wali_kelas_summary()` / `get_wali_kelas_students()` / `get_wali_kelas_rekap(p_from, p_to)`:** Hanya mengembalikan daftar siswa & rekap milik kelas yang `wali_kelas_id = auth.uid()`.
  8. **RPC Rekap Admin Terintegrasi (`get_rekap_presensi_terpadu`):** Menggabungkan catatan QR `attendance_records` dengan hari `izin`/`sakit` `disetujui` dari `izin_sekolah` (diekspansi per hari antara `tanggal_mulai..tanggal_selesai` tanpa duplikasi `(siswa_id, tanggal)`).

---

## 10. Rancangan Alur Persetujuan

### Alur 1: Izin Pembelajaran (Siswa → Guru Mapel Pengampu Sesi)
```
Siswa pilih sesi kelasnya hari ini + tulis alasan
   │
   ▼  RPC ajukan_izin_pembelajaran()
   ├─ Tolak jika: bukan siswa aktif / sesi bukan kelas siswa / sesi bukan hari ini / masih ada pending sesi sama
   └─ Simpan status = 'pending' (attendance_records TIDAK berubah)
          │
          ▼  Guru Pengampu (guru_id sesi) melihat di Dashboard Guru -> Izin Pembelajaran
          ├─ Guru lain / Siswa lain: DITOLAK oleh RLS SELECT & RPC FOR UPDATE
          └─ Guru Pengampu memilih Setujui / Tolak + catatan
                 │
                 ▼  RPC proses_izin_pembelajaran()
                 └─ Status menjadi 'disetujui' atau 'ditolak' (final) + tampil di riwayat & panel pemberitahuan Siswa
```

### Alur 2: Izin & Sakit Sekolah (Siswa → Wali Kelas Tanggung Jawab)
```
Siswa pilih jenis (Izin/Sakit), rentang tanggal, alasan, bukti (opsional)
   │
   ▼  RPC ajukan_izin_sekolah()
   ├─ Tolak jika: kelas belum punya wali kelas / tanggal bentrok pending atau disetujui / sudah hadir QR di tgl tsb
   └─ Simpan status = 'pending' (TIDAK masuk ke rekap presensi)
          │
          ▼  Wali Kelas aktif kelas tersebut melihat di Menu Wali Kelas (Dashboard Guru)
          ├─ Guru Mapel Biasa / Wali Kelas Lain: DITOLAK oleh RLS & RPC
          └─ Wali Kelas memilih Setujui / Tolak + catatan
                 │
                 ▼  RPC proses_izin_sekolah()
                 ├─ Jika 'ditolak'  -> tersimpan di riwayat, tidak mengubah rekap presensi
                 └─ Jika 'disetujui' -> tersimpan final; otomatis terbaca di Rekap Presensi Terpadu & Panel Siswa
```

---

## 11. Rancangan Perubahan Masing-Masing Dashboard (Tetap 3 Dashboard)

### A. Dashboard Admin (`public/js/layout.js`, `public/js/dashboard-admin.js`)
- **Navigasi Sidebar (`NAV.admin` di `layout.js`):** Tambah tautan ke `#walikelas` ("Wali Kelas") dan `#perizinan` ("Monitoring Izin") — atau integrasikan terstruktur di bawah `#rekap`.
- **Form Tambah & Edit Guru (`openUserModal('guru', existing)`):**
  - Tambahkan kontrol **"Jenis Penugasan Guru"**:
    - `Guru Mapel Biasa`
    - `Guru Wali Kelas`
  - Jika memilih `Guru Wali Kelas`, tampilkan dropdown **"Kelas Tanggung Jawab"** (daftar kelas dari `state.kelas`, menandai kelas yang sudah terisi wali kelas lain; menolak bila mencoba mengambil kelas yang sudah punya wali kelas aktif tanpa memindahkan terlebih dahulu).
  - Tetap pertahankan multi-select mata pelajaran (`subject_ids`) dan perbaiki payload Edit Guru agar mengirim `subject_ids` (snake_case) secara benar.
  - Perbarui `dashboard-admin.js:272` & tabel Guru agar menampilkan badge *"Wali Kelas: [Nama Kelas]"* beserta daftar mapel.
- **Section Pengaturan & Daftar Wali Kelas:** Tabel ringkas pemetaan setiap kelas ↔ wali kelas aktif + tombol cepat *Tetapkan / Ganti / Lepas Wali Kelas*.
- **Section Monitoring Perizinan (Read/Audit & Filter):**
  - Tab/sub-panel **Izin & Sakit Sekolah** dan **Izin Pembelajaran**, dilengkapi filter `Kelas`, `Status` (`Semua/Pending/Disetujui/Ditolak`), dan rentang tanggal, serta ringkasan jumlah per status.
- **Section Rekap Presensi:** Gunakan RPC terpadu agar pengajuan `izin`/`sakit` yang `disetujui` tampil rapi di tabel harian/bulanan & export CSV tanpa duplikasi.

### B. Dashboard Guru (`public/dashboard-guru.html`, `public/js/dashboard-guru.js`)
Tetap **satu halaman `dashboard-guru.html`**. Sidebar menampilkan badge peran aktual (`Guru Pengampu` atau `Guru Mapel • Wali Kelas [Nama Kelas]`).
- **Fitur Semua Guru (Guru Mapel Biasa & Wali Kelas):**
  - Pertahankan seluruh section & fungsi QR Presensi, Daftar Hadir Live, dan Riwayat Sesi tanpa perubahan alur.
  - Tambah menu sidebar **Izin Pembelajaran** (`#section-izin-pembelajaran`) berisi daftar pengajuan masuk untuk sesi yang diajarkan oleh guru tersebut (antrean `Pending` di atas + riwayat keputusan di bawah) beserta tombol **Setujui** / **Tolak** dengan input catatan.
- **Fitur Tambahan Khusus Guru Wali Kelas (Tampil dinamis HANYA jika `kelas.wali_kelas_id = guru.id`, serta dikawal oleh RLS/RPC di backend):**
  - Tambah menu sidebar **Panel Wali Kelas** (`#section-wali-kelas`) berisi:
    1. **Daftar Siswa Kelas Tanggung Jawab** (Nama, NIS, Status Aktif, foto/inisial).
    2. **Antrean Pengajuan Izin & Sakit Sekolah** (jenis, rentang tanggal, alasan, tautan/pratinjau bukti, tombol Setujui/Tolak + catatan).
    3. **Riwayat Keputusan Wali Kelas** (filter status/bulan).
    4. **Rekap Presensi Kelas Tanggung Jawab** (Harian/Bulanan + Export CSV khusus kelas perwaliannya).

### C. Dashboard Siswa (`public/dashboard-siswa.html`, `public/js/dashboard-siswa.js`)
Tetap **satu halaman `dashboard-siswa.html`**:
- **Navigasi Sidebar:** Tambah 2 item menu terstruktur di antara `Riwayat Presensi` dan `Parkir & GPS`:
  - `Izin Pembelajaran` (`#section-izin-pembelajaran`)
  - `Izin & Sakit` (`#section-izin-sekolah` — memuat form pengajuan + daftar Riwayat Pengajuan)
- **Section Izin Pembelajaran:** Dropdown otomatis memuat sesi pembelajaran hari ini yang relevan dengan kelas siswa (`listSessionsForKelasToday()`), textarea alasan + perkiraan kembali opsional, tombol kirim, serta daftar status (`Menunggu` / `Disetujui` / `Ditolak` + catatan guru).
- **Section Pengajuan Izin & Sakit + Riwayat Pengajuan:** Pilihan jenis (`Izin` / `Sakit`), input `Tanggal Mulai` & `Tanggal Selesai`, textarea alasan, input file bukti opsional (validasi format & ukuran), tombol kirim, serta tabel/kartu mobile riwayat status pengajuan yang bisa disaring berdasarkan jenis/status.
- **Integrasi Pusat Pemberitahuan yang Sudah Ada (`#panel-pengumuman` / `#list-pengumuman`):**
  - Status pengajuan terbaru yang sudah diputuskan (`Disetujui`/`Ditolak` dalam beberapa hari terakhir) ditampilkan sebagai item notifikasi pada `#list-pengumuman` yang sudah ada agar siswa langsung melihat keputusan guru/wali kelas tanpa membuat panel pengumuman duplikat.

---

## 12. Urutan Implementasi Bertahap (Rencana Eksekusi)

1. **Tahap 1 — Penugasan Guru dan Wali Kelas**
   - Migrasi SQL: tambah `kelas.wali_kelas_id` + partial unique index + trigger validasi Admin & guru aktif + RPC `assign_wali_kelas` / `get_guru_wali_status` + perbaikan penguncian trigger `protect_profile_fields()`.
   - Frontend: perbaiki bug edit `subject_ids` Guru di `dashboard-admin.js`, tambahkan opsi *Guru Mapel Biasa* vs *Guru Wali Kelas* + pilih kelas di form Tambah/Edit Guru, tambah ringkasan daftar Wali Kelas di Admin, dan tampilkan identitas wali kelas pada Dashboard Guru.
2. **Tahap 2 — Pengajuan Izin Pembelajaran kepada Guru Mapel**
   - Migrasi SQL: tabel `public.izin_pembelajaran`, index, RLS `SELECT`, RPC `ajukan_izin_pembelajaran()`, `proses_izin_pembelajaran()`, dan `list_sesi_izin_siswa()`.
   - Frontend: fungsi `DB` baru, section `#section-izin-pembelajaran` di Dashboard Siswa & Dashboard Guru (termasuk riwayat keputusan).
3. **Tahap 3 — Pengajuan Izin dan Sakit kepada Wali Kelas**
   - Migrasi SQL: tabel `public.izin_sekolah`, setup bucket privat `izin-bukti` (atau mekanisme bukti yang disetujui) + RLS, RPC `ajukan_izin_sekolah()`, `proses_izin_sekolah()`, `get_wali_kelas_students()`, `get_wali_kelas_summary()`.
   - Frontend: menu & section Pengajuan Izin/Sakit + Riwayat di Dashboard Siswa, serta Panel Wali Kelas di Dashboard Guru (daftar siswa, antrean approval, riwayat keputusan).
4. **Tahap 4 — Integrasi Dashboard Admin, Guru, dan Siswa**
   - Integrasi tampilan notifikasi status keputusan izin ke `#list-pengumuman` yang sudah ada di Dashboard Siswa.
   - Penambahan section Monitoring Izin Pembelajaran & Izin/Sakit Sekolah di Dashboard Admin dengan filter kelas, status, dan periode.
5. **Tahap 5 — Integrasi Rekap Presensi dan Pengujian Menyeluruh**
   - Buat RPC Rekap Presensi Terpadu (menggabungkan QR `attendance_records` + `izin_sekolah` disetujui tanpa duplikasi) untuk Admin & Rekap Kelas Wali Kelas + Export CSV.
   - Uji E2E seluruh skenario: Guru Mapel biasa vs Wali Kelas, lintas kelas, lintas guru, konflik tanggal, pengajuan ganda, pending tidak mengubah rekap, approved tampil di rekap, serta regresi QR, GPS, Audio, PWA, dan Foto Profil.
6. **Tahap 6 — Audit Keamanan dan Persiapan Deployment**
   - Audit ulang seluruh RLS, trigger, RPC `SECURITY DEFINER` (`search_path`), Storage policy, dan uji isolasi hak akses antar-role sebelum deployment ke Firebase Hosting dan Supabase produksi.

---

## 13. Daftar Risiko dan Cara Pencegahannya

| No | Risiko | Dampak | Cara Pencegahan |
|---|---|---|---|
| 1 | Manipulasi role/UID/status persetujuan melalui DevTools/REST API langsung | Siswa menyetujui izin sendiri atau guru mapel lain menyetujui izin kelas lain | Larang `INSERT`/`UPDATE` langsung via RLS pada `izin_*`; seluruh mutasi wajib lewat RPC `SECURITY DEFINER` yang memverifikasi `auth.uid()`, `profiles.role`, `profiles.status`, `sesi.guru_id`, dan `kelas.wali_kelas_id` aktif secara langsung dari DB. |
| 2 | Bentrok status pada `attendance_records` atau gagal insert karena `sesi_id NOT NULL` | Error presensi, jumlah sesi Guru tercemar, atau catatan ganda di rekap | Pertahankan `attendance_records` khusus sesi QR; simpan izin/sakit sekolah di tabel terpisah `izin_sekolah` lalu gabungkan saat query/RPC rekap dengan deduplikasi `(siswa_id, tanggal)`. |
| 3 | Dua guru menjadi wali kelas pada kelas yang sama atau guru nonaktif masih bisa menyetujui izin | Dualisme otoritas wali kelas dan celah akses eks-wali kelas | Kolom tunggal `kelas.wali_kelas_id` menjamin maks. 1 wali kelas per kelas; RPC `proses_izin_sekolah` wajib mengecek `kelas.wali_kelas_id = auth.uid()` **dan** `profiles.status = 'aktif'` saat tombol diproses (bukan sekadar mengandalkan snapshot `izin_sekolah.wali_kelas_id`). |
| 4 | Spam / duplikasi pengajuan atau rentang tanggal bertumpuk | Antrean persetujuan penuh dan rekap terhitung ganda | Partial unique index pada `izin_pembelajaran (sesi_id, siswa_id) WHERE status = 'pending'` serta pengecekan overlap tanggal (`<=`/`>=`) di RPC `ajukan_izin_sekolah()`. |
| 5 | Bukti foto ukuran besar membebani database Postgres | Rekap/list menjadi lambat seperti kasus `listProfiles()` `photo_url` | Prioritaskan bucket privat Supabase Storage `izin-bukti` dengan limit ukuran/MIME server dan signed URL; jangan sertakan blob gambar pada query listing massal. |
| 6 | Bug `edit` guru eksisting di `dashboard-admin.js` (`subjectIds`/`nip` tidak tersimpan ke `subject_ids`) | Admin gagal mengubah mata pelajaran sekaligus gagal menetapkan wali kelas | Perbaiki mapping `saveUser()` (`subject_ids`) pada Tahap 1 dan uji create + edit guru secara menyeluruh. |
| 7 | Perubahan fitur mengganggu presensi QR, GPS, PWA, atau isolasi sesi per-tab | Gangguan operasional absensi harian sekolah | Pisahkan skrip & tabel baru tanpa menyentuh `submit_presensi()`, `supabase.js`, `sw.js` (kecuali bila menambah file JS baru ke `APP_SHELL`), atau modul GPS/parkir; jalankan seluruh test suite regresi di setiap tahap. |

---

## 14. Daftar Pengujian yang Diperlukan

1. **Penugasan Wali Kelas (Tahap 1):**
   - Admin tambah guru sebagai *Guru Mapel Biasa* (`wali_kelas_id = null`) dan sebagai *Guru Wali Kelas* (dengan 1 kelas + multi mapel).
   - Admin edit guru: mengubah mapel biasa → wali kelas, mengganti kelas tanggung jawab, dan mencabut status wali kelas.
   - Penolakan di UI & DB jika mencoba menugaskan 2 wali kelas pada kelas yang sama atau menugaskan non-guru sebagai wali kelas.
2. **Izin Pembelajaran (Tahap 2):**
   - Siswa melihat hanya sesi milik kelasnya pada hari tersebut dan berhasil mengajukan izin meninggalkan kelas.
   - Siswa ditolak mengajukan izin pada sesi kelas lain atau membuat 2 pengajuan `pending` pada sesi yang sama.
   - Pengajuan `pending` tidak mengubah `attendance_records`.
   - Guru pengampu sesi menyetujui/menolak; guru mapel lain dan siswa ditolak saat mencoba mengubah status (uji UI maupun panggilan RPC langsung).
   - Pengajuan yang sudah `disetujui`/`ditolak` bersifat final (tidak bisa diubah lagi oleh siswa maupun guru).
3. **Izin & Sakit Sekolah (Tahap 3):**
   - Siswa mengajukan `izin` dan `sakit` (1 hari dan rentang beberapa hari) beserta lampiran bukti opsional.
   - Penolakan pengajuan jika rentang tanggal bertumpuk dengan pengajuan aktif lain, tanggal terbalik, atau siswa sudah tercatat `hadir` QR pada tanggal tersebut.
   - Wali kelas kelas terkait dapat melihat daftar siswa kelasnya, menyetujui/menolak dengan catatan, dan melihat riwayat keputusan.
   - Guru mapel biasa atau wali kelas kelas lain ditolak mengakses siswa maupun menyetujui izin kelas tersebut (uji RLS + RPC).
4. **Dashboard Terpadu, Pemberitahuan, & Rekap (Tahap 4–5):**
   - Tidak ada dashboard keempat; Guru biasa tidak melihat menu Wali Kelas; Guru Wali Kelas melihat fitur mengajar + menu Wali Kelas.
   - Keputusan izin muncul pada panel `#panel-pengumuman` / `#list-pengumuman` Dashboard Siswa yang sudah ada.
   - Dashboard Admin memantau seluruh izin sekolah & izin pembelajaran dengan filter kelas/status/periode, dan Rekap Presensi Terpadu menampilkan `hadir` QR + `izin`/`sakit` disetujui tanpa duplikasi.
5. **Regresi & Tampilan Lintas Perangkat (Tahap 5–6):**
   - Verifikasi Chrome desktop, tablet, dan mobile (0px horizontal overflow).
   - Seluruh regresi fitur lama (`QR Presensi`, `GPS/Parkir`, `Audio`, `Role Scan`, `Isolasi Tab`, `Header/QR Guru`, `PWA`, `Foto Profil Sidebar`) lulus tanpa error konsol.

---

## 15. Keputusan Tambahan yang Diperlukan Sebelum Implementasi

Mohon konfirmasi atas 5 poin kebijakan berikut sebelum memulai **Tahap 1**:

1. **Batas Penugasan Wali Kelas per Guru:** Apakah **1 guru maksimal hanya menjadi wali kelas dari 1 kelas aktif** (selain aturan wajib *1 kelas = 1 wali kelas aktif*)? *(Rekomendasi: Ya, 1 guru maks. 1 kelas perwalian).*
2. **Batas Waktu Pengajuan Izin Pembelajaran:** Karena token QR sesi hanya aktif 5–30 menit sementara KBM berlangsung lebih lama, apakah siswa boleh mengajukan Izin Pembelajaran **selama sesi pada tanggal hari ini** (status `'aktif'` maupun `'expired'` QR-nya pada hari yang sama), atau hanya saat status sesi QR `'aktif'`? *(Rekomendasi: Sesi kelas siswa pada tanggal hari ini selama jam pelajaran masih berlangsung, mis. tidak dibatasi hanya saat QR masih menyala).*
3. **Mekanisme Penyimpanan Bukti Izin/Sakit Sekolah:** Apakah Anda menyetujui pembuatan **bucket privat Supabase Storage (`izin-bukti`)** dengan RLS per UID pada Tahap 3, atau sementara menggunakan unggahan gambar terkompres di kolom tabel DB? *(Rekomendasi: Bucket privat Supabase Storage `izin-bukti`).*
4. **Aturan Bentrok Hadir QR vs Izin/Sakit Sekolah:** Jika siswa sudah melakukan scan QR `hadir` pada suatu hari, apakah pengajuan `izin`/`sakit` tidak masuk sekolah pada tanggal tersebut **ditolak otomatis** oleh sistem? *(Rekomendasi: Ya, tolak untuk mencegah kontradiksi data).*
5. **Wewenang Admin terhadap Persetujuan Izin:** Apakah Admin hanya berperan untuk **monitoring & rekap** seluruh pengajuan izin, atau juga diizinkan memutus izin/sakit sekolah bila wali kelas sedang berhalangan? *(Rekomendasi: Monitoring + rekap secara default; opsi override Admin dapat ditambahkan hanya bila diminta).*
