# 📘 PANDUAN SETUP SUPABASE — Sistem Presensi Digital MUPA

Panduan langkah-demi-langkah untuk mengaktifkan backend (Auth + Database + RLS + Edge Function).
Lakukan SEKALI. Estimasi: 15–25 menit.

> **Prasyarat:** Anda punya akun Supabase (gratis) dan akses ke project `zdxsgytbahvmlpocwnlm`
> (URL & anon key sudah tertulis di `public/js/config.js`). Bila project berbeda, ganti nilai di `config.js`.

---

## LANGKAH 0 — Buka Project Supabase

1. Buka https://supabase.com/dashboard dan login.
2. Pilih project Anda (Project ID: `zdxsgytbahvmlpocwnlm`).
3. Biarkan tab ini terbuka; kita akan pakai beberapa menu di kiri.

---

## LANGKAH 1 — Jalankan Skema Database (tabel + RLS + fungsi)

1. Menu kiri → **SQL Editor** → klik **New query**.
2. Buka file `supabase/schema.sql` di project ini, **salin SELURUH isinya**, tempel ke editor SQL.
3. Klik **Run** (atau Ctrl+Enter).
4. Harus muncul pesan sukses ("Success. No rows returned").
5. Verifikasi: menu kiri → **Table Editor**. Anda harus melihat 9 tabel:
   `profiles`, `kelas`, `jurusan`, `mapel`, `attendance_sessions`,
   `attendance_records`, `parking_tickets`, `settings`, `activity_log`.

> Kalau ada error "type already exists" atau "policy already exists", itu AMAN (skema memakai
> `if not exists` / `drop ... if exists`). Cukup jalankan ulang bila ragu.

---

## LANGKAH 2 — Buat 1 Akun Admin Pertama (wajib)

Karena RLS hanya mengizinkan **admin** membuat pengguna lain, kita perlu 1 admin awal yang dibuat manual.

1. Menu kiri → **Authentication** → tab **Users** → **Add user** → **Create new user**.
2. Isi:
   - **Email:** `admin@mupa.local`
   - **Password:** buat password kuat (mis. `Mupa#Admin2026`), **centang "Auto Confirm User"**.
   - Biarkan "User Metadata" kosong dulu.
3. Klik **Create user**.
4. **Salin UID** user yang baru dibuat (kolom "UID", format UUID seperti `a1b2c3...`).
5. Kembali ke **SQL Editor** → **New query**, jalankan (ganti `<UID>` dengan UID tadi):

   ```sql
   insert into public.profiles (id, role, nama, status)
   values ('<UID>', 'admin', 'Kesiswaan MUPA', 'aktif')
   on conflict (id) do update set role = 'admin', status = 'aktif';
   ```

6. Verifikasi: **Table Editor → profiles** → ada 1 baris role `admin`.

> Trigger `handle_new_user` otomatis membuat profil dasar saat user auth dibuat; query di atas

---

## LANGKAH 3 — Deploy Edge Function (buat/hapus pengguna oleh admin)

Edge Function memakai **service_role key** (rahasia, hanya di server) untuk membuat akun auth.
Service_role TIDAK boleh ada di frontend — karena itu lewat Edge Function.

**Opsi A — Supabase CLI (disarankan, butuh Node.js):**
```bash
npm install -g supabase      # butuh Node/npm
supabase login
cd c:\Absensi360
supabase link --project-ref zdxsgytbahvmlpocwnlm
supabase functions deploy admin-users
```
> Mesin ini belum punya Node/npm. Jika belum terpasang, install Node LTS dari
> https://nodejs.org dulu, lalu ulangi perintah di atas.

**Opsi B — Tanpa CLI (via Dashboard):**
1. Menu kiri → **Edge Functions** → **Create a function** → nama: `admin-users`.
2. Buka `supabase/functions/admin-users/index.ts`, salin seluruh isi, tempel ke editor.
3. **Deploy**.
4. Secrets (SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY) biasanya otomatis tersedia.

> Verifikasi: menu **Edge Functions** → `admin-users` berstatus "Active".

---

## LANGKAH 4 — Konfigurasi URL Auth

1. Menu kiri → **Authentication** → **URL Configuration**.
2. **Site URL:** untuk uji lokal `http://localhost:5500`; produksi `https://<domain-anda>.web.app`.
3. **Redirect URLs:** tambahkan `http://localhost:5500/**`, `http://127.0.0.1:5500/**`,
   dan nanti `https://<domain-anda>.web.app/**`.

> Aplikasi login via `signInWithPassword` (bukan magic-link), jadi redirect tidak terlalu kritikal,
> tapi mengisinya menghindari error di sebagian browser.

---

## LANGKAH 5 — Uji Coba Login (lokal)

Frontend murni statis → sajikan via HTTP (bukan buka file langsung) agar fetch ke Supabase & PWA berjalan.

**Cara termudah — VS Code Live Server:**
1. Install ekstensi "Live Server" (Ritwick Dey).
2. Klik kanan `public/index.html` → **Open with Live Server**.
3. Browser terbuka di `http://127.0.0.1:5500/index.html`.
4. Login **Admin:** username `admin`, password `<password Langkah 2>`.
   - Harus redirect ke `/dashboard-admin.html` (FASE 3+).
   - Bila 404 sementara itu wajar (dashboard belum dibangun). Yang penting: TIDAK ada error "password salah".

---

## LANGKAH 6 — Membuat Guru & Siswa (setelah FASE 3)

Setelah dashboard admin (Manajemen Pengguna) berjalan:
- Admin → **Tambah Pengguna** → pilih role Guru/Siswa, isi Nama, NIS/NIP, (kelas/jurusan untuk siswa; mata pelajaran untuk guru), password.
- Aplikasi memanggil Edge Function `admin-users` → akun auth + profil tersimpan.
- **Login Guru/Siswa:** NIS/NIP sebagai username, password dari admin.

> Identitas login → email virtual: NIS `2024001` → `2024001@mupa.local`. NIS/NIP harus UNIK.

---

## ✅ Checklist Setup

- [ ] LANGKAH 1: `schema.sql` dijalankan, 9 tabel muncul.
- [ ] LANGKAH 2: akun `admin@mupa.local` dibuat + profil role `admin`.
- [ ] LANGKAH 3: Edge Function `admin-users` ter-deploy & aktif.
- [ ] LANGKAH 4: Site URL & Redirect URL diisi.
- [ ] LANGKAH 5: login admin via Live Server berhasil (tanpa error password).

Setelah checklist hijau, beri tahu saya untuk lanjut menguji alur nyata & fase berikutnya.

---

## 🔐 Catatan Keamanan
- **Jangan** menaruh `service_role key` di frontend mana pun. Hanya di Edge Function (secret server).
- `anon/publishable key` di `config.js` publik by design — AMAN selama RLS aktif (sudah di-set).
- Jangan commit `.env` berisi secret asli ke Git (sudah diabaikan `.gitignore`).

> menaikkan/melengkapi menjadi admin.
