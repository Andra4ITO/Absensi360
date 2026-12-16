# ABSENSI360 — PHASE 1: LAPORAN PERBAIKAN SINKRONISASI TOKEN QR GURU

**Tanggal:** 2026-12-05  
**Fase:** Phase 1 — Fix QR Token Synchronization  
**Status Implementasi Kode:** Selesai & terverifikasi melalui simulasi Node.js terisolasi (pengujian live ke Supabase dengan sesi auth aktif masih menunggu)

---

## 1. Ringkasan Akar Masalah
Sebelumnya terjadi ketidaksinkronan antara token QR yang dibuat di sisi klien Dashboard Guru dan token yang disimpan ke database Supabase:
1. `AttendanceStore.createSession()` di `public/js/dashboard-guru.js` membuat token klien `TKN-...` dan langsung merender QR di layar sementara panggilan ke Supabase dilakukan secara fire-and-forget.
2. `DB.createSession()` di `public/js/db.js` mengabaikan token input dan selalu membuat token baru berawalan `QR-...` melalui `randomToken()`, lalu menyimpannya ke tabel `attendance_sessions`.
3. Akibatnya, saat siswa memindai QR, token di QR (`TKN-...`) berbeda dari token di kolom `attendance_sessions.token` (`QR-...`), sehingga RPC `submit_presensi(p_token text)` gagal mengenali sesi QR.

---

## 2. Backup File Sebelum Perubahan
Backup dibuat sebelum penyuntingan kode pada kedua file target:
- `C:\Absensi360\backup\db-before-phase1-qr-fix.js` (21.949 bytes)
- `C:\Absensi360\backup\dashboard-guru-before-phase1-qr-fix.js` (34.400 bytes)

---

## 3. Perubahan yang Diterapkan

### A. `public/js/db.js`
- **`createSession(data)`** (baris 313–332):
  - Mempertahankan `randomToken()` untuk menghasilkan satu token tunggal berformat `QR-...` (32 karakter heksadesimal acak).
  - Menetapkan fallback durasi ke `(window.MUPA && window.MUPA.qrDurationDefault) || 10`.
  - Melakukan `insert(row).select().maybeSingle()` ke `attendance_sessions`.
  - Menambahkan validasi eksplisit: melempar `Error` jika `r.error` ada atau jika `!r.data || !r.data.token` (`'Data sesi dan token tidak dikembalikan oleh database.'`), dan mengembalikan objek `r.data` lengkap beserta `token` tersimpan.

### B. `public/js/dashboard-guru.js`
- **`AttendanceStore.createSession(opts)`** (baris 53–108):
  - Diubah menjadi fungsi `async`.
  - Menghapus seluruh pembuatan token klien `TKN-...`.
  - Memastikan `window.DB.createSession` tersedia; bila tidak ada, mengembalikan `{ success: false, error: ... }`.
  - Melakukan `await window.DB.createSession(...)` dan memvalidasi `dbSession && dbSession.token`. Bila gagal/throw, langsung mengembalikan `{ success: false, error: ... }` tanpa membuat token cadangan dan tanpa menyimpan sesi ke `localStorage`.
  - Menyusun objek `session` menggunakan `token: dbSession.token`, `id: dbSession.id || id`, `expiresAt: dbSession.expires_at || ...`, serta `durasiMenit: savedDurasi`.
  - Mencerminkan sesi ke `localStorage` (`mupa_attendance_sessions`) hanya setelah penyimpanan Supabase berhasil.
- **`bukaSesi(e)`** (baris 411–459):
  - Diubah menjadi `async function bukaSesi(e)`.
  - Menonaktifkan tombol submit (`submitBtn.disabled = true`) selama proses simpan dan mengaktifkannya kembali di blok `finally`.
  - Melakukan `await AttendanceStore.createSession(...)`. Bila `!result || !result.success`, menampilkan toast error dan menghentikan alur sebelum merender QR.
  - Hanya jika berhasil: menyimpan `currentSesi = result.session`, menjalankan `await displayActiveSession()` dan `await loadRiwayatSesi()`.
- **`generateQR(session)`** (baris 489–543):
  - Menambahkan guard `if (!s.token)` (baris 514–518) untuk menolak rendering dan menampilkan toast error jika sesi tidak memiliki token.
  - Payload QR menggunakan `token: s.token` (identik dengan `dbSession.token` dari Supabase).

---

## 4. Hasil Verifikasi

### A. Pemeriksaan Sintaks & Statis (Node.js)
Dijalankan pada `public/js/db.js` dan `public/js/dashboard-guru.js`:
- `public/js/db.js`: **SYNTAX_OK**, `has_TKN=false` (0 kemunculan `TKN-`).
- `public/js/dashboard-guru.js`: **SYNTAX_OK**, `has_TKN=false` (0 kemunculan `TKN-`).

### B. Simulasi Perilaku Terisolasi (Node.js `vm` + Mock `window.SB`, DOM, `QRCode`)
Skrip uji: `verify_qr_sync.js` (seluruh 5 kelompok skenario **PASS**, exit code 0):
1. **Sintaks & zero `TKN-`**: terverifikasi bersih.
2. **Sinkronisasi token & durasi (`5`, `10`, `15`, `30`, serta fallback kosong -> `10`)**:
   - Token pada `attendance_sessions` insert dimulai dengan `QR-`.
   - `JSON.parse(payloadText).token` yang dikirim ke `new QRCode(...)` identik (`===`) dengan `insertedRow.token`, `currentSesi.token`, dan salinan di `localStorage` (`mupa_attendance_sessions`).
   - Tidak ada token baru dibuat setelah sesi tersimpan; tombol submit aktif kembali (`disabled === false`).
3. **Kegagalan insert Supabase (`r.error`)**:
   - `bukaSesi` menampilkan toast error, tidak merender QR (`qrCalls.length === 0`), `currentSesi` tetap `null`, tidak menulis ke `localStorage`, dan tombol submit aktif kembali.
4. **Respons kosong Supabase (`r.data === null`)**:
   - `DB.createSession` melempar error, `bukaSesi` menampilkan toast error yang menyebutkan token, dan tidak merender QR (`qrCalls.length === 0`).
5. **Guard `generateQR({ id: 'SES-TEST', token: '' })`**:
   - Menolak render QR (`qrCalls.length === 0`) dan memanggil toast error.

---

## 5. Catatan Terkait Pilihan Durasi HTML (`dashboard-guru.html`)
- Pada `public/js/config.js` (`qrDurationDefault: 10`, `qrDurationOptions: [5, 10, 15, 30]`) dan default JS di `db.js` / `dashboard-guru.js`, nilai fallback default adalah `10` menit.
- Namun pada `public/dashboard-guru.html` (baris 334–342), elemen `#select-durasi` masih memiliki opsi `5`, `10`, `15` (`selected`), `30`, `45`, `60`.
- Sesuai batasan Phase 1 untuk **tidak mengubah HTML/layout/desain dashboard**, `public/dashboard-guru.html` **tidak diubah**. Apabila ingin menyelaraskan pilihan default di UI (`selected` pada `10` dan pembatasan ke `[5, 10, 15, 30]`), hal tersebut dapat dilakukan pada fase terpisah atas persetujuan pengguna.

---

## 6. Hal yang Belum Bisa Diuji (Membutuhkan Environment Live)
Pengujian berikut **BELUM BISA DIUJI** dalam sesi ini karena memerlukan sesi login Guru & Siswa aktif terhadap instance Supabase (`pxgpwmseazppgrtnxxfh`):
1. Pembuatan baris nyata di tabel `attendance_sessions` melalui UI Dashboard Guru saat login sebagai akun Guru asli.
2. Pemindaian QR hasil pembuatan sesi oleh akun Siswa melalui Dashboard Siswa dan verifikasi keberhasilan panggilan RPC `submit_presensi(p_token)`.
3. Penanganan pesan error RLS/jaringan nyata di browser ketika koneksi Supabase terputus atau sesi JWT Guru kedaluwarsa.

---

## 7. Kepatuhan Batasan Phase 1
- Konfigurasi Supabase, struktur database, tabel, RPC, RLS, file Firebase, layout/HTML/desain dashboard, fitur lain, dan seluruh akun pengguna tidak diubah.
- Pekerjaan dihentikan pada Phase 1 dan tidak melanjutkan ke Phase 2 sebelum ada persetujuan pengguna.
