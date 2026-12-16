# ABSENSI360 — PHASE 1.1: QR FIX FINAL REVIEW

**Tanggal:** 2026-12-05  
**Fase:** Phase 1.1 — QR Fix Final Review  
**Scope Pemeriksaan:** `public/js/db.js`, `public/js/dashboard-guru.js`, `public/dashboard-guru.html`, `docs/PHASE_1_QR_TOKEN_FIX_REPORT.md` (serta pemeriksaan read-only atas `supabase/schema.sql` dan `public/js/dashboard-siswa.js` untuk verifikasi kompatibilitas skema & RPC)

---

## 1. Backup File Sebelum Perubahan Phase 1.1
- Backup baru HTML sebelum pengeditan: `C:\Absensi360\backup\dashboard-guru-before-phase1-1-qr-review.html` (28.307 bytes)
- Backup Phase 1 yang sudah ada sebelumnya tetap utuh:
  - `C:\Absensi360\backup\db-before-phase1-qr-fix.js` (21.949 bytes)
  - `C:\Absensi360\backup\dashboard-guru-before-phase1-qr-fix.js` (34.400 bytes)

---

## 2. Hasil Audit & Perbaikan per Poin Tugas

### Tugas 1 — Kesesuaian Token QR dengan Token Kembalian Supabase
- **Status:** **SESUAI & TERVERIFIKASI**
- `DB.createSession(data)` pada `public/js/db.js` (baris 313–335) membuat tepat satu token melalui `randomToken()` (format `QR-` + 32 karakter heksadesimal acak), menyimpannya via `.insert(row).select().maybeSingle()`, melempar error jika `r.error` ada atau `!r.data || !r.data.token`, dan mengembalikan `r.data`.
- `AttendanceStore.createSession(opts)` pada `public/js/dashboard-guru.js` (baris 56–113) menunggu hasil `window.DB.createSession(...)`, memvalidasi `this.isValidQrToken(dbSession.token)`, menyalin `token: dbSession.token` ke objek `session`, dan `generateQR()` (baris 520–547) menyematkan `s.token` apa adanya ke payload JSON `MUPA_ATTENDANCE`. Tidak ada pembuatan token baru setelah simpan DB.

### Tugas 2 — Pemeriksaan `localStorage` terhadap Risiko Pemakaian Ulang Sesi/Token Lama
- **Temuan saat audit:**
  1. Pada hasil Phase 1, `loadSesiAktif()` masih hanya membaca `localStorage` (`mupa_attendance_sessions`) tanpa melakukan query ke Supabase (`DB.listSessionsByGuru`) meskipun komentar fungsinya menyebut Supabase.
  2. Jika di browser guru masih tersimpan sesi lama pra-Phase-1 berstatus `'aktif'` dengan token `'TKN-...'` (atau tanpa `expiresAt`), atau sesi yang sudah ditutup/kedaluwarsa di Supabase, `loadSesiAktif()` berisiko merestorasi sesi/token lama tersebut ke `currentSesi` lalu merender ulang QR dengan token lama/tidak valid.
- **Perbaikan yang diterapkan pada `public/js/dashboard-guru.js` (tanpa menghapus riwayat sesi/presensi apa pun):**
  - Menambahkan `AttendanceStore.isValidQrToken(token)` (baris 53–55) yang mewajibkan format string berawalan `'QR-'` (`length > 3`).
  - Memperketat `AttendanceStore.expireExpiredSessions()` (baris 137–153): sesi `'aktif'` di `localStorage` yang tidak memiliki `expiresAt`, sudah melewati `expiresAt`, atau tidak lolos `isValidQrToken(s.token)` (termasuk legacy `'TKN-...'`) otomatis ditandai `'expired'` (riwayat tetap tersimpan utuh).
  - Memperketat `generateQR(session)` (baris 520–524): menolak rendering apabila `!AttendanceStore.isValidQrToken(s.token)`.
  - Memperbarui `loadSesiAktif()` (baris 669–742):
    - Saat `window.DB.listSessionsByGuru(guruId)` tersedia, fungsi mengambil daftar sesi otoritatif dari Supabase, menyinkronkan status entri `'aktif'` yang basi di `mupa_attendance_sessions` menjadi status database (`'ditutup'`/`'expired'`), lalu hanya memulihkan sesi DB yang berstatus `'aktif'`, belum kedaluwarsa, dan memiliki token `QR-...` yang valid.
    - Pada fallback offline (jika DB gagal dihubungi), hanya memulihkan entri `localStorage` yang `status === 'aktif'`, lolos `isValidQrToken(s.token)`, dan `expiresAt > Date.now()`.

### Tugas 3 — Kesesuaian Pemanggilan `DB.createSession()` dengan Struktur Tabel `attendance_sessions`
- **Status:** **SESUAI**
- Kolom yang dikirim pada `row` di `public/js/db.js`:
  `id`, `token`, `guru_id`, `guru_nama`, `mapel_id`, `mapel_nama`, `kelas_id`, `kelas_nama`, `jurusan`, `tanggal`, `durasi_menit`, `status`, `expires_at`.
- Pemeriksaan terhadap `supabase/schema.sql` (`public.attendance_sessions`, baris 166–184):
  - `id` (`text primary key`), `token` (`text not null unique`), `guru_id` (`uuid not null references public.profiles(id)`), `guru_nama` (`text`), `mapel_id` (`text references public.mapel(id)`), `mapel_nama` (`text`), `kelas_id` (`text references public.kelas(id)`), `kelas_nama` (`text`), `jurusan` (`text`), `tanggal` (`date not null`, dikirim dalam format `'YYYY-MM-DD'`), `durasi_menit` (`int not null default 10`), `status` (`text not null default 'aktif' check (status in ('aktif','ditutup','expired'))`), `expires_at` (`timestamptz not null`, dikirim dalam format ISO-8601).
  - Kolom `dibuka_pada`, `ditutup_pada`, `jumlah_hadir`, `created_at` memiliki default atau nullable sehingga tidak perlu diisi saat `insert`.
- Catatan tambahan: `AttendanceStore.createSession()` mengirim `kelasNama: opts.kelas + ' ' + opts.jurusan` (misalnya `'X RPL'`). Nilai ini bergantung pada format `profiles.kelas` siswa di Supabase agar cocok dengan pengecekan di RPC `submit_presensi`.

### Tugas 4 — Kesesuaian Token dengan RPC `submit_presensi`
- **Status:** **SESUAI**
- Di `public/js/dashboard-siswa.js`:
  - `AttendanceStore.parseQRPayload()` mem-parse JSON `{ type: 'MUPA_ATTENDANCE', sessionId, token, timestamp }`.
  - `handleQRDecoded()` meneruskan `data.token || session.token` ke `AttendanceStore.addRecord()` (baris 39–43), yang memanggil `window.DB.submitPresensi(token)`.
  - `DB.submitPresensi(token)` pada `public/js/db.js` (baris 361–365) memanggil `sb().rpc('submit_presensi', { p_token: token })`.
- Di `supabase/schema.sql` (baris 371–435):
  - `submit_presensi(p_token text)` mencocokkan `where token = p_token` pada `public.attendance_sessions`, memeriksa `status = 'aktif'` dan `now() <= expires_at`. Karena QR yang dirender guru kini selalu berisi kolom `token` hasil kembalian `DB.createSession()`, nilai `p_token` cocok 1:1 dengan `attendance_sessions.token`.

### Tugas 5 — Perbaikan Pilihan Durasi pada `public/dashboard-guru.html`
- **Status:** **SELESAI**
- Pada `public/dashboard-guru.html` baris 334–340, opsi `45` dan `60` menit dihapus dan opsi `10` menit ditetapkan sebagai default (`selected`), tanpa mengubah markup/layout lainnya:
  - `5` — `5 Menit (Cepat)`
  - `10` (`selected`) — `10 Menit (Direkomendasikan)`
  - `15` — `15 Menit`
  - `30` — `30 Menit`
- Penyelarasan tambahan pada `public/js/db.js` (baris 314–318) dan `public/js/dashboard-guru.js` (baris 58–61): nilai `durasiMenit` divalidasi terhadap `window.MUPA.qrDurationOptions` (`[5, 10, 15, 30]`) dengan fallback `window.MUPA.qrDurationDefault` (`10`).

---

## 3. Hasil Validasi & Pengujian

Setelah seluruh suntingan final selesai, dijalankan dua skrip uji Node.js (`vm.Script` + simulasi mock Supabase/DOM/`localStorage`/`QRCode`), keduanya selesai dengan **exit code 0**:

1. **`verify_phase1_1.js`** (4 kelompok skenario **PASS**):
   - Sintaks valid untuk `public/js/db.js`, `public/js/dashboard-guru.js`, dan `public/js/dashboard-siswa.js`; 0 kemunculan `TKN-` pada `db.js` dan `dashboard-guru.js`.
   - `#select-durasi` di `public/dashboard-guru.html` terverifikasi hanya memiliki tepat 4 opsi `['5', '10', '15', '30']` dengan `selected` hanya pada `'10'`.
   - Simulasi alur `bukaSesi` → `DB.createSession` → `generateQR` → Siswa `parseQRPayload` → `addRecord` → `DB.submitPresensi` (`rpc('submit_presensi', { p_token })`): kolom insert persis sama dengan daftar kolom target `attendance_sessions`; `durasi_menit` valid untuk `5, 10, 15, 30` dan fallback ke `10` untuk `'45'`, `'60'`, `'-5'`, `''`; `p_token === QR token === Supabase token`.
   - Pencegahan pemakaian ulang sesi/token lama di `localStorage`: sesi legacy `'TKN-ABCDEF'` ditandai `'expired'` tanpa menghapus riwayat dan tidak dipulihkan ke `currentSesi`; sesi `'QR-STALELOCAL001'` yang sudah `'ditutup'` di DB disinkronkan statusnya dan tidak dipakai ulang sementara sesi `'QR-REMOTELIVE002'` dari DB dipulihkan dengan benar; `generateQR({ id: 'SES-DIRECT', token: 'TKN-BAD999' })` ditolak.

2. **`verify_qr_sync.js`** (5 kelompok skenario **PASS**):
   - Semua skenario sinkronisasi token, kegagalan error Supabase (`r.error`), respons kosong DB (`r.data === null`), dan guard `generateQR` dengan token kosong tetap **PASS**.

---

## 4. Hal yang Belum Bisa Diuji (Membutuhkan Environment Live)
Sama seperti laporan Phase 1, pengujian berikut **BELUM BISA DIUJI** tanpa browser dan sesi login Guru/Siswa aktif terhadap Supabase:
1. Eksekusi nyata `insert` ke tabel `public.attendance_sessions` di Supabase (`pxgpwmseazppgrtnxxfh`) saat login sebagai Guru asli.
2. Pemindaian kamera QR oleh akun Siswa dan eksekusi live RPC `submit_presensi(p_token)` termasuk validasi kecocokan format `profiles.kelas` dengan `kelas_nama` sesi.

---

## 5. Kepatuhan Batasan Keamanan
- Database, tabel, RPC, RLS, konfigurasi Supabase, akun pengguna, Firebase, dan riwayat presensi tidak diubah maupun dihapus.
- Layout dashboard dipertahankan; perubahan HTML hanya pada daftar `<option>` di dalam `<select id="select-durasi">`.
- Tidak ada deployment yang dilakukan, dan pekerjaan berhenti di Phase 1.1 menunggu persetujuan untuk Phase 2.
