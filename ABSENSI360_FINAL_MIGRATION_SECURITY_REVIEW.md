# FINAL SECURITY REVIEW — MIGRASI WALI KELAS & FITUR IZIN ABSENSI360

**Tanggal Review:** 23 Desember 2026  
**Proyek:** `C:\Absensi360`  
**Target Produksi:** Supabase Project `pxgpwmseazppgrtnxxfh`  
**File yang Diaudit:**
1. [supabase/tahap1_wali_kelas.sql](file:///C:/Absensi360/supabase/tahap1_wali_kelas.sql) (304 baris)
2. [supabase/fitur_izin.sql](file:///C:/Absensi360/supabase/fitur_izin.sql) (974 baris)

**Catatan Kondisi:** Sesuai keputusan pengguna, audit ini disusun dengan asumsi migrasi akan dijalankan manual tanpa backup database terlebih dahulu, sehingga seluruh pernyataan DDL/DML/hak akses diperiksa baris demi baris untuk meminimalkan risiko pada database produksi.

---

## Kesimpulan Akhir

**AMAN DENGAN RISIKO TERKONTROL**

Kedua skrip SQL berjalan atomik dalam transaksi `BEGIN; ... COMMIT;`, tidak mengandung perintah destruktif (`DROP TABLE`, `DROP INDEX`, `DELETE`, `TRUNCATE`), tidak mengubah data pengguna, akun Admin, maupun tabel presensi lama (`attendance_records`, `attendance_sessions`, `submit_presensi`), serta mengaktifkan RLS `SELECT`-only dan RPC `SECURITY DEFINER` dengan `SET search_path = ''`. Risiko operasional yang tersisa bersifat terkendali (lock metadata singkat pada `public.kelas` & `public.profiles` saat eksekusi `tahap1_wali_kelas.sql`, serta pentingnya target project yang tepat di SQL Editor).

---

## 1. Inventaris Lengkap Pernyataan SQL & Dampaknya

### A. `supabase/tahap1_wali_kelas.sql`

| Jenis Perintah | Baris | Objek / Target | Dampak terhadap Database yang Sudah Berjalan |
|---|---|---|---|
| `BEGIN;` / `COMMIT;` | L15, L304 | Transaksi | Seluruh perubahan bersifat all-or-nothing (rollback otomatis jika ada error). |
| `ALTER TABLE` | L18–19 | `public.kelas ADD COLUMN IF NOT EXISTS wali_kelas_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL` | Menambah 1 kolom nullable (`DEFAULT NULL`) tanpa menulis ulang baris lama. Data kelas lama tetap utuh. Memerlukan lock `ACCESS EXCLUSIVE` singkat pada `public.kelas`. |
| `CREATE INDEX` (Unique Partial) | L22–24 | `idx_kelas_wali_unique ON public.kelas (wali_kelas_id) WHERE wali_kelas_id IS NOT NULL` | Memastikan 1 guru maksimal 1 kelas wali aktif. Karena seluruh data awal `NULL`, tidak ada konflik data lama. |
| `CREATE INDEX` | L26–27 | `idx_kelas_wali_lookup ON public.kelas (wali_kelas_id)` | Index pencarian standar pada kolom baru; aman & non-destruktif. |
| `CREATE OR REPLACE FUNCTION` | L30–105 | `public.validate_kelas_wali_kelas()` | Trigger function baru (`SECURITY DEFINER`, `SET search_path = ''`). Jika `wali_kelas_id` tidak berubah saat `UPDATE` (L44), langsung `RETURN NEW;` sehingga edit nama/jurusan kelas lama tetap berjalan normal. |
| `DROP TRIGGER IF EXISTS` | L107 | `trg_validate_kelas_wali_kelas ON public.kelas` | Idempoten; hanya menghapus trigger dengan nama baru tersebut jika pernah ada, tidak menyentuh trigger tabel lain. |
| `CREATE TRIGGER` | L108–111 | `trg_validate_kelas_wali_kelas BEFORE INSERT OR UPDATE OF wali_kelas_id ON public.kelas` | Memvalidasi perubahan `wali_kelas_id` saja (Admin aktif, backend internal, atau pembersihan FK/guru nonaktif). Lock `SHARE ROW EXCLUSIVE` singkat pada `public.kelas`. |
| `CREATE OR REPLACE FUNCTION` | L114–127 | `public.sync_wali_kelas_on_profile_change()` | Trigger function baru (`SECURITY DEFINER`, `SET search_path = ''`). Hanya membersihkan `kelas.wali_kelas_id` jika role/status guru berubah menjadi non-guru/nonaktif. |
| `UPDATE` (dalam fungsi trigger) | L122–124 | `public.kelas SET wali_kelas_id = NULL WHERE wali_kelas_id = NEW.id` | Hanya dieksekusi di masa depan saat akun guru yang menjabat wali kelas dinonaktifkan/diubah rolenya. Tidak mengubah data lain maupun akun Admin. |
| `DROP TRIGGER IF EXISTS` | L129 | `trg_sync_wali_kelas_on_profile ON public.profiles` | Idempoten; tidak menyentuh `trg_profiles_touch`, `trg_protect_profile_fields`, atau `on_auth_user_created`. |
| `CREATE TRIGGER` | L130–133 | `trg_sync_wali_kelas_on_profile AFTER UPDATE OF role, status ON public.profiles` | **Risiko operasional ringan:** `CREATE TRIGGER` pada `public.profiles` meminta lock `SHARE ROW EXCLUSIVE` sesaat. Bila ada query panjang yang belum selesai di `profiles`, lock ini bisa mengantre dan menahan sejenak query profil/login lain sampai transaksi selesai. |
| `CREATE OR REPLACE FUNCTION` + `UPDATE` internal | L136–247 | `public.assign_wali_kelas(uuid, text, boolean)` (contains `UPDATE public.kelas` di L175–177, L228, L231–233) | Fungsi RPC baru khusus Admin aktif untuk menetapkan/memindah/melepas `wali_kelas_id`. Hanya `UPDATE` 1–2 baris `public.kelas` dengan penguncian `ORDER BY id ASC FOR UPDATE` (anti-deadlock). |
| `CREATE OR REPLACE FUNCTION` | L250–294 | `public.get_my_wali_kelas()` | Fungsi RPC read-only (`STABLE`) untuk membaca kelas perwalian milik `auth.uid()` sendiri. |
| `REVOKE` | L297–300 | `validate_kelas_wali_kelas()`, `sync_wali_kelas_on_profile_change()` dari `PUBLIC`; `assign_wali_kelas(...)`, `get_my_wali_kelas()` dari `PUBLIC, anon` | Memblokir akses publik dan `anon` ke seluruh fungsi baru tanpa mengubah fungsi lama. |
| `GRANT` | L301–302 | `EXECUTE` pada `assign_wali_kelas` & `get_my_wali_kelas` ke `authenticated` | Membuka eksekusi RPC hanya untuk pengguna login; otorisasi peran tetap diverifikasi di dalam fungsi via `auth.uid()`. |
| `DROP TABLE`, `DROP INDEX`, `DELETE`, `TRUNCATE`, perubahan RLS/publication | — | *Tidak ada* | Tidak ada perintah destruktif atau perubahan RLS/publication pada tabel lama. |

### B. `supabase/fitur_izin.sql`

| Jenis Perintah | Baris | Objek / Target | Dampak terhadap Database yang Sudah Berjalan |
|---|---|---|---|
| `BEGIN;` / `COMMIT;` | L22, L973 | Transaksi | Eksekusi atomik; jika prasyarat gagal atau terjadi error, tidak ada objek parsial yang tertinggal. |
| Blok prasyarat (`DO $$`) | L25–38 | Cek `information_schema.columns` (`public.kelas.wali_kelas_id`) | Menghentikan migrasi lebih awal bila `tahap1_wali_kelas.sql` belum terpasang. Tanpa efek tulis apa pun. |
| `CREATE TABLE` | L41–69, L84–114 | `public.izin_sekolah`, `public.izin_pembelajaran` (`IF NOT EXISTS`) | Membuat 2 tabel baru yang terisolasi. FK ke `profiles`, `kelas`, `mapel` hanya memengaruhi tabel baru (`ON DELETE CASCADE`/`SET NULL`). Tidak menyentuh tabel lama. |
| `CREATE INDEX` | L71–81, L116–127 | 6 index reguler + 2 unique partial index (`idx_izin_sekolah_pending_uniq`, `idx_izin_pembelajaran_pending_uniq`) | Hanya pada kedua tabel baru; tidak mengunci atau mengubah tabel lama. |
| `CREATE OR REPLACE FUNCTION` | L130–296, L349–914 | 6 helper (`izin_norm_text`, `izin_resolve_kelas`, `is_izin_active_admin`, `is_izin_active_guru`, `is_izin_wali_of_kelas`, `izin_touch_updated_at`) & 8 RPC (`list_guru_mapel_for_izin`, `get_wali_kelas_students`, `ajukan_izin_*`, `batalkan_izin_*`, `proses_izin_*`) | Seluruhnya objek/nama fungsi baru dengan prefix `izin_` / `_izin` dan `SET search_path = ''`. Tidak menimpa fungsi lama (`is_admin`, `submit_presensi`, `resolve_kelas_info`, dll.). |
| `INSERT` / `UPDATE` (dalam fungsi RPC) | L515–555, L589–594, L647–664, L760–799, L832–837, L895–909 | `izin_sekolah`, `izin_pembelajaran`, `activity_log` | Hanya berjalan saat pengguna memanggil RPC fitur izin di masa depan; `INSERT` ke `activity_log` memakai 5 kolom standar (`id, actor_id, actor_nama, aksi, detail`) yang sesuai dengan `schema.sql`. |
| `DROP TRIGGER IF EXISTS` & `CREATE TRIGGER` | L298–308 | `trg_izin_sekolah_touch`, `trg_izin_pembelajaran_touch` | Trigger `BEFORE UPDATE` hanya pada dua tabel baru untuk memperbarui `updated_at`. |
| Perubahan RLS | L311–345 | `ENABLE ROW LEVEL SECURITY` + `DROP POLICY IF EXISTS` + `CREATE POLICY` `p_izs_select`, `p_izp_select` | Mengunci kedua tabel baru dengan kebijakan `SELECT`-only. Tidak mengubah RLS tabel lama mana pun. |
| `DROP FUNCTION IF EXISTS` | L925–926 | `is_izin_wali_of_kelas(text, uuid)`, `is_izin_active_guru(uuid)` | Membersihkan kemungkinan signature draft lama yang masih menerima parameter `p_uid`; dijalankan setelah policy & fungsi diperbarui ke signature baru tanpa `p_uid`. |
| `REVOKE` & `GRANT` (Tabel) | L917–920 | `izin_sekolah`, `izin_pembelajaran` | `REVOKE ALL FROM PUBLIC, anon`; `REVOKE INSERT, UPDATE, DELETE, TRUNCATE FROM authenticated`; `GRANT SELECT TO authenticated`. Mutasi langsung via REST API ditutup total. |
| `REVOKE` & `GRANT` (Fungsi) | L928–953 | Seluruh fungsi izin & helper | `REVOKE ALL FROM PUBLIC, anon` (`FROM PUBLIC` untuk trigger function); `GRANT EXECUTE TO authenticated` untuk fungsi yang diperlukan RLS & RPC. |
| Perubahan Publication | L956–971 | `ALTER PUBLICATION supabase_realtime ADD TABLE izin_sekolah / izin_pembelajaran` | Dibungkus blok `DO $$ ... EXCEPTION WHEN OTHERS THEN NULL; END $$;` (idempoten). Tidak mengubah publikasi tabel lain. |
| `DROP TABLE`, `ALTER TABLE` tabel lama, `DROP INDEX`, `DELETE`, `TRUNCATE` | — | *Tidak ada* | Tidak ada pernyataan penghapusan atau perubahan skema tabel lama. |

---

## 2. Pemeriksaan Kompatibilitas

| Aspek Kompatibilitas | Status | Verifikasi Detail |
|---|---|---|
| Relasi `kelas.wali_kelas_id` vs `profiles` | **Sesuai** | `profiles.id` bertipe `uuid` (`schema.sql`), `kelas.wali_kelas_id` bertipe `uuid REFERENCES public.profiles(id) ON DELETE SET NULL` (`tahap1_wali_kelas.sql` L18–19). |
| UID, email, password, role, & akun lama | **Tidak tersentuh** | Tidak ada DML/DDL yang memodifikasi `auth.users` maupun mengubah data kolom `id`, `role`, `status`, `nis` pada `profiles`. |
| Data Guru, Siswa, kelas, mapel, & presensi | **Tidak dihapus/diubah** | Tidak ada `DELETE`/`TRUNCATE` ataupun modifikasi baris data lama. |
| Tabel `attendance_records` & RPC `submit_presensi` | **Tidak tersentuh** | Tidak ada perubahan tabel, trigger, RLS, maupun definisi RPC presensi QR lama. |
| Autentikasi Admin yang sudah berjalan | **Aman** | `is_admin()`, `protect_profile_fields()`, `p_profiles_*`, dan alur login Supabase Auth tidak diubah. `is_izin_active_admin()` (L227–245) mendeteksi Admin aktif secara read-only dari `profiles`. |
| Struktur database yang dipakai Fitur Izin | **Sesuai** | Menggunakan `profiles(id, nama, nis, kelas, jurusan, role, status, subject_ids)`, `kelas(id, nama, wali_kelas_id)`, `mapel(id, nama)`, dan `activity_log(id, actor_id, actor_nama, aksi, detail)`. |

---

## 3. Pemeriksaan Keamanan

1. **RLS Tabel Baru (`fitur_izin.sql` L311–345):**
   - Kedua tabel mengaktifkan RLS dan hanya memiliki policy `FOR SELECT` (`p_izs_select`, `p_izp_select`), disertai `REVOKE INSERT, UPDATE, DELETE, TRUNCATE ... FROM authenticated` (L918). Penulisan hanya mungkin melalui RPC `SECURITY DEFINER`.
   - `p_izp_select` membatasi Wali Kelas hanya dapat membaca `izin_pembelajaran` siswa kelasnya yang **sudah diputuskan** (`status IN ('disetujui', 'ditolak')`), bukan pengajuan yang masih `menunggu` atau `dibatalkan` (L341–343).
2. **Hak Akses RPC & Pencegahan Akses Data Pengguna Lain:**
   - `PUBLIC` dan `anon` tidak memiliki `EXECUTE` pada fungsi mana pun (`tahap1_wali_kelas.sql` L297–300; `fitur_izin.sql` L928–941).
   - `is_izin_active_guru()` dan `is_izin_wali_of_kelas(p_kelas_id)` tidak menerima parameter UUID bebas (`auth.uid()` dibaca di dalam fungsi), sehingga tidak dapat dipakai sebagai oracle untuk memeriksa akun UUID pengguna lain.
   - `list_guru_mapel_for_izin()` (L349–380) membutuhkan `auth.uid() IS NOT NULL` dan hanya mengekspos `{ id, nama, subject_ids }` guru aktif yang mengampu mapel (tanpa NIP/NIS, foto, atau profil siswa/admin).
   - `get_wali_kelas_students()` (L383–426) mengecek `is_izin_active_guru()` dan memfilter hanya siswa aktif dari kelas yang `wali_kelas_id = auth.uid()`.
3. **`SECURITY DEFINER` & `search_path`:**
   - Seluruh fungsi `SECURITY DEFINER` pada kedua file menetapkan `SET search_path = ''` dan memakai referensi eksplisit `public.*` (mencegah search-path hijacking).
4. **Validasi Peran di Setiap Alur Mutasi:**
   - **Siswa:** `ajukan_izin_*` dan `batalkan_izin_*` memeriksa `auth.uid()` berasal dari `profiles` dengan `role = 'siswa'` & `status = 'aktif'` (dan pemilik baris `siswa_id = auth.uid()` saat membatalkan).
   - **Wali Kelas:** `proses_izin_sekolah` (L617–645) memeriksa guru `aktif`, mengunci baris `FOR UPDATE`, memeriksa `is_izin_wali_of_kelas(v_row.kelas_id)`, status `'menunggu'`, dan mewajibkan catatan saat `'ditolak'`.
   - **Guru Pengampu:** `ajukan_izin_pembelajaran` (L748–750) dan `proses_izin_pembelajaran` (L876–882) memvalidasi `guru_id` berstatus `guru` aktif dan `mapel_id = ANY(subject_ids)`.
   - **Admin:** `assign_wali_kelas()` memeriksa langsung `auth.uid()` adalah `admin` aktif (`tahap1_wali_kelas.sql` L152–159). Admin membaca seluruh pengajuan izin melalui `is_izin_active_admin()`, tanpa RPC untuk menyetujui/menolak izin siswa.
5. **Validasi Bukti Izin:**
   - Kedua RPC pengajuan menolak `http://`/`https://`, SVG, dan Base64 tidak valid lewat `^data:image/(jpeg|jpg|png);base64,[A-Za-z0-9+/]+={0,2}$` dengan batas `<= 450000` karakter (`fitur_izin.sql` L489–496, L726–733).
6. **Penanganan Duplikasi & Transaksi:**
   - Pembatalan (`batalkan_izin_*`) dan persetujuan (`proses_izin_*`) mengunci baris dengan `SELECT ... FOR UPDATE`, mencegah race condition antara batalkan vs setujui maupun setujui vs tolak.
   - Pengajuan bersamaan dilindungi oleh partial unique index (`idx_izin_sekolah_pending_uniq`, `idx_izin_pembelajaran_pending_uniq`) serta blok `EXCEPTION WHEN unique_violation`.

---

## 4. Verifikasi Urutan Migrasi & Catatan Risiko Operasional

Urutan migrasi yang direncanakan:
1. Jalankan `supabase/tahap1_wali_kelas.sql`
2. Verifikasi hasil migrasi Wali Kelas
3. Jalankan `supabase/fitur_izin.sql`
4. Verifikasi hasil migrasi izin

**Penilaian Urutan:** **BENAR DAN TEPAT.**
- `fitur_izin.sql` membutuhkan kolom `public.kelas.wali_kelas_id` yang dibuat di `tahap1_wali_kelas.sql` dan memiliki guard eksplisit untuk memverifikasinya sebelum membuat tabel/fungsi.
- **Tidak ada perubahan file SQL yang diperlukan** sebelum menjalankan urutan tersebut.

### Risiko Operasional yang Perlu Diperhatikan (Terutama Tanpa Backup)
1. **Pastikan Target Project Benar:** Buka SQL Editor **hanya** pada project **`pxgpwmseazppgrtnxxfh`** (jangan gunakan CLI lokal sebelum relink karena `supabase/.temp/project-ref` masih menunjuk project lama `zdxsgytbahvmlpocwnlm`).
2. **Waktu Eksekusi (`tahap1_wali_kelas.sql`):** Jalankan pada jam sepi/di luar jam presensi sibuk (pagi masuk sekolah) agar perolehan lock singkat `ALTER TABLE public.kelas` (L18) dan `CREATE TRIGGER ... ON public.profiles` (L130) tidak berbenturan dengan trafik query login/presensi aktif.
3. **Verifikasi Wajib Langkah 2 (Setelah `tahap1_wali_kelas.sql`):** Pastikan di SQL Editor sebelum lanjut ke `fitur_izin.sql`:
   - Kolom `public.kelas.wali_kelas_id` muncul (`SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name='kelas' AND column_name='wali_kelas_id';`).
   - Kedua RPC (`assign_wali_kelas`, `get_my_wali_kelas`) dan kedua trigger (`trg_validate_kelas_wali_kelas`, `trg_sync_wali_kelas_on_profile`) terdaftar dan tidak ada transaksi gagal.
4. **Verifikasi Wajib Langkah 4 (Setelah `fitur_izin.sql`):** Pastikan kedua tabel (`izin_sekolah`, `izin_pembelajaran`), kedua policy RLS (`p_izs_select`, `p_izp_select`), seluruh RPC izin, serta `GRANT`/`REVOKE` terpasang sesuai harapan sebelum membuka akses ke pengguna.
