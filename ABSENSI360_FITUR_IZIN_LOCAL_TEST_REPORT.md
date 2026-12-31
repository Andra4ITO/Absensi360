# LAPORAN PENGUJIAN LOKAL FITUR IZIN — ABSENSI360

**Tanggal Pengujian:** 28 Desember 2026  
**Proyek:** `C:\Absensi360`  
**Server Lokal:** `http://localhost:3000` (`npx.cmd --yes http-server public -p 3000 -c-1`)  

---

## 1. Ringkasan Eksekutif & Kendala Pengujian Akun Live

Pengujian browser lokal secara **read-only** telah dijalankan pada `http://localhost:3000/` tanpa mengubah file proyek, tanpa menjalankan SQL, tanpa deployment, dan tanpa mutasi data Supabase produksi.

Namun, pengujian pada halaman dashboard terautentikasi menggunakan **akun live** terhenti sebelum masuk ke dashboard karena dua kendala nyata:
1. **Koneksi Chrome DevTools ke browser pengguna gagal:** Sub-agen browser (`browser`) melaporkan error `Could not find DevToolsActivePort for chrome at C:\Users\ndra mbut\AppData\Local\Google\Chrome\User Data\DevToolsActivePort (ENOENT)`. Oleh karena itu, sesi atau kredensial akun yang tersimpan di Google Chrome pengguna belum dapat diakses untuk inspeksi read-only.
2. **Tidak tersedia sesi/kredensial akun uji & kebutuhan staging untuk mutasi:** Pada lingkungan headless Edge lokal tidak tersedia kredensial akun Siswa, Guru Mapel, Guru Wali Kelas, maupun Admin. Selain itu, sesuai aturan keselamatan (*dilarang mengubah data produksi dan membuat pengajuan izin sungguhan*), pengujian alur mutasi (kirim izin, batalkan, setujui, tolak) **dihentikan** dan memerlukan **akun serta database staging khusus** sebelum dapat diuji secara end-to-end terhadap backend Supabase nyata.

---

## 2. Tabel Status Pengujian Setiap Fitur

| No | Aspek yang Diuji | Status | Rincian Hasil Observasi |
|---|---|---|---|
| 1 | Tampilan menu Izin Siswa | **BELUM DIUJI** | Belum dapat diakses pada akun Siswa live karena belum ada sesi login Siswa / koneksi Chrome DevTools gagal (`DevToolsActivePort` tidak ada). *(Teruji terpisah di mock E2E lokal sebelumnya, bukan akun live.)* |
| 2 | Formulir ketiga jenis izin sekolah & izin pembelajaran | **BELUM DIUJI** | Belum dapat diuji langsung pada akun Siswa live; pengujian submit/mutasi formulir memerlukan **akun dan database staging khusus** agar tidak menulis ke Supabase produksi. |
| 3 | Riwayat dan status izin Siswa | **BELUM DIUJI** | Belum dapat diverifikasi pada akun Siswa live. |
| 4 | Menu Guru Pengampu (`Permintaan Izin Pelajaran`) | **BELUM DIUJI** | Belum dapat diverifikasi pada akun Guru live; aksi Setujui/Tolak membutuhkan database staging khusus. |
| 5 | Menu Wali Kelas (`Persetujuan Izin Sekolah` & `Informasi Izin Pelajaran`) | **BELUM DIUJI** | Belum dapat diverifikasi pada akun Guru Wali Kelas live. |
| 6 | Dashboard Admin dan pemantauan izin (`Data Izin` & `Rekap`) | **BELUM DIUJI** | Belum dapat diverifikasi pada akun Admin live. |
| 7 | Responsif desktop dan mobile | **LULUS (Halaman Login)** / **BELUM DIUJI (Dashboard Live)** | Halaman utama `http://localhost:3000/` lulus uji tanpa overflow horizontal pada Desktop (`scrollWidth=1256`, `innerWidth=1256`, `overflow=false`) dan Mobile (`390x844`, `scrollWidth=390`, `innerWidth=390`, `overflow=false`). Tampilan dashboard setelah login belum diuji karena belum ada sesi akun aktif. |
| 8 | Error Console dan Network | **LULUS (Halaman Login & Guard)** / **BELUM DIUJI (API Dashboard Terautentikasi)** | Pada pengujian `http://localhost:3000/` serta akses ke `dashboard-siswa.html`, `dashboard-guru.html`, dan `dashboard-admin.html` tanpa sesi: `consoleErrors=[]`, `pageErrors=[]`, dan `failedNet=[]`. Request API terautentikasi ke Supabase belum diuji karena belum login. |
| 9 | Kesesuaian role dan visibilitas menu | **LULUS (Proteksi Tanpa Login)** / **BELUM DIUJI (Antar-Role Live)** | Akses langsung ke `/dashboard-siswa.html`, `/dashboard-guru.html`, dan `/dashboard-admin.html` tanpa sesi berhasil di-redirect seluruhnya ke `/`. Perbedaan visibilitas menu antar-role (`Siswa`, `Guru Mapel Biasa`, `Guru Wali Kelas`, `Admin`) pada akun live belum diuji. |

---

## 3. Bukti Observasi Teknis

- **Probe Browser Lokal Read-Only (`local-browser-ro-check.mjs` terhadap `http://localhost:3000`):**
  - `desktopLogin`: `url="http://localhost:3000/"`, `title="Login — Sistem Presensi Digital MUPA"`, `hasForm=true`, `overflow=false` (`1256 / 1256`)
  - `mobileLogin`: `390x844`, `overflow=false` (`390 / 390`)
  - `guards`: `dashboard-siswa.html -> "/"`, `dashboard-guru.html -> "/"`, `dashboard-admin.html -> "/"`
  - `consoleErrors`: `[]` (`0`)
  - `pageErrors`: `[]` (`0`)
  - `failedNet`: `[]` (`0`)
- **Kendala Browser Inspector (`browser` subagent):**
  - Tool `mcp_chrome_devtools_list_pages` gagal terhubung karena Google Chrome belum menjalankan remote debugging (`C:\Users\ndra mbut\AppData\Local\Google\Chrome\User Data\DevToolsActivePort` tidak ditemukan).

---

## 4. Langkah yang Diperlukan untuk Melanjutkan Pengujian

1. **Untuk pengujian tampilan read-only dengan sesi Google Chrome Anda di `http://localhost:3000`:**
   - Buka `chrome://inspect/#remote-debugging` di Google Chrome, aktifkan remote debugging, pastikan Chrome berjalan dengan port debugging aktif (dan tidak ada proses Chrome lama yang bentrok), lalu lanjutkan inspeksi read-only dashboard Siswa, Guru/Wali Kelas, dan Admin.
2. **Untuk pengujian fungsi mutasi (ajukan izin, batalkan izin, setujui/tolak Wali Kelas & Guru Pengampu, verifikasi Realtime & rekap nyata):**
   - Siapkan **project/database Supabase staging terpisah** dan **akun uji khusus staging** (Admin, Guru Mapel Biasa, Guru Wali Kelas, Siswa) agar database produksi (`pxgpwmseazppgrtnxxfh`) tidak mengalami mutasi data.
