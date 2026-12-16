# Laporan Diagnosis dan Perbaikan Masalah GPS Siswa — Absensi360

**Proyek:** `C:\Absensi360`  
**File Dimodifikasi:** `public/js/dashboard-siswa.js`  
**File Backup:** `backup/dashboard-siswa-before-gps-fix.js`  
**Tanggal:** 27 November 2026  

---

## 1. Hasil Diagnosis Permasalahan

Berdasarkan pemeriksaan mendalam terhadap 8 poin yang diminta:

1. **Fungsi Pengambilan GPS (`requestGpsOnce`):**
   - **Penyebab Utama:** Pada saat halaman pertama kali dimuat (`initParkingGps`), fungsi `requestGpsOnce()` **tidak pernah dipanggil secara otomatis**. Fungsi tersebut hanya menunggu klik tombol `#btn-gps-refresh` atau link `#section-parkir` (yang sudah tidak berupa link navigasi di HTML terbaru). Akibatnya, peta Google Maps hanya memuat marker sekolah dan lingkaran radius, sedangkan marker siswa berstatus `null` (belum ada).
2. **Eksekusi `navigator.geolocation.getCurrentPosition`:**
   - Parameter sebelumnya menggunakan `{ enableHighAccuracy: true, timeout: 15000 }` tanpa fallback. Pada perangkat laptop, PC desktop, atau perangkat dalam ruangan yang tidak memiliki chip GPS satelit fisik, pemanggilan ini sering mengalami timeout (15 detik) atau error `POSITION_UNAVAILABLE`.
3. **Pemberian Izin Lokasi oleh Browser:**
   - Tidak ada pengecekan izin awal via `navigator.permissions`. Jika izin ditolak atau belum diaktifkan, pesan error yang tampil sebelumnya terlalu umum.
4. **Callback Success & Error GPS:**
   - Callback error sebelumnya hanya menangani `PERMISSION_DENIED` dan `POSITION_UNAVAILABLE`, sementara kode `TIMEOUT` tidak memiliki penanganan khusus sehingga masuk ke pesan default generic.
5. **Koordinat Diterima Namun Marker Tidak Muncul:**
   - Jika koordinat berhasil diterima pada pengujian di luar area sekolah (misalnya saat diuji dari rumah atau kantor yang berjarak >200 meter dari sekolah di Pakem), peta sebelumnya di-center ke sekolah pada zoom 17 (~300m total lebar pandang). Akibat fungsi `fitBounds` yang belum stabil saat inisialisasi awal, koordinat siswa berada di luar bidang pandang (off-screen viewport) kontainer `#parking-map`.
   - Marker siswa sebelumnya menggunakan ikon `SymbolPath.CIRCLE` tanpa `zIndex` tinggi, sehingga dapat tertutup oleh `gmapSchoolMarker` atau radius geofence.
6. **Ketersediaan Objek Google Maps Saat GPS Diperoleh:**
   - `initGoogleMap` belum memiliki guard promise caching (`gmapInitPromise`), sehingga jika request GPS selesai bersamaan dengan pemuatan skrip Maps, terdapat potensi race condition.
7. **Tombol `#btn-gps-refresh`:**
   - Event listener telah terpasang, namun feedback visual teks tombol dan penanganan error timeout belum optimal.
8. **Error JavaScript:**
   - Tidak ada error sintaks yang mematikan skrip, namun alur asinkron dan pembatasan viewport menyebabkan marker tidak terlihat.

---

## 2. Rincian Perbaikan Minimal yang Diterapkan

1. **Peningkatan Deteksi Izin Otomatis (Permissions API):**
   - Pada `initParkingGps()`, sistem kini memeriksa izin browser (`navigator.permissions.query({ name: 'geolocation' })`). Jika izin sudah *granted*, lokasi siswa langsung diambil secara otomatis tanpa mengharuskan siswa menekan tombol terlebih dahulu.
2. **Dual-Strategy Geolocation (Satelit + Fallback Jaringan):**
   - `requestGpsOnce` kini mencoba akurasi tinggi (GPS satelit) dengan batas waktu 8 detik. Jika gagal/timeout (khas pada PC/laptop atau dalam ruangan), sistem secara otomatis melakukan fallback kedua menggunakan akurasi standar (network/Wi-Fi positioning, timeout 10 detik).
3. **Pesan Status yang Jelas & Informatif (4 Kondisi Utama):**
   - **GPS Berhasil:**  
     - Di dalam radius: *"Lokasi GPS berhasil! Anda berada di area sekolah (X m dari sekolah)"* + toast sukses.  
     - Di luar radius: *"Lokasi GPS berhasil. Anda berada di luar area sekolah (X m dari sekolah)"* + status amber.
   - **Izin Ditolak (`PERMISSION_DENIED`):**  
     *"Izin lokasi ditolak. Silakan izinkan akses lokasi (GPS) pada pengaturan browser Anda, lalu klik 'Perbarui Lokasi'."*
   - **GPS Tidak Tersedia (`POSITION_UNAVAILABLE`):**  
     *"Sinyal GPS / lokasi tidak tersedia. Pastikan fitur lokasi perangkat Anda aktif lalu coba lagi."*
   - **Waktu Permintaan Habis (`TIMEOUT`):**  
     *"Waktu permintaan lokasi habis (timeout). Silakan periksa koneksi atau klik 'Perbarui Lokasi' untuk mencoba lagi."*
4. **Peningkatan Marker Siswa (`gmapUserMarker`) & Viewport:**
   - Marker siswa kini diberikan `zIndex: 9999` (selalu berada di atas marker sekolah dan lingkaran radar), border putih tebal 3px, dan warna status (Hijau Emerald jika dalam radius, Kuning Amber jika di luar).
   - Ditambahkan `gmapUserInfoWindow` yang dapat diklik untuk menampilkan jarak presisi dan akurasi GPS siswa.
   - Fungsi `fitMapBounds` memastikan kedua titik (sekolah dan siswa) otomatis masuk ke dalam bidang pandang peta `#parking-map`, berapa pun jaraknya.

---

## 3. Hasil Pengujian

Pengujian dilakukan melalui rangkaian pengujian otomatis `test_gps_diagnosis.js`:
- **Syntax Check:** PASSED (Bebas dari kesalahan sintaks).
- **Semua 4 Pesan Status GPS:** Terverifikasi ada dan sesuai spesifikasi.
- **Mekanisme Fallback Akurasi:** Terverifikasi berjalan saat akurasi tinggi timeout.
- **Simulasi Objek Google Maps:** Marker dan InfoWindow berhasil dibuat dan diperbarui.
- **Batasan Sistem:** Database, Autentikasi, Dashboard Guru/Admin, Sistem QR, Radius Geofence (100m), dan API Key tidak disentuh.
