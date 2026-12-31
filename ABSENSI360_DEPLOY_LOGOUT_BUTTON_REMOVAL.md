# LAPORAN DEPLOYMENT & VERIFIKASI LIVE — PENGHAPUSAN TOMBOL KELUAR SISWA & BOTTOM NAVIGATION SINGLE-VIEW

Tanggal: 28 Desember 2026  
Proyek: `C:\Absensi360`  
Target Firebase Project: `ab360new`  
URL Live: https://ab360new.web.app  
Status: **DEPLOY HOSTING SELESAI & TERVERIFIKASI LIVE**

---

## 1. Ringkasan Perubahan yang Dideploy

Deployment ini mempublikasikan seluruh pembaruan lokal terbaru ke Firebase Hosting (`--only hosting`):

1. **Penghapusan tombol `#btn-logout-siswa` ("Keluar dari Akun Siswa") di pojok kanan bawah Dashboard Siswa**
   - [dashboard-siswa.html](file:///C:/Absensi360/public/dashboard-siswa.html#L720-L726): menghapus container divider dan `<button id="btn-logout-siswa">Keluar dari Akun Siswa</button>` di bagian bawah `#panel-pengumuman`.
   - [dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js#L3286-L3298): menghapus fungsi mati `initLogout()` yang sebelumnya menarget `#btn-logout-siswa`, sambil mempertahankan tombol logout sidebar `#sidebar-logout-btn` (`Keluar`) dan fungsi logout global `Auth.logout()`.
2. **Perbaikan Bottom Navigation Android menjadi Perpindahan View Terpisah + Dukungan Tombol Back (`< 1024px`)**
   - [theme.css](file:///C:/Absensi360/public/css/theme.css#L124-L127): kelas `.mupa-mobile-view-hidden` pada `@media (max-width: 1023.98px)` agar hanya view aktif yang tampil di Android/tablet tanpa memengaruhi desktop (`>= 1024px`).
   - [layout.js](file:///C:/Absensi360/public/js/layout.js#L860-L1085): `initBottomNav()`, `window.Layout.setMobileViewHandler`, `window.Layout.refreshMobileView`, `window.Layout.navigateMobileView`, `history.pushState` + `popstate` / `hashchange` untuk tombol Back tanpa auto-scroll ke anchor.
   - [dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js#L48-L80), [dashboard-guru.html](file:///C:/Absensi360/public/dashboard-guru.html#L423-L440), [dashboard-guru.js](file:///C:/Absensi360/public/js/dashboard-guru.js#L347-L410), [dashboard-siswa.html](file:///C:/Absensi360/public/dashboard-siswa.html#L314-L378), [dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js#L3232-L3282).
3. **Pembaruan Versi Cache Service Worker PWA**
   - [sw.js](file:///C:/Absensi360/public/sw.js#L26): `CACHE_VERSION` dinaikkan dari `'20261228-v6'` ke `'20261228-v7'` agar perangkat pengguna langsung membersihkan cache lama dan memuat HTML/CSS/JS terbaru.

---

## 2. Backup Sebelum Deployment

Tersimpan di folder `backup/` dengan akhiran `.before-deploy-logout-removal-20261228-1330` (serta backup pra-edit `.before-remove-siswa-logout-20261228-1052`):
- `backup/sw.js.before-deploy-logout-removal-20261228-1330` (`8.781` byte)
- `backup/theme.css.before-deploy-logout-removal-20261228-1330` (`7.043` byte)
- `backup/layout.js.before-deploy-logout-removal-20261228-1330` (`56.889` byte)
- `backup/dashboard-admin.js.before-deploy-logout-removal-20261228-1330` (`130.702` byte)
- `backup/dashboard-guru.html.before-deploy-logout-removal-20261228-1330` (`43.960` byte)
- `backup/dashboard-guru.js.before-deploy-logout-removal-20261228-1330` (`77.939` byte)
- `backup/dashboard-siswa.html.before-deploy-logout-removal-20261228-1330` (`46.590` byte)
- `backup/dashboard-siswa.js.before-deploy-logout-removal-20261228-1330` (`148.565` byte)

---

## 3. Pemeriksaan Pra-Deploy & Proses Deployment

1. **Pemeriksaan Sintaks JS (`node --check` seluruh JS non-vendor di `public/`):** lulus (`JS_SYNTAX_BAD=0`, dan re-check final `public/sw.js` sesudah edit lulus sebelum deploy).
2. **Validasi Konfigurasi (`firebase.json`, `.firebaserc`, `public/manifest.webmanifest`):**
   - Ketiga file JSON valid (`JSON_OK`).
   - `.firebaserc` menunjuk project default `ab360new`.
   - `firebase.json` menunjuk `"public": "public"` dengan `ignore` untuk `firebase.json`, `**/.*`, `**/node_modules/**`, `**/*.bak`, `**/*.bak2`, `**/*.backup`, dan `**/*.md`.
3. **Verifikasi Logout Global:**
   - `Auth.logout` di [auth.js](file:///C:/Absensi360/public/js/auth.js#L228), `#logout-btn` Admin di [layout.js](file:///C:/Absensi360/public/js/layout.js#L164-L165), `#sidebar-logout-btn` & `#btn-logout-guru` di [dashboard-guru.js](file:///C:/Absensi360/public/js/dashboard-guru.js#L314-L341), serta `#sidebar-logout-btn` Siswa di [dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js#L3286-L3298) tetap utuh.
4. **Pengujian Browser Pra-Deploy Terakhir (`test-android-bottom-nav.mjs`, mock Auth/Supabase + stub kamera):**
   - `ALL_SINGLE_VIEW_BOTTOM_NAV_TESTS_PASSED` (`pageErrorsCount: 0`, `consoleErrorsCount: 0`): tombol `#btn-logout-siswa` & teks `"Keluar dari Akun"` terkonfirmasi hilang, `#sidebar-logout-btn` tetap ada, serta perpindahan view + tombol Back lulus pada Siswa (`390x844`, `360x800`, desktop `1280x800`), Admin, Guru Biasa, dan Guru Wali Kelas.
5. **Eksekusi Deploy:**
   - Perintah: `npx.cmd firebase-tools deploy --only hosting --project ab360new`
   - Hasil: `Deploy complete!` (`38` file ditemukan di `public`, `8` file baru diunggah, rilis Hosting selesai).
   - Tidak ada deploy Firestore Rules, Functions, atau perubahan SQL/database Supabase.

---

## 4. Hasil Verifikasi Setelah Deploy (`https://ab360new.web.app`)

### A. HTTP Status Halaman & Aset Utama
- `200 OK`: `https://ab360new.web.app/`, `/dashboard-siswa`, `/dashboard-guru`, `/dashboard-admin`, `/css/theme.css`, `/js/layout.js`, `/js/dashboard-siswa.js`, `/js/dashboard-guru.js`, `/js/dashboard-admin.js`, `/js/auth.js`
- `200 OK` (`Cache-Control=no-cache`): `https://ab360new.web.app/sw.js`
- `ERR=404`: `https://ab360new.web.app/js/auth.js.bak` (terkonfirmasi file backup tidak terpublikasikan)

### B. Verifikasi Browser Live (`verify-live-deploy.mjs`)
> **Catatan Lingkungan Uji:** Halaman login `/` diperiksa langsung tanpa mock, sedangkan verifikasi DOM dashboard terautentikasi (`/dashboard-siswa`, `/dashboard-guru`, `/dashboard-admin`) memuat HTML/CSS/JS live dari `https://ab360new.web.app` dengan mock sesi Auth/Supabase agar tidak mengubah akun maupun data produksi.

- **Hasil:** `LIVE_DEPLOY_VERIFIED` (`pageErrorsCount: 0`, `consoleErrorsCount: 0`):
  - **Halaman Login `/`:** tampil normal (`hasForm: true`, `hasLogo: true`, `swControllerOrReady: true`).
  - **Dashboard Siswa Live (`/dashboard-siswa`):**
    - Desktop `1280x800`: Bottom Navigation tersembunyi (`bnavDisplay: "none"`), tanpa overflow (`overflow: false`).
    - Mobile Android `390x844`:
      - `#btn-logout-siswa` tidak ada (`hasBtnBefore: false`, `hasBtnOnInfo: false`) dan teks `"Keluar dari Akun"` tidak ditemukan (`hasTxtBefore: false`, `hasTxtOnInfo: false`).
      - Tombol logout sidebar `#sidebar-logout-btn` tetap tersedia (`hasSidebarLogout: true`).
      - Bottom Navigation tampil dengan `6` item (`overflow: false`).
      - Perpindahan view terpisah terverifikasi: `beranda` (`["siswa-ringkasan-cards"]`) → `area-presensi` (`["area-presensi"]`) → `panel-pengumuman` (`["panel-pengumuman"]`).
      - Tombol Back (`history.back()`) kembali tepat ke view sebelumnya (`hash: "#area-presensi"`, `vis: ["area-presensi"]`, `active: "area-presensi"`).
  - **Dashboard Admin & Guru Live:** Desktop & mobile lulus tanpa overflow (`overflow: false`), header Admin tetap biru (`rgb(30, 58, 95)`), dan Bottom Navigation Admin (`9` item) serta Guru Wali (`7` item) berfungsi normal.
  - **Screenshot Live Siswa (`#panel-pengumuman`):** `live-siswa-no-logout-mobile.png` terkonfirmasi menampilkan Informasi Sekolah bersih tanpa tulisan/tombol `Keluar dari Akun Siswa`.
