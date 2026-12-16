# IMPLEMENTATION STATUS — Sistem Presensi Digital MUPA

Aplikasi: Sistem Presensi Digital MUPA
Sekolah: SMKS Muhammadiyah Pakem
Dokumen ini melacak progres implementasi (fitur selesai, temuan audit, keputusan tertunda, langkah berikutnya).
Terakhir diperbarui: FASE 1 (Audit)

---

## FASE 1 — AUDIT FOLDER & KONFIGURASI ✅ SELESAI

### 1. Kondisi folder
| Lokasi | Status |
|---|---|
| Working directory environment `c:\Absensi360` | **KOSONG** (hanya file audit sementara) |
| Folder yang diminta prompt `C:\kelas_map\Absensi_Mupa` | **BELUM ADA** (`C:\kelas_map` tidak ada) |
| **Proyek lama MUPA (DITEMUKAN)** | `C:\Users\ndra mbut\Downloads\Absensi_Mupa-main\Absensi_Mupa-main\` |
| Arsip sumber | `C:\Users\ndra mbut\Downloads\Absensi_Mupa-main.zip` |

> Proyek lama berada di luar workspace aktif. TIDAK dihapus/ditimpa (sesuai aturan).

### 2. Environment mesin
- Node.js, npm, Firebase CLI: **TIDAK TERINSTAL**.
- Dampak: build/test JS via Node & `firebase deploy` tidak bisa dijalankan dari mesin ini.
  Pengujian dilakukan lewat browser + pemeriksaan syntax/referensi manual. Deploy = tindakan manual user.

### 3. Arsitektur proyek lama (2 generasi)
- **Generasi-1 (backend):** `server.js` + `server/` (Express, lowdb, JWT+bcrypt, Socket.io, qrcode). REST API `localhost:3000`.
- **Generasi-2 (statis, dominan):** `public/` (HTML+Tailwind+Vanilla JS) —
  - Autentikasi: **Supabase Auth** (`supabase.js`) + fallback localStorage (`auth.js`).
  - Data: **localStorage stores** (`attendance.js`, `auth.js`/`UserStore`) + **Firebase Firestore** (`firebase.js` = koneksi, `firestore-repo.js` = repository lengkap, tapi BELUM dijadikan sumber data aktif).
- **Data JSON seed:** `data/db.json` (users ber-hash bcrypt, guru, siswa, kelas KLS-xxx, mapel MPL-xxx, guruMapel, sesiPresensi, logKehadiran, settings).

### 4. Konfigurasi ditemukan (dari source lama — BUKAN karangan)
- **Firebase** (`public/js/firebase.js`): projectId `dataabsen-aa6db`, authDomain `dataabsen-aa6db.firebaseapp.com`, storageBucket `dataabsen-aa6db.firebasestorage.app`. Hanya Firestore (TANPA Firebase Auth, TANPA Storage).
- **Supabase** (`public/js/supabase.js`): URL `https://zdxsgytbahvmlpocwnlm.supabase.co` + publishable/anon key (aman untuk frontend, bukan secret). Login identifier → email virtual (`admin`→`admin@mupa.local`; NIS→`{nis}@siswa.mupa.local`). Role dari tabel `users`.
- **Auth demo** (`auth.js`): `DEMO_ACCOUNTS` dengan password `123` hardcoded ⚠️ (melanggar "jangan password default universal" — perlu ditinjau).

### 5. Fitur SUDAH ADA (proyek lama)
- ✅ Login 3 role (admin/guru/siswa), redirect per role, guard role, restore session.
- ✅ CRUD siswa & guru (UserStore) di dashboard admin.
- ✅ Sesi presensi QR guru (token `QR-<ts>-<rand>`, durasi 5/10/15/30 menit, auto-expire, cegah duplikat).
- ✅ Scan QR siswa (html5-qrcode).
- ✅ Rekap presensi admin (per mapel).
- ⚠️ Sebagian: GPS/geolocation, Parkir, Foto (data URL), Print/PDF — ADA referensi di kode, KEDALAMAN fungsi perlu verifikasi lanjutan.

### 6. Fitur BELUM ADA / harus dibangun ulang
- ❌ **Import Excel siswa/guru** (XLSX/XLS/CSV + template unduh + preview + pemetaan kolom + validasi + deteksi duplikat + laporan gagal).
- ❌ **PWA**: `manifest.webmanifest`, `sw.js`, `pwa-register.js`, ikon 192/512, theme-color, meta iOS.
- ❌ **Hosting**: `firebase.json`, `.firebaserc`, `404.html`, `.env.example`.
- ❌ Firebase Storage untuk foto (sengaja tidak aktif; butuh fallback aman).

---

## KEPUTUSAN ARSITEKTUR (SUDAH DIPUTUSKAN USER)
1. **Model data**: ✅ **Supabase penuh (Auth + Postgres + RLS)** — dipilih user. Paling konsisten untuk Firebase Hosting statis; Supabase JWT otomatis dikenali RLS.
2. **Autentikasi**: ✅ **Supabase Auth** dipertahankan/dipakai. Role & status dari tabel `profiles` (server), bukan input browser.
3. **Lokasi folder kerja**: ✅ `c:\Absensi360` (working dir aktif). Bisa dipindah ke `C:\kelas_map\Absensi_Mupa` bila diminta.
4. **Foto profil**: fallback data URL terkompresi bila Storage nonaktif (Storage belum diaktifkan).

## CATATAN KEAMANAN
- Jangan hardcode password/secret. `DEMO_ACCOUNTS` password `123` dari proyek LAMA TIDAK dibawa ke aplikasi baru.
- Firebase web apiKey & Supabase publishable key = publik by design (aman di frontend dengan RLS), BUKAN service-role/secret.
- service_role key HANYA di Edge Function (secret server), TIDAK di frontend.
- Validasi role dari `profiles` (server), bukan dari input browser.
- Penulisan presensi HANYA via RPC `submit_presensi` (SECURITY DEFINER) — validasi token/sesi/expiry/kelas/duplikat di DB.

---

## FASE 2 — STRUKTUR, LOGIN, ROLE, KONEKSI DATA ✅ SELESAI
Dibangun (folder `c:\Absensi360`):
- `public/index.html` — halaman login (1 form, validasi, loading, cegah dobel-klik, restore session).
- `public/js/config.js` — konfigurasi publik (Supabase URL+anon key, koordinat sekolah, durasi QR). Override via `window.__MUPA_ENV__` / `env.js` lokal.
- `public/js/supabase.js` — klien Supabase + helper Auth (identifier→email virtual `{id}@mupa.local`).
- `public/js/db.js` — **lapisan data terpusat** (`window.DB`): profiles CRUD, createUser/deleteUser via Edge Function.
- `public/js/auth.js` — login/logout, `requireRole` guard (role dari `profiles`), restore session.
- `public/js/ui.js` — toast, loading, format tanggal/waktu (tanpa shift zona), avatar fallback, suara, badge status, modal konfirmasi.
- `public/js/login.js` — logika form login.
- `public/css/theme.css` — tema navy MUPA, tabel, kartu, print.
- PWA dasar: `public/manifest.webmanifest`, `public/sw.js` (SW TIDAK cache Supabase/QR/presensi), `public/js/pwa-register.js`.
- Aset: `public/assets/logo.svg`, `icon-192.png`, `icon-512.png`, `apple-touch-icon.png` (dibuat via System.Drawing).
- Hosting: `firebase.json` (cleanUrls, header cache aman), `.firebaserc` (project `dataabsen-aa6db`), `package.json`.
- Root: `.gitignore` (abaikan .env), `.env.example` (tanpa secret asli).
- **DB**: `supabase/schema.sql` — tabel (profiles, kelas, jurusan, mapel, attendance_sessions, attendance_records, parking_tickets, settings, activity_log) + RLS + RPC (`submit_presensi`, `log_activity`, `get_session_attendees`).
- **Edge Function**: `supabase/functions/admin-users/index.ts` — buat/hapus auth user (service-role di server, verifikasi pemanggil admin).

### Pemeriksaan FASE 2
- ✅ Struktur file & referensi script `<script src>` di index.html/404.html → semua OK.
- ✅ Keseimbangan `(){}[]` seluruh `public/js/*.js` → OK (ui.js: flag checker = false-positive dari regex `/'/g` di `esc()`, kode valid).
- ⏳ Uji login nyata (admin/guru/siswa) MENUNGGUAKU: (a) jalankan `schema.sql` di Supabase, (b) deploy Edge Function, (c) buat 1 akun admin awal. Lihat README.

---

## RENCANA FASE BERIKUTNYA
- FASE 3: Manajemen pengguna, kelas, jurusan, mata pelajaran (+ dashboard admin).
- FASE 4: Import Excel siswa/guru + template.
- FASE 5: Sesi QR guru + presensi siswa.
- FASE 6: Daftar siswa hadir dashboard guru (realtime/terkonfirmasi).
- FASE 7: Rekap presensi harian/bulanan per kelas (admin).
- FASE 8: Foto profil + fallback (data URL terkompresi bila Storage nonaktif).
- FASE 9: GPS, Maps (fallback bila tanpa key), parkir digital.
- FASE 10: PWA (hardening), optimasi, keamanan, pengujian regresi.
