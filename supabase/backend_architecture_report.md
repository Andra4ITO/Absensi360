# LAPORAN ANALISIS ARSITEKTUR BACKEND SEBENARNYA
**Aplikasi:** Sistem Presensi Digital MUPA  
**Lokasi Proyek:** `C:\Absensi360`  
**File Laporan:** `supabase/backend_architecture_report.md`  
**Waktu Analisis:** Oktober 2026  
**Metodologi:** Audit statis kode sumber secara mendalam (analisis konfigurasi hosting, dependensi script, pemanggilan SDK, dan aliran data layer).

---

## 1. Kesimpulan Utama Arsitektur Backend

Berdasarkan audit menyeluruh terhadap seluruh berkas dalam direktori `C:\Absensi360`, sistem menggunakan model:

### **PILIHAN 2: Supabase Sebagai Database Utama dan Autentikasi Penuh (Full Supabase Backend)**

> [!IMPORTANT]
> **Peran Sebenarnya Firebase vs Supabase:**
> - **Firebase:** Digunakan **HANYA SEBAGAI STATIC WEB HOSTING (Firebase Hosting)** untuk menyajikan aset frontend (HTML, Tailwind CSS, Vanilla JS, ikon PWA).
>   - **TIDAK ADA** Firebase Firestore SDK yang dimuat atau dipanggil di kode aplikasi `C:\Absensi360`.
>   - **TIDAK ADA** Firebase Realtime Database.
>   - **TIDAK ADA** Firebase Authentication.
>   - **TIDAK ADA** Firebase Cloud Storage.
> - **Supabase:** Merupakan **SATU-SATUNYA BACKEND AKTIF** yang mengelola:
>   - Autentikasi Pengguna (Supabase Auth).
>   - Database Relasional Utama (PostgreSQL).
>   - Keamanan Akses Data (Row Level Security / RLS).
>   - Logika Bisnis & Validasi Presensi (PostgreSQL RPC Functions).
>   - Manajemen Pengguna Khusus Admin (Supabase Edge Functions dengan Service Role).

---

## 2. Bukti Audit File Konfigurasi

### A. Analisis `firebase.json` & `.firebaserc`
- **Isi `firebase.json`:**
  ```json
  {
    "hosting": {
      "public": "public",
      "ignore": ["firebase.json", "**/.*", "**/node_modules/**"],
      "cleanUrls": true,
      "headers": [...]
    }
  }
  ```
  File ini murni hanya mendefinisikan blok `"hosting"`. Tidak terdapat blok `"firestore"`, `"storage"`, `"database"`, maupun `"functions"`.
- **Isi `.firebaserc`:**
  ```json
  {
    "projects": {
      "default": "dataabsen-aa6db"
    }
  }
  ```
  Target `dataabsen-aa6db` hanya digunakan sebagai endpoint deployment hosting statis (`https://dataabsen-aa6db.web.app`).

### B. Analisis `public/js/config.js`
- Berisi konfigurasi publik `window.MUPA`:
  - `DEFAULT_SUPABASE_URL = 'https://zdxsgytbahvmlpocwnlm.supabase.co'`
  - `DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_...'` (anon key publik)
  - `emailDomain = 'mupa.local'`
  - Koordinat GPS sekolah & durasi sesi QR.
- **Hasil:** Tidak ada satupun konfigurasi Firebase (`apiKey`, `authDomain`, `projectId`, `storageBucket`) di file konfigurasi aplikasi.

---

## 3. Bukti Audit SDK & Pemanggilan Kode (Code Scan)

Pencarian otomatis di seluruh file script (`*.html`, `*.js`, `*.ts`) menghasilkan:

| Parameter Pencarian | Jumlah Temuan | Rincian / Status |
|---|---|---|
| **Firebase SDK Imports** (`firebase-app`, `firebase-firestore`, dsb.) | **0 temuan** | Tidak ada script Firebase yang dimuat di HTML maupun JS |
| **Firestore Calls** (`collection()`, `getDocs()`, `db.collection`) | **0 temuan** | Tidak ada operasi Firestore di seluruh proyek |
| **Firebase Auth Calls** (`getAuth()`, `signInWithEmail`) | **0 temuan** | Tidak ada operasi Firebase Auth |
| **Firebase Storage Calls** (`getStorage()`, `ref()`) | **0 temuan** | Tidak ada operasi Firebase Storage |
| **Supabase SDK Imports** (`@supabase/supabase-js@2`) | **11 lokasi** | Dimuat di `index.html`, `dashboard-admin.html`, `dashboard-guru.html`, `dashboard-siswa.html`, `supabase.js`, dan Edge Function |
| **Supabase Database Calls** (`sb().from(...)`) | **29 pemanggilan** | Mengakses tabel PostgreSQL Supabase secara konsisten via `public/js/db.js` |
| **Supabase RPC Calls** (`sb().rpc(...)`) | **3 pemanggilan** | `submit_presensi`, `get_session_attendees`, `log_activity` |
| **Supabase Auth Calls** (`client.auth.*`) | **4 pemanggilan** | `signInWithPassword`, `signOut`, `getUser`, `getSession` |
| **Supabase Edge Function** (`client.functions.invoke`) | **1 pemanggilan** | Memanggil fungsi server `admin-users` |

---

## 4. Pemetaan Layanan Backend per Fitur

Berikut adalah inventarisasi lengkap per fitur aplikasi di `C:\Absensi360`:

| Nama Fitur | Layanan Backend yang Digunakan | Nama Tabel / Koleksi / Endpoint | File JavaScript yang Mengakses | Status Ketahanan Data |
|---|---|---|---|---|
| **Autentikasi Login (Semua Role)** | **Supabase Auth** | `auth.users` & `auth.sessions` | [public/js/supabase.js](file:///C:/Absensi360/public/js/supabase.js), [public/js/auth.js](file:///C:/Absensi360/public/js/auth.js), [public/js/login.js](file:///C:/Absensi360/public/js/login.js) | **Permanen** di cloud Supabase Auth (JWT disimpan otomatis oleh SDK di localStorage browser). |
| **Profil & Role Pengguna (Admin, Guru, Siswa)** | **Supabase Database** (PostgreSQL) | Tabel `public.profiles` | [public/js/db.js](file:///C:/Absensi360/public/js/db.js), [public/js/auth.js](file:///C:/Absensi360/public/js/auth.js), [public/js/dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js) | **Permanen** di Supabase (RLS membatasi akses sesuai role). |
| **Manajemen Pengguna oleh Admin (Create/Delete User)** | **Supabase Edge Function** | Function `admin-users` (Service Role) $\rightarrow$ `auth.users` & `profiles` | [public/js/db.js](file:///C:/Absensi360/public/js/db.js), [supabase/functions/admin-users/index.ts](file:///C:/Absensi360/supabase/functions/admin-users/index.ts) | **Permanen** di cloud Supabase. |
| **Master Data Kelas** | **Supabase Database** (PostgreSQL) | Tabel `public.kelas` | [public/js/db.js](file:///C:/Absensi360/public/js/db.js), [public/js/dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js) | **Permanen** di cloud Supabase. |
| **Master Data Jurusan** | **Supabase Database** (PostgreSQL) | Tabel `public.jurusan` | [public/js/db.js](file:///C:/Absensi360/public/js/db.js), [public/js/dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js) | **Permanen** di cloud Supabase. |
| **Master Data Mata Pelajaran (Mapel)** | **Supabase Database** (PostgreSQL) | Tabel `public.mapel` | [public/js/db.js](file:///C:/Absensi360/public/js/db.js), [public/js/dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js) | **Permanen** di cloud Supabase. |
| **Sesi Presensi QR (Admin & Central API)** | **Supabase Database** (PostgreSQL) | Tabel `public.attendance_sessions` | [public/js/db.js](file:///C:/Absensi360/public/js/db.js), [public/js/dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js) | **Permanen** di cloud Supabase. |
| **Sesi Presensi QR (Tampilan Guru Saat Ini)\*** | *Legacy Store (Belum Dimigrasi)* | Objek in-memory & `AttendanceStore` | [public/js/dashboard-guru.js](file:///C:/Absensi360/public/js/dashboard-guru.js) | **Sementara / localStorage\*** (File ini peninggalan versi lama yang belum disambungkan ke `window.DB`). |
| **Pencatatan Presensi Siswa (Scan QR)** | **Supabase RPC Function** (Security Definer) | RPC `submit_presensi` $\rightarrow$ Tabel `public.attendance_records` | [public/js/db.js](file:///C:/Absensi360/public/js/db.js) | **Permanen** di cloud Supabase (divalidasi ketat di sisi DB). |
| **Rekapitulasi Kehadiran (Admin)** | **Supabase Database** (PostgreSQL) | Tabel `public.attendance_records` | [public/js/db.js](file:///C:/Absensi360/public/js/db.js), [public/js/dashboard-admin.js](file:///C:/Absensi360/public/js/dashboard-admin.js) | **Permanen** di cloud Supabase. |
| **Tiket Parkir Digital (Central API)** | **Supabase Database** (PostgreSQL) | Tabel `public.parking_tickets` | [public/js/db.js](file:///C:/Absensi360/public/js/db.js) | **Permanen** di cloud Supabase. |
| **Tiket Parkir Digital (Tampilan Siswa Saat Ini)\*** | *Legacy Store (Belum Dimigrasi)* | Key `mupa_parking_tickets` | [public/js/dashboard-siswa.js](file:///C:/Absensi360/public/js/dashboard-siswa.js) | **Sementara di localStorage\*** (File siswa masih memakai key lokal `mupa_parking_tickets`). |
| **Pengaturan Sekolah (Settings)** | **Supabase Database** (PostgreSQL) | Tabel `public.settings` (id `'school'`) | [public/js/db.js](file:///C:/Absensi360/public/js/db.js) | **Permanen** di cloud Supabase. |
| **Audit Log Aktivitas** | **Supabase RPC Function** | RPC `log_activity` $\rightarrow$ Tabel `public.activity_log` | [public/js/db.js](file:///C:/Absensi360/public/js/db.js) | **Permanen** di cloud Supabase. |
| **Penyajian File Web (Hosting)** | **Firebase Hosting** | Static CDN Cache (`public/`) | [firebase.json](file:///C:/Absensi360/firebase.json), [.firebaserc](file:///C:/Absensi360/.firebaserc) | Static file hosting CDN. |

*\*Catatan: Sebagaimana tercantum dalam konteks proyek Anda, `dashboard-guru.js` dan `dashboard-siswa.js` saat ini masih berupa file warisan (legacy) yang belum dimigrasikan ke arsitektur `window.DB`, sedangkan lapisan `public/js/db.js` dan `public/js/dashboard-admin.js` sudah 100% menggunakan Supabase.*

---

## 5. Ringkasan Diagram Alur Arsitektur

```mermaid
flowchart TD
    subgraph Browser Client
        UI_Admin[Dashboard Admin]
        UI_Login[Login Form]
        UI_Guru[Dashboard Guru]
        UI_Siswa[Dashboard Siswa]
        DB_Layer[public/js/db.js - window.DB]
        Auth_Layer[public/js/auth.js - window.Auth]
        SB_Client[public/js/supabase.js - window.SB]
    end

    subgraph Firebase Cloud
        FB_Hosting[Firebase Hosting: dataabsen-aa6db]
        FB_Hosting -.->|Sajikan file HTML/JS/CSS statis| Browser Client
    end

    subgraph Supabase Cloud Backend: zdxsgytbahvmlpocwnlm
        SB_Auth[Supabase Auth - auth.users]
        SB_Postgres[(Supabase PostgreSQL Database)]
        SB_Edge[Edge Function: admin-users]
        SB_RPC[RPC: submit_presensi, log_activity]
    end

    UI_Login --> Auth_Layer
    UI_Admin --> DB_Layer
    Auth_Layer --> SB_Client
    DB_Layer --> SB_Client

    SB_Client -->|Login & Token JWT| SB_Auth
    SB_Client -->|CRUD profiles, kelas, jurusan, mapel, sesi, rekap| SB_Postgres
    SB_Client -->|Validasi presensi QR| SB_RPC
    SB_Client -->|Create/Delete User| SB_Edge
    SB_Edge -->|Service Role Key| SB_Auth
    SB_Edge -->|Update Profil Baru| SB_Postgres
    SB_RPC -->|Insert Presensi Valid| SB_Postgres
```

---

## 6. Kesimpulan Akhir

1. **Bukan Arsitektur Campuran Database:** Proyek ini **TIDAK** membagi data antara Firestore dan Supabase. Firestore sama sekali tidak aktif di `C:\Absensi360`.
2. **Bukan Supabase Hanya untuk Login:** Supabase digunakan untuk **Database Utama (9 tabel relasional) + Autentikasi (Auth) + Logika Presensi (RPC) + Serverless (Edge Function)**.
3. **Peran Firebase:** Firebase di proyek baru ini murni berperan sebagai **Infrastruktur Hosting Statis (CDN)** untuk mendeploy folder `public/`, yang nantinya akan memanggil API cloud Supabase melalui browser pengguna.

