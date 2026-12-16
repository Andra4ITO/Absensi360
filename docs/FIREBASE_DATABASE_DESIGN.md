# DESAIN BASIS DATA CLOUD FIRESTORE — SISTEM PRESENSI DIGITAL MUPA

**Project Target:** `ab360new`  
**Model Basis Data:** NoSQL Document Database (Cloud Firestore)  
**Dokumen Referensi:** Migrasi dari PostgreSQL Supabase (`supabase/schema.sql`)  

---

## 1. STRUKTUR KOLEKSI FIRESTORE

Struktur koleksi dirancang dengan pendekatan NoSQL terstruktur yang selaras dengan kebutuhan RBAC dan kemudahan query dashboard.

```
cloud_firestore/
├── profiles/                      (Dokumen Pengguna: Admin, Guru, Siswa)
│   └── {uid}                      [ID = Auth UID]
├── kelas/                         (Master Data Kelas)
│   └── {kelasId}                  [ID = KLS-xxx / auto]
├── jurusan/                       (Master Data Jurusan)
│   └── {kodeJurusan}              [ID = KLS / RPL / TKJ / dll]
├── mapel/                         (Master Data Mata Pelajaran)
│   └── {mapelId}                  [ID = MPL-xxx / auto]
├── settings/                      (Pengaturan Sekolah)
│   └── school                     [ID tunggal: 'school']
├── attendance_sessions/           (Sesi Presensi QR Dibuat Guru)
│   └── {sessionId}                [ID = SESI-xxx / auto]
├── attendance_records/            (Catatan Presensi Siswa)
│   └── {recordId}                 [ID Atomik = ATT_{sessionId}_{siswaUid}]
├── parking_tickets/               (Karcis Parkir Digital Siswa)
│   └── {ticketId}                 [ID = PRK-xxx / auto]
└── activity_logs/                 (Log Audit Aktivitas Sistem)
    └── {logId}                    [ID = LOG-xxx / auto]
```

---

## 2. DETAIL SPESIFIKASI KOLEKSI & FIELD

### 2.1 Koleksi `profiles` (`/profiles/{uid}`)
Setiap dokumen merepresentasikan profil otoritatif pengguna yang terikat pada `request.auth.uid`.

| Field Name | Type | Key / Constraint | Description |
|---|---|---|---|
| `id` / `uid` | string | Document ID | UUID / UID dari Firebase Authentication |
| `nama` | string | Required | Nama lengkap pengguna |
| `nis` | string | Unique / Index | NIS (Siswa) atau NIP (Guru). Username login |
| `role` | string | Enum (`admin`, `guru`, `siswa`) | Hak akses pengguna di sistem |
| `status` | string | Enum (`aktif`, `nonaktif`) | Status keaktifan akun |
| `kelas` | string | Optional | Nama kelas siswa (mis. "X RPL 1") |
| `jurusan` | string | Optional | Kode jurusan siswa (mis. "RPL") |
| `subjectIds` | array<string> | Optional | Array ID mata pelajaran yang diampu (Guru) |
| `photoUrl` | string | Optional | URL foto profil atau Data URL compressed |
| `createdAt` | timestamp | ServerTimestamp | Waktu pendaftaran profil |
| `updatedAt` | timestamp | ServerTimestamp | Waktu pembaruan profil |

---

### 2.2 Koleksi `kelas` (`/kelas/{kelasId}`)

| Field Name | Type | Description |
|---|---|---|
| `id` | string | Document ID (mis. `KLS-01`) |
| `nama` | string | Nama kelas (mis. `X RPL 1`) |
| `tingkat` | string | Tingkat pendidikan (`X`, `XI`, `XII`) |
| `jurusan` | string | Kode jurusan pengampu |
| `rombel` | number | Nomor rombongan belajar |
| `createdAt` | timestamp | ServerTimestamp |

---

### 2.3 Koleksi `jurusan` (`/jurusan/{kodeJurusan}`)

| Field Name | Type | Description |
|---|---|---|
| `kode` | string | Document ID (mis. `RPL`, `TKJ`) |
| `nama` | string | Nama jurusan lengkap (mis. `Rekayasa Perangkat Lunak`) |
| `createdAt` | timestamp | ServerTimestamp |

---

### 2.4 Koleksi `mapel` (`/mapel/{mapelId}`)

| Field Name | Type | Description |
|---|---|---|
| `id` | string | Document ID (mis. `MPL-01`) |
| `kode` | string | Kode mata pelajaran |
| `nama` | string | Nama mata pelajaran |
| `jurusan` | string | Jurusan spesifik / NULL (umum) |
| `createdAt` | timestamp | ServerTimestamp |

---

### 2.5 Koleksi `settings` (`/settings/school`)

| Field Name | Type | Description |
|---|---|---|
| `id` | string | `'school'` |
| `namaSekolah` | string | Nama instansi (`SMKS Muhammadiyah Pakem`) |
| `schoolLat` | number | Koordinat Latitude Sekolah (`-7.663035`) |
| `schoolLng` | number | Koordinat Longitude Sekolah (`110.4143683`) |
| `parkingRadiusM` | number | Radius area parkir dalam meter (`100`) |
| `jamMasuk` | string | Format jam masuk (`07:00`) |
| `qrDurationDefault` | number | Durasi default sesi QR (menit, default `10`) |
| `updatedAt` | timestamp | ServerTimestamp |

---

### 2.6 Koleksi `attendance_sessions` (`/attendance_sessions/{sessionId}`)

| Field Name | Type | Description |
|---|---|---|
| `id` | string | Document ID |
| `token` | string | Token unik QR (`QR-<timestamp>-<rand>`) |
| `guruId` | string | UID guru pembuat sesi |
| `guruNama` | string | Nama guru pembuat sesi |
| `mapelId` | string | ID mata pelajaran |
| `mapelNama` | string | Nama mata pelajaran |
| `kelasId` | string | ID kelas target |
| `kelasNama` | string | Nama kelas target |
| `jurusan` | string | Jurusan target |
| `tanggal` | string | Tanggal pelaksanaan (`YYYY-MM-DD`) |
| `durasiMenit` | number | Masa berlaku QR (menit) |
| `status` | string | Enum (`aktif`, `ditutup`, `expired`) |
| `dibukaPada` | timestamp | Waktu pembukaan sesi |
| `expiresAt` | timestamp | Waktu kedaluwarsa sesi |
| `ditutupPada` | timestamp | Waktu penutupan manual (bila ada) |
| `jumlahHadir` | number | Counter jumlah siswa yang telah scan |
| `createdAt` | timestamp | ServerTimestamp |

---

### 2.7 Koleksi `attendance_records` (`/attendance_records/{recordId}`)
*Kunci Atomik Dokumen:* `ATT_{sessionId}_{siswaUid}` untuk mencegah presensi ganda secara mekanis NoSQL.

| Field Name | Type | Description |
|---|---|---|
| `id` | string | `ATT_{sessionId}_{siswaUid}` |
| `sesiId` | string | ID sesi presensi terkait |
| `siswaId` | string | UID siswa pemindai QR |
| `siswaNama` | string | Nama lengkap siswa |
| `siswaNis` | string | NIS siswa |
| `kelasId` | string | ID kelas siswa |
| `kelasNama` | string | Nama kelas siswa |
| `jurusan` | string | Jurusan siswa |
| `mapelId` | string | ID mata pelajaran |
| `mapelNama` | string | Nama mata pelajaran |
| `status` | string | Enum (`hadir`, `izin`, `sakit`, `alpa`, `terlambat`) |
| `method` | string | Metode presensi (`qr`, `manual`) |
| `tanggal` | string | Tanggal scan (`YYYY-MM-DD`) |
| `jam` | string | Jam scan (`HH:mm:ss`) |
| `waktuScan` | timestamp | ServerTimestamp presensi |
| `catatan` | string | Catatan tambahan |
| `createdAt` | timestamp | ServerTimestamp |

---

### 2.8 Koleksi `parking_tickets` (`/parking_tickets/{ticketId}`)

| Field Name | Type | Description |
|---|---|---|
| `id` | string | Document ID |
| `nomorTiket` | string | Nomor karcis unik (`TRK-<timestamp>`) |
| `siswaId` | string | UID siswa pengendara |
| `siswaNama` | string | Nama siswa |
| `nis` | string | NIS siswa |
| `platNomor` | string | Nomor kendaraan (mis. `AB 1234 XX`) |
| `waktuMasuk` | timestamp | ServerTimestamp kendaraan masuk |
| `waktuKeluar` | timestamp | ServerTimestamp kendaraan keluar |
| `status` | string | Enum (`PARKIR`, `SUDAH KELUAR`) |
| `catatan` | string | Catatan parkir |
| `createdAt` | timestamp | ServerTimestamp |

---

### 2.9 Koleksi `activity_logs` (`/activity_logs/{logId}`)

| Field Name | Type | Description |
|---|---|---|
| `id` | string | Document ID (`LOG-<timestamp>`) |
| `actorUid` | string | UID pelaku aksi |
| `actorNama` | string | Nama pelaku aksi |
| `aksi` | string | Jenis aktivitas (mis. `LOGIN`, `CREATE_SESSION`) |
| `detail` | string | Rincian aktivitas |
| `createdAt` | timestamp | ServerTimestamp |

