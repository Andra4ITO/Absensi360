# PRIORITAS DEADLINE — LAPORAN PERBAIKAN DASHBOARD GURU ABSENSI360

**Tanggal:** 2026-12-05  
**Proyek:** `C:\Absensi360`  
**Status:** Selesai & terverifikasi melalui pengujian mock Supabase lokal (belum diuji live pada browser/Supabase produksi).

---

## 1. File Backup Sebelum Perubahan
- `C:\Absensi360\backup\dashboard-guru-before-supabase-sync.js` (39.459 bytes)

*Catatan: `public/js/db.js` dan `public/dashboard-guru.html` diperiksa dan dipastikan sudah memiliki signature & struktur DOM yang sesuai (`DB.listSessionsByGuru`, `DB.closeSession`, `DB.getSessionAttendees`), sehingga tidak perlu diubah.*

---

## 2. Pemeriksaan Signature `window.DB` & Struktur Kolom Supabase
1. **`DB.getSessionAttendees(sesiId)`** (`public/js/db.js`, baris 394–398):
   - Memanggil RPC `get_session_attendees({ p_sesi_id: sesiId })`.
   - Mengembalikan array baris `public.attendance_records` (`siswa_nis`, `siswa_nama`, `waktu_scan`, `sesi_id`, `siswa_id`, `status`) atau melempar `Error`.
2. **`DB.listSessionsByGuru(guruId)`** (`public/js/db.js`, baris 361–366):
   - Query `attendance_sessions` berdasarkan `guru_id`, urut `dibuka_pada DESC`.
   - Mengembalikan array baris `public.attendance_sessions` (`id`, `token`, `guru_id`, `guru_nama`, `mapel_id`, `mapel_nama`, `kelas_nama`, `jurusan`, `tanggal`, `durasi_menit`, `status`, `dibuka_pada`, `expires_at`, `jumlah_hadir`).
3. **`DB.closeSession(id)`** (`public/js/db.js`, baris 373–379):
   - Memperbarui `status = 'ditutup'` dan `ditutup_pada = now()` pada `attendance_sessions`, mengembalikan baris `r.data` atau melempar `Error`.
4. **Pembatasan RLS pada `profiles`:**
   - Kebijakan `p_profiles_select` (`id = auth.uid() OR is_admin()`) tidak mengizinkan role `guru` membaca daftar baris siswa di `profiles`, sehingga total siswa per kelas di sisi Guru ditampilkan secara jujur (`-` bila tidak tersedia) alih-alih angka hardcoded `36` atau `localStorage['mupa_users']`.

---

## 3. Perubahan yang Diterapkan pada `public/js/dashboard-guru.js`

1. **Helper Terpadu (`mapDbSessionToUi`, `isSessionActiveNow`, `getEffectiveHadirCount`, `escGuru`)** *(baris 289–340)*:
   - Memetakan baris `attendance_sessions` Supabase secara konsisten ke bentuk UI dan menjaga HTML escaping.
   - Menghitung jumlah hadir per sesi berdasarkan `jumlah_hadir` dari Supabase (serta sinkron dengan `daftarHadir.length` untuk sesi yang sedang dibuka).
2. **`loadDaftarHadir(sessionId)` & `renderDaftarHadir()`** *(baris 810–878)*:
   - Mengambil peserta sesi secara langsung dari `await window.DB.getSessionAttendees(targetId)`.
   - Memetakan kolom Supabase (`siswa_nis`, `siswa_nama`, `waktu_scan`) dan **tidak lagi** menjadikan `localStorage['mupa_presensi_records']` sebagai sumber data.
   - Pada kegagalan koneksi/RPC: mengosongkan tabel daftar hadir dan menampilkan toast error.
3. **`loadRiwayatSesi()` & `renderRiwayatSesi()`** *(baris 880–930)*:
   - Memanggil `await window.DB.listSessionsByGuru(guruId)` untuk memuat seluruh riwayat sesi ke variabel `riwayatSesi` dan menampilkannya dengan jumlah hadir Supabase (`getEffectiveHadirCount`).
   - Pada kegagalan DB: menampilkan toast error dan mengosongkan tabel tanpa fallback ke sesi palsu `localStorage`.
4. **`renderStats()` & `updateGuruStats(sessionsInput)`** *(baris 795–807, 934–986)*:
   - `renderStats()` memakai `daftarHadir.length` hasil `getSessionAttendees` untuk `#stat-hadir`, dan menampilkan `-` untuk `#stat-total` / `#stat-belum` ketika roster siswa tidak tersedia di bawah RLS.
   - `updateGuruStats()` menghitung `#guru-stat-sesi`, `#guru-stat-aktif`, `#guru-stat-presensi`, `#guru-rekap-sesi`, `#guru-rekap-kehadiran`, `#guru-rekap-aktif`, dan banner `#guru-presensi-aktif` dari data Supabase (`riwayatSesi`), serta `#guru-stat-mapel` dari `guruUser.subject_ids` profil Supabase.
5. **`AttendanceStore.closeSession(id)` & `tutupSesi()`** *(baris 123–145, 710–736)*:
   - Menunggu konfirmasi server lewat `await window.DB.closeSession(id)` dan memastikan `closedRow.status === 'ditutup'`.
   - Tombol `Tutup Sesi` dinonaktifkan sementara selama proses; toast sukses hanya ditampilkan setelah Supabase mengonfirmasi perubahan, diikuti pembaruan cache lokal & `await loadRiwayatSesi()`. Bila DB gagal, toast error ditampilkan dan sesi aktif tetap dipertahankan.
6. **`exportRiwayatGuru()`** *(baris 989–1021)*:
   - Mengekspor CSV berdasarkan `riwayatSesi` yang dimuat dari Supabase (otomatis memanggil `loadRiwayatSesi()` bila belum dimuat), sekaligus memperbaiki regex escaping tanda kutip CSV (`/"/g`).
7. **Sistem QR & Autentikasi Tetap Utuh:**
   - Pembuatan sesi QR (`DB.createSession`, `AttendanceStore.createSession`, `generateQR`, validasi token `QR-`), countdown, autentikasi `auth.js`, dan pilihan durasi `5, 10, 15, 30` tidak diubah.

---

## 4. Hasil Pengujian (Pasca-Suntingan Final)

Seluruh pemeriksaan dijalankan setelah suntingan final selesai dengan **exit code 0**:

1. **Pemeriksaan Sintaks (`vm.Script`):**
   - `public/js/dashboard-guru.js`: **SYNTAX_OK**
   - `public/js/db.js`: **SYNTAX_OK**
2. **`verify_dashboard_guru_supabase.js`** *(mock Supabase `getSessionAttendees`, `listSessionsByGuru`, `closeSession` + `localStorage` diracuni data palsu)* — **7 skenario PASS**:
   - `loadDaftarHadir` & `renderStats` membaca peserta Supabase (`Ahmad Supabase`, `Budi Supabase`) dan mengabaikan entri palsu `localStorage`.
   - `loadRiwayatSesi` & `updateGuruStats` menampilkan sesi, status, total hadir (`7`), dan total mapel (`3` dari `subject_ids`) sesuai data Supabase dan mengabaikan sesi lokal palsu.
   - `exportRiwayatGuru` mengekspor sesi Supabase dengan escaping tanda kutip `""` yang valid.
   - `tutupSesi` menunggu konfirmasi `DB.closeSession`, baru menampilkan toast sukses dan memperbarui statistik aktif menjadi `0`.
   - Kegagalan koneksi (`Failed to fetch`) pada `loadDaftarHadir`, `loadRiwayatSesi`, dan `tutupSesi` tertangani bersih dengan toast error tanpa unhandled exception maupun fallback ke `localStorage`.
3. **Uji Regresi QR (`verify_phase1_1.js` & `verify_qr_sync.js`):**
   - Seluruh skenario sinkronisasi token QR, pilihan durasi `[5, 10, 15, 30]`, pencegahan pemakaian ulang sesi/token lama `TKN-`, dan error handling `DB.createSession` tetap **PASS**.

---

## 5. Cakupan yang Belum Diuji Live
Pengujian terhadap database Supabase produksi (`pxgpwmseazppgrtnxxfh`) melalui browser aktif dengan akun Guru asli dan pemindaian QR Siswa live **belum dijalankan** karena perubahan belum diuji di browser live pada tahap ini.
