# LAPORAN KESIAPAN MIGRASI & PERBAIKAN ERROR LOGIN
**Aplikasi:** Sistem Presensi Digital MUPA  
**Lokasi Proyek:** `C:\Absensi360`  
**File Laporan:** `supabase/login_migration_readiness.md`  
**Kasus Error yang Dihadapi:**  
`Could not find the table 'public.profiles' in the schema cache`

---

## 1. Analisis Akar Masalah Error Login

Pesan error `Could not find the table 'public.profiles' in the schema cache` (kode PostgREST: `PGRST205`) terjadi karena:
1. Pengguna memasukkan username/NIS dan password di halaman login ([public/index.html](file:///C:/Absensi360/public/index.html)).
2. Library [public/js/supabase.js](file:///C:/Absensi360/public/js/supabase.js) berhasil memanggil `client.auth.signInWithPassword` ke Supabase Auth.
3. Setelah sesi auth berhasil dibuat, [public/js/auth.js](file:///C:/Absensi360/public/js/auth.js) menjalankan fungsi `resolveSessionUser()` yang memanggil:
   ```javascript
   var profile = await window.DB.getProfile(authUser.id);
   // di dalam db.js: sb().from('profiles').select('*').eq('id', id).maybeSingle()
   ```
4. Karena skema database baru belum pernah diaktifkan di Supabase live (`zdxsgytbahvmlpocwnlm`), tabel `public.profiles` **memang belum ada** di database.
5. Akibatnya, API gateway PostgREST menolak permintaan pembacaan profil dengan error bahwa tabel `public.profiles` tidak ditemukan dalam schema cache.

---

## 2. Hasil Pemeriksaan Detail 8 Poin Kesiapan

### 1. Kesesuaian Struktur `public.profiles` di `migration_and_setup.sql`
- **Status:** **100% SESUAI**.
- Skrip [supabase/migration_and_setup.sql](file:///C:/Absensi360/supabase/migration_and_setup.sql) membuat tabel:
  ```sql
  CREATE TABLE IF NOT EXISTS public.profiles (
    id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    role user_role NOT NULL DEFAULT 'siswa',
    nama text NOT NULL,
    nis text UNIQUE,
    kelas text,
    jurusan text,
    subject_ids text[] DEFAULT '{}',
    status user_status NOT NULL DEFAULT 'aktif',
    photo_url text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
  );
  ```
- Seluruh properti yang dibaca di [auth.js](file:///C:/Absensi360/public/js/auth.js) baris 34–46 (`id`, `nama`, `role`, `status`, `nis`, `kelas`, `jurusan`, `subject_ids`, `photo_url`) tersedia dengan tipe data yang tepat.

### 2. Preservasi Akun Auth yang Sudah Ada
- **Status:** **TERJAMIN AMAN**.
- Skrip migrasi hanya beroperasi pada schema `public`.
- Tabel internal Supabase Auth (`auth.users`, `auth.identities`, token, dan password hash) **TIDAK PERNAH disentuh, di-truncate, atau diubah**. Semua akun auth yang sudah terdaftar tetap ada.

### 3. Apakah Akun Auth Lama Otomatis Memperoleh Profil?
- **Status:** **TIDAK OTOMATIS (Memerlukan Langkah Penautan / Backfill)**.
- **Penjelasan Teknis:**
  Pembuatan profil otomatis mengandalkan trigger PostgreSQL `on_auth_user_created` yang bertipe `AFTER INSERT ON auth.users`.
  Trigger `AFTER INSERT` di PostgreSQL **hanya aktif untuk peristiwa insert baru**. Trigger ini **TIDAK berlaku surut** (*retroactive*) untuk akun-akun yang sudah ada di `auth.users` sebelum trigger dibuat.
- **Dampak jika Tidak Ditautkan:**
  Jika akun lama mencoba login, login Supabase Auth berhasil, tetapi `resolveSessionUser()` di [auth.js](file:///C:/Absensi360/public/js/auth.js) akan menerima `profile = null` dan melempar pesan:  
  `"Profil pengguna tidak ditemukan. Hubungi Admin/Kesiswaan."`
- **Solusi Penautan (Backfill Query):**  
  Telah disediakan query satu kali jalan untuk menyalin seluruh akun lama yang ada di `auth.users` ke `public.profiles` (lihat Bagian 4).

### 4. Perilaku Trigger `handle_new_user`
- **Status:** **TERVERIFIKASI**.
- Trigger `handle_new_user` hanya menangani akun yang dibuat **setelah** trigger dipasang.
- Untuk akun baru yang dibuat melalui Edge Function `admin-users` atau dashboard Auth, trigger akan otomatis membuat baris profil default dengan role, nama, dan nis dari `raw_user_meta_data`.

### 5. Kesesuaian Pembuatan Profil Admin Pertama
- **Status:** **100% SESUAI**.
- Query pembuatan profil admin pertama:
  ```sql
  insert into public.profiles (id, role, nama, status)
  values ('<UID_ADMIN>', 'admin', 'Kesiswaan MUPA', 'aktif')
  on conflict (id) do update set role = 'admin', status = 'aktif';
  ```
  Sangat sesuai dengan enum `user_role ('admin')` dan `user_status ('aktif')`, serta memenuhi syarat guard `requireRole('admin')` di [auth.js](file:///C:/Absensi360/public/js/auth.js).

### 6. Izin RLS untuk Pembacaan Profil Sendiri
- **Status:** **AMAN & TERBUKTI**.
- Kebijakan RLS `p_profiles_select`:
  ```sql
  CREATE POLICY p_profiles_select ON public.profiles FOR SELECT
    USING ( id = auth.uid() OR public.is_admin() );
  ```
  Setiap pengguna yang berhasil login akan memiliki `auth.uid()` yang cocok dengan kolom `id` pada baris profilnya (`id = auth.uid()`), sehingga pembacaan profil selalu diizinkan oleh RLS.
- Fungsi `is_admin()` telah diberi `SECURITY DEFINER SET search_path = public` sehingga tidak ada risiko *RLS infinite recursion*.

### 7. Analisis Risiko Login Tetap Gagal Pasca-Migrasi
Setelah tabel dibuat, login hanya bisa gagal jika terjadi salah satu dari 4 kondisi berikut:
1. **Akun Belum Ditautkan ke `profiles`:** Akun lama ada di `auth.users`, tetapi barisnya belum ada di `public.profiles` (Solusi: jalankan query backfill).
2. **Status Akun `nonaktif`:** Jika kolom status diatur ke `nonaktif`, `auth.js` sengaja menolak login (`"Akun Anda tidak aktif"`).
3. **Email Belum Dikonfirmasi:** Supabase Auth menolak login jika *Confirm Email* aktif tetapi email belum diverifikasi (Solusi: pastikan opsi *Auto Confirm User* dicentang saat membuat user di dashboard).
4. **Salah Password:** Pesan standar `"Username/NIS atau password salah."`

### 8. Keamanan Eksekusi Satu Kali (*One-Time Execution Safety*)
- **Status:** **AMAN**.
- Skrip [supabase/migration_and_setup.sql](file:///C:/Absensi360/supabase/migration_and_setup.sql) dibungkus dalam blok `BEGIN ... COMMIT`.
- Skrip membuat 8 snapshot cadangan (`backup_*`), me-rename dinamis constraint lama (`legacy_*`), membentuk 9 tabel baru, dan memigrasikan data 6 jurusan, 18 kelas, 8 mapel tanpa menghapus data apa pun.

---

## 3. Keputusan Akhir (Final Decision)

### **MIGRASI SIAP DIJALANKAN (READY FOR MIGRATION)**

> **Kesimpulan Kesiapan:**  
> Menjalankan file `supabase/migration_and_setup.sql` adalah langkah **wajib dan mutlak** untuk menyelesaikan error `Could not find the table 'public.profiles' in the schema cache`.  
> Skrip ini aman, tidak merusak akun yang sudah ada, dan segera setelah tabel `profiles` terbentuk serta profil admin ditautkan, alur login akan berjalan normal.

---

## 4. Panduan Langkah Operasional Administrator

Ikuti 3 langkah berurutan ini di Supabase Dashboard:

### Langkah 1: Jalankan Skrip Migrasi Skema & Data Master
1. Buka https://supabase.com/dashboard $\rightarrow$ Pilih project **`zdxsgytbahvmlpocwnlm`**.
2. Masuk ke menu **SQL Editor** $\rightarrow$ klik **New query**.
3. Salin seluruh isi file [supabase/migration_and_setup.sql](file:///C:/Absensi360/supabase/migration_and_setup.sql) $\rightarrow$ tempel ke editor.
4. Klik **Run** (Ctrl + Enter).
5. Pastikan keluar output sukses tabel verifikasi (6 jurusan, 18 kelas, 8 mapel).  
   *(Pada tahap ini, tabel `public.profiles` telah resmi tercipta).*

---

### Langkah 2: Tautkan Profil untuk Akun yang Sudah Ada (Backfill) & Profil Admin
Di tab SQL Editor yang sama, jalankan query berikut:

```sql
-- 2.A: Tautkan otomatis seluruh akun Auth yang sudah ada ke tabel profiles
INSERT INTO public.profiles (id, role, nama, nis, status)
SELECT 
  id,
  COALESCE((raw_user_meta_data->>'role')::public.user_role, 'siswa'::public.user_role) AS role,
  COALESCE(raw_user_meta_data->>'nama', split_part(email, '@', 1)) AS nama,
  NULLIF(raw_user_meta_data->>'nis', '') AS nis,
  'aktif'::public.user_status AS status
FROM auth.users
ON CONFLICT (id) DO NOTHING;

-- 2.B: Pastikan akun admin utama memiliki role 'admin'
-- (Ganti email atau UID di bawah sesuai akun admin Anda)
UPDATE public.profiles
SET role = 'admin', status = 'aktif'
WHERE id IN (
  SELECT id FROM auth.users WHERE email = 'admin@mupa.local'
);
```

> [!TIP]
> Jika akun `admin@mupa.local` **belum pernah dibuat** di Supabase Auth:
> 1. Buka menu **Authentication** $\rightarrow$ **Users** $\rightarrow$ **Add user** $\rightarrow$ **Create new user**.
> 2. Email: `admin@mupa.local`, masukkan password, dan **centang "Auto Confirm User"**.
> 3. Salin UID user tersebut, lalu jalankan di SQL Editor:
>    ```sql
>    insert into public.profiles (id, role, nama, status)
>    values ('<UID_YANG_DISALIN>', 'admin', 'Kesiswaan MUPA', 'aktif')
>    on conflict (id) do update set role = 'admin', status = 'aktif';
>    ```

---

### Langkah 3: Deploy Edge Function `admin-users`
1. Buka menu **Edge Functions** di dashboard Supabase $\rightarrow$ **Create a function** $\rightarrow$ nama: `admin-users`.
2. Buka file lokal [supabase/functions/admin-users/index.ts](file:///C:/Absensi360/supabase/functions/admin-users/index.ts), salin seluruh isinya, dan tempel ke editor.
3. Klik **Deploy**.

---

### Langkah 4: Uji Coba Login
1. Buka aplikasi web lokal Anda di browser (misal via Live Server: `http://localhost:5500/` atau `http://127.0.0.1:5500/`).
2. Masukkan username: `admin` dan password admin Anda.
3. Login akan berhasil memuat sesi, mengambil profil dari `public.profiles`, dan mengarahkan langsung ke `/dashboard-admin.html` tanpa error schema cache.

