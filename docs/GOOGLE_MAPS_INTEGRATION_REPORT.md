# Laporan Integrasi Google Maps — Dashboard Siswa Absensi360

**Proyek:** `C:\Absensi360`  
**File Dimodifikasi:**  
1. `public/js/config.js`
2. `public/js/dashboard-siswa.js`  

**File Backup:**  
1. `backup/config-before-gmaps.js`  
2. `backup/dashboard-siswa-before-gmaps.js`  

**Tanggal:** 27 November 2026  

---

## 1. Ringkasan Pekerjaan

Integrasi Google Maps JavaScript API telah selesai diterapkan pada Dashboard Siswa (khususnya komponen `#parking-map`) dengan ketentuan:
1. **Google Maps API Key**: Telah dikonfigurasikan pada `config.js` dan dibaca dinamis oleh `dashboard-siswa.js`. *(Sesuai instruksi keamanan, nilai raw API key disamarkan dalam laporan ini: `AIzaSy...7Tk`).*
2. **Titik Lokasi Sekolah**:
   - Latitude: `-7.663035`
   - Longitude: `110.4143683`
   - Radius Geofence: `100 meter`
3. **Marker & Radar Geofence**:
   - **Marker Sekolah**: Ditampilkan dengan info window berisi nama sekolah (`SMKS Muhammadiyah Pakem`) dan alamat resmi.
   - **Marker Siswa**: Ditampilkan dinamis menggunakan marker lingkaran hijau Emerald (`#10B981`) saat posisi GPS berhasil didapatkan.
   - **Lingkaran Radar Geofence**: Mengelilingi sekolah dengan radius 100 meter berwarna Teal (`#0D9488`) berlatar transparan.
4. **Tombol Refresh Lokasi**:
   - Event listener click pada tombol `#btn-gps-refresh` ("Perbarui Lokasi") dan `#btn-parking-absen` telah dihubungkan langsung ke fungsi pembaruan koordinat GPS nyata siswa dan penyesuaian posisi marker di peta Google Maps.
5. **Mekanisme Fallback**:
   - Jika Google Maps belum termuat, koneksi internet offline, atau API Key ditolak, sistem secara otomatis mengalihkan tampilan ke **visualisasi radar canvas lokal** tanpa memutus fungsionalitas geofencing GPS siswa.
   - Ditambahkan hook `window.gm_authFailure` untuk menangkap error autentikasi/pembatasan referrer secara aman tanpa merusak aplikasi.

---

## 2. Rincian Teknis Implementasi

### A. Konfigurasi `public/js/config.js`
- Properti `window.MUPA.googleMapsApiKey` diisi dengan API Key yang disediakan atau membaca environment variable `__MUPA_ENV__.GOOGLE_MAPS_API_KEY`.
- Properti `window.MUPA.school` memastikan koordinat default adalah `-7.663035`, `110.4143683`, radius `100` meter.

### B. Logika Peta `public/js/dashboard-siswa.js`
- **Inisialisasi Peta (`initGoogleMap`)**:
  - Container `#parking-map` disesuaikan agar bersih dan overflow rapi saat peta Google Maps dimuat.
  - Map dibuat dengan opsi interaktif: zoom 17, fullscreen control aktif, kontrol streetview/maptype dinonaktifkan agar tampilan fokus dan bersih.
  - Lingkaran radar geofence `google.maps.Circle` dibuat dengan radius 100m.
- **Pembaruan Marker (`updateGoogleMapMarkers`)**:
  - Memperbarui posisi marker `gmapUserMarker` saat siswa merefresh lokasi.
  - Menyesuaikan `bounds` peta secara otomatis jika jarak siswa melebihi 200 meter agar kedua titik (sekolah dan siswa) tetap terlihat dalam viewport.
- **Event Listener Tombol**:
  - Tombol `#btn-gps-refresh` memicu `requestGpsOnce()`.
  - Tombol `#btn-parking-absen` memicu `absensiParking()`.

---

## 3. Panduan Pembatasan API Key di Google Cloud Console (Wajib)

Untuk menjaga keamanan kuota dan mencegah penyalahgunaan API Key oleh pihak lain, lakukan pembatasan di Google Cloud Console:

1. Buka [Google Cloud Console - Credentials](https://console.cloud.google.com/apis/credentials).
2. Pilih API Key yang digunakan (`AIzaSy...7Tk`).
3. **Application restrictions (Pembatasan Aplikasi)**:
   - Pilih **Websites (HTTP referrers)**.
   - Tambahkan URL berikut pada daftar website:
     - `http://localhost/*`
     - `http://localhost:*/*`
     - `http://127.0.0.1/*`
     - `http://127.0.0.1:*/*`
     - Domain sekolah / hosting jika sudah ada (contoh: `https://*.mupa.sch.id/*` atau domain deploy).
4. **API restrictions (Pembatasan API)**:
   - Pilih **Restrict key**.
   - Centang **Maps JavaScript API** saja.
   - Jangan aktifkan API lain yang tidak diperlukan pada key ini.
5. Klik **Save**.

---

## 4. Hasil Verifikasi

Pengujian dilakukan melalui script verifikasi otomatis `test_gmaps.js`:
- `MUPA.school`: `{ lat: -7.663035, lng: 110.4143683, radiusM: 100 }` (SESUAI).
- `googleMapsApiKey`: Terkonfigurasi dengan format valid (SESUAI).
- `Syntax Check`: Bebas error sintaks (PASSED).
- `Marker & Geofence Circle`: Terpasang di `#parking-map` (PASSED).
- `Button Listeners`: `#btn-gps-refresh` & `#btn-parking-absen` terhubung (PASSED).
- `Dashboard Admin/Guru, Auth, Database, Layout`: Utuh & tidak diubah (PASSED).
