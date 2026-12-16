# LAPORAN REVISI PANDUAN FIREBASE SERVICE ACCOUNT
## FASE 3.2.1.17 — SERVICE ACCOUNT CORRECTION REPORT

**Aplikasi:** Sistem Presensi Digital MUPA (Absensi360)  
**Sekolah:** SMKS Muhammadiyah Pakem  
**Workspace:** `C:\Absensi360`  
**Target Revisi:** `docs/FASE3_2_1_17_SERVICE_ACCOUNT_PREPARATION.md`  
**Firebase Target:** `ab360new`  
**Supabase Target:** `pxgpwmseazppgrtnxxfh`  
**Tanggal Laporan:** 2026-11-15  
**Pelaksana:** Antigravity AI Engine  
**Mode Operasi:** DOKUMENTASI & KOREKSI AUDIT SAJA (Zero Deployment, Zero Mutation)  

---

## 1. RINGKASAN REVISI

Sesuai instruksi revisi pada FASE 3.2.1.17, telah dilakukan perbaikan menyeluruh terhadap dokumen panduan persiapan Service Account di [docs/FASE3_2_1_17_SERVICE_ACCOUNT_PREPARATION.md](file:///c:/Absensi360/docs/FASE3_2_1_17_SERVICE_ACCOUNT_PREPARATION.md).

Revisi ini memastikan bahwa seluruh instruksi konfigurasi, penyimpanan rahasia, penanganan berkas, serta spesifikasi kriptografi selaras dengan arsitektur resmi Supabase Edge Functions dan Firebase Identity Toolkit.

---

## 2. MATRIKS RINCIAN KOREKSI WAJIB

| # | Poin Koreksi | Kondisi Sebelum Revisi | Kondisi Setelah Revisi | Status |
|---|---|---|---|---|
| 1 | **Lokasi Penyimpanan Rahasia** | Mengarahkan ke Supabase Database Vault (`/settings/vault/secrets`). | Diarahkan ke **Supabase Edge Function Secrets**. | ✅ SELESAI |
| 2 | **Tautan Halaman Secrets** | Menggunakan URL vault umum. | Menggunakan URL resmi: `https://supabase.com/dashboard/project/pxgpwmseazppgrtnxxfh/functions/secrets`. | ✅ SELESAI |
| 3 | **Nama Secret** | `FIREBASE_SERVICE_ACCOUNT` | Ditegaskan tetap `FIREBASE_SERVICE_ACCOUNT`. | ✅ SELESAI |
| 4 | **Cara Akses di Deno** | Belum diuraikan secara eksplisit. | Dijelaskan menggunakan API standar Deno: `Deno.env.get("FIREBASE_SERVICE_ACCOUNT")`. | ✅ SELESAI |
| 5 | **Parsing & Keamanan Logging** | Penanganan parsing belum terperinci. | Ditambahkan validasi `JSON.parse()`, pemeriksaan keberadaan bidang (`client_email`, `private_key`, `project_id`), dan larangan mencetak private key ke log konsol. | ✅ SELESAI |
| 6 | **Isolasi Berkas Kunci** | Larangan di folder workspace umum. | Ditegaskan secara spesifik: file JSON dilarang keras berada di folder `public/`, root project, atau repositori Git. | ✅ SELESAI |
| 7 | **Prosedur Hapus Berkas Lokal** | Menginstruksikan segera hapus berkas. | **Dikoreksi:** Pengguna diwajibkan memverifikasi bahwa secret sudah muncul di dashboard Supabase terlebih dahulu sebelum menghapus berkas lokal. | ✅ SELESAI |
| 8 | **Validasi Project ID** | Menyebutkan project `ab360new`. | Ditambahkan kode validasi server: `if (serviceAccount.project_id !== "ab360new")` untuk memblokir kunci proyek lama. | ✅ SELESAI |
| 9 | **Format Token Resmi Firebase** | Klaim umum JWT. | Disesuaikan dengan format resmi Google Identity Toolkit (`iss`, `sub`, `aud`, `iat`, `exp`, `uid`, `claims`) serta peringatan larangan *reserved claims*. | ✅ SELESAI |
| 10| **Karakteristik Custom Claims** | Belum menjelaskan latensi update klaim. | Dijelaskan secara gamblang bahwa klaim di ID Token Firebase bersifat statis selama masa berlaku (1 jam) dan tidak otomatis berubah saat admin mengubah status di database. | ✅ SELESAI |

---

## 3. PEMERIKSAAN KESELAMATAN & BATASAN OPERASIONAL

Pemeriksaan kepatuhan terhadap aturan sistem:
- **Zero Deployment:** Tidak ada deployment fungsi atau hosting yang dijalankan.
- **Zero Account Generation:** Tidak ada akun pengguna yang dibuat.
- **Zero Database / Rules Mutation:** Berkas `firestore.rules`, database Supabase, dan frontend tetap dalam kondisi aslinya tanpa perubahan.
- **Zero Secret Exposure:** Tidak ada kunci privat atau kredensial nyata yang dimasukkan ke repositori.

---

## 4. STATUS KESIAPAN FASE 3.2.1.18

Dengan selesainya revisi dokumen panduan ini:
- Panduan manual bagi pengguna telah akurat dan aman untuk dieksekusi.
- Spesifikasi implementasi untuk Edge Function `auth-bridge` telah terdokumentasi lengkap dan siap dikodekan pada fase berikutnya.

### **KESIMPULAN: SIAP MELANJUTKAN KE FASE 3.2.1.18 (PEMBUATAN SUPABASE EDGE FUNCTION `auth-bridge`)**

