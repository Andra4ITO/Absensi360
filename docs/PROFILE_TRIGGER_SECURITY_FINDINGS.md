# Laporan Temuan Keamanan Trigger `protect_profile_fields()` pada `public.profiles`

**Status:** Draft Audit & Rekomendasi (Read-Only — SQL belum diterapkan)  
**Target Tabel:** `public.profiles`  
**Fungsi & Trigger:** `public.protect_profile_fields()` / `trg_protect_profile_fields`

---

## 1. Ringkasan Temuan

Saat pengguna non-admin (Siswa dan Guru) diberi hak `UPDATE` baris miliknya sendiri oleh RLS `p_profiles_update_self` (untuk memperbarui `photo_url` secara mandiri), proteksi integritas kolom sensitif bergantung pada trigger `BEFORE UPDATE` bernama `trg_protect_profile_fields`.

Berdasarkan audit kode SQL yang ada di repositori:
- [supabase/schema.sql](file:///c:/Absensi360/supabase/schema.sql#L94-L107)
- [supabase/auth_foundation_setup.sql](file:///c:/Absensi360/supabase/auth_foundation_setup.sql#L104-L118)
- [supabase/profiles_security_fix.sql](file:///c:/Absensi360/supabase/profiles_security_fix.sql#L43-L56)
- [supabase/migration_and_setup.sql](file:///c:/Absensi360/supabase/migration_and_setup.sql#L213-L226)

Trigger `protect_profile_fields()` saat ini hanya mengunci kolom `role`, `status`, dan `nis`:

```sql
if not public.is_admin() then
  new.role := old.role;
  new.status := old.status;
  new.nis := old.nis;
end if;
```

### Kolom yang Belum Dilindungi oleh Trigger
Apabila pengguna non-admin memanggil Supabase REST API (`PATCH /rest/v1/profiles?id=eq.<own_uid>`) secara langsung di luar UI aplikasi, trigger **belum mengembalikan nilai lama (`OLD`)** untuk kolom berikut:
1. **`nama`** — Siswa atau Guru dapat mengubah nama tampilan resminya sendiri.
2. **`kelas`** — Siswa berpotensi mengubah kelasnya sendiri ke kelas lain (mis. dari `XI RPL` ke `X RPL`), yang berdampak langsung pada validasi kecocokan kelas saat presensi QR jika `profiles.kelas` dipakai sebagai sumber kelas siswa.
3. **`jurusan`** — Siswa atau Guru dapat mengubah data jurusannya sendiri.
4. **`subject_ids`** — Guru dapat menambah atau menghapus daftar mata pelajaran yang diampunya sendiri (`attendance_sessions` / panel pilihan mapel).

Selain itu, belum ada batasan panjang atau pola nilai pada kolom `photo_url` di tingkat database.

---

## 2. Dampak & Risiko

- **Dari UI resmi Absensi360:** Risiko terkelola karena `DB.saveOwnProfilePhoto()` hanya mengirim `{ photo_url: finalUrl }` ([public/js/db.js](file:///c:/Absensi360/public/js/db.js#L580)).
- **Dari akses API langsung (menggunakan JWT valid + `apikey` publik):** Pengguna terautentikasi (`guru` / `siswa`) dapat memodifikasi `nama`, `kelas`, `jurusan`, atau `subject_ids` pada baris miliknya sendiri (`id = auth.uid()`).

---

## 3. Usulan Perubahan SQL (Belum Diterapkan — Menunggu Persetujuan)

> **PERINGATAN:** Query di bawah ini **belum dijalankan** dan menunggu persetujuan eksplisit sebelum diterapkan pada Supabase SQL Editor.

```sql
CREATE OR REPLACE FUNCTION public.protect_profile_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    NEW.id          := OLD.id;
    NEW.role        := OLD.role;
    NEW.status      := OLD.status;
    NEW.nis         := OLD.nis;
    NEW.nama        := OLD.nama;
    NEW.kelas       := OLD.kelas;
    NEW.jurusan     := OLD.jurusan;
    NEW.subject_ids := OLD.subject_ids;
  END IF;
  RETURN NEW;
END;
$$;
```

Opsional tambahan (setelah memastikan seluruh data `photo_url` lama kompatibel):
- Menambahkan pembatasan ukuran maksimal string `photo_url` (mis. `char_length(photo_url) <= 65536` untuk Data URL `<= 25 KB` + URL Storage) melalui constraint `NOT VALID` lalu divalidasi terpisah, atau memigrasikan penyimpanan ke Supabase Storage bucket dengan RLS per UID.

---

## 4. Tindakan yang Belum Dilakukan
- Tidak ada migrasi SQL yang dijalankan ke database produksi.
- Tidak ada perubahan RLS atau trigger pada Supabase.
- Menunggu persetujuan untuk penerapan SQL di atas.
