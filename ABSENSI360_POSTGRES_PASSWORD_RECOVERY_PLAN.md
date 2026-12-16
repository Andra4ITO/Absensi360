# RENCANA PEMULIHAN AKSES POSTGRESQL 17 LOKAL — ABSENSI360

**Tanggal Pemeriksaan:** 11 Desember 2026  
**Target Server:** PostgreSQL 17 (`postgresql-x64-17`, port `5433`)  
**Status Pemeriksaan:** *Read-only* (belum mengubah `pg_hba.conf`, belum me-reload service, belum mereset password, belum membuat `absensi360_test_tahap1`, dan PG 16 port `5432` tidak disentuh)

---

## 1. Status Akhir & Persetujuan yang Diperlukan

**Status Akhir:** **`DAPAT DIPULIHKAN DENGAN AMAN`** (tanpa menghapus database, data, maupun role yang sudah ada).

**Tindakan yang Memerlukan Persetujuan Pengguna Sebelum Eksekusi:**
1. Membuat backup `C:\Program Files\PostgreSQL\17\data\pg_hba.conf` sebelum melakukan perubahan apa pun.
2. Mengizinkan pengaktifan autentikasi `trust` sementara khusus loopback (`127.0.0.1/32` dan `::1/128`) untuk database `postgres` & user `postgres`, lalu me-reload/restart service `postgresql-x64-17` (memerlukan terminal PowerShell *Run as Administrator* karena sesi saat ini berjalan `IsAdmin=False`).
3. Menentukan apakah Anda ingin **mereset password user `postgres`** (menggunakan `\password postgres` secara interaktif agar tidak tercatat di log/riwayat) atau **memeriksa daftar DB terlebih dahulu** lalu membuat akun superuser/admin uji terpisah apabila ada aplikasi lokal lain yang bergantung pada password lama `postgres`.
4. Mengembalikan `pg_hba.conf` tepat dari file backup sehingga `scram-sha-256` aktif kembali dan me-reload service `postgresql-x64-17`.

---

## 2. Hasil Pemeriksaan Lokasi Data & Konfigurasi PostgreSQL 17

| Komponen | Nilai / Temuan Terverifikasi | Bukti Lokasi |
| :--- | :--- | :--- |
| Service Windows PG 17 | `postgresql-x64-17` (`State: Running`, `StartMode: Auto`) | `Win32_Service` |
| Folder Binary | `C:\Program Files\PostgreSQL\17\bin` | Direktori PG 17 |
| Data Directory | `C:\Program Files\PostgreSQL\17\data` (`PG_VERSION = 17`) | `C:\Program Files\PostgreSQL\17\data\PG_VERSION` |
| Port & Listen Address | `listen_addresses = '*'`, `port = 5433` | `C:\Program Files\PostgreSQL\17\data\postgresql.conf:60,64` |
| Aturan `pg_hba.conf` | `scram-sha-256` untuk `local`, `127.0.0.1/32`, dan `::1/128` (`5639` bytes) | `C:\Program Files\PostgreSQL\17\data\pg_hba.conf:113-122` |
| File `pgpass.conf` | Tidak ada (`pgpassExists=False`) di `%APPDATA%\postgresql\pgpass.conf` | Pemeriksaan path sistem |
| Hak Akses File & Sesi | User Windows `DESKTOP-R3B20RV\ndra mbut` memiliki `FullControl` pada `pg_hba.conf`, namun status sesi saat ini `IsAdmin=False` | ACL file & `WindowsPrincipal` |

---

## 3. Opsi Metode Pemulihan yang Aman (Tanpa Menghapus Data)

### Opsi 1 (Cek Cepat Tanpa Mengubah Konfigurasi): pgAdmin 4
- Di `C:\Program Files\PostgreSQL\17\pgAdmin 4` tersedia pgAdmin 4. Apabila sebelumnya Anda pernah menghubungkan server PG 17 lewat pgAdmin 4 dan mencentang *Save password*, Anda dapat mencoba membuka pgAdmin 4 secara langsung terlebih dahulu.

### Opsi 2 (Metode Resmi PostgreSQL): `trust` Loopback Sementara + Backup Ketat
PostgreSQL mendukung pemulihan akses superuser lokal secara resmi tanpa menghapus data folder `data` dengan langkah berikut:

1. **Buat Backup Konfigurasi Sebelum Edit:**
   - Salin `C:\Program Files\PostgreSQL\17\data\pg_hba.conf` ke `C:\Absensi360\backup\pg_hba.conf.pg17.before-recovery` (dan cadangan lokal di luar folder konfigurasi aktif).
   - Jangan menyentuh folder `C:\Program Files\PostgreSQL\16\data` (port `5432`).

2. **Edit `pg_hba.conf` PG 17 Secara Terbatas (Hanya Loopback User `postgres`):**
   - Karena evaluasi `pg_hba.conf` bersifat *first-match wins*, tambahkan sementara di atas baris `113` (bukan membuka seluruh host atau seluruh user):
     ```text
     # SEMENTARA UNTUK PEMULIHAN AKSES LOKAL - HAPUS SETELAH SELESAI
     host    postgres        postgres        127.0.0.1/32            trust
     host    postgres        postgres        ::1/128                 trust
     ```
   - Cara ini menjaga agar hanya koneksi lokal (`127.0.0.1` / `::1`) ke database `postgres` sebagai user `postgres` yang sementara tanpa password; koneksi dari jaringan luar (`listen_addresses = '*'`) tetap ditolak/terikat aturan `scram-sha-256`.

3. **Reload Service PostgreSQL 17 (Dengan Hak Administrator Windows):**
   - Buka PowerShell sebagai **Administrator**, lalu jalankan reload konfigurasi (lebih aman daripada restart karena tidak memutus server bila ada kesalahan sintaks):
     ```powershell
     & "C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe" reload -D "C:\Program Files\PostgreSQL\17\data"
     ```
   - *(Jika `pg_ctl reload` terhalang izin akun service `NETWORK SERVICE`, gunakan `Restart-Service postgresql-x64-17` di PowerShell Administrator.)*

4. **Periksa Database Existing & Tetapkan Password Baru Secara Tersembunyi:**
   - Masuk melalui `psql`:
     ```powershell
     & "C:\Program Files\PostgreSQL\17\bin\psql.exe" -h 127.0.0.1 -p 5433 -U postgres -d postgres
     ```
   - Periksa database dan aktivitas yang ada (`\l` dan `SELECT datname FROM pg_stat_activity;` — untuk memastikan apakah PG 17 dipakai aplikasi lain sebelum mengubah password `postgres`).
   - Jika aman mereset password `postgres`, jalankan perintah internal `psql`:
     ```sql
     \password postgres
     ```
     **Mengapa `\password postgres` wajib dipakai (bukan `ALTER USER ... PASSWORD '...'`):**
     - Input password disembunyikan di terminal.
     - Klien `psql` meng-hash verifier `scram-sha-256` sebelum mengirimkannya ke server.
     - Password **tidak pernah masuk** ke `ConsoleHost_history.txt`, `~/.psql_history`, file skrip, maupun log server PostgreSQL.
   - Keluar dari `psql` dengan `\q`.

5. **Pulihkan `pg_hba.conf` ke Kondisi Semula & Reload:**
   - Salin kembali `C:\Absensi360\backup\pg_hba.conf.pg17.before-recovery` menimpa `C:\Program Files\PostgreSQL\17\data\pg_hba.conf` (hapus baris `trust` sementara).
   - Jalankan kembali `pg_ctl.exe reload -D "C:\Program Files\PostgreSQL\17\data"` di PowerShell Administrator.

6. **Verifikasi Keamanan Pasca-Pemulihan:**
   - Uji `psql.exe -h 127.0.0.1 -p 5433 -U postgres -d postgres -w -c "SELECT 1;"` tanpa password -> **wajib ditolak** (`fe_sendauth: no password supplied`) untuk memastikan `scram-sha-256` sudah aktif lagi.
   - Lalu uji login interaktif `psql.exe -h 127.0.0.1 -p 5433 -U postgres -d postgres -c "\l"` memakai password baru.

---

## 4. Analisis Risiko & Mitigasi

| Risiko | Dampak | Mitigasi |
| :--- | :--- | :--- |
| **Jendela akses `trust` selama proses pemulihan** | Proses lokal di komputer yang sama dapat terhubung ke DB `postgres` tanpa password selama beberapa detik/menit. | Karena `postgresql.conf:60` memakai `listen_addresses = '*'`, aturan `trust` dibatasi ketat ke `127.0.0.1/32` dan `::1/128` saja (bukan `0.0.0.0/0`), hanya untuk DB `postgres` & user `postgres`, lalu segera dikembalikan ke `scram-sha-256`. |
| **Aplikasi lokal lain memakai PG 17 dengan password `postgres` lama** | Jika ada aplikasi lain di laptop memakai port `5433` dengan password lama, reset password `postgres` akan memutus autentikasi aplikasi tersebut sampai passwordnya diperbarui. | Periksa `\l` dan `pg_stat_activity` saat login `trust` sebelum mengeksekusi `\password postgres`; jika ada DB lain aktif, Anda bisa memilih membuat role superuser uji baru khusus pengujian Absensi360 alih-alih mengganti password `postgres`. |
| **Kesalahan edit `pg_hba.conf`** | Konfigurasi `pg_hba.conf` yang rusak dapat mencegah `reload` atau menyebabkan service gagal start saat restart. | Selalu buat backup utuh terlebih dahulu (`backup\pg_hba.conf.pg17.before-recovery`), gunakan `pg_ctl reload` (bukan langsung mematikan service), dan verifikasi hasil akhir dengan menolak login tanpa password (`-w`). |
| **Kebocoran password di log/history** | Password tersimpan di riwayat shell/SQL jika ditulis sebagai string literal. | Jangan pernah menaruh password di argumen CLI (`PGPASSWORD` persisten) atau query `ALTER USER`; gunakan `\password postgres` secara interaktif. |
