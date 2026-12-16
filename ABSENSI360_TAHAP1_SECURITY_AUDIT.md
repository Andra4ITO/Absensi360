# AUDIT KEAMANAN DAN KESIAPAN MIGRASI SQL TAHAP 1 — ABSENSI360

**Tanggal Audit:** 11 Desember 2026  
**Status Dokumen:** Audit READ-ONLY (tanpa modifikasi kode, tanpa eksekusi SQL, tanpa deployment)  
**Target Migrasi yang Diaudit:** `supabase/tahap1_wali_kelas.sql` & integrasi frontend/Edge Function terkait  
**Status Kesiapan Migrasi:** **`BELUM SIAP`** *(terdapat 1 temuan berisiko Tinggi dan 2 temuan berisiko Sedang yang perlu diperbaiki pada file migrasi sebelum dijalankan di SQL Editor Supabase produksi)*

---

## 1. Ruang Lingkup & File yang Diaudit

Audit dilakukan secara *read-only* terhadap implementasi Tahap 1 Penugasan Guru dan Wali Kelas serta interaksinya dengan skema keamanan yang sudah ada:

1. `supabase/tahap1_wali_kelas.sql` (migrasi kolom, index, trigger, RPC, dan `GRANT`/`REVOKE`)
2. `supabase/schema.sql` dan `supabase/profiles_security_fix.sql` (fungsi helper `is_admin()`, RLS `profiles`, `protect_profile_fields()`, `submit_presensi()`)
3. `public/js/db.js` (`assignWaliKelas`, `getMyWaliKelas`, `createUser`, `listKelas`, `upsertKelas`)
4. `public/js/dashboard-admin.js` (`renderUsers`, `renderKelas`, modal Tambah/Edit Guru, `saveUser`, `handleUserAction`, `handleKelasAction`)
5. `public/js/dashboard-guru.js` dan `public/dashboard-guru.html` (`applyWaliKelasUI`, `loadWaliKelasStatus`, menu & panel `#nav-wali-kelas` / `#section-wali-kelas`)
6. `supabase/functions/admin-users/index.ts` (validasi otorisasi Admin, pemetaan `nip`/`nis` dan `subjectIds`/`subject_ids`, rollback user create)
7. `ABSENSI360_TAHAP1_WALI_KELAS_REPORT.md`

---

## 2. Ringkasan Temuan & Tingkat Risiko

| ID | Tingkat Risiko | Kategori | Ringkasan Temuan | Lokasi Bukti |
| :--- | :---: | :--- | :--- | :--- |
| **H-1** | **TINGGI** | Trigger & Integritas FK | Trigger `validate_kelas_wali_kelas()` memblokir penetapan `wali_kelas_id = NULL` saat `ON DELETE SET NULL` dari penghapusan akun (Supabase Auth Dashboard/SQL) atau trigger `trg_sync_wali_kelas_on_profile` ketika dijalankan via SQL Editor (`postgres`), karena menolak selain `service_role` dan `public.is_admin()`. | `supabase/tahap1_wali_kelas.sql:19, 44-46, 67, 81-83`; `supabase/profiles_security_fix.sql:22-27`; `supabase/schema.sql:74` |
| **M-1** | **SEDANG** | Otorisasi RPC | `assign_wali_kelas()` mengandalkan `public.is_admin()` yang pada definisi `profiles_security_fix.sql` tidak memeriksa `status = 'aktif'`. Akun admin yang dinonaktifkan berpotensi tetap lolos pemeriksaan admin di RPC ini. | `supabase/tahap1_wali_kelas.sql:113-115`; `supabase/profiles_security_fix.sql:22-27` (bandingkan `supabase/functions/admin-users/index.ts:102`) |
| **M-2** | **SEDANG** | Atomisitas Frontend | Edit Guru di Dashboard Admin menjalankan `DB.updateProfile()` dan `DB.assignWaliKelas()` dalam dua panggilan terpisah. Jika `assignWaliKelas()` gagal, perubahan profil sudah tersimpan parsial meski error tetap tampil ke Admin. | `public/js/dashboard-admin.js:734-740` |
| **L-1** | **RENDAH** | Konkurensi DB | Saat `p_pindah = true`, `assign_wali_kelas()` mengunci baris kelas tujuan dulu baru kelas asal (`FOR UPDATE`). Pertukaran silang oleh 2 Admin secara bersamaan berpotensi deadlock. | `supabase/tahap1_wali_kelas.sql:143, 156-160` |
| **L-2** | **RENDAH** | Penanganan Fallback/Error | `handleUserAction` menelan error `assignWaliKelas(id, null)` saat menonaktifkan guru; dan deteksi kolom fallback `db.js` mengasumsikan `kelasList.length > 0`. | `public/js/dashboard-admin.js:1032-1033`; `public/js/db.js:629` |
| **L-3** | **RENDAH** | Paparan Kolom RLS | Kebijakan baca tabel `kelas` (`auth.uid() IS NOT NULL`) membuat `wali_kelas_id` (UUID guru) terbaca oleh `SELECT *` milik user terautentikasi lain (tidak membuka NIP, password, atau foto). | `public/js/db.js:154`; `supabase/tahap1_wali_kelas.sql:19` |

---

## 3. Audit RPC dan Hak Akses

### 3.1 `public.assign_wali_kelas(p_guru_id uuid, p_kelas_id text DEFAULT NULL, p_pindah boolean DEFAULT false)`
- **Lokasi:** `supabase/tahap1_wali_kelas.sql:96-188`
- **Keamanan `SECURITY DEFINER` & `search_path`:**
  - Menggunakan `SECURITY DEFINER` dengan `SET search_path = ''` (`supabase/tahap1_wali_kelas.sql:103-104`).
  - Seluruh referensi tabel dan fungsi di dalamnya di-qualify dengan nama skema eksplisit (`public.profiles`, `public.kelas`, `public.is_admin()`, `auth.uid()`), sehingga aman dari serangan *search_path hijacking*.
- **Hak Eksekusi (`REVOKE`/`GRANT`):**
  - `REVOKE ALL ON FUNCTION public.assign_wali_kelas(uuid, text, boolean) FROM PUBLIC, anon;` (`L241`).
  - `GRANT EXECUTE ON FUNCTION public.assign_wali_kelas(uuid, text, boolean) TO authenticated;` (`L244`).
  - `PUBLIC` dan `anon` tidak dapat mengeksekusi RPC.
- **Kontrol Akses Pemanggil:**
  - Baris `L113-115` memblokir `auth.uid() IS NULL OR NOT public.is_admin()` dengan `RAISE EXCEPTION`. Guru biasa, wali kelas, dan siswa akan selalu ditolak oleh server meskipun mencoba memanggil RPC langsung dari Console browser.
  - **Celah [M-1]:** `public.is_admin()` di `supabase/profiles_security_fix.sql:22-27` hanya memeriksa:
    ```sql
    SELECT 1 FROM public.profiles p
    WHERE p.id = auth.uid() AND p.role = 'admin'
    ```
    Tanpa pengecekan `p.status = 'aktif'`. Meskipun pesan exception di `L114` menyebut *"hanya Admin aktif"*, fungsi `assign_wali_kelas()` tidak mengecek ulang kolom `status` milik pemanggil. Bandingkan dengan `supabase/functions/admin-users/index.ts:102` yang mewajibkan `callerProfile.role === 'admin' && callerProfile.status === 'aktif'`.
- **Validasi Target Guru & Kelas:**
  - Memeriksa keberadaan target profil (`L121-124`), memastikan `role = 'guru'` (`L125-127`), dan saat menetapkan kelas (`v_target_clean IS NOT NULL`) memastikan `status = 'aktif'` (`L138-140`).
  - Memeriksa keberadaan baris kelas tujuan (`L143-146`), menolak jika kelas sudah diampu guru lain (`L149-153`), dan menolak pemindahan kelas tanpa `p_pindah = true` (`L162-168`).

### 3.2 `public.get_my_wali_kelas()`
- **Lokasi:** `supabase/tahap1_wali_kelas.sql:191-236`
- **Keamanan `SECURITY DEFINER` & `search_path`:**
  - Menggunakan `STABLE`, `SECURITY DEFINER`, `SET search_path = ''` (`L194-196`).
- **Hak Eksekusi (`REVOKE`/`GRANT`):**
  - `REVOKE ALL ON FUNCTION public.get_my_wali_kelas() FROM PUBLIC, anon;` (`L242`) dan `GRANT EXECUTE ... TO authenticated;` (`L245`).
- **Kontrol Akses & Fail-Closed:**
  - Tidak menerima parameter user ID dari klien; seluruhnya memakai `v_uid := auth.uid()` (`L199`).
  - Memastikan `v_uid IS NOT NULL` (`L203-205`), lalu memvalidasi `v_profile.role = 'guru'` **dan** `v_profile.status = 'aktif'` (`L208-212`).
  - Guru nonaktif, siswa, maupun admin yang memanggil `get_my_wali_kelas()` selalu menerima `is_wali_kelas: false, kelas: NULL`. Tidak ada *privilege escalation*.

---

## 4. Audit Constraint, Index, dan Trigger

### 4.1 Kolom & Partial Unique Index
- **Lokasi:** `supabase/tahap1_wali_kelas.sql:18-24`
- `ALTER TABLE public.kelas ADD COLUMN IF NOT EXISTS wali_kelas_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL;`
- `CREATE UNIQUE INDEX IF NOT EXISTS idx_kelas_wali_unique ON public.kelas (wali_kelas_id) WHERE wali_kelas_id IS NOT NULL;`
- **Verifikasi Aturan Bisnis:**
  1. **Satu kelas maksimal satu wali kelas aktif:** Dijamin langsung oleh desain kolom tunggal `kelas.wali_kelas_id` (satu baris kelas hanya dapat menyimpan satu UUID guru).
  2. **Satu guru maksimal menjadi wali kelas satu kelas aktif:** Dijamin oleh `idx_kelas_wali_unique` karena setiap nilai `wali_kelas_id` non-null hanya boleh muncul pada satu baris `public.kelas`, sedangkan nilai `NULL` (kelas tanpa wali) diperbolehkan lebih dari satu baris.

### 4.2 Trigger `trg_validate_kelas_wali_kelas` & `trg_sync_wali_kelas_on_profile`
- **Temuan Kritis [H-1] — Konflik Trigger dengan FK `ON DELETE SET NULL` dan SQL Editor:**
  - Pada `supabase/tahap1_wali_kelas.sql:44-46`:
    ```sql
    IF COALESCE(auth.role(), '') <> 'service_role' AND NOT public.is_admin() THEN
      RAISE EXCEPTION 'Akses ditolak: hanya Admin yang dapat mengatur wali kelas.';
    END IF;
    ```
  - Trigger ini berjalan `BEFORE INSERT OR UPDATE OF wali_kelas_id ON public.kelas` (`L67`) tanpa mengecualikan penyetelan `NEW.wali_kelas_id IS NULL` akibat *foreign key cascade* atau *trigger* internal:
    1. Jika akun guru wali kelas dihapus melalui **Supabase Auth Dashboard** atau `DELETE FROM auth.users` di SQL Editor, FK `profiles.id -> auth.users(id) ON DELETE CASCADE` (`supabase/schema.sql:74`) akan menghapus baris `profiles`, lalu FK `kelas.wali_kelas_id -> profiles(id) ON DELETE SET NULL` (`supabase/tahap1_wali_kelas.sql:19`) mengeksekusi `UPDATE public.kelas SET wali_kelas_id = NULL`. Pada konteks eksekusi FK internal/SQL Editor (`postgres`/`supabase_auth_admin`), `auth.role()` bernilai `NULL` dan `public.is_admin()` bernilai `false` (karena `profiles_security_fix.sql:22-27` mengecek `p.id = auth.uid()` tanpa pengecualian `current_user = 'postgres'`). Akibatnya `validate_kelas_wali_kelas()` melempar exception dan **memblokir penghapusan akun guru**.
    2. Hal yang sama terjadi apabila operator/DBA menjalankan `UPDATE public.profiles SET status = 'nonaktif'` langsung di **SQL Editor**: `trg_sync_wali_kelas_on_profile` (`L81-83`) akan meng-update `public.kelas SET wali_kelas_id = NULL`, yang kemudian ditolak oleh `trg_validate_kelas_wali_kelas`.
    3. Catatan: Penghapusan via Edge Function `admin-users` menggunakan `SERVICE_ROLE_KEY` (`auth.role() = 'service_role'`) tidak terkena masalah ini, tetapi penghapusan langsung di Auth Dashboard atau penonaktifan di SQL Editor akan gagal.
- **Konflik Trigger Lain:**
  - `trg_sync_wali_kelas_on_profile` (`AFTER UPDATE OF role, status ON public.profiles`, `L89-93`) tidak bentrok dengan `trg_protect_profile_fields` (`BEFORE UPDATE ON public.profiles`, `supabase/schema.sql:106-107`) maupun `trg_profiles_touch` (`supabase/schema.sql:90-91`). Urutan eksekusi *BEFORE* -> *AFTER* bersih dan tidak menimbulkan rekursi tak berujung karena hanya meng-update tabel `public.kelas`.

---

## 5. Audit Kesiapan Migrasi SQL

- **Idempotensi:** Skrip menggunakan `ADD COLUMN IF NOT EXISTS`, `CREATE UNIQUE INDEX IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, dan `DROP TRIGGER IF EXISTS ... CREATE TRIGGER`. Aman jika perlu dijalankan ulang.
- **Kesesuaian Tipe Data dengan Schema Produksi:**
  - `public.kelas.id`: `text primary key` (`supabase/schema.sql:141`) <-> parameter `assign_wali_kelas(..., p_kelas_id text, ...)` (`tahap1_wali_kelas.sql:98`) — **sesuai**.
  - `public.profiles.id`: `uuid primary key` (`supabase/schema.sql:74`) <-> `wali_kelas_id uuid` (`tahap1_wali_kelas.sql:19`) dan `p_guru_id uuid` (`L97`) — **sesuai**.
  - `public.profiles.role` (`user_role`) & `status` (`user_status`) di-cast ke `::text` sebelum `LOWER(TRIM(...))` — aman dari mismatch enum.
- **Potensi Lock & Keamanan Data Lama:**
  - `ALTER TABLE public.kelas ADD COLUMN IF NOT EXISTS wali_kelas_id uuid ...` menambah kolom nullable tanpa nilai `DEFAULT` non-null dan tanpa rewrite tabel di PostgreSQL modern; lock tabel minimal.
  - Tidak ada pernyataan `UPDATE` massal, `DELETE`, `TRUNCATE`, atau penetapan wali kelas otomatis pada data kelas yang sudah ada (data lama tetap `NULL`).
- **Hambatan Kesiapan:** Karena temuan **H-1** dapat menggagalkan *FK cascade* penghapusan user di Supabase Auth Dashboard dan trigger sinkronisasi dari SQL Editor, migrasi ini dinilai **`BELUM SIAP`** hingga `validate_kelas_wali_kelas()` dan pemeriksaan admin aktif di `assign_wali_kelas()` diperbaiki.

---

## 6. Audit Integrasi Frontend & Edge Function

### 6.1 Form Tambah & Edit Guru (`public/js/dashboard-admin.js`, `public/js/db.js`, `supabase/functions/admin-users/index.ts`)
- **Form UI (`dashboard-admin.js:515-550, 585-602`):**
  - Dropdown `#u-penugasan` menyediakan opsi `mapel` (*Guru Mapel Biasa*) dan `wali` (*Guru Wali Kelas*).
  - Saat `wali` dipilih, `#u-wali-kelas` menampilkan kelas dari `state.kelas`. Kelas yang sedang diampu guru lain diberi atribut `disabled data-occupied="1"`.
  - Validasi frontend (`dashboard-admin.js:705-727`) menolak simpan jika pilihan wali tidak memilih kelas atau kelas terisi guru lain.
- **Pemetaan NIP dan `subject_ids`:**
  - `DB.createUser()` (`public/js/db.js:120-126`) mengirim `subjectIds`, `subject_ids`, serta `nip` (untuk `role === 'guru'`).
  - `supabase/functions/admin-users/index.ts:136-138, 162-164, 210-212` memetakan `nis || nip || username` dan `subjectIds || subject_ids` secara konsisten.
  - Pada mode Edit (`dashboard-admin.js:525-534`), field `#u-nis` bersifat `readonly` sehingga identitas login NIP/NIS tidak berubah saat edit profil maupun saat mengubah penugasan wali kelas, dan daftar mapel (`#u-mapel`) tetap dipertahankan.
- **Penanganan Kegagalan Backend & Non-Atomisitas (`[M-2]`, `[L-2]`):**
  - `DB.assignWaliKelas()` (`public/js/db.js:610-660`) hanya jatuh ke fallback query tabel `kelas` apabila RPC belum tersedia (`PGRST202` / `42883` / pesan fungsi tidak ditemukan). Jika kolom `wali_kelas_id` juga belum ada (`!hasCol`), fungsi melempar Error eksplisit (`'Skema wali kelas belum aktif di database. Jalankan migrasi supabase/tahap1_wali_kelas.sql terlebih dahulu.'`).
  - Kegagalan saat *create* guru (`dashboard-admin.js:749-755`) tetap menampilkan peringatan jika akun terbuat namun penugasan wali gagal; kegagalan saat *edit* (`L734-740`) menangkap error di `catch` sehingga tidak dilaporkan berhasil. Namun karena `updateProfile()` dipanggil sebelum `assignWaliKelas()`, kegagalan pada `assignWaliKelas()` menyisakan `updateProfile()` dalam keadaan tersimpan (**M-2**).
  - Pada `handleUserAction` toggle `nonaktif` (`L1032-1033`), kegagalan `assignWaliKelas(id, null)` ditelan agar penonaktifan guru tetap dapat berjalan meski skema SQL belum dimigrasi (**L-2**).

### 6.2 Dashboard Guru (`public/dashboard-guru.html`, `public/js/dashboard-guru.js`)
- **Kontrol Tampilan Wali Kelas (`dashboard-guru.js:224-277`):**
  - `loadWaliKelasStatus()` langsung memanggil `applyWaliKelasUI(null)` di awal (`L268`), lalu memanggil `window.DB.getMyWaliKelas(...)`.
  - `applyWaliKelasUI()` memverifikasi ulang `role === 'guru'`, `status === 'aktif'`, `waliInfo.is_wali_kelas`, dan `waliInfo.kelas.id` (`L233-237`). Jika gagal atau error jaringan/RPC (`db.js:671-672`), hasilnya *fail-closed* (`is_wali_kelas: false, kelas: null`) sehingga `#nav-wali-kelas`, `#section-wali-kelas`, dan `#sidebar-wali-badge` tetap tersembunyi (`.hidden`).
  - Tidak ada pembacaan penugasan wali kelas palsu dari `localStorage` ataupun mock data.

---

## 7. Audit Regresi

1. **Pemeriksaan Sintaks JavaScript (dijalankan langsung pada sesi ini):**
   - `node --check public/js/db.js` → exit code `0`
   - `node --check public/js/dashboard-admin.js` → exit code `0`
   - `node --check public/js/dashboard-guru.js` → exit code `0`
   - `node --check public/js/dashboard-siswa.js` → exit code `0`
   - `node --check public/js/auth.js` → exit code `0`
   - `node --check public/js/login.js` → exit code `0`
2. **Keutuhan Kode & Fitur Berjalan (inspeksi kode):**
   - Fungsi presensi QR `submit_presensi(p_token text)` (`supabase/schema.sql:371-435`) tidak disentuh oleh `tahap1_wali_kelas.sql`.
   - `dashboard-guru.js:464-544` tetap mempertahankan `initGuruSupabase()`, pemuatan mapel, jurusan, dropdown kelas, sesi aktif, dan riwayat sesi tanpa mengubah alur buka sesi QR.
   - `admin-users/index.ts:119-122, 240-254` tetap memblokir pembuatan maupun penghapusan akun `admin` dan melindungi `PROTECTED_ADMIN_IDS`.
   - Pengelolaan jurusan, mapel, siswa, dan PWA (`sw.js`, `manifest.webmanifest`) tidak diubah pada Tahap 1.
   - *Catatan:* Pengujian integrasi browser/Supabase live belum dijalankan ulang pada sesi audit *read-only* ini dan tidak dilakukan perubahan apa pun ke database produksi.

---

## 8. Perbaikan yang Diperlukan Sebelum Migrasi (`BELUM SIAP` -> `SIAP`)

Perbaikan berikut **belum diterapkan** (audit ini *read-only*) dan direkomendasikan untuk disetujui sebelum `supabase/tahap1_wali_kelas.sql` dijalankan ke Supabase:

### 8.1 Perbaikan H-1 pada `validate_kelas_wali_kelas()`
Izinkan operasi internal PostgreSQL (seperti FK `ON DELETE SET NULL` saat user dihapus atau `trg_sync_wali_kelas_on_profile` ketika `pg_trigger_depth() > 1` dan nilai baru `NULL`) maupun peran internal DB (`postgres`, `supabase_auth_admin`, `supabase_admin`) saat membersihkan `wali_kelas_id` menjadi `NULL`, tanpa melonggarkan permintaan klien PostgREST:

```sql
  -- Izinkan pembersihan ke NULL oleh FK cascade / trigger internal atau eksekusi SQL Editor internal
  IF NEW.wali_kelas_id IS NULL
     AND (
       pg_trigger_depth() > 1
       OR current_user IN ('postgres', 'supabase_admin', 'supabase_auth_admin')
     ) THEN
    RETURN NEW;
  END IF;

  -- Hanya Admin aktif (atau service_role / pemilik DB) yang boleh mengubah wali_kelas_id
  IF COALESCE(auth.role(), '') <> 'service_role'
     AND NOT EXISTS (
       SELECT 1 FROM public.profiles p
       WHERE p.id = auth.uid()
         AND p.role = 'admin'
         AND p.status = 'aktif'
     ) THEN
    RAISE EXCEPTION 'Akses ditolak: hanya Admin aktif yang dapat mengatur wali kelas.';
  END IF;
```

### 8.2 Perbaikan M-1 & L-1 pada `assign_wali_kelas()`
1. **Perbaikan M-1:** Ganti pemeriksaan `NOT public.is_admin()` pada baris `113` dengan pemeriksaan eksplisit `role = 'admin' AND status = 'aktif'` (seperti pada `admin-users/index.ts:102`):
   ```sql
   IF auth.uid() IS NULL OR NOT EXISTS (
     SELECT 1 FROM public.profiles p
     WHERE p.id = auth.uid()
       AND p.role = 'admin'
       AND p.status = 'aktif'
   ) THEN
     RAISE EXCEPTION 'Akses ditolak: hanya Admin aktif yang dapat mengatur penugasan wali kelas.';
   END IF;
   ```
2. **Perbaikan L-1 (opsional, disarankan):** Kunci baris kelas asal dan tujuan dalam urutan deterministik `ORDER BY id FOR UPDATE` sebelum memperbarui `wali_kelas_id` agar terhindar dari potensi deadlock saat dua Admin menukar dua guru secara bersamaan.
3. **Perbaikan M-2 (frontend, opsional):** Pada mode Edit Guru di `dashboard-admin.js`, dokumentasikan peringatan jelas apabila `updateProfile()` berhasil namun `assignWaliKelas()` gagal, atau tutup/refresh state UI sebelum mempertahankan modal agar Admin mengetahui profil dasar sudah tersimpan.
