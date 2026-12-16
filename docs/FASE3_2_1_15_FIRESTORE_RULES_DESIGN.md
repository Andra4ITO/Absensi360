# DOKUMEN DESAIN FIRESTORE SECURITY RULES ABSENSI360
## FASE 3.2.1.15 — SECURITY DESIGN + LOCAL DRAFT

**Aplikasi:** Sistem Presensi Digital MUPA (Absensi360)  
**Sekolah:** SMKS Muhammadiyah Pakem  
**Workspace:** `C:\Absensi360`  
**Firebase Target:** `ab360new` (Spark Plan)  
**Supabase Target (Sistem Utama Aktif):** `pxgpwmseazppgrtnxxfh`  
**Tanggal Desain:** 2026-11-15  
**Auditor / Perancang:** Antigravity AI Engine  
**Mode Operasi:** SECURITY DESIGN + LOCAL DRAFT (Zero Mutation, Zero Deployment)  
**Status File Live (`firestore.rules`):** **LOCKDOWN UTUH (TIDAK BERUBAH)**  
**Status Kelayakan Deploy:** **PARTIAL PASS — PERINGATAN ARSITEKTURAL TINGGI (BELUM SIAP DEPLOY LANGSUNG)**

---

## 1. PENDAHULUAN & BATASAN ARSITEKTUR

Desain aturan keamanan ini dirancang untuk Cloud Firestore pada project `ab360new` dengan mempertimbangkan batasan arsitektur yang telah ditetapkan:
1. **Firebase Spark Plan (Gratis):** Tidak ada Cloud Functions untuk verifikasi presensi di sisi server terpercaya.
2. **Tidak Ada Custom Claims:** Peran (*roles*) dan status akun tidak disematkan ke dalam token JWT Firebase Auth, melainkan disimpan dalam dokumen Firestore `/profiles/{uid}`.
3. **Tidak Ada Admin SDK di Peramban:** Seluruh operasi tulis dan baca dilakukan melalui Firebase Client Web SDK v11.6.0.
4. **Isolasi Supabase:** Supabase tetap menjadi sistem utama aktif di produksi; tidak ada perubahan pada database produksi atau dashboard yang sedang berjalan.

---

## 2. MATRIKS HAK AKSES PERAN (RBAC MATRIX)

Berikut adalah matriks hak akses untuk 3 role pengguna aplikasi (`admin`, `guru`, `siswa`):

| No | Koleksi Firestore | Operasi | Role Admin | Role Guru | Role Siswa | Syarat & Pembatasan Rules |
|---|---|---|---|---|---|---|
| 1 | `profiles` | `get` | ✅ Semua | ✅ Semua | ⚠️ Hanya Milik Sendiri | Siswa hanya dapat `get` jika `request.auth.uid == userId`. |
| | | `list` | ✅ Boleh | ✅ Boleh | ❌ Ditolak | Siswa dilarang melakukan query listing seluruh profil. |
| | | `create` | ❌ Console | ❌ Ditolak | ❌ Ditolak | Pembuatan akun diarahkan ke backend administratif/Console. |
| | | `update` | ✅ Boleh | ⚠️ Milik Sendiri | ⚠️ Milik Sendiri | Non-admin dilarang mengubah `role`, `status`, `uid`, `id`, `created_at`. |
| | | `delete` | ✅ Boleh | ❌ Ditolak | ❌ Ditolak | Penghapusan hanya oleh Admin. |
| 2 | `kelas` | `read` | ✅ Boleh | ✅ Boleh | ✅ Boleh | Semua pengguna berstatus `'aktif'` dapat membaca. |
| | | `write` | ✅ Boleh | ❌ Ditolak | ❌ Ditolak | Hanya Admin yang berhak menambah/mengubah/menghapus kelas. |
| 3 | `jurusan` | `read` | ✅ Boleh | ✅ Boleh | ✅ Boleh | Semua pengguna berstatus `'aktif'` dapat membaca. |
| | | `write` | ✅ Boleh | ❌ Ditolak | ❌ Ditolak | Hanya Admin yang berhak mengelola master jurusan. |
| 4 | `mapel` | `read` | ✅ Boleh | ✅ Boleh | ✅ Boleh | Semua pengguna berstatus `'aktif'` dapat membaca. |
| | | `write` | ✅ Boleh | ❌ Ditolak | ❌ Ditolak | Hanya Admin yang berhak mengelola master mata pelajaran. |
| 5 | `teacher_subjects`| `read` | ✅ Boleh | ✅ Boleh | ❌ Ditolak | Pemetaan guru-mapel hanya untuk Guru dan Admin. |
| | | `write` | ✅ Boleh | ❌ Ditolak | ❌ Ditolak | Hanya Admin yang berhak memetakan guru dan mapel. |
| 6 | `settings` | `read` | ✅ Boleh | ✅ Boleh | ✅ Boleh | Konfigurasi sekolah dapat dibaca pengguna aktif. |
| | | `write` | ✅ Boleh | ❌ Ditolak | ❌ Ditolak | Hanya Admin yang dapat memperbarui pengaturan sekolah. |
| 7 | `attendance_sessions` | `create` | ✅ Boleh | ⚠️ Milik Sendiri | ❌ Ditolak | Guru wajib menyertakan `guru_id == request.auth.uid`. |
| | | `read (get/list)` | ✅ Semua | ⚠️ Sesi Terkait | ⚠️ Bersyarat | Siswa hanya boleh membaca sesi aktif kelasnya (ada resiko token). |
| | | `update` | ✅ Boleh | ⚠️ Sesi Miliknya | ⚠️ Counter Hadir Saja | Siswa hanya boleh meng-update `jumlah_hadir = jumlah_hadir + 1`. |
| | | `delete` | ✅ Boleh | ❌ Ditolak | ❌ Ditolak | Hanya Admin yang berhak menghapus sesi presensi. |
| 8 | `attendance_records` | `read` | ✅ Semua | ✅ Semua | ⚠️ Milik Sendiri | Siswa hanya dapat membaca catatan presensi dengan `siswa_id == uid`. |
| | | `create` | ✅ Boleh | ✅ Boleh | ⚠️ Milik Sendiri | ID wajib `ATT_{sesi_id}_{uid}`, kelas cocok, status legal. |
| | | `update` | ✅ Boleh | ✅ Boleh | ❌ Ditolak | Siswa dilarang mengedit catatan kehadiran yang sudah tersimpan. |
| | | `delete` | ✅ Boleh | ❌ Ditolak | ❌ Ditolak | Siswa dilarang menghapus riwayat presensi. |
| 9 | `parking_tickets` | `read` | ✅ Semua | ❌ Ditolak | ⚠️ Milik Sendiri | Siswa hanya dapat melihat tiket parkir miliknya (`siswa_id == uid`). |
| | | `create` | ✅ Boleh | ❌ Ditolak | ⚠️ Milik Sendiri | Siswa hanya boleh membuat tiket atas namanya sendiri (`status: 'PARKIR'`). |
| | | `update` | ✅ Boleh | ❌ Ditolak | ⚠️ Checkout Saja | Siswa hanya boleh mengubah status menjadi `'SUDAH KELUAR'`. |
| | | `delete` | ✅ Boleh | ❌ Ditolak | ❌ Ditolak | Penghapusan tiket hanya oleh Admin. |
| 10 | `activity_logs` | `create` | ✅ Boleh | ✅ Boleh | ✅ Boleh | Wajib mencantumkan `actor_uid == request.auth.uid`. |
| | | `read` | ✅ Boleh | ❌ Ditolak | ❌ Ditolak | Log audit hanya dapat dibaca oleh Admin. |
| | | `update/delete`| ❌ Ditolak | ❌ Ditolak | ❌ Ditolak | Log audit bersifat *append-only* (tidak boleh diedit/dihapus). |

---

## 3. IMPLEMENTASI HELPER VALIDASI IDENTITAS & ROLE

Karena Custom Claims tidak digunakan, validasi role dilakukan dengan memanggil dokumen profil pengguna aktif melalui fungsi pembantu (*rules helper functions*):

```firestore
// 1. Memeriksa keberadaan sesi autentikasi
function isSignedIn() {
  return request.auth != null && request.auth.uid != null;
}

// 2. Mengambil dokumen profil pengguna dari Firestore
function getUserDoc() {
  return get(/databases/$(database)/documents/profiles/$(request.auth.uid));
}

// 3. Memverifikasi akun berstatus 'aktif' dan terdaftar di koleksi profiles
function isUserActive() {
  return isSignedIn() &&
    exists(/databases/$(database)/documents/profiles/$(request.auth.uid)) &&
    getUserDoc().data.status == 'aktif';
}

// 4. Verifikasi Role
function isAdmin() {
  return isUserActive() && getUserDoc().data.role == 'admin';
}

function isGuru() {
  return isUserActive() && (getUserDoc().data.role == 'guru' || getUserDoc().data.role == 'admin');
}

function isSiswa() {
  return isUserActive() && getUserDoc().data.role == 'siswa';
}
```

### Karakteristik Kunci:
- **Pencegahan Akun Nonaktif:** Pengguna dengan status `nonaktif` atau yang dokumen profilnya dihapus akan langsung gagal pada fungsi `isUserActive()`, sehingga seluruh operasi database ditolak (*Zero Permission for Inactive Users*).
- **Pembatasan Biaya Kuota Read Rules:** Panggilan `getUserDoc()` pada aturan yang sama dicache oleh mesin Firestore Rules per evaluasi request (maksimum 1 pembacaan dokumen per request).

---

## 4. ANALISIS MENDALAM KEAMANAN PRESENSI QR & DILEMA SPARK PLAN

### 4.1. Masalah Utama: Ketiadaan Field-Level Security di Firestore
Firestore Security Rules beroperasi pada tingkat dokumen (*document-level access*), bukan per-kolom/per-field:
> Jika aturan memberikan izin `allow get: if isSiswa();` pada dokumen `/attendance_sessions/{sessionId}`, maka seluruh isi field dokumen tersebut dikirim ke peramban siswa, termasuk field **`token`**!

### 4.2. Vektor Serangan Pemalsuan Presensi (Remote Cheating Attack)
1. Guru membuat sesi presensi kelas X RPL 1. Dokumen tersimpan di `attendance_sessions/SES-123` dengan `token: "QR-SECRET-999"`.
2. QR Code ditampilkan di proyektor kelas dengan tujuan hanya siswa yang hadir secara fisik di ruangan yang dapat memindai token tersebut.
3. Jika siswa diberikan hak baca pada sesi kelasnya (`allow get, list: if isSiswa() && resource.data.kelas_nama == siswa.kelas`), siswa yang sedang berada di rumah dapat membuka Developer Tools / JavaScript console dan menjalankan:
   ```javascript
   const sesi = await FirebaseDB.listSessionsForKelas('X RPL 1');
   const tokenRahasia = sesi[0].token; // TOKEN TERBONGKAR TANPA SCAN FISIK!
   await FirebaseDB.submitPresensi({ sesi_id: sesi[0].id, token: tokenRahasia });
   ```
4. Presensi berhasil dicatat meskipun siswa tidak berada di sekolah.

### 4.3. Dilema Arsitektur Client-Only Firebase Spark Plan

| Pilihan Desain | Keuntungan | Kerugian & Konsekuensi |
|---|---|---|
| **Pilihan A: Siswa Diizinkan Baca Dokumen Sesi** | Transaksi client `submitPresensi()` di `firebase-firestore.js` berjalan lancar. | **KEAMANAN GAGAL:** Siswa dapat membaca token QR secara langsung lewat jaringan/API tanpa pernah memindai QR fisik. |
| **Pilihan B: Siswa Dilarang Total Membaca Dokumen Sesi** | Token QR aman dan tidak dapat diintip siswa melalui Firestore. | **FITUR RUSAK:** Siswa tidak dapat menjalankan `submitPresensi()`, karena transaksi Firestore client gagal saat `tx.get(sesiRef)` dengan error `Permission Denied`. |

### 4.4. Mitigasi yang Diterapkan pada `firestore.rules.draft`
Pada draf aturan lokal `firestore.rules.draft`:
1. Siswa hanya diizinkan membaca dokumen sesi yang statusnya `'aktif'` dan memiliki `kelas_nama` yang sama persis dengan kelas siswa di dokumen profilnya.
2. Penulisan ke `attendance_records` mewajibkan ID dokumen deterministik `ATT_${sesi_id}_${uid}` (mencegah duplikasi).
3. Update counter `jumlah_hadir` pada dokumen sesi dikunci secara ketat menggunakan `affectedKeys().hasOnly(['jumlah_hadir'])` dan `request.resource.data.jumlah_hadir == resource.data.jumlah_hadir + 1`, mencegah siswa mengubah `status`, `expires_at`, atau `token`.
4. **PERINGATAN RESMI:** Solusi di atas **belum sepenuhnya kebal** terhadap siswa yang mengintip token dari network tab peramban. Untuk mencapai keamanan 100%, sistem membutuhkan salah satu dari arsitektur berikut:
   - **Solusi Rekomendasi 1 (Subkoleksi Rahasia):** Field `token` dipindahkan ke subkoleksi `attendance_sessions/{id}/secret/token` yang di-lockdown dari siswa, dan validasi dilakukan via Cloud Functions (membutuhkan Blaze Plan).
   - **Solusi Rekomendasi 2 (Backend Supabase Relay):** Menggunakan Supabase Edge Function yang ada saat ini sebagai gateway pencatat presensi tepercaya.

---

## 5. VALIDASI KESESUAIAN QUERY ADAPTER DENGAN RULES

Pemeriksaan silang terhadap setiap pemanggilan di [public/js/firebase-firestore.js](file:///c:/Absensi360/public/js/firebase-firestore.js):

| Fungsi Adapter | Query / Operasi | Evaluasi Terhadap Rules Draft | Status Kesesuaian |
|---|---|---|---|
| `listProfiles(filter)` | `col('profiles')` | Lolos untuk Admin dan Guru. Akan ditolak jika dipanggil Siswa (sudah sesuai desain). | ✅ VALID |
| `getProfile(id)` | `doc('profiles', id)` | Lolos jika `id == uid`, atau jika pemanggil Guru/Admin. | ✅ VALID |
| `updateProfile(id, patch)` | `updateDoc('profiles', id)` | Lolos. Rules memblokir jika non-admin menyertakan field `role` / `status`. | ✅ VALID |
| `listKelas()`, `listMapel()` | `col('kelas')`, `col('mapel')` | Lolos untuk seluruh pengguna aktif. | ✅ VALID |
| `createSession(data)` | `setDoc('attendance_sessions', id)` | Lolos untuk Guru (selama `guru_id == uid`) dan Admin. Ditolak untuk Siswa. | ✅ VALID |
| `listSessionsByGuru(guruId)` | `where('guru_id', '==', targetGuruId)` | Lolos jika `targetGuruId == uid` (Guru) atau pemanggil Admin. | ✅ VALID |
| `listSessionsForKelas(kelasNama)`| `where('kelas_nama', '==', kelasNama)` | Lolos untuk Siswa yang kelasnya sesuai dengan profil aktif. | ⚠️ CONDITIONAL (Risiko Token) |
| `closeSession(id)` | `updateDoc('attendance_sessions', id)` | Lolos untuk Guru pemilik sesi atau Admin. Ditolak untuk Siswa. | ✅ VALID |
| `submitPresensi(data)` | `runTransaction` (Get sesi, get prof, get att, set att, update sesi) | Lolos secara sintaks dan batasan field. | ⚠️ CONDITIONAL (Risiko Token) |
| `listRecordsBySiswa(siswaId)` | `where('siswa_id', '==', targetId)` | Lolos jika `targetId == uid` (Siswa) atau pemanggil Guru/Admin. | ✅ VALID |
| `listRecordsByTanggal()` | `col('attendance_records')` | Lolos untuk Guru dan Admin. Ditolak untuk Siswa (mencegah data leakage). | ✅ VALID |
| `createParkingTicket(data)` | `setDoc('parking_tickets', id)` | Lolos untuk Siswa (`siswa_id == uid`, `status == 'PARKIR'`). | ✅ VALID |
| `checkoutParkingTicket(id)` | `updateDoc('parking_tickets', id)` | Lolos untuk pemilik tiket (`status -> 'SUDAH KELUAR'`). | ✅ VALID |
| `logActivity(aksi, detail)` | `setDoc('activity_logs', id)` | Lolos untuk seluruh akun terautentikasi (`actor_uid == uid`). | ✅ VALID |

---

## 6. VERIFIKASI SINTAKS DRAF RULES

Pemeriksaan integritas sintaks pada berkas lokal `firestore.rules.draft` dijalankan menggunakan parser Node.js (`scratch/check_rules.cjs`):
- **Jumlah Baris:** 233 baris
- **Keseimbangan Kurung Kurawal (`{ ... }`):** PASSED (0 ketidakcocokan)
- **Struktur Deklarasi:** `rules_version = '2'; service cloud.firestore` terverifikasi sah.
- **Prinsip Deny-by-Default:** Terpasang di akhir berkas (`match /{document=**} { allow read, write: if false; }`).

---

## 7. RISIKO YANG BELUM DAPAT DISELESAIKAN (UNRESOLVED RISKS)

1. **Token Harvester via Network Tab:**
   Pada arsitektur Spark Plan murni di mana browser siswa harus membaca dokumen sesi untuk menjalankan transaksi presensi, token QR tidak dapat disembunyikan sepenuhnya dari siswa yang memeriksa inspect element / network traffic.
2. **Ketergantungan Kuota Read Dokumen Profil:**
   Setiap operasi Firestore Rules memanggil `getUserDoc()`. Jika kuota read Spark Plan (50.000 read/hari) tercapai akibat lonjakan aktivitas presensi ribuan siswa secara simultan, evaluasi rules akan gagal dan menghasilkan `Resource Exhausted`.
3. **Pendaftaran Akun Baru:**
   Karena `allow create: if false;` pada `profiles`, pembuatan pengguna baru di browser tidak dapat dilakukan tanpa otorisasi backend tersendiri.

---

## 8. KESIMPULAN AUDIT & STATUS

### **KESIMPULAN: PARTIAL PASS (CONDITIONAL DESIGN)**

- **Draf Aturan Telah Disusun:** File lokal [firestore.rules.draft](file:///c:/Absensi360/firestore.rules.draft) telah dibuat dengan matriks RBAC lengkap dan lolos verifikasi sintaksis.
- **Keamanan Sistem Produksi Terjaga:** File live [firestore.rules](file:///c:/Absensi360/firestore.rules) **TIDAK DIUBAH** dan tetap dalam status **LOCKDOWN DENY-ALL**.
- **Rekomendasi Sebelum Deploy:** Jangan mendeploy draf ini ke produksi sebelum sekolah menyetujui batasan keterpaparan token QR pada Spark Plan, atau sebelum arsitektur ditingkatkan ke hybrid relay (Supabase verifier) / Firebase Blaze Plan (Cloud Functions).

