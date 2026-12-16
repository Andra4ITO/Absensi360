# ABSENSI360 — LAPORAN AUDIT PEMETAAN EMAIL / IDENTIFIER LOGIN & FORM TAMBAH AKUN

**Tanggal:** 2026-12-05  
**Proyek:** `C:\Absensi360`  
**Status:** **BERHENTI PADA TAHAP AUDIT & PERENCANAAN (Read-Only)** — Tidak ada pengubahan database produksi, akun, password, UID, SQL, maupun deployment.

---

## 1. Hasil Audit Teknis (Tahap 1)

### A. Pemetaan Identifier & Alur Login Saat Ini
1. **`public/js/supabase.js`**:
   - `identifierToEmail(identifier)` (baris 35–43):
     - Jika input berisi `@`, dipakai langsung dalam huruf kecil (`id.toLowerCase()`).
     - Jika **tidak** berisi `@` (`admin`, NIS, atau NIP), disanitasi dengan `[^a-z0-9._-]` lalu **selalu** dipetakan menjadi `<clean>@mupa.local` (`window.MUPA.emailDomain || 'mupa.local'`).
   - `SB.signIn(identifier, password)` (baris 45–52) memanggil `client.auth.signInWithPassword({ email, password })`.
2. **`public/index.html` & `public/js/login.js`**:
   - Input `#username` (`Username / NIS / NIP`) dan `#password` dikirim ke `window.Auth.login(id, pw)`.
3. **`public/js/auth.js`**:
   - `Auth.login(identifier, password)` (baris 155–178) memanggil `window.SB.signIn(...)`, lalu `resolveSessionUser()` memanggil `window.DB.getProfile(authUser.id)` (`public.profiles` melalui `id = auth.uid()`).
4. **Akar Masalah #1 — Asumsi Domain `@mupa.local` di Klien:**
   - `identifierToEmail()` **tidak punya akses ke email asli pengguna** bila pengguna memasukkan NIS/NIP sementara akun `auth.users`-nya terdaftar dengan domain email lain (mis. `@gmail.com` / email sekolah) atau prefix bukan `profiles.nis`.
   - Selain itu, pada `supabase/schema.sql` (baris 73–85), tabel `public.profiles` **tidak memiliki kolom `email`** (`id`, `role`, `nama`, `nis`, `kelas`, `jurusan`, `subject_ids`, `status`, `photo_url`), dan kebijakan RLS `p_profiles_select` (`id = auth.uid() OR public.is_admin()`) menutup pembacaan tabel `profiles` sebelum login (`anon`), sementara `auth.users` sama sekali tidak bisa dibaca dengan `anonKey`.

### B. Audit Form Tambah Guru & Tambah Siswa (Tahap 4)
1. **Kondisi `public/js/dashboard-admin.js` Saat Ini (Temuan Kritis):**
   - Pada `openUserModal(role, existing)` (baris 487–498) dan `saveUser(role, existing)` (baris 517–554):
     - **Siswa** memiliki: `Nama Lengkap` (`u-nama`), `NIS` (`u-nis`), `Kelas` (`u-kelas`), `Jurusan` (`u-jurusan`), `Status` (`u-status`).
     - **Guru** memiliki: `Nama Lengkap` (`u-nama`), `NIP / Identitas Guru` (`u-nis`), `Mata Pelajaran yang Diajar` (`u-mapel`), `Status` (`u-status`).
     - **TIDAK ADA input `Password Awal` (`u-password`)** pada kedua form tersebut (input `u-password` sebelumnya dihapus saat rancangan login tanpa password, sedangkan pada backup `backup/dashboard-admin-before-nama-nis-login.js` baris 497 & 551–552 field `Password Awal (min. 6 karakter)` ada).
2. **Konsistensi Pembuatan Akun (`public/js/db.js` & `supabase/functions/admin-users/index.ts`):**
   - `DB.createUser(data)` (`public/js/db.js`, baris 76–108) menurunkan `email` = `<cleanId>@mupa.local`, mengirim `email`, `username`, `nis` (dan `nip` untuk guru), serta `password` hanya jika dikirim dari form.
   - Karena `dashboard-admin.js` saat ini **tidak mengirim `password`**:
     - Jika memanggil `admin-users` versi lokal, server membuat password acak CSPRNG 48-karakter yang tidak diketahui Admin/Siswa/Guru sehingga akun baru **tidak bisa login lewat `signInWithPassword`**.
     - Jika memanggil `admin-users` versi lama yang saat ini ter-deploy di Supabase produksi (`pxgpwmseazppgrtnxxfh`), permintaan ditolak dengan pesan error `"Email, username, atau NIS belum terisi."` / error validasi field wajib versi ter-deploy.
   - Selain itu, bila Admin kelak membuat akun dengan password awal, `admin-users` di `pxgpwmseazppgrtnxxfh` dan kode di `dashboard-admin.js` harus sinkron agar `auth.users.email` dan `public.profiles.nis` konsisten dan password awal minimal 6 karakter diteruskan aman ke `admin.auth.admin.createUser()`.

---

## 2. Pemeriksaan Ketidaksesuaian Data Produksi (Tahap 2 — Read-Only)

| Pertanyaan Audit (Produksi `pxgpwmseazppgrtnxxfh`) | Status Verifikasi Lokal | Bukti & Penjelasan |
| :--- | :---: | :--- |
| Apakah akun Guru memiliki email `NIP@mupa.local`? | **BELUM DAPAT DIVERIFIKASI** | `auth.users` hanya dapat dibaca di server/SQL Editor Supabase (`service_role`), bukan lewat `anonKey` publik di workspace lokal. |
| Apakah akun Siswa memiliki email `NIS@mupa.local`? | **BELUM DAPAT DIVERIFIKASI** | Sama seperti di atas; membutuhkan query `SELECT` read-only oleh Admin di SQL Editor Supabase. |
| Apakah akun Admin menggunakan email lama? | **TIDAK DIUBAH / PERLU CEK SQL** | Di dokumentasi historis repo (`FIREBASE_PREIMPLEMENTATION_AUDIT.md`, `SETUP_SUPABASE.md`) Admin utama `a1620c77-...` tercatat memakai `admin@mupa.local`, namun kebenaran live seluruh akun admin perlu dipastikan via SQL read-only. |
| Apakah email di `profiles` cocok dengan `auth.users`? | **TIDAK ADA KOLOM `email` DI `profiles`** | Berdasarkan `supabase/schema.sql` (baris 73–85), tabel `public.profiles` tidak menyimpan kolom `email`; yang tersimpan di `profiles` adalah kolom `nis` (NIS/NIP) yang ditautkan lewat `profiles.id = auth.users.id`. |
| Apakah akun lama menggunakan format email berbeda? | **BELUM DAPAT DIVERIFIKASI** | Harus dicek langsung dengan query read-only terhadap `auth.users` vs `public.profiles` di Supabase Dashboard. |

### Query SQL Audit Read-Only untuk Dijalankan Manual oleh Admin
*(Aman, hanya `SELECT` tanpa mengubah data, tanpa menampilkan hash password):*
```sql
SELECT
  p.id,
  p.role,
  p.status,
  p.nama,
  p.nis,
  u.email AS auth_email,
  (u.email_confirmed_at IS NOT NULL) AS email_terkonfirmasi,
  CASE
    WHEN p.id IS NULL THEN 'AUTH_TANPA_PROFIL'
    WHEN u.id IS NULL THEN 'PROFIL_TANPA_AUTH'
    WHEN p.role = 'admin' THEN 'ADMIN_LAMA'
    WHEN p.nis IS NULL OR trim(p.nis) = '' THEN 'NIS_NIP_KOSONG'
    WHEN lower(u.email) = lower(regexp_replace(trim(p.nis), '[^a-zA-Z0-9._-]', '', 'g') || '@mupa.local')
      THEN 'COCOK_MUPA_LOCAL'
    ELSE 'FORMAT_EMAIL_BERBEDA'
  END AS status_pemetaan
FROM auth.users u
FULL OUTER JOIN public.profiles p ON p.id = u.id
ORDER BY p.role NULLS LAST, status_pemetaan, p.nama;
```

---

## 3. Daftar File yang Perlu Diperbaiki (Setelah Audit DB Disetujui)

Belum ada perubahan baru yang diterapkan pada file aplikasi di tahap laporan ini agar tidak mengasumsikan format email produksi atau memodifikasi form sebelum jalur pembuatan akun dipastikan aman:

1. **Pemetaan Login (`public/js/supabase.js`, `public/index.html`, `public/js/login.js` + opsional RPC server-side):**
   - Jika hasil query SQL di atas menunjukkan ada Guru/Siswa yang memakai email non-`@mupa.local`, **`identifierToEmail()` saja tidak cukup**. Diperlukan salah satu dari dua solusi persetujuan Anda:
     - **Opsi 1 (Disarankan jika user tetap ingin mengetik NIS/NIP):** Tambahkan **1 RPC `SECURITY DEFINER` read-only** (`resolve_login_email(p_identifier text)`) di Supabase (atau fungsi server ringan tanpa memodifikasi tabel) yang hanya mengembalikan `auth.users.email` milik akun `guru`/`siswa` aktif berdasarkan kecocokan `profiles.nis` (tetap menyembunyikan akun admin dan tidak membocorkan informasi sensitif bila gagal dengan pesan generik), **atau**
     - **Opsi 2 (Nol perubahan DB/RPC):** Informasikan dan izinkan pengguna yang memiliki email asli untuk mengetikkan **alamat email lengkap** mereka langsung pada kolom `Username / NIS / NIP / Email` (yang sudah didukung oleh `if (id.indexOf('@') !== -1)` di `supabase.js`).
2. **Modal Tambah Guru & Siswa (`public/js/dashboard-admin.js`) + Backend Pembuatan Akun (`supabase/functions/admin-users/index.ts`):**
   - Kembalikan input **Password Awal (`u-password`, minimal 6 karakter)** pada `openUserModal()` dan validasi `saveUser()` di `public/js/dashboard-admin.js` (mengacu ke backup `backup/dashboard-admin-before-nama-nis-login.js` baris 497 & 551–552) **hanya setelah** dipastikan Edge Function `admin-users` yang aktif di `pxgpwmseazppgrtnxxfh` kompatibel dengan payload `{ action: 'create', email, username, password, nama, role, nis, kelas/jurusan | subjectIds, status }`.
   - Periksa juga kode `admin-users` yang saat ini aktif di Dashboard Supabase `pxgpwmseazppgrtnxxfh` untuk mengetahui mengapa sebelumnya mengembalikan pesan `"Email, username, atau NIS belum terisi."`.

---

## 4. Rekomendasi Langkah Aman Berikutnya (Menunggu Persetujuan Anda)

1. **Jalankan Query SQL Audit Read-Only** pada Bagian 2 di Supabase SQL Editor project `pxgpwmseazppgrtnxxfh` (hanya `SELECT`, nol mutasi) untuk memastikan format email seluruh akun Guru, Siswa, dan Admin serta status `email_terkonfirmasi`.
2. **Periksa log/source Edge Function `admin-users` yang ter-deploy** di Supabase Dashboard (`pxgpwmseazppgrtnxxfh` → Edge Functions → `admin-users`) untuk memastikan field apa yang diwajibkan oleh versi yang sedang live.
3. Setelah kedua fakta di atas dikonfirmasi, beri persetujuan untuk:
   - Memulihkan field `Password Awal (min. 6 karakter)` pada modal Tambah Guru & Tambah Siswa (`public/js/dashboard-admin.js`) dan menyinkronkan Edge Function `admin-users` bila diperlukan.
   - Menerapkan pemetaan identifier yang sesuai dengan hasil audit email aktual (tanpa mengubah email, password, UID, maupun role akun lama).
