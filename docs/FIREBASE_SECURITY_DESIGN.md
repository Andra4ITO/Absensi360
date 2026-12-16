# DESAIN KEAMANAN & FIRESTORE SECURITY RULES — ABSENSI360

**Project Target:** `ab360new`  
**Model Keamanan:** Role-Based Access Control (RBAC) via Document Lookup & Auth Claims  
**Dokumen Referensi:** Draft Security Rules (`firestore.rules.draft`)  

---

## 1. STRATEGI AUTENTIKASI & MANAJEMEN AKUN

1. **Email Virtual Identifier:**
   - Login `admin` $\rightarrow$ `admin@mupa.local`
   - Login NIS/NIP `2024001` $\rightarrow$ `2024001@mupa.local`
2. **Proteksi Pembuatan Akun Baru (Anti Privilege Escalation):**
   - Pendaftaran akun `admin`, `guru`, dan `siswa` **dilarang dari client-side browser** (`allow create: if false;` pada koleksi `profiles`).
   - Pengelolaan akun dilakukan melalui Firebase Cloud Function `adminUsers` (Node.js Admin SDK) atau Firebase Console oleh Admin terverifikasi.
3. **Akun Admin Terlindungi:**
   - UID Admin Cloud utama (`a1620c77-7f9d-4c11-87f5-dc73028a7818` dan `dae72987-2e7b-46b6-a861-950dedcd1daa`) dilindungi penuh dan tidak dapat dihapus/diubah role-nya via client.

---

## 2. RANCANGAN FIRESTORE SECURITY RULES (`firestore.rules`)

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    // ============================================================
    // HELPER FUNCTIONS (RBAC & VERIFIKASI PROFIL FIRESTORE)
    // ============================================================
    function isSignedIn() {
      return request.auth != null && request.auth.uid != null;
    }

    function isOwner(userId) {
      return isSignedIn() && request.auth.uid == userId;
    }

    function getUserDoc() {
      return get(/databases/$(database)/documents/profiles/$(request.auth.uid));
    }

    function isUserActive() {
      return isSignedIn() &&
        exists(/databases/$(database)/documents/profiles/$(request.auth.uid)) &&
        getUserDoc().data.status == 'aktif';
    }

    function getUserRole() {
      return getUserDoc().data.role;
    }

    function isAdmin() {
      return isUserActive() && getUserRole() == 'admin';
    }


    function isGuru() {
      return isUserActive() && (getUserRole() == 'guru' || getUserRole() == 'admin');
    }

    function isSiswa() {
      return isUserActive() && getUserRole() == 'siswa';
    }

    function isValidAttendanceStatus(st) {
      return st in ['hadir', 'izin', 'sakit', 'alpa'];
    }

    // ============================================================
    // 1. PROFILES (/profiles/{userId})
    // ============================================================
    match /profiles/{userId} {
      allow get: if isUserActive() && (isOwner(userId) || isGuru() || isAdmin());
      allow list: if isUserActive() && (isGuru() || isAdmin());
      allow create: if false; // Hanya via Cloud Function / Admin SDK
      allow delete: if isAdmin();
      allow update: if isUserActive() && (
        isAdmin() ||
        (isOwner(userId) && !request.resource.data.diff(resource.data).affectedKeys().hasAny(['role', 'status', 'uid', 'id', 'created_at']))
      );
    }

    // ============================================================
    // 2. MASTER DATA (KELAS, JURUSAN, MAPEL, SETTINGS)
    // ============================================================
    match /kelas/{docId} {
      allow read: if isUserActive();
      allow write: if isAdmin();
    }
    match /jurusan/{docId} {
      allow read: if isUserActive();
      allow write: if isAdmin();
    }
    match /mapel/{docId} {
      allow read: if isUserActive();
      allow write: if isAdmin();
    }
    match /settings/{docId} {
      allow read: if isUserActive();
      allow write: if isAdmin();
    }

    // ============================================================
    // 3. ATTENDANCE SESSIONS (/attendance_sessions/{sessionId})
    // ============================================================
    match /attendance_sessions/{sessionId} {
      allow get, list: if isUserActive() && (
        isAdmin() || isGuru() ||
        (isSiswa() && resource.data.kelas_nama == getUserDoc().data.kelas && resource.data.status == 'aktif')
      );
      allow create: if isUserActive() && (isAdmin() || (isGuru() && request.resource.data.guru_id == request.auth.uid));
      allow update: if isUserActive() && (
        isAdmin() ||
        (isGuru() && resource.data.guru_id == request.auth.uid) ||
        (
          isSiswa() &&
          resource.data.status == 'aktif' &&
          request.resource.data.diff(resource.data).affectedKeys().hasOnly(['jumlah_hadir']) &&
          request.resource.data.jumlah_hadir == resource.data.jumlah_hadir + 1
        )
      );
      allow delete: if isAdmin();
    }

    // ============================================================
    // 4. ATTENDANCE RECORDS (/attendance_records/{recordId})
    // ============================================================
    match /attendance_records/{recordId} {
      allow get, list: if isUserActive() && (isAdmin() || isGuru() || (isSiswa() && resource.data.siswa_id == request.auth.uid));
      allow create: if isUserActive() && (
        isAdmin() || isGuru() ||
        (
          isSiswa() &&
          request.resource.data.siswa_id == request.auth.uid &&
          recordId == 'ATT_' + request.resource.data.sesi_id + '_' + request.auth.uid &&
          isValidAttendanceStatus(request.resource.data.status) &&
          request.resource.data.kelas_nama == getUserDoc().data.kelas
        )
      );
      allow update: if isUserActive() && (isAdmin() || isGuru());
      allow delete: if isUserActive() && isAdmin();
    }

    // ============================================================
    // 5. PARKING TICKETS & LOGS
    // ============================================================
    match /parking_tickets/{ticketId} {
      allow get, list: if isUserActive() && (isAdmin() || (isSiswa() && resource.data.siswa_id == request.auth.uid));
      allow create: if isUserActive() && (isAdmin() || (isSiswa() && request.resource.data.siswa_id == request.auth.uid && request.resource.data.status == 'PARKIR'));
      allow update: if isUserActive() && (
        isAdmin() ||
        (isSiswa() && resource.data.siswa_id == request.auth.uid && resource.data.status == 'PARKIR' && request.resource.data.status == 'SUDAH KELUAR' && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['status', 'waktu_keluar']))
      );
      allow delete: if isAdmin();
    }

    match /activity_logs/{logId} {
      allow create: if isSignedIn() && request.resource.data.actor_uid == request.auth.uid;
      allow read: if isAdmin();
      allow update, delete: if false;
    }

    match /{document=**} {
      allow read, write: if false;
    }
  }
}
```
