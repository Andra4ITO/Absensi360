# AUDIT PRA-COMMIT & PRE-PUSH GIT — ABSENSI360

**Tanggal Audit:** 11 Desember 2026  
**Direktori Proyek:** `C:\Absensi360`  
**Status Audit:** *Read-only* (tidak menjalankan `git add`, `git commit`, `git push`, `git reset`, `git checkout`, `git clean`, tidak mengubah kode/konfigurasi, dan tidak menghapus perubahan apa pun)

---

## 1. Status Git, Branch, & Remote Saat Ini

| Pemeriksaan | Hasil Terverifikasi | Keterangan |
| :--- | :---: | :--- |
| Folder `.git` di `C:\Absensi360` | **TIDAK ADA (`False`)** | Proyek ini **belum diinisialisasi sebagai repository Git** (`git init` belum pernah dijalankan). |
| Git CLI (`git.exe`) | **TIDAK DITEMUKAN** | Tidak ditemukan di `PATH` maupun direktori instalasi standar Windows (`Program Files\Git`, `LocalAppData\Programs\Git`, Scoop, Chocolatey). |
| Branch Aktif | **Belum tersedia** | Tidak ada `.git` / commit history. |
| Remote Repository | **Belum tersedia** | Belum ada `origin` maupun remote URL yang terkonfigurasi. |
| Status Tracked vs Untracked | **Belum terlacak (282 file lokal)** | Di luar `node_modules` dan `.firebase`, terdapat `282` file lokal yang semuanya berstatus non-Git sampai `git init` dilakukan. |

---

## 2. Identifikasi File Sensitif, Dump Database, & Potensi Kebocoran

### 2.1 File Berisiko Tinggi — **WAJIB TIDAK IKUT COMMIT**
1. **`supabase/.temp/` (9 file — `supabase/.temp/pooler-url`, `linked-project.json`, `project-ref`, dll.):**
   - `supabase/.temp/pooler-url` (`93` bytes) menyimpan string koneksi PostgreSQL Supabase (`POOLER_HAS_AT_OR_PG=true`), sedangkan `linked-project.json` & `project-ref` menyimpan metadata tautan CLI Supabase.
   - **Status di `.gitignore`:** **BELUM DIABAIKAN** (`supabase/.temp/` tidak tercantum di `.gitignore`).
2. **`supabase/backup_before_migration.dump` (`39,433` bytes) & `supabase/backup_before_migration.sql` (`0` bytes):**
   - Dump database PostgreSQL biner dari `11/3/2026`. File `.dump` berisiko memuat struktur/data database dan tidak boleh di-push ke Git.
   - **Status di `.gitignore`:** **BELUM DIABAIKAN**.
3. **Celah proteksi `.gitignore` saat ini ([.gitignore](file:///C:/Absensi360/.gitignore)):**
   - Baru mengabaikan `.env`, `.env.local`, `.env.*.local` (`L5–L7`), namun belum mengabaikan `.env.*` (kecuali `!.env.example`), `*service*account*.json`, `*adminsdk*.json`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, maupun `*.dump`.

### 2.2 Hasil Pemindaian Rahasia (`Secret`, `Private Key`, `Password`, `Token`)
Pemindaian terhadap seluruh file non-`node_modules`/non-`.firebase` menunjukkan:
- **0 temuan** file `.env` nyata, JSON Service Account (`adminsdk`), `PRIVATE KEY`, token `ghp_`/`github_pat_`/`sk-`/`sb_secret_`, JWT `eyJ...`, maupun assignment hardcoded `admin_password`/`db_password`/`service_role_key` di kode aktif.
- File `.env.example` ([.env.example](file:///C:/Absensi360/.env.example)) hanya berisi nilai contoh placeholder (`xxxxxxxxxxxx`) dan aman di-commit.
- **Catatan API Key Publik Klien (Bukan Secret Server, Tetapi Perlu Verifikasi Console):**
  - `public/js/config.js:22-23` — Supabase URL & `sb_publishable_...` (publishable key klien, aman di browser selama RLS aktif).
  - `public/js/config.js:40` & `public/js/dashboard-siswa.js:1012` — Google Maps JS API Key (`AIzaSy...` fallback).
  - `public/js/firebase-config.js:15` — Firebase Web App `apiKey` (`AIzaSy...`).
  - *Rekomendasi keamanan:* Jika repository Git akan dibuat **Publik**, pastikan Google Maps API Key & Firebase Web API Key di Google Cloud Console sudah dibatasi hanya untuk **HTTP Referrer** domain resmi aplikasi (`ab360new.web.app` / `localhost`).

### 2.3 File Backup & Scratch — **DISARANKAN TIDAK IKUT COMMIT**
File berikut bukan rahasia privat, tetapi merupakan arsip backup/uji coba lokal yang tidak disarankan masuk ke commit bersih (dan belum di-ignore oleh `.gitignore`):
- Direktori `backup/` (`120` file backup tahapan sebelumnya, termasuk copy `backup/config-before-gmaps.js`, `backup/admin-users-*.ts`, dll.).
- Backup di dalam `public/` & root/supabase:
  - `public/js/auth.js.bak` (`7,062` bytes)
  - `public/js/dashboard-guru.js.bak` (`21,916` bytes)
  - `public/js/dashboard-guru.js.backup`
  - `public/js/dashboard-siswa.js.backup`
  - `public/js/db.js.bak2`
  - `.firebaserc.backup-dataabsen-aa6db` (`62` bytes)
  - `supabase/complete_missing_tables.sql.backup-sebelum-perbaikan`
- File scratch sementara di root:
  - `_db_dump.js` (`13,491` bytes)
  - `_test.txt` (`5` bytes)
  - `__cleanup.cjs` (`0` bytes)
- *(Direktori `node_modules/`, `.firebase/`, dan `.vscode/` sudah diabaikan oleh `.gitignore:2,14,20`.)*

---

## 3. Rekomendasi Pengelompokan File Untuk Commit

### 3.1 File yang Aman & Direkomendasikan Untuk Di-Commit (Aplikasi Inti Produksi)
- **Konfigurasi Project & Hosting:** `.gitignore` *(setelah diperbarui atas persetujuan)*, `.env.example`, `.firebaserc`, `firebase.json`, `firestore.rules`, `firestore.indexes.json`, `package.json`, `IMPLEMENTATION_STATUS.md`, `SETUP_SUPABASE.md`.
- **Frontend (`public/` tanpa file `*.bak`/`*.backup`):**
  - Halaman HTML: `public/index.html`, `public/dashboard-admin.html`, `public/dashboard-guru.html`, `public/dashboard-siswa.html`, `public/forgot-password.html`, `public/reset-password.html`, `public/offline.html`, `public/404.html` *(plus tinjau apakah `public/test-firebase.html` ingin disertakan)*.
  - Aset & PWA: `public/assets/*`, `public/css/theme.css`, `public/manifest.webmanifest`, `public/sw.js`, `public/pwa-register.js`, `public/favicon.ico`.
  - JavaScript aktif: `public/js/config.js`, `public/js/supabase.js`, `public/js/auth.js`, `public/js/login.js`, `public/js/db.js`, `public/js/ui.js`, `public/js/layout.js`, `public/js/dashboard-admin.js`, `public/js/dashboard-guru.js`, `public/js/dashboard-siswa.js`, serta modul Firebase `public/js/firebase-*.js`.
- **Backend / SQL / Edge Functions (`supabase/` & `functions/`):**
  - `supabase/functions/admin-users/index.ts`, `supabase/functions/auth-bridge/index.ts`, `supabase/functions/identity-login/index.ts`, `supabase/functions/deno.json`.
  - Skema & migrasi SQL stabil (`schema.sql`, `profiles_security_fix.sql`, `complete_missing_tables.sql`, `fix_submit_presensi_kelas.sql`, `auth_foundation_setup.sql`, `identity_login_rate_limit.sql`, `migration_and_setup.sql`, `safe_auth_backfill.sql`, `verify_database.sql`).
  - *(Opsional berdasarkan keputusan Anda)* `functions/` (warisan Cloud Functions Firebase) dan `firestore.rules.draft`.

### 3.2 Perubahan WIP & Dokumentasi Audit (Tentukan Secara Eksplisit Sebelum `git add`)
- Perubahan lokal Tahap 1 Wali Kelas yang sudah ada (`supabase/tahap1_wali_kelas.sql`, `supabase/tahap1_wali_kelas_verify.sql`, `supabase/tahap1_wali_kelas_verify_roles.sql`, serta perubahan di `db.js`, `dashboard-admin.js`, `dashboard-guru.js`, `dashboard-guru.html`, `admin-users/index.ts`) tetap dipertahankan utuh di disk.
- Laporan audit di `docs/` (`55` file) dan root (`9` file `ABSENSI360_*.md`): aman dari secret privat, silakan tentukan apakah ingin diikutkan ke commit dokumentasi atau dipisahkan dari commit kode.

### 3.3 Usulan Penambahan Aturan `.gitignore` *(Belum Diterapkan — Menunggu Persetujuan)*
Jangan menjalankan `git add .` sebelum menambahkan aturan berikut ke `.gitignore`:

```gitignore
# Supabase CLI local cache & DB dumps (SENSITIF)
supabase/.temp/
.temp/
*.dump
supabase/backup_before_migration.sql

# Local backups & scratch artifacts
backup/
*.bak
*.bak2
*.backup
*.backup-*
_db_dump.js
_test.txt
__cleanup.cjs

# Extra secret protections
.env.*
!.env.example
*service*account*.json
*adminsdk*.json
*.pem
*.key
*.p12
*.pfx
```

---

## 4. Langkah Selanjutnya (Menunggu Persetujuan Anda)

1. Pasang Git for Windows (`git.exe`) bila belum terpasang di komputer.
2. Putuskan apakah repository remote tujuan bersifat **Private** (sangat disarankan) atau **Public** (jika Public, pastikan HTTP referrer Maps & Firebase API Key sudah dikunci).
3. Berikan persetujuan untuk memperbarui `.gitignore` sesuai usulan Bagian 3.3 terlebih dahulu.
4. Setelah `.gitignore` aman, barulah jalankan `git init`, hubungkan `remote`, periksa ulang dengan `git status`, lalu lakukan `git add` selektif, `commit`, dan `push`.
