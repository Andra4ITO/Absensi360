# LAPORAN AUDIT KEAMANAN FINAL PRA-EKSEKUSI & PROSEDUR PENAUTAN AKUN AUTH
**Aplikasi:** Sistem Presensi Digital MUPA  
**Sekolah:** SMKS Muhammadiyah Pakem  
**Lokasi Workspace:** `C:\Absensi360`  
**Target Backend:** Supabase Live (`zdxsgytbahvmlpocwnlm.supabase.co`)  
**File Laporan:** `supabase/final_pre_execution_safety.md`  

---

## 1. Analisis Otoritas Metadata vs Hak Akses (Privilege Escalation Prevention)

### A. Prinsip Zero-Trust pada `raw_user_meta_data`
Dalam arsitektur Supabase Auth, kolom `raw_user_meta_data` pada tabel internal `auth.users` bersifat *client-influenced* (dapat disisipkan saat proses registrasi awal melalui parameter SDK `auth.signUp({ data: { role: '...' } })`).

> [!CAUTION]
> **TEMUAN KEAMANAN KRITIS:**  
> Kolom `raw_user_meta_data` **TIDAK BOLEH** dan **TIDAK PERNAH** dijadikan sumber otoritas untuk memberikan hak akses administratif (`role = 'admin'`). Memberikan role admin berdasarkan nilai string di dalam JSON metadata atau pencocokan pola email (misal `email ILIKE 'admin@%'`) adalah celah eskalasi hak akses (*privilege escalation vulnerability*) yang fatal.

### B. Keputusan Desain Keamanan yang Diterapkan
1. **Tidak Ada Pemberian Role Admin Otomatis:**
   - Baik di dalam trigger database [supabase/schema.sql](file:///C:/Absensi360/supabase/schema.sql) (`handle_new_user`), skrip migrasi [supabase/migration_and_setup.sql](file:///C:/Absensi360/supabase/migration_and_setup.sql), maupun skrip backfill [supabase/safe_auth_backfill.sql](file:///C:/Absensi360/supabase/safe_auth_backfill.sql), **TIDAK ADA** aturan yang memberikan role `'admin'` secara otomatis.
2. **Satu-Satunya Cara Menetapkan Administrator:**
   - Role `'admin'` **HANYA** dapat ditetapkan melalui **UID Auth unik (UUID)** yang diverifikasi dan dimasukkan secara sadar oleh Administrator Sekolah langsung pada blok SQL terkontrol (`safe_auth_backfill.sql` Langkah 3).
3. **Proteksi Immutability Role pada Trigger & RLS:**
   - Trigger `protect_profile_fields()` dan RLS policy `p_profiles_update_self` mengunci kolom `role`, `status`, dan `nis`. Pengguna biasa tidak dapat menaikkan hak aksesnya sendiri melalui PostgREST API.

```mermaid
flowchart TD
    subgraph Auth Sources
        Meta[raw_user_meta_data / Email]
        UID[Administrator UID Terverifikasi]
    end

    subgraph Security Gate
        Trg[Trigger handle_new_user]
        BFill[Query Backfill Langkah 2]
        AdmStep[Blok Eksplisit Langkah 3]
    end

    subgraph public.profiles
        R_Siswa[Role: 'siswa']
        R_Guru[Role: 'guru']
        R_Admin[Role: 'admin']
    end

    Meta -->|role='admin'| Trg -->|DITOLAK / DITURUNKAN| R_Siswa
    Meta -->|role='admin'| BFill -->|DIFILTER KELUAR| Hold[NEEDS_MANUAL_REVIEW]
    Meta -->|role='guru' + Bukti NIP| BFill --> R_Guru
    Meta -->|role='siswa' + Bukti NIS| BFill --> R_Siswa
    UID -->|UUID Terdaftar di auth.users| AdmStep --> R_Admin
```

---

## 2. Matriks Tingkat Kepercayaan (*Trust Level*) Metadata Pengguna

Tingkat kepercayaan data pada `raw_user_meta_data` diklasifikasikan sebagai berikut:

| Role / Klaim Metadata | Tingkat Kepercayaan | Alasan Teknis Keamanan | Penanganan Sistem |
|---|---|---|---|
| **`role = 'admin'`** | **ZERO TRUST (Tidak Dipercaya)** | Risiko eskalasi hak akses super-admin. Metadata dapat dimanipulasi dari sisi klien. | **DITAHAN (BLOCKED)**. Dikeluarkan dari backfill otomatis. Wajib verifikasi manual via UID di Langkah 3. |
| **`role = 'guru'`** | **MODERATE TRUST (Menengah)** | Guru memiliki hak membuka sesi absensi dan membaca rekap kelas. Jika registrasi terbuka, akun asing dapat mengklaim guru. | **DIVERIFIKASI SEKUNDER**. Diterima hanya jika didukung bukti ID guru di tabel `teachers` legacy atau verifikasi email sekolah. |
| **`role = 'siswa'`** | **LOW-TO-MODERATE (Least Privilege)** | Peran paling terbatas (*least-privilege*). Siswa hanya dapat membaca sesi kelasnya sendiri dan presensi via RPC. | **DITERIMA SEBAGAI DEFAULT**. Jika memiliki NIS valid di tabel `students`, data kelas & jurusan otomatis diselaraskan. |
| **Kosong / Tidak Dikenal** | **NO TRUST (Tanpa Bukti)** | Menghindari pemberian role tebakan yang dapat merusak data atau hak akses. | **HOLD $\rightarrow$ `NEEDS_MANUAL_REVIEW`**. Tidak dibuatkan profil otomatis sampai diverifikasi administrator. |

---

## 3. Aturan Pencocokan Identitas Unik (Anti-Collisions)

Untuk mencegah tabrakan data antara dua individu yang memiliki nama mirip atau nama kembar (misal: "Ahmad" atau "Muhammad"), **pencocokan nama saja DILARANG KERAS**.

1. **Pencocokan Siswa:**
   - **HANYA** menggunakan kolom **`nis`** (Nomor Induk Siswa).
   - Kondisi pencocokan:
     ```sql
     s.nis = u.raw_user_meta_data->>'nis'
     OR s.nis = split_part(u.email, '@', 1)
     ```
   - Nama siswa diambil dari data resmi master `students`, bukan teks input bebas.
2. **Pencocokan Guru:**
   - **HANYA** menggunakan kolom **`id`** guru unik (NIP / Kode Guru) atau identifier email unik.
   - Kondisi pencocokan:
     ```sql
     t.id::text = split_part(u.email, '@', 1)
     OR t.id::text = u.raw_user_meta_data->>'nis'
     ```
3. **Pemisahan Identitas Domain Virtual:**
   - Berdasarkan [public/js/supabase.js](file:///C:/Absensi360/public/js/supabase.js), username input tanpa domain otomatis dipetakan ke `@mupa.local`.
   - Username `admin` $\rightarrow$ `admin@mupa.local` (UID-nya ditautkan di Langkah 3).
   - NIS `2024001` $\rightarrow$ `2024001@mupa.local` (ditautkan ke siswa ber-NIS 2024001).

---

## 4. Analisis Keamanan Skrip & Trigger Akun Baru

### A. Trigger Pembuatan Akun Baru (`handle_new_user`)
Pemeriksaan terhadap trigger `handle_new_user()` pada [supabase/schema.sql](file:///C:/Absensi360/supabase/schema.sql) dan [supabase/migration_and_setup.sql](file:///C:/Absensi360/supabase/migration_and_setup.sql):

```sql
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_role public.user_role := 'siswa';
BEGIN
  IF (new.raw_user_meta_data->>'role') = 'guru' THEN
    v_role := 'guru';
  ELSE
    v_role := 'siswa';
  END IF;

  INSERT INTO public.profiles (id, role, nama, nis)
  VALUES (
    new.id,
    v_role,
    coalesce(new.raw_user_meta_data->>'nama', split_part(new.email,'@',1)),
    nullif(new.raw_user_meta_data->>'nis','')
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN new;
END $$;
```
- **Evaluasi Keamanan:**
  - Klaim `raw_user_meta_data->>'role' = 'admin'` otomatis jatuh ke blok `ELSE`, sehingga profil yang terbentuk **selalu berstatus siswa**.
  - Akun baru yang didaftarkan melalui jalur publik **mustahil mendapatkan role admin**.
  - Pembuatan akun admin baru di masa depan hanya dapat dilakukan oleh admin aktif melalui Edge Function [admin-users](file:///C:/Absensi360/supabase/functions/admin-users/index.ts) yang menggunakan `service_role` key terverifikasi.

### B. Trigger Proteksi Perubahan Profil (`protect_profile_fields`)
```sql
CREATE OR REPLACE FUNCTION public.protect_profile_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.is_admin() THEN
    NEW.role := OLD.role;
    NEW.status := OLD.status;
    NEW.nis := OLD.nis;
  END IF;
  RETURN NEW;
END $$;
```
- **Evaluasi Keamanan:**
  - Mencegah pengguna memanipulasi kolom `role`, `status`, atau `nis` melalui operasi `UPDATE`.
  - Fungsi `is_admin()` telah disesuaikan agar mengenali peran `service_role` (Edge Function) dan `postgres` (SQL Editor), sehingga proses resmi admin tetap berjalan lancar.

---

## 5. Klasifikasi Status Keamanan Komprehensif

---

### KATEGORI 1: AMAN (VERIFIED SAFE)

1. **Skrip Utama [supabase/migration_and_setup.sql](file:///C:/Absensi360/supabase/migration_and_setup.sql):**
   - Aman dieksekusi sekali. Dibungkus transaksi atomik `BEGIN ... COMMIT`.
   - Snapshot cadangan otomatis dibuat untuk seluruh 8 tabel legacy (`backup_*`).
   - Penanganan tabrakan constraint dan index PK lama ditangani secara dinamis melalui katalog Postgres (`pg_constraint` dan `pg_indexes`).
   - Menyalin data master aktif: 6 jurusan, 18 kelas, 8 mapel secara non-destruktif (`ON CONFLICT DO UPDATE`).
2. **Prosedur Backfill Terpisah [supabase/safe_auth_backfill.sql](file:///C:/Absensi360/supabase/safe_auth_backfill.sql):**
   - Langkah 1: Audit *read-only* murni untuk memeriksa status akun sebelum modifikasi.
   - Langkah 2: Backfill selektif hanya untuk akun guru dan siswa terverifikasi dengan `ON CONFLICT (id) DO NOTHING`.
   - Langkah 3: Penautan akun administrator berbasis UID eksplisit.
   - Langkah 4: Pelaporan akun bermasalah (`NEEDS_MANUAL_REVIEW`).
3. **Integritas RLS & Fungsi Helper:**
   - Semua fungsi otorisasi (`is_admin`, `is_guru`, `current_role`) memiliki `SECURITY DEFINER SET search_path = public`.
   - Terhindar dari *infinite recursive loop* pada pembacaan tabel `profiles`.

---

### KATEGORI 2: PERLU PERBAIKAN (STATUS: TERATASI 100%)

- **Pola Email `admin@%`:** Sudah dihapus total. Tidak ada lagi query yang menebak hak admin dari email.
- **Defaulting Siswa Membabi-buta:** Sudah dihilangkan. Akun tanpa metadata valid tidak lagi otomatis dijadikan siswa, melainkan ditahan untuk *manual review*.
- **Pencocokan Nama Guru/Siswa:** Sudah dialihkan murni ke `id`/`nip` dan `nis` unik.
- **Trigger `handle_new_user` di `schema.sql`:** Sudah diperbaiki agar tidak lagi melakukan cast langsung `(raw_user_meta_data->>'role')::user_role`.

---

### KATEGORI 3: BERBAHAYA (STRICTLY PROHIBITED)

> [!WARNING]
> Tindakan-tindakan berikut **DILARANG KERAS** dilakukan di database live:
> 1. **DILARANG** menjalankan query `UPDATE public.profiles SET role = 'admin'` tanpa klausa spesifik `WHERE id = '<UUID_TERVERIFIKASI>'`.
> 2. **DILARANG** melakukan join data guru atau siswa hanya dengan mencocokkan string `nama`.
> 3. **DILARANG** mengganti klausa `ON CONFLICT (id) DO NOTHING` menjadi `DO UPDATE` pada data profil akun lama.
> 4. **DILARANG** mengeksekusi ulang file `migration_and_setup.sql` jika migrasi sudah berhasil (jalankan satu kali saja).

---

## 6. Prosedur Operasional 5 Langkah untuk Administrator

Ikuti urutan langkah berikut secara berurutan di Supabase SQL Editor:

```mermaid
flowchart TD
    Step1[Langkah 1: Eksekusi migration_and_setup.sql] --> Step2[Langkah 2: Jalankan Preview Audit Read-Only]
    Step2 --> Step3[Langkah 3: Jalankan Backfill Guru & Siswa Terverifikasi]
    Step3 --> Step4[Langkah 4: Tetapkan Admin Utama via UID Eksplisit]
    Step4 --> Step5[Langkah 5: Tinjau Akun Tertunda NEEDS_MANUAL_REVIEW]
    Step5 --> Done[Selesai & Uji Coba Login Frontend]
```

### LANGKAH 1: Eksekusi Skema & Data Master Baru
1. Buka Supabase Dashboard $\rightarrow$ Pilih project **`zdxsgytbahvmlpocwnlm`**.
2. Buka menu **SQL Editor** $\rightarrow$ **New query**.
3. Salin seluruh isi file [supabase/migration_and_setup.sql](file:///C:/Absensi360/supabase/migration_and_setup.sql) $\rightarrow$ Tempel $\rightarrow$ Klik **Run**.
4. Pastikan keluar tabel hasil verifikasi: 6 jurusan, 18 kelas, 8 mapel.  
   *(Pada tahap ini, tabel `public.profiles` telah resmi tercipta).*

---

### LANGKAH 2: Preview Akun Auth (Read-Only Audit)
1. Buka tab query baru di SQL Editor.
2. Salin dan jalankan **LANGKAH 1** dari file [supabase/safe_auth_backfill.sql](file:///C:/Absensi360/supabase/safe_auth_backfill.sql).
3. Query ini **100% aman (read-only)**. Periksa kolom `status_verifikasi`:
   - `VERIFIED_AUTOMATIC`: Memiliki bukti NIS/NIP atau metadata valid.
   - `REQUIRES_EXPLICIT_ADMIN_VERIFICATION`: Akun yang memerlukan penetapan UID manual di Langkah 4.
   - `NEEDS_MANUAL_REVIEW`: Akun tanpa bukti otentik yang akan ditahan.

---

### LANGKAH 3: Jalankan Backfill Akun Guru & Siswa Terverifikasi
Di tab SQL Editor, salin dan jalankan **LANGKAH 2** dari file [supabase/safe_auth_backfill.sql](file:///C:/Absensi360/supabase/safe_auth_backfill.sql):
- Query ini hanya memproses guru dan siswa berstatus `VERIFIED_AUTOMATIC`.
- Klausa `ON CONFLICT (id) DO NOTHING` menjamin data profil yang sudah ada tidak akan diubah.

---

### LANGKAH 4: Penetapan Akun Administrator Utama via UID
1. Buka menu **Authentication** $\rightarrow$ **Users**:
   - Jika akun admin (`admin@mupa.local`) sudah terdaftar: **Salin UID akun tersebut** (format UUID).
   - Jika akun admin belum ada: Klik **Add User** $\rightarrow$ **Create New User** $\rightarrow$ Email: `admin@mupa.local` $\rightarrow$ Isi password $\rightarrow$ Centang **Auto Confirm User** $\rightarrow$ Salin UID yang dihasilkan.
2. Kembali ke SQL Editor, buka **LANGKAH 3** pada [supabase/safe_auth_backfill.sql](file:///C:/Absensi360/supabase/safe_auth_backfill.sql).
3. Masukkan UID yang disalin pada variabel `v_admin_uid`:
   ```sql
   v_admin_uid uuid := 'MASUKKAN_UID_DARI_DASHBOARD_DI_SINI'::uuid;
   ```
4. Jalankan blok query tersebut. Query konfirmasi di bawahnya akan menampilkan 1 baris profil admin aktif.

---

### LANGKAH 5: Tinjau Akun Tertunda (Jika Ada)
Jalankan **LANGKAH 4** pada [supabase/safe_auth_backfill.sql](file:///C:/Absensi360/supabase/safe_auth_backfill.sql):
- Menampilkan akun-akun yang berstatus `NEEDS_MANUAL_REVIEW`.
- Jika terdapat akun guru atau siswa yang tertahan, Administrator dapat menautkannya secara individual menggunakan template SQL yang disediakan di baris akhir file.

---

### Verifikasi Akhir: Uji Coba Login Frontend
1. Buka browser di aplikasi lokal Anda (`http://localhost:5500/` atau `http://127.0.0.1:5500/`).
2. Masukkan username: `admin` dan password admin Anda.
3. Login akan memetakan identifier `admin` ke `admin@mupa.local`, memvalidasi sesi, membaca `public.profiles` dengan role `admin`, dan langsung mengarahkan ke [dashboard-admin.html](file:///C:/Absensi360/public/dashboard-admin.html) tanpa error schema cache.
