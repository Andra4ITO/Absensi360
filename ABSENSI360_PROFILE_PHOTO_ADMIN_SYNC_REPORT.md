# LAPORAN PERBAIKAN SINKRONISASI FOTO PROFIL GURU/SISWA KE DASHBOARD ADMIN — ABSENSI360

**Tanggal:** 14 Desember 2026  
**Proyek:** `C:\Absensi360`  
**Status:** **Implementasi & Pengujian Lokal Selesai** *(Belum deploy ke Firebase Hosting, belum ada SQL yang dijalankan ke Supabase produksi, dan Git belum disentuh)*

---

## 1. Penyebab Utama (Hasil Audit)

1. **`DB.listProfiles()` tidak mengambil `photo_url` (`public/js/db.js`):**
   - Variabel `PROFILE_LIST_COLUMNS` sebelumnya bernilai `'id,role,nama,nis,kelas,jurusan,subject_ids,status,created_at,updated_at'`, sehingga kolom `photo_url` sengaja dilewati. Akibatnya seluruh baris `state.profiles` di Dashboard Admin tidak memiliki `photo_url` dan selalu merender fallback inisial.
2. **Tidak ada mekanisme sinkronisasi langsung pada Dashboard Admin (`public/js/dashboard-admin.js`):**
   - Dashboard Admin hanya memuat `listProfiles()` sekali saat awal dibuka (`refreshAll()`), sehingga ketika Guru atau Siswa mengunggah/mengganti foto dari tab atau perangkat lain, tampilan Admin tidak diperbarui tanpa refresh manual.
3. **Detail profil & penyegaran cache avatar (`public/js/ui.js`, `public/js/layout.js`, `public/js/dashboard-admin.js`):**
   - Belum tersedia modal Detail Profil untuk melihat avatar ukuran penuh (`96px`), avatar pada modal Edit Profil (`52px`), maupun pembaruan `#user-avatar` di topbar Admin saat Admin mengganti fotonya sendiri.
   - URL HTTP(S) tanpa parameter versi berisiko terkena cache browser, serta `onerror` pada `UI.avatarImg()` menggunakan interpolasi string inline pada nama pengguna dan ukuran tanpa `min-width`/`min-height` di tabel mobile.

---

## 2. Perubahan yang Dilakukan & Backup

### Backup Sebelum Edit
- `backup/db.js.before-profile-photo-admin-sync`
- `backup/ui.js.before-profile-photo-admin-sync`
- `backup/layout.js.before-profile-photo-admin-sync`
- `backup/dashboard-admin.js.before-profile-photo-admin-sync`

### File yang Diubah
1. **`public/js/db.js`**
   - Menambahkan `photo_url` ke `PROFILE_LIST_COLUMNS` (`'id,role,nama,nis,kelas,jurusan,subject_ids,status,photo_url,created_at,updated_at'`) sehingga `DB.listProfiles()` mengambil foto profil Guru dan Siswa dengan benar.
   - Mendukung `filter.ids` dan opsi `filter.includePhoto === false` (`PROFILE_META_COLUMNS`) untuk pemuatan selektif/bertahap bila dataset besar.
   - Menambahkan `DB.listProfileVersions()` (`SELECT id,updated_at`) agar sinkronisasi latar belakang tidak mengunduh ulang seluruh `photo_url` bila tidak ada perubahan.
   - Menambahkan `DB.subscribeProfiles()` untuk langganan `postgres_changes` tabel `public.profiles`.
   - Memperbarui `DB.saveOwnProfilePhoto()` agar memilih `'id, photo_url, updated_at'`; foto lama tidak dihapus/ditimpa sebelum validasi dan penyimpanan foto baru berhasil.

2. **`public/js/ui.js`**
   - Menambahkan `UI.resolveAvatarUrl()` yang menyisipkan cache-buster ringan `?v=<updated_at>` hanya untuk URL `http(s)://` (tanpa mengubah `data:`/`blob:` URI).
   - Memperbarui `UI.avatarImg()` dengan `min-width` & `min-height` serta `object-fit:cover` agar foto tetap bulat sempurna di viewport mobile, atribut `loading="lazy" decoding="async"`, serta `onerror` aman berbasis `data-init`/`data-bg` yang kembali ke SVG inisial nama (`UI.avatarDataUri`).

3. **`public/js/layout.js`**
   - Menggunakan `UI.resolveAvatarUrl()` pada `syncSidebarAvatar()` dan pratinjau modal foto.
   - Setelah `saveOwnProfilePhoto()` berhasil, ikut memperbarui `#user-avatar` di topbar Admin dan menyiarkan sinyal ringan `{ type: 'profile-photo-updated', uid, updated_at }` via `BroadcastChannel('mupa-profile-sync')` agar tab Admin terbuka dapat segera menarik pembaruan dari database menggunakan sesinya sendiri.

4. **`public/js/dashboard-admin.js`**
   - Menggunakan `loadProfilesWithPhotoResilience()` (memanggil `DB.listProfiles()`, dengan fallback hidrasi bertahap 40 ID bila dataset sangat besar).
   - Menambahkan sinkronisasi langsung tanpa logout melalui:
     - `BroadcastChannel('mupa-profile-sync')` -> memanggil `DB.getProfile(uid)` secara instan;
     - `DB.subscribeProfiles()` (Supabase Realtime `postgres_changes` pada `public.profiles`);
     - `syncProfilesDelta()` berbasis `DB.listProfileVersions()` (`id,updated_at`) saat `visibilitychange`, `focus`, `online`, dan interval `15 detik` ketika tab aktif — hanya mengambil `photo_url` untuk UID yang `updated_at`-nya berubah.
   - Menambahkan `patchProfileAvatarDom()` untuk memperbarui avatar tabel (`data-table-avatar-uid`), modal Edit (`data-modal-avatar-uid`), modal Detail (`data-detail-avatar-uid`), dan topbar `#user-avatar` sesuai UID tanpa memutus fokus/scroll form Admin.
   - Menjadikan avatar tabel dapat diklik (`data-act="detail"`) untuk membuka modal **Detail Profil Pengguna** (`openUserDetailModal`) dengan foto `96px`, serta menampilkan avatar `52px` di bagian atas modal Edit (`openUserModal`).

---

## 3. Keamanan & Integritas Data

- Tidak ada perubahan pada UID, email, password, role, status, autentikasi (`auth.js`, `login.js`, `supabase.js`), struktur tabel/RLS Supabase, maupun fungsi presensi QR/GPS.
- `DB.saveOwnProfilePhoto()` tetap memverifikasi `targetUid === authUser.id` serta format/ukuran file sebelum menyimpan.
- `BroadcastChannel` hanya mengirim `{ type, uid, updated_at }` (tanpa kredensial maupun token), dan Dashboard Admin mengambil data profil otoritatif melalui `DB.getProfile(uid)` / `DB.listProfiles()` dengan sesi Admin yang sah.

---

## 4. Hasil Pengujian Lokal & Status Pengujian Live

### A. Pengujian Lokal yang Dijalankan & Lulus
1. **Pemeriksaan Sintaks (`node --check` — seluruh berkas exit code `0`):**
   - `public/js/db.js`, `public/js/ui.js`, `public/js/layout.js`, `public/js/dashboard-admin.js`, `public/js/dashboard-guru.js`, `public/js/dashboard-siswa.js`, `public/js/auth.js`, `public/js/login.js`, `public/js/supabase.js`.
2. **Pengujian Otomatis Sinkronisasi Foto (`test-profile-photo-admin-sync.mjs` — exit code `0`, `ALL_PROFILE_PHOTO_ADMIN_SYNC_TESTS_PASSED`):**
   - `UI.avatarImg()` merender URL dengan cache-buster HTTP(S), ukuran mobile `36px` tanpa distorsi, `data:` URI utuh, dan fallback SVG inisial nama bila kosong atau gagal muat.
   - `DB.listProfiles()` menyertakan `photo_url`, sedangkan `DB.listProfileVersions()` hanya membaca `id,updated_at`.
   - Siswa mengunggah foto baru -> Admin langsung menampilkan foto Siswa tanpa logout dan menampilkannya di modal Detail (`96px`).
   - Siswa mengganti foto -> tabel & modal Detail Admin langsung menampilkan foto terbaru dan tidak menampilkan foto lama.
   - Guru mengunggah foto baru -> Admin menampilkan foto Guru tanpa tertukar dengan foto Siswa.
   - Simulasi refresh Dashboard Admin -> `DB.listProfiles()` tetap menampilkan foto terbaru Guru dan Siswa, sedangkan profil tanpa foto tetap menampilkan inisial.
   - Delta sync saat tidak ada perubahan `updated_at` -> tidak mengunduh ulang `photo_url` (0 foto diambil).
   - Keamanan & integritas: kegagalan penyimpanan foto baru tidak menghapus foto lama; upaya mengubah `photo_url` UID pengguna lain ditolak (`Akses ditolak`).
3. **Regresi Fitur Informasi Sekolah (`test-informasi-sekolah.mjs` — exit code `0`, `ALL_INFORMASI_SEKOLAH_LOCAL_TESTS_PASSED`):**
   - Tidak ada regresi pada Dashboard Admin maupun Dashboard Siswa.

### B. Pengujian yang Belum Dijalankan
- **Pengujian Live Supabase & Browser Nyata (`BELUM DIJALANKAN`):** Pengujian manual lintas tab/perangkat pada Supabase produksi & Chrome Desktop/Android belum dijalankan karena menunggu persetujuan deployment/uji live Anda.

---

## 5. Langkah Selanjutnya
1. Tinjau perubahan lokal pada `public/js/db.js`, `public/js/ui.js`, `public/js/layout.js`, dan `public/js/dashboard-admin.js`.
2. Jika ingin pengujian live langsung atau deployment Firebase Hosting (`npx.cmd firebase-tools deploy --only hosting --project ab360new`), berikan persetujuan terlebih dahulu.
