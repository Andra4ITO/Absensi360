# LAPORAN IMPLEMENTASI DARK MODE & LIGHT MODE — ABSENSI360

Tanggal: 30 Desember 2026  
Proyek: `C:\Absensi360`  
Status: **SELESAI DIIMPLEMENTASIKAN & TERUJI LOKAL (BELUM DEPLOY)**

---

## 1. Ringkasan Fitur

Fitur **Dark Mode** dan **Light Mode** telah ditambahkan pada seluruh halaman Absensi360 tanpa mengubah struktur layout, navigasi, autentikasi, database, maupun desain Light Mode yang sudah ada:

- **Light Mode (Default):** tampilan tetap 100% identik dengan desain awal; pertama kali aplikasi dibuka (ketika `localStorage` belum memiliki preferensi tema) selalu menggunakan Light Mode.
- **Dark Mode:** menggunakan palet **Dark Navy (`#0B1424`, `#121E31`, `#17263D`)** dan aksen **Cyan/Turquoise (`#2DD4BF`, `#5EEAD4`, `#7DD3FC`)** dengan kontras teks tinggi (`#F1F5F9` / `#CBD5E1` / `#94A3B8`) serta mempertahankan warna semantik status (**Hadir**, **Izin**, **Sakit**, **Alpa**, dan **Terlambat**).
- **Tombol Pengalih Tema (Ikon Matahari / Bulan):** tersedia langsung tanpa reload halaman di:
  - Halaman Login ([index.html](file:///C:/Absensi360/public/index.html))
  - Dashboard Admin ([layout.js](file:///C:/Absensi360/public/js/layout.js))
  - Dashboard Guru & Wali Kelas ([dashboard-guru.html](file:///C:/Absensi360/public/dashboard-guru.html))
  - Dashboard Siswa ([dashboard-siswa.html](file:///C:/Absensi360/public/dashboard-siswa.html))
  - Halaman Lupa Password ([forgot-password.html](file:///C:/Absensi360/public/forgot-password.html)) dan Reset Password ([reset-password.html](file:///C:/Absensi360/public/reset-password.html)) mengikuti tema tersimpan.
- **Penyimpanan Lokal (`localStorage`):** disimpan di kunci `mupa_theme` (`'light'` atau `'dark'`), bertahan saat pindah halaman, refresh, maupun logout lalu login kembali, serta sinkron antar-tab lewat event `storage`. Tidak ada perubahan data akun atau database.

---

## 2. Backup Sebelum Perubahan

Semua file yang dimodifikasi telah dibackup di folder `backup/` dengan akhiran `.before-dark-mode-20261230-0850`:
- `backup/theme.css.before-dark-mode-20261230-0850` (`7.043` byte)
- `backup/ui.js.before-dark-mode-20261230-0850` (`11.899` byte)
- `backup/layout.js.before-dark-mode-20261230-0850` (`56.889` byte)
- `backup/index.html.before-dark-mode-20261230-0850` (`7.399` byte)
- `backup/forgot-password.html.before-dark-mode-20261230-0850` (`3.870` byte)
- `backup/reset-password.html.before-dark-mode-20261230-0850` (`5.277` byte)
- `backup/dashboard-admin.html.before-dark-mode-20261230-0850` (`1.837` byte)
- `backup/dashboard-guru.html.before-dark-mode-20261230-0850` (`43.960` byte)
- `backup/dashboard-guru.js.before-dark-mode-20261230-0850` (`77.939` byte)
- `backup/dashboard-siswa.html.before-dark-mode-20261230-0850` (`46.590` byte)
- `backup/dashboard-siswa.js.before-dark-mode-20261230-0850` (`148.565` byte)

---

## 3. Perubahan File Proyek

1. **[theme.css](file:///C:/Absensi360/public/css/theme.css)**
   - Menambahkan styling tombol `.mupa-theme-toggle-btn` (`--header` dan `--surface`).
   - Menambahkan CSS variables & aturan tema gelap terisolasi di bawah `html.dark` (canvas `#0B1424`, kartu/modal `#121E31`, nested panel/kartu mobile `#17263D`, input `#0E192B`, border `#243856`/`#334B6E`, header/sidebar/bottom-nav navy gelap beraksen cyan).
   - Menjaga background `#qr-container` Guru tetap `#FFFFFF` di Dark Mode agar QR Code presensi tetap mudah dipindai kamera siswa.
   - Menjaga gradien semantik kartu ringkasan Admin (Hadir, Izin, Sakit, Alpa), badge role/status (`emerald`, `sky`/`blue`, `teal`, `amber`, `rose`, `purple`), dan memaksa tampilan cetak terang di `@media print`.
2. **[ui.js](file:///C:/Absensi360/public/js/ui.js)**
   - Menambahkan modul `window.MUPATheme` (`STORAGE_KEY = 'mupa_theme'`, `getTheme`, `applyTheme`, `toggleTheme`, `syncButtons`, `buttonHtml`) dengan event delegation untuk klik tombol `[data-theme-toggle]`, pembaruan `<meta name="theme-color">`, dan sinkronisasi antar-tab via `storage`.
3. **[layout.js](file:///C:/Absensi360/public/js/layout.js)**
   - Menyematkan `#theme-toggle-btn` pada topbar `#admin-header` dan memanggil `window.MUPATheme.syncButtons()` setelah `renderShell()`.
4. **[index.html](file:///C:/Absensi360/public/index.html)**, **[dashboard-admin.html](file:///C:/Absensi360/public/dashboard-admin.html)**, **[dashboard-guru.html](file:///C:/Absensi360/public/dashboard-guru.html)**, **[dashboard-siswa.html](file:///C:/Absensi360/public/dashboard-siswa.html)**, **[forgot-password.html](file:///C:/Absensi360/public/forgot-password.html)**, **[reset-password.html](file:///C:/Absensi360/public/reset-password.html)**
   - Menambahkan inisialisasi sinkron tema di `<head>` untuk mencegah kedipan tema terang saat memuat halaman dalam Dark Mode, serta tombol `#theme-toggle-btn` (ikon matahari/bulan) di header masing-masing.
5. **[dashboard-guru.js](file:///C:/Absensi360/public/js/dashboard-guru.js)** & **[dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js)**
   - Menghapus baris lama `document.documentElement.classList.remove('dark')` yang sebelumnya memaksa mode terang.
   - Menjaga `mupa_theme` di `dashboard-guru.js` apabila fallback `localStorage.clear()` terpanggil.

---

## 4. Hasil Pengujian

### A. Pemeriksaan Sintaks JS
- `node --check` pada seluruh file `.js` non-vendor di `public/`: **lulus (`FINAL_JS_SYNTAX_BAD=0`)**.

### B. Pengujian Browser E2E (`test-dark-light-mode.mjs`)
> **Catatan Lingkungan Uji:** Pengujian dijalankan pada server lokal `http://127.0.0.1:3000`. Halaman login `/` diuji langsung tanpa mock; dashboard terautentikasi (`Admin`, `Guru + Wali Kelas`, `Siswa`) diuji menggunakan mock sesi Auth/Supabase dan stub kamera `Html5Qrcode` agar tidak mengubah data produksi.

Hasil eksekusi (`ALL_DARK_LIGHT_MODE_TESTS_PASSED`):
- **Halaman Login (`/`):**
  - Kunjungan awal (Light Mode default): `stored: null`, `dataTheme: "light"`, `hasDark: false`, `mainBg: "rgb(248, 250, 252)"`, `inputBg: "rgb(255, 255, 255)"`.
  - Klik `#theme-toggle-btn` tanpa reload: `stored: "dark"`, `dataTheme: "dark"`, `hasDark: true`, `mainBg: "rgb(11, 20, 36)"`, `inputBg: "rgb(14, 25, 43)"`, `headingColor: "rgb(241, 245, 249)"`.
- **Dashboard Admin (`1280x800` & `390x844`):**
  - Tema gelap bertahan lintas halaman (`hasDark: true`, `bodyBg: "rgb(11, 20, 36)"`, `cardBg: "rgb(18, 30, 49)"`, `headerBg: "rgb(14, 27, 46)"`), Bottom Navigation (`Data Izin`) tetap berpindah view tunggal tanpa horizontal overflow (`overflow: false`).
- **Dashboard Guru + Wali Kelas (`1280x800` & `390x844`):**
  - Menu & kartu Wali Kelas tampil dengan teks jelas (`waliVisible: true`), `#qr-container` mempertahankan `rgb(255, 255, 255)` untuk keterbacaan QR Code (`overflow: false`).
- **Dashboard Siswa (`1280x800` & `390x844`):**
  - Toggle Dark → Light langsung mengembalikan warna asli (`bodyBg: "rgb(248, 250, 252)"`, `riwayatBg: "rgb(255, 255, 255)"`) tanpa reload.
  - Toggle kembali ke Dark → `Auth.logout(true)` → `localStorage.getItem('mupa_theme')` tetap `'dark'` (`afterLogoutTheme: "dark"`), dan setelah `Page.reload()` Dark Mode tetap aktif (`siswaReloadDark.hasDark: true`).
- **Error Runtime & Console:** `pageErrorsCount: 0`, `consoleErrorsCount: 0`.

### C. Pemeriksaan Visual Screenshot
Screenshot desktop dan mobile (`light-login-desktop.png`, `dark-login-desktop.png`, `dark-admin-desktop.png`, `dark-admin-mobile.png`, `dark-guru-wali-desktop.png`, `dark-guru-wali-mobile.png`, `dark-siswa-desktop.png`, `dark-siswa-mobile.png`) telah diperiksa dan keterbacaan teks, input, kartu status, tabel, serta Bottom Navigation terkonfirmasi rapi di kedua mode.

---

## 5. Catatan
- Perubahan masih berada di workspace lokal `C:\Absensi360` dan **belum dideploy** ke Firebase Hosting (`ab360new`).
