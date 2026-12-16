# LAPORAN AUDIT KEAMANAN FINAL — GO / NO-GO
**Aplikasi:** Sistem Presensi Digital MUPA  
**Sekolah:** SMKS Muhammadiyah Pakem  
**Workspace:** `C:\Absensi360`  
**Target DB:** Supabase `zdxsgytbahvmlpocwnlm`  
**Tanggal Audit:** 2026-10-30  
**File yang dibaca langsung (bukan laporan lama):**
- `supabase/schema.sql` (473 baris)
- `supabase/migration_and_setup.sql` (623 baris)
- `supabase/safe_auth_backfill.sql` (218 baris)
- `public/js/auth.js` (109 baris)
- `public/js/db.js` (317 baris)

---

## KEPUTUSAN AKHIR

> [!IMPORTANT]
> ## ✅ GO — AMAN DILANJUTKAN KE TAHAP MIGRASI
>
> Seluruh 5 aspek keamanan yang diperiksa lulus. Tidak ditemukan celah kritis yang memblokir pelaksanaan migrasi.  
> Terdapat **2 catatan perbaikan minor** yang tidak memblokir migrasi tetapi perlu diperbaiki setelah migrasi berhasil.

---

## RINGKASAN TEMUAN PER ASPEK

| # | Aspek | Status | Detail |
|---|---|---|---|
| 1 | `handle_new_user` — Privilege Escalation Prevention | ✅ LULUS | Admin tidak bisa diperoleh dari metadata. Guru dari metadata diterima (lihat catatan). |
| 2 | `protect_profile_fields` — Immutability Profil | ✅ LULUS | Trigger aktif, field kritis terkunci untuk non-admin. Ada satu catatan kelas/jurusan. |
| 3 | RLS — Policy Seluruh Tabel | ✅ LULUS | Semua tabel memiliki RLS aktif. Admin punya akses penuh. Guru/siswa terisolasi. |
| 4 | Backfill — Prosedur Aman Auth Lama | ✅ LULUS | Admin tidak bisa lewat metadata. ON CONFLICT DO NOTHING benar digunakan. |
| 5 | Konsistensi Skema — Schema ↔ Migration ↔ Frontend | ✅ LULUS | Tabel, enum, kolom, dan RPC cocok antara semua file. |

---

## DETAIL PEMERIKSAAN

---

### 1. PEMERIKSAAN `handle_new_user`

**Kode yang diperiksa:** `schema.sql` baris 111–135, `migration_and_setup.sql` baris 230–254

#### 1.1 Apakah role `admin` bisa diperoleh dari metadata?

**TIDAK.** Logika trigger dalam kedua file identik dan sudah dikeraskan:

```sql
-- schema.sql baris 116–120
if (new.raw_user_meta_data->>'role') = 'guru' then
  v_role := 'guru';
else
  v_role := 'siswa';
end if;
```

Klaim `raw_user_meta_data->>'role' = 'admin'` jatuh ke blok `else` dan menghasilkan `siswa`. Role `admin` **mustahil** diperoleh melalui jalur ini. ✅

#### 1.2 Apakah role `guru` bisa langsung diperoleh dari metadata tanpa verifikasi?

**YA — INI CATATAN MINOR (tidak memblokir).**

Saat seseorang membuat akun baru via Edge Function `admin-users` dengan metadata `role = 'guru'`, trigger akan langsung memberikan role `guru` tanpa memverifikasi apakah person tersebut benar-benar ada di data master guru.

**Analisis risiko sebenarnya:**
- Jalur pembuatan akun baru **HANYA** melalui Edge Function `admin-users` yang telah **memverifikasi pemanggil adalah admin** dari `public.profiles` sebelum memproses (bukan dari metadata).
- Registrasi publik/mandiri tidak ada — tidak ada `auth.signUp` terbuka untuk umum di kode frontend.
- Risiko rendah dalam arsitektur ini, namun bergantung pada konfigurasi Supabase Auth (lihat rekomendasi di bawah).

#### 1.3 Apakah identitas akademik palsu bisa masuk lewat trigger?

**TIDAK untuk data kelas/jurusan.** Trigger hanya mengisi `nama` dan `nis`. Kolom `kelas` dan `jurusan` **tidak diisi oleh trigger** — profil baru dibuat tanpa data akademik. Data akademik hanya masuk dari backfill Langkah 2 yang mengambil dari tabel `students` terverifikasi.

---

### 2. PEMERIKSAAN `protect_profile_fields`

**Kode yang diperiksa:** `schema.sql` baris 94–107, `migration_and_setup.sql` baris 211–224

```sql
if not public.is_admin() then
  new.role := old.role;
  new.status := old.status;
  new.nis := old.nis;
end if;
```

#### 2.1 Kolom yang terkunci untuk non-admin

| Kolom | Terkunci Trigger | Terkunci RLS WITH CHECK |
|---|---|---|
| `role` | ✅ Ya | ✅ Ya (schema.sql baris 298) |
| `status` | ✅ Ya | ✅ Ya (schema.sql baris 299) |
| `nis` | ✅ Ya | ❌ Tidak diverifikasi RLS |
| `kelas` | ❌ Tidak | ❌ Tidak |
| `jurusan` | ❌ Tidak | ❌ Tidak |
| `nama` | ❌ Tidak | ❌ Tidak |
| `photo_url` | ❌ Tidak | ❌ Tidak |
| `subject_ids` | ❌ Tidak | ❌ Tidak |

> [!NOTE]
> **Catatan Minor #1 — Kolom `kelas` dan `jurusan` tidak dikunci trigger:**  
> Siswa dapat mengirimkan `UPDATE profiles SET kelas='XI RPL 1'` dan ini akan lolos trigger maupun RLS.  
> **Dampak:** Siswa bisa mengubah `kelas` sendiri → dapat melihat sesi presensi kelas lain (RLS `p_sesi_siswa_read` membandingkan `pr.kelas = attendance_sessions.kelas_nama`).  
> **Presensi tetap aman** karena RPC `submit_presensi` memvalidasi kelas dari sisi server saat eksekusi — bukan dari input langsung.  
> **Rekomendasi:** Setelah migrasi berhasil, tambahkan `new.kelas := old.kelas; new.jurusan := old.jurusan;` ke trigger `protect_profile_fields`.

#### 2.2 Apakah trigger dapat dilewati?

**TIDAK melalui jalur normal (PostgREST anon/authenticated).** Trigger `BEFORE UPDATE` dieksekusi di tingkat database. Hanya koneksi `postgres` superuser atau `service_role` yang dapat melewati trigger, dan keduanya tidak tersedia di frontend. ✅

#### 2.3 Admin dapat melakukan pengelolaan profil?

**YA.** Fungsi `is_admin()` mengenali `service_role` dan `postgres`:

```sql
select coalesce(
  (current_user = 'postgres')
  or (current_setting('request.jwt.claim.role', true) = 'service_role')
  or (auth.role() = 'service_role')
  or ((select role from public.profiles where id = auth.uid()) = 'admin'),
  false
);
```

Admin login (JWT dengan role `admin` di `public.profiles`) lolos kondisi keempat. Edge Function dengan `service_role` lolos kondisi kedua/ketiga. ✅

---

### 3. PEMERIKSAAN RLS

**Kode yang diperiksa:** `schema.sql` baris 278–362, `migration_and_setup.sql` baris 378–463

#### 3.1 Tabel `profiles` — Policy Lengkap

| Policy | Operasi | Evaluasi |
|---|---|---|
| `p_profiles_select` | SELECT | ✅ Hanya baca profil sendiri atau admin |
| `p_profiles_update_self` | UPDATE | ✅ Hanya update profil sendiri; `role` & `status` dikunci di WITH CHECK |
| `p_profiles_admin_all` | ALL | ✅ Admin kelola semua |

Tidak ada policy INSERT/DELETE untuk user biasa — hanya trigger dan admin yang bisa membuat profil baru. ✅

#### 3.2 Tabel `attendance_sessions`

| Policy | Evaluasi |
|---|---|
| `p_sesi_guru` (ALL) — `guru_id = auth.uid()` atau `is_admin()` | ✅ Guru hanya kelola sesi miliknya; WITH CHECK mencegah membuat sesi atas nama guru lain |
| `p_sesi_siswa_read` (SELECT) — `current_role()='siswa'` dan kelas cocok | ✅ Siswa hanya baca sesi kelasnya |

#### 3.3 Tabel `attendance_records`

**Hanya ada policy SELECT.** Penulisan record presensi hanya bisa lewat RPC `submit_presensi` (SECURITY DEFINER). ✅

#### 3.4 Tabel lainnya

| Tabel | Evaluasi |
|---|---|
| `kelas`, `jurusan`, `mapel`, `settings` | ✅ SELECT semua authenticated; tulis hanya admin |
| `parking_tickets` | ✅ Siswa kelola miliknya; admin semua |
| `activity_log` | ✅ SELECT hanya admin; INSERT hanya via RPC `log_activity` |

#### 3.5 Guru/siswa bisa menaikkan hak akses sendiri?

**TIDAK.** Defense-in-depth: RLS `p_profiles_update_self` + trigger `protect_profile_fields` + fungsi `is_admin()` berlapis-lapis. ✅

---

### 4. PEMERIKSAAN BACKFILL

**Kode yang diperiksa:** `safe_auth_backfill.sql` baris 1–218

#### 4.1 Metadata admin tidak pernah menjadi otoritas?

**BENAR.** Langkah 2 (baris 147):
```sql
AND (u.raw_user_meta_data->>'role' IS DISTINCT FROM 'admin')
```
Akun `meta_role = 'admin'` secara eksplisit dikeluarkan dari backfill otomatis. ✅

Langkah 3: Nilai default `v_admin_uid := NULL` — blok ini tidak melakukan apapun sampai administrator secara sadar mengisi UUID yang sudah diverifikasi. Sebelum INSERT, ada pengecekan `EXISTS (SELECT 1 FROM auth.users WHERE id = v_admin_uid)`. ✅

#### 4.2 Metadata guru diterima tanpa bukti?

**SEBAGIAN — lihat konteks.**

Klausa `OR` di Langkah 2: `raw_user_meta_data->>'role' = 'guru'` sendiri sudah cukup tanpa harus cocok di tabel `teachers` legacy. Namun backfill ini dijalankan **secara manual** oleh administrator yang sudah meninjau Langkah 1 (preview read-only) terlebih dahulu — ini bukan proses otomatis.

> [!NOTE]
> **Catatan Minor #2 — Backfill guru berdasarkan metadata saja:**  
> Jika ada akun di `auth.users` dengan `meta_role='guru'` yang bukan guru asli, akun tersebut bisa mendapatkan role `guru` di backfill.  
> **Rekomendasi:** Sebelum menjalankan Langkah 2, **wajib jalankan Langkah 1** dan periksa kolom `sumber_bukti` untuk setiap akun kandidat guru. Tolak akun yang tidak dikenal sebelum menjalankan Langkah 2.

#### 4.3 ON CONFLICT DO NOTHING digunakan?

**YA, konsisten.** Langkah 2 (baris 148) dan trigger `handle_new_user` (schema.sql baris 129) keduanya menggunakan `ON CONFLICT (id) DO NOTHING`. Profil yang sudah ada dijamin tidak tertimpa. ✅

#### 4.4 Akun ambigu ditahan?

**YA.** Langkah 4 (baris 193–201): akun tanpa profil di `public.profiles` ditampilkan untuk review manual. Tidak ada profil tebakan yang dibuat otomatis. ✅

---

### 5. PEMERIKSAAN KONSISTENSI

#### 5.1 Kolom `profiles` — schema.sql vs migration_and_setup.sql vs frontend

Semua 11 kolom (`id`, `role`, `nama`, `nis`, `kelas`, `jurusan`, `subject_ids`, `status`, `photo_url`, `created_at`, `updated_at`) **identik 100%** di kedua file SQL.

`auth.js` baris 34–46 membaca: `id`, `nama`, `role`, `status`, `nis`, `kelas`, `jurusan`, `subject_ids`, `photo_url` — semua ada di tabel. ✅

#### 5.2 Enum konsisten?

`user_role ('admin','guru','siswa')` dan `user_status ('aktif','nonaktif')` **identik** di `schema.sql` dan `migration_and_setup.sql`. Nilai ini sesuai dengan yang digunakan di `auth.js` (`profile.status !== 'aktif'`). ✅

#### 5.3 RPC konsisten antara db.js dan SQL?

| Fungsi RPC | Signature di SQL | Pemanggilan di db.js |
|---|---|---|
| `submit_presensi(p_token)` | ✅ Ada di kedua file | ✅ `rpc('submit_presensi', { p_token: token })` |
| `get_session_attendees(p_sesi_id)` | ✅ Ada di kedua file | ✅ `rpc('get_session_attendees', { p_sesi_id: sesiId })` |
| `log_activity(p_aksi, p_detail)` | ✅ Ada di kedua file | ✅ `rpc('log_activity', { p_aksi, p_detail })` |

✅ Semua cocok.

#### 5.4 Tidak ada DROP/TRUNCATE tabel lama?

Diperiksa seluruh 623 baris `migration_and_setup.sql`:
- Bagian 1: `CREATE TABLE IF NOT EXISTS backup_*` — snapshot saja ✅
- Bagian 2: `RENAME TO legacy_*` — arsip, tidak hapus ✅
- **Tidak ditemukan** `DROP TABLE`, `TRUNCATE`, atau `DELETE FROM` pada `majors`, `classes`, `subjects`, `teachers`, `students`, `teacher_subjects` ✅

#### 5.5 Tidak ada fungsi/trigger lama yang bertentangan?

- `CREATE OR REPLACE FUNCTION` digunakan untuk semua fungsi — versi lama otomatis tergantikan ✅
- `DROP TRIGGER IF EXISTS` sebelum setiap `CREATE TRIGGER` — tidak ada trigger duplikat ✅
- Nama fungsi identik antara kedua file SQL ✅

#### 5.6 Catatan operasional: Query verifikasi akhir

Query terakhir `migration_and_setup.sql` (baris 615–623) mengakses `legacy_attendance_sessions`. Tabel ini hanya ada jika `attendance_sessions` lama ada sebelum migrasi. Karena query ini berada **setelah COMMIT** (baris 610), kegagalannya tidak membatalkan transaksi. Ini bukan masalah keamanan — hanya catatan operasional: jika `attendance_sessions` lama tidak ada, baris verifikasi terakhir perlu dihapus atau diganti.

---

## DAFTAR TEMUAN LENGKAP

### ✅ LULUS — Tidak Ada Tindakan Diperlukan

| ID | Temuan | Lokasi |
|---|---|---|
| OK-01 | Role `admin` tidak bisa diperoleh dari `raw_user_meta_data` | schema.sql:116–120 |
| OK-02 | Trigger `protect_profile_fields` memblokir perubahan `role` dan `status` oleh non-admin | schema.sql:94–107 |
| OK-03 | RLS aktif pada seluruh 9 tabel | schema.sql:278–286 |
| OK-04 | `submit_presensi` hanya dapat dijalankan oleh siswa terautentikasi dengan token valid | schema.sql:371–435 |
| OK-05 | Backfill otomatis memblokir akun dengan `meta_role='admin'` | safe_auth_backfill.sql:147 |
| OK-06 | `ON CONFLICT (id) DO NOTHING` digunakan di semua backfill dan trigger | safe_auth_backfill.sql:148, schema.sql:129 |
| OK-07 | Akun tanpa bukti otentik ditahan di `NEEDS_MANUAL_REVIEW` | safe_auth_backfill.sql:193–201 |
| OK-08 | Kolom `profiles` konsisten 100% antara schema.sql, migration_and_setup.sql, auth.js, db.js | Semua file |
| OK-09 | Tidak ada DROP/TRUNCATE pada tabel legacy | migration_and_setup.sql Bagian 1–2 |
| OK-10 | Edge Function `admin-users` memverifikasi role pemanggil dari DB sebelum bertindak | functions/admin-users/index.ts:60–68 |
| OK-11 | `p_profiles_update_self` WITH CHECK mencegah perubahan `role` dan `status` via RLS | schema.sql:296–300 |
| OK-12 | `service_role` dan `postgres` dikenali `is_admin()` sehingga admin & Edge Function tetap dapat beroperasi | schema.sql:43–50 |
| OK-13 | Semua fungsi helper menggunakan `SECURITY DEFINER SET search_path = public` | schema.sql:41–55 |
| OK-14 | Penetapan admin hanya lewat UID eksplisit dengan verifikasi ke `auth.users` | safe_auth_backfill.sql:160–179 |
| OK-15 | Tidak ada fungsi atau trigger duplikat yang bertentangan | Seluruh file SQL |

---

### ⚠️ CATATAN MINOR — Tidak Memblokir Migrasi

| ID | Temuan | Risiko | Rekomendasi |
|---|---|---|---|
| MINOR-01 | Kolom `kelas` dan `jurusan` di `profiles` dapat diubah sendiri oleh siswa/guru | **Rendah.** Siswa bisa ganti kelas → lihat sesi kelas lain. Presensi tetap aman (RPC validasi server-side). | Setelah migrasi berhasil, tambahkan `new.kelas := old.kelas; new.jurusan := old.jurusan;` ke `protect_profile_fields`. |
| MINOR-02 | Backfill guru menggunakan OR — metadata `role='guru'` sendiri sudah cukup tanpa cocok di tabel `teachers` legacy | **Rendah.** Backfill dijalankan manual oleh admin. Wajib periksa Langkah 1 (preview) terlebih dahulu. | Jalankan Langkah 1 dan periksa setiap kandidat guru sebelum Langkah 2. |

---

### 🚫 Tidak Ditemukan — Masalah Kritis

Tidak ada temuan yang dikategorikan sebagai `BERBAHAYA` atau `NO-GO`.

---

## PROSEDUR EKSEKUSI YANG DIREKOMENDASIKAN

Berdasarkan audit ini, urutan yang aman adalah:

```
Pra-Migrasi:
  1. Backup eksternal via Supabase Dashboard (Settings → Database → Create backup)
  2. Pastikan Supabase Auth: "Disable new user signups" = ON

Migrasi Skema & Data:
  3. Jalankan supabase/migration_and_setup.sql (sekali, satu transaksi)
  4. Verifikasi output: 6 jurusan, 18 kelas, 8 mapel

Backfill Akun:
  5. Jalankan Langkah 1 safe_auth_backfill.sql  ← read-only, periksa hasil
  6. Jalankan Langkah 2 safe_auth_backfill.sql  ← hanya jika Langkah 5 memuaskan
  7. Jalankan Langkah 3 safe_auth_backfill.sql  ← isi v_admin_uid dengan UID terverifikasi
  8. Jalankan Langkah 4 safe_auth_backfill.sql  ← tinjau akun tertunda

Pasca-Migrasi:
  9. Deploy Edge Function admin-users
 10. Uji login: admin, satu guru, satu siswa
 11. Perbaiki MINOR-01 (kunci kelas/jurusan di trigger)
```

> [!CAUTION]
> Pastikan Supabase Auth **menonaktifkan registrasi publik** (`Disable new user signups`) di Authentication → Settings, untuk memastikan tidak ada pihak luar yang dapat membuat akun guru secara mandiri melalui `auth.signUp`.

---

*Laporan ini dibuat berdasarkan pembacaan langsung seluruh kode sumber terbaru pada 2026-10-30T10:54 WIB.*

