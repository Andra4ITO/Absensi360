# AUDIT FITUR SUARA NOTIFIKASI ABSENSI360 (READ-ONLY)

- **Proyek:** `C:\Absensi360`
- **Berkas Utama yang Diperiksa:** [public/js/dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js), [public/dashboard-siswa.html](file:///C:/Absensi360/public/dashboard-siswa.html), [public/js/ui.js](file:///C:/Absensi360/public/js/ui.js)
- **Status Audit:** **100% Read-Only** (Tidak ada perubahan file, konfigurasi, maupun database)

---

## 1. Ringkasan Status Tiap Fitur

| No | Aspek yang Diperiksa | Status | Lokasi & Temuan Singkat |
| :-: | :--- | :---: | :--- |
| **1** | Keberadaan `playSuccessSound()`, `playErrorSound()`, `playWarningSound()` | **ADA** | Terdefinisi di [dashboard-siswa.js:490-570](file:///C:/Absensi360/public/js/dashboard-siswa.js#L490-L570) memakai Web Audio API + helper `playTone()` ([baris 517-535](file:///C:/Absensi360/public/js/dashboard-siswa.js#L517-L535)). (`window.UI.beep()` juga ada di [ui.js:149-163](file:///C:/Absensi360/public/js/ui.js#L149-L163) tetapi tidak dipakai oleh `dashboard-siswa.js`.) |
| **2** | Pemanggilan suara oleh `showScanResult()` | **ADA TETAPI BERMASALAH** | `showScanResult()` ([baris 409-466](file:///C:/Absensi360/public/js/dashboard-siswa.js#L409-L466)) memanggil `playSuccessSound()` (443), `playWarningSound()` (458), dan `playErrorSound()` (460). Namun terjadi `ReferenceError` tepat 1 baris sesudahnya (`showToast is not defined`), dan gagal simpan dari server pada `handleQRDecoded()` salah diklasifikasi sebagai kode `'DUPLICATE'` (`baris 396`) sehingga memutar suara warning alih-alih error. |
| **3** | Perbedaan nada suara berhasil vs gagal vs peringatan | **ADA** | Nada jelas berbeda: Sukses = chime 4 nada naik (`523.25 → 659.25 → 783.99 → 1046.50 Hz`); Error = 2 nada turun rendah (`300 → 200 Hz`); Peringatan = 2 nada tengah berulang (`440 Hz`). |
| **4** | Fitur suara parkir (`playEntrySound`, `playExitSuccessSound`, `playParkirErrorSound`) | **ADA TETAPI BERMASALAH** | Ketiga fungsi masih ada ([baris 1269-1312](file:///C:/Absensi360/public/js/dashboard-siswa.js#L1269-L1312)), tetapi UI karcis parkir (`#parkir-plat`, `#karcis-card`, tombol masuk/keluar) & method `ParkingTicketStore.createTicket`/`processExit`/`getDurasiText` **TIDAK ADA**, sementara fitur parkir GPS aktif (`absensiParking()`, [baris 1199-1250](file:///C:/Absensi360/public/js/dashboard-siswa.js#L1199-L1250)) **tidak memanggil fungsi suara apa pun**. |
| **5** | Potensi pemblokiran suara oleh browser sebelum interaksi pengguna (*Autoplay Policy*) | **ADA TETAPI BERMASALAH** | `AudioContext` baru dibuat/di-`resume()` secara malas di dalam `showScanResult()` setelah callback kamera asinkron + `await` jaringan Supabase (bukan di dalam event klik sinkron `#start-scan-btn`), dan `audioContext.resume()` tidak ditunggu sebelum `playTone(..., audioContext.currentTime)` dijadwalkan. |
| **6** | Error JavaScript yang memengaruhi pemutaran suara / alur sesudahnya | **ADA TETAPI BERMASALAH** | Tidak ada error sintaks (`node --check` lulus), tetapi ada **error runtime `ReferenceError: showToast is not defined`** tepat setelah pemanggilan suara di `showScanResult()` (baris 444 & 462) dan di `absensiParking()` (baris 1205, 1213, 1223, 1249), serta `TypeError` pada `ParkingTicketStore.getDurasiText` bila karcis dirender. |

---

## 2. Rincian Temuan Teknis per Fokus Pemeriksaan

### 2.1. Pemeriksaan `playSuccessSound()`, `playErrorSound()`, dan `playWarningSound()`
- **Status:** **ADA**
- Di [dashboard-siswa.js:487-570](file:///C:/Absensi360/public/js/dashboard-siswa.js#L487-L570), seluruh fungsi audio menggunakan satu variabel `let audioContext = null` dan dibungkus `try { ... } catch` agar tidak menghentikan alur presensi bila audio gagal.
- `playSuccessSound()` (`baris 490-514`): memainkan 4 nada arpeggio naik (C5 `523.25 Hz`, E5 `659.25 Hz`, G5 `783.99 Hz`, C6 `1046.50 Hz`) dengan envelope *fade-in* / *fade-out* di `playTone()`.
- `playErrorSound()` (`baris 538-553`): memainkan 2 nada rendah menurun (`300 Hz` lalu `200 Hz`).
- `playWarningSound()` (`baris 556-570`): memainkan 2 nada tengah berulang (`440 Hz` dua kali).

### 2.2. Pemeriksaan `showScanResult()` dan Keterpanggilan Sesuai Hasil Presensi
- **Status:** **ADA TETAPI BERMASALAH**
- Pada `showScanResult(result, kode)` ([baris 409-466](file:///C:/Absensi360/public/js/dashboard-siswa.js#L409-L466)):
  - Hasil valid (`result.valid === true`): memanggil `playSuccessSound()` (`baris 443`).
  - Hasil tidak valid: jika `kode === 'DUPLICATE' || kode === 'EXPIRED'` memanggil `playWarningSound()` (`baris 458`), sedangkan selain itu (mis. `'INVALID_FORMAT'`, `'WRONG_CLASS'`) memanggil `playErrorSound()` (`baris 460`).
- **Masalah yang Ditemukan:**
  1. **Salah Klasifikasi Kode Kegagalan (`handleQRDecoded`, baris 394–398):** Saat `await AttendanceStore.addRecord(...)` gagal (mis. token QR salah, sesi sudah ditutup guru, kelas berbeda, kedaluwarsa, atau error server Supabase), `handleQRDecoded()` secara kaku tetap memanggil:
     ```js
     showScanResult({ valid: false, message: recordResult.error }, 'DUPLICATE');
     ```
     Akibatnya, kegagalan error QR/token/kelas dari backend selalu masuk ke cabang `kode === 'DUPLICATE'` dan memutar **`playWarningSound()`**, bukan **`playErrorSound()`**.
  2. **Tampilan Judul UI (`baris 433` & `454`):** Terdapat teks karakter rusak/mojibake (`âœ“` dan `âœ•`) serta `session.mataPelajaran` yang `undefined` pada QR payload baru (`{ type, sessionId, token, timestamp }`), meski tidak menghentikan pemutaran suara karena diproses sebelum baris 443.

### 2.3. Pemeriksaan Suara Parkir
- **Status:** **ADA TETAPI BERMASALAH**
- Ketiga fungsi suara karcis parkir tersedia di [dashboard-siswa.js:1268-1312](file:///C:/Absensi360/public/js/dashboard-siswa.js#L1268-L1312):
  - `playEntrySound()` (`880 Hz` 1x)
  - `playExitSuccessSound()` (`1000 Hz` → `1000 Hz` → `1400 Hz` 3x)
  - `playParkirErrorSound()` (`220 Hz` → `220 Hz` → `180 Hz` 3x)
- **Masalah yang Ditemukan:**
  1. **Presensi Parkir GPS (`absensiParking()`, baris 1199–1250) Tidak Memanggil Suara Sama Sekali:** Satu-satunya aksi parkir yang aktif di [dashboard-siswa.html:429-432](file:///C:/Absensi360/public/dashboard-siswa.html#L429-L432) adalah tombol `#btn-parking-absen` (`absensiParking()`), namun fungsi ini hanya mengubah elemen status/teks dan memanggil `showToast()` tanpa memanggil `playEntrySound()`, `playSuccessSound()`, `playWarningSound()`, atau `playErrorSound()`.
  2. **Fungsi Karcis Parkir (`parkirMasuk()`, `karcisKeluar()`, baris 1379–1435) Tidak Terpakai & Putus Kontrak:** Di HTML tidak ada `#parkir-plat`, `#karcis-card`, maupun tombol pemicu kedua fungsi tersebut; selain itu `ParkingTicketStore` ([baris 69-88](file:///C:/Absensi360/public/js/dashboard-siswa.js#L69-L88)) tidak lagi memiliki `createTicket()`, `processExit()`, maupun `getDurasiText()`, sehingga pemanggilan dari UI maupun `DOMContentLoaded` (`baris 160`) tidak berfungsi.

### 2.4. Pemeriksaan Pemblokiran Browser (*Autoplay Policy* & Timing `AudioContext`)
- **Status:** **ADA TETAPI BERMASALAH**
- Browser modern (Chrome, Edge, Safari/iOS, Android WebView) memblokir pembuatan atau pemutaran `AudioContext` jika tidak dibuka/di-*unlock* di dalam *user gesture* sinkron (seperti klik tombol).
- Pada [openScanner()](file:///C:/Absensi360/public/js/dashboard-siswa.js#L257-L270) dan event klik `#start-scan-btn` (`baris 247-248`), **tidak ada inisialisasi atau *unlock* `audioContext` sama sekali**.
- `new AudioContext()` dan `audioContext.resume()` baru dipanggil di dalam `playSuccessSound()`/`playErrorSound()`/`playWarningSound()` **setelah** kamera mendeteksi QR dan menyelesaikan beberapa proses `await` asinkron (`isDuplicate` & `addRecord`). Pada titik tersebut *user gesture window* sudah kedaluwarsa:
  1. `audioContext.state` dapat tertahan pada `'suspended'` (terutama di iOS/Android atau Chrome jika kebijakan autoplay ketat memblokir aktivasi di luar gesture).
  2. `audioContext.resume()` mengembalikan `Promise` asinkron tetapi **tidak di-`await`** sebelum `const now = audioContext.currentTime; playTone(..., now, ...)`. Jika `resume()` membutuhkan beberapa milidetik untuk mengaktifkan hardware audio, nada awal yang dijadwalkan di `now` bisa gagal terdengar atau terpotong.

### 2.5. Pemeriksaan Error JavaScript Terkait Pemutaran Suara
- **Status:** **ADA TETAPI BERMASALAH**
- **Sintaks:** `node --check public/js/dashboard-siswa.js` lulus tanpa syntax error.
- **Error Runtime Kritis — `showToast is not defined`:**
  - `dashboard-siswa.js` memanggil fungsi global `showToast(...)` sebanyak >15 kali — termasuk tepat setelah `playSuccessSound()` di [baris 444](file:///C:/Absensi360/public/js/dashboard-siswa.js#L444), tepat setelah `playWarningSound()` / `playErrorSound()` di [baris 462](file:///C:/Absensi360/public/js/dashboard-siswa.js#L462), dan di `absensiParking()` (`baris 1205, 1213, 1223, 1249`).
  - Namun `showToast` **tidak pernah didefinisikan** di `dashboard-siswa.js`, [ui.js](file:///C:/Absensi360/public/js/ui.js) (hanya mengekspor `window.UI.toast`), [layout.js](file:///C:/Absensi360/public/js/layout.js), maupun file JS lain yang dimuat oleh `dashboard-siswa.html`!
  - Akibatnya, setiap kali `showScanResult()` berjalan, **suara dipanggil terlebih dahulu (baris 443/458/460), lalu JavaScript langsung melempar `Uncaught (in promise) ReferenceError: showToast is not defined` di baris berikutnya (444/462)** sehingga tombol `#btn-scan-lagi` (`baris 465`) dan `await loadRiwayat()` (`baris 405`) gagal dieksekusi, dan fungsi lain seperti `absensiParking()` serta `logout` fallback juga gagal menampilkan toast.

---

## 3. Rekomendasi Perbaikan (Menunggu Persetujuan Anda)

Tidak ada file yang diubah pada audit ini. Jika Anda menyetujui perbaikan pada tahap berikutnya, perubahan yang disarankan bersifat terlokalisasi di `public/js/dashboard-siswa.js`:
1. **Tambahkan alias helper `showToast`** yang meneruskan ke `window.UI.toast(msg, type)` untuk menghilangkan seluruh `ReferenceError: showToast is not defined`.
2. **Unlock `audioContext` saat interaksi pengguna sinkron:** Buat helper `unlockAudioContext()` dan panggil di dalam event klik `#start-scan-btn`, `#btn-scan-lagi`, `#btn-parking-absen`, `#btn-gps-refresh`, dan `#btn-toggle-pengumuman`; serta pastikan `playTone` menunggu/menjalankan penjadwalan setelah `audioContext.resume()` selesai bila masih `suspended`.
3. **Perbaiki kode hasil di `handleQRDecoded()`** (`baris 396`): bedakan pesan duplikat vs error token/sesi/kelas agar `playErrorSound()` benar-benar diputar pada kegagalan validasi non-duplikat.
4. **Hubungkan suara ke `absensiParking()`** (`#btn-parking-absen`): panggil `playEntrySound()` / `playSuccessSound()` saat absen parkir GPS berhasil, `playWarningSound()` saat akurasi rendah/belum ada GPS, dan `playParkirErrorSound()` saat di luar radius sekolah.
