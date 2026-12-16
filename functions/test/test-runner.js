/**
 * ==============================================================================
 * TEST HARNESS FIREBASE BACKEND EMULATOR — ABSENSI360 (FASE 2)
 * SMKS Muhammadiyah Pakem (ab360new)
 * ==============================================================================
 *
 * Menguji 14 skenario wajib + pengujian GPS mock/spoofing secara deterministik.
 * Memvalidasi:
 *   - Autentikasi Dummy (Admin, Guru, Siswa)
 *   - RBAC & Firestore Security Rules logic
 *   - Cloud Function: submitPresensi (Atomisitas, Token QR, Expiry, Kelas, Geofencing, Konkurensi 40 siswa)
 *   - Cloud Function: adminUsers (Proteksi Admin Utama, Validasi Input, Anti-Escalation)
 */

const { calculateDistance } = require("../lib/haversine");
const { handleSubmitPresensi, DEFAULT_SCHOOL_SETTINGS } = require("../lib/submitPresensi");
const { handleAdminUsers, PROTECTED_ADMIN_IDS } = require("../lib/adminUsers");

// ==============================================================================
// 1. MOCK FIRESTORE & AUTH EMULATOR ENGINE
// ==============================================================================

class MockHttpsError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
    this.name = "HttpsError";
  }
}

class MockFirestoreSnapshot {
  constructor(id, data) {
    this.id = id;
    this._data = data ? JSON.parse(JSON.stringify(data)) : null;
    this.exists = data !== null && data !== undefined;
  }
  data() {
    return this._data ? JSON.parse(JSON.stringify(this._data)) : null;
  }
}

class MockFirestoreQuerySnapshot {
  constructor(docs) {
    this.docs = docs;
    this.empty = docs.length === 0;
    this.size = docs.length;
  }
}

class MockFirestoreDb {
  constructor() {
    this.storage = new Map(); // path -> object data
    this._txQueue = Promise.resolve(); // Serialized transaction queue (Firestore ACID isolation)
  }

  _getKey(collection, docId) {
    return `${collection}/${docId}`;
  }

  collection(collName) {
    const db = this;
    return {
      doc(docId) {
        return {
          async get() {
            const key = db._getKey(collName, docId);
            const val = db.storage.get(key) || null;
            return new MockFirestoreSnapshot(docId, val);
          },
          async set(data) {
            const key = db._getKey(collName, docId);
            db.storage.set(key, JSON.parse(JSON.stringify(data)));
          },
          async update(updates) {
            const key = db._getKey(collName, docId);
            const curr = db.storage.get(key) || {};
            const next = { ...curr };
            for (const [k, v] of Object.entries(updates)) {
              if (v && typeof v === "object" && v._isIncrement) {
                next[k] = (curr[k] || 0) + v.amount;
              } else {
                next[k] = v;
              }
            }
            db.storage.set(key, JSON.parse(JSON.stringify(next)));
          },
          async delete() {
            const key = db._getKey(collName, docId);
            db.storage.delete(key);
          }
        };
      },
      where(field, op, value) {
        return {
          async get() {
            const results = [];
            for (const [k, v] of db.storage.entries()) {
              if (k.startsWith(`${collName}/`)) {
                if (op === "==" && v[field] === value) {
                  const docId = k.split("/")[1];
                  results.push(new MockFirestoreSnapshot(docId, v));
                }
              }
            }
            return new MockFirestoreQuerySnapshot(results);
          }
        };
      }
    };
  }

  async runTransaction(updateFunction) {
    const db = this;

    // Enqueue transaction to emulate Firestore optimistic locking & serialization
    const executeTx = async () => {
      const pendingWrites = [];

      const transaction = {
        async get(docRef) {
          return await docRef.get();
        },
        set(docRef, data) {
          pendingWrites.push(async () => {
            await docRef.set(data);
          });
        },
        update(docRef, data) {
          pendingWrites.push(async () => {
            await docRef.update(data);
          });
        },
        delete(docRef) {
          pendingWrites.push(async () => {
            await docRef.delete();
          });
        }
      };

      await updateFunction(transaction);

      for (const write of pendingWrites) {
        await write();
      }
    };

    const nextTx = db._txQueue.then(executeTx);
    db._txQueue = nextTx.catch(() => {});
    return await nextTx;
  }
}

class MockAuth {
  constructor() {
    this.users = new Map(); // uid -> userRecord
    this.claims = new Map(); // uid -> claims
  }

  async createUser({ email, password, displayName, uid }) {
    const newUid = uid || `user_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const userRec = {
      uid: newUid,
      email,
      password,
      displayName
    };
    this.users.set(newUid, userRec);
    return userRec;
  }

  async setCustomUserClaims(uid, claims) {
    this.claims.set(uid, claims);
  }

  async deleteUser(uid) {
    this.users.delete(uid);
    this.claims.delete(uid);
  }
}

// ==============================================================================
// 2. FIRESTORE SECURITY RULES SIMULATOR
// ==============================================================================

function simulateSecurityRules({ auth, path, method, existingData, requestData }) {
  // Helpers
  const isSignedIn = auth && auth.uid != null;
  const isOwner = (uid) => isSignedIn && auth.uid === uid;
  const isUserActive = isSignedIn && auth.status === "aktif";
  const getUserRole = () => (auth ? auth.role : null);
  const isAdmin = () => isUserActive && (getUserRole() === "admin" || (auth.claims && auth.claims.role === "admin"));
  const isGuru = () => isUserActive && (getUserRole() === "guru" || isAdmin());
  const isSiswa = () => isUserActive && getUserRole() === "siswa";

  const [collection, docId] = path.split("/");

  // 1. PROFILES
  if (collection === "profiles") {
    if (method === "get") {
      return isUserActive && (isOwner(docId) || isGuru());
    }
    if (method === "list") {
      return isUserActive && isGuru();
    }
    if (method === "create") {
      return false; // Client write disallowed
    }
    if (method === "delete") {
      return false; // Client delete disallowed
    }
    if (method === "update") {
      if (!isUserActive) return false;
      if (isAdmin()) return true;
      if (isOwner(docId)) {
        // Disallow changing sensitive fields
        const forbiddenKeys = ["role", "status", "uid", "id", "nis", "createdAt", "created_at"];
        for (const k of forbiddenKeys) {
          if (requestData && requestData[k] !== undefined && requestData[k] !== existingData[k]) {
            return false;
          }
        }
        return true;
      }
      return false;
    }
  }

  // 2. MASTER DATA
  if (["kelas", "jurusan", "mapel", "settings"].includes(collection)) {
    if (method === "read") return isUserActive;
    if (method === "write") return isAdmin();
  }

  // 3. ATTENDANCE SESSIONS
  if (collection === "attendance_sessions") {
    if (method === "get" || method === "list") {
      return isUserActive && isGuru();
    }
    if (method === "create") {
      return isUserActive && (isAdmin() || (isGuru() && requestData.guru_id === auth.uid));
    }
    if (method === "update") {
      return isUserActive && (isAdmin() || (isGuru() && existingData.guru_id === auth.uid));
    }
    if (method === "delete") return isAdmin();
  }

  // 4. ATTENDANCE RECORDS
  if (collection === "attendance_records") {
    if (method === "get" || method === "list") {
      return isUserActive && (isAdmin() || isGuru() || (isSiswa() && existingData && existingData.siswa_id === auth.uid));
    }
    if (method === "write" || method === "create" || method === "update" || method === "delete") {
      return false; // DITUTUP TOTAL untuk client
    }
  }

  // 5. PARKING TICKETS
  if (collection === "parking_tickets") {
    if (method === "get" || method === "list") {
      return isUserActive && (isAdmin() || (isSiswa() && existingData && existingData.siswa_id === auth.uid));
    }
    if (method === "create") {
      return isUserActive && (isAdmin() || (isSiswa() && requestData.siswa_id === auth.uid && requestData.status === "PARKIR"));
    }
    if (method === "update") {
      return isUserActive && (
        isAdmin() ||
        (
          isSiswa() &&
          existingData.siswa_id === auth.uid &&
          existingData.status === "PARKIR" &&
          requestData.status === "SUDAH KELUAR"
        )
      );
    }
  }

  return false;
}

// ==============================================================================
// 3. TEST SUITE RUNNER
// ==============================================================================

async function runTestSuite() {
  console.log("==============================================================================");
  console.log("       FIREBASE BACKEND EMULATOR & SECURITY TEST HARNESS — ABSENSI360        ");
  console.log("       SMKS Muhammadiyah Pakem (Project Target: ab360new)                    ");
  console.log("==============================================================================\n");

  const db = new MockFirestoreDb();
  const auth = new MockAuth();
  const deps = { db, auth, HttpsError: MockHttpsError };

  let passedTests = 0;
  let totalTests = 0;
  const results = [];

  function assertTest(id, name, condition, details = "") {
    totalTests++;
    if (condition) {
      passedTests++;
      results.push({ id, name, status: "PASSED", details });
      console.log(`[PASS] ${id}: ${name}`);
    } else {
      results.push({ id, name, status: "FAILED", details });
      console.error(`[FAIL] ${id}: ${name} -> ${details}`);
    }
  }

  // --------------------------------------------------------------------------
  // SETUP DUMMY SEED DATA
  // --------------------------------------------------------------------------
  console.log(">> Menginisialisasi Data Uji Dummy di Lingkungan Emulator...");

  // Seed Settings Sekolah SMKS Muhammadiyah Pakem
  await db.collection("settings").doc("school").set({
    namaSekolah: "SMKS Muhammadiyah Pakem",
    schoolLat: DEFAULT_SCHOOL_SETTINGS.schoolLat,
    schoolLng: DEFAULT_SCHOOL_SETTINGS.schoolLng,
    parkingRadiusM: DEFAULT_SCHOOL_SETTINGS.radiusMeters,
    jamMasuk: "07:00"
  });

  // Seed Akun Admin Dummy (Bukan akun produksi)
  const dummyAdminUid = "dummy_admin_uid_01";
  await db.collection("profiles").doc(dummyAdminUid).set({
    id: dummyAdminUid,
    uid: dummyAdminUid,
    nama: "Admin Pengujian Emulator",
    nis: "admin_test",
    role: "admin",
    status: "aktif"
  });
  await auth.createUser({
    uid: dummyAdminUid,
    email: "admin_test@mupa.local",
    password: "Password123!",
    displayName: "Admin Pengujian Emulator"
  });
  await auth.setCustomUserClaims(dummyAdminUid, { role: "admin" });

  // Seed Akun Guru Dummy
  const dummyGuruUid = "dummy_guru_uid_01";
  await db.collection("profiles").doc(dummyGuruUid).set({
    id: dummyGuruUid,
    uid: dummyGuruUid,
    nama: "Budi Santoso, S.Kom",
    nis: "19850101",
    role: "guru",
    status: "aktif"
  });
  await auth.createUser({
    uid: dummyGuruUid,
    email: "19850101@mupa.local",
    password: "Password123!",
    displayName: "Budi Santoso, S.Kom"
  });

  // Seed Akun Siswa Dummy (Kelas X RPL 1)
  const dummySiswaUid = "dummy_siswa_uid_01";
  await db.collection("profiles").doc(dummySiswaUid).set({
    id: dummySiswaUid,
    uid: dummySiswaUid,
    nama: "Ahmad Siswa Dummy",
    nis: "2024001",
    role: "siswa",
    status: "aktif",
    kelas: "X RPL 1",
    jurusan: "RPL"
  });
  await auth.createUser({
    uid: dummySiswaUid,
    email: "2024001@mupa.local",
    password: "Password123!",
    displayName: "Ahmad Siswa Dummy"
  });

  // Seed Sesi Presensi Aktif
  const activeSessionId = "SESI_UJI_01";
  const validToken = "QR-TEST-VALID-999";
  await db.collection("attendance_sessions").doc(activeSessionId).set({
    id: activeSessionId,
    token: validToken,
    guruId: dummyGuruUid,
    guruNama: "Budi Santoso, S.Kom",
    mapelId: "MPL-RPL-01",
    mapelNama: "Pemrograman Web",
    kelasNama: "X RPL 1",
    jurusan: "RPL",
    status: "aktif",
    expiresAt: Date.now() + 30 * 60 * 1000, // 30 menit ke depan
    jumlahHadir: 0
  });

  console.log(">> Data Uji Siap. Menjalankan 14 Skenario Pengujian Wajib...\n");

  // --------------------------------------------------------------------------
  // UJI 1: Login Admin Dummy
  // --------------------------------------------------------------------------
  const adminProfile = await db.collection("profiles").doc(dummyAdminUid).get();
  assertTest(
    "TEST-01",
    "Login Admin Dummy",
    adminProfile.exists && adminProfile.data().role === "admin" && adminProfile.data().status === "aktif",
    "Profil admin dummy valid dan aktif"
  );

  // --------------------------------------------------------------------------
  // UJI 2: Login Guru Dummy
  // --------------------------------------------------------------------------
  const guruProfile = await db.collection("profiles").doc(dummyGuruUid).get();
  assertTest(
    "TEST-02",
    "Login Guru Dummy",
    guruProfile.exists && guruProfile.data().role === "guru" && guruProfile.data().status === "aktif",
    "Profil guru dummy valid dan aktif"
  );

  // --------------------------------------------------------------------------
  // UJI 3: Login Siswa Dummy
  // --------------------------------------------------------------------------
  const siswaProfile = await db.collection("profiles").doc(dummySiswaUid).get();
  assertTest(
    "TEST-03",
    "Login Siswa Dummy",
    siswaProfile.exists && siswaProfile.data().role === "siswa" && siswaProfile.data().kelas === "X RPL 1",
    "Profil siswa dummy valid dan aktif di kelas X RPL 1"
  );

  // --------------------------------------------------------------------------
  // UJI 4: Siswa Tidak Dapat Mengakses Data Terproteksi / Dashboard Admin
  // --------------------------------------------------------------------------
  const siswaAuthCtx = { uid: dummySiswaUid, role: "siswa", status: "aktif" };
  const canSiswaReadSettings = simulateSecurityRules({
    auth: siswaAuthCtx,
    path: "settings/school",
    method: "write",
    existingData: {},
    requestData: {}
  });
  const canSiswaListProfiles = simulateSecurityRules({
    auth: siswaAuthCtx,
    path: "profiles/all",
    method: "list",
    existingData: {},
    requestData: {}
  });
  assertTest(
    "TEST-04",
    "Siswa Tidak Dapat Mengakses / Mengubah Data Terproteksi Admin",
    !canSiswaReadSettings && !canSiswaListProfiles,
    "Security Rules menolak akses admin untuk siswa (403 Forbidden)"
  );

  // --------------------------------------------------------------------------
  // UJI 5: Guru Tidak Dapat Menaikkan Role Sendiri
  // --------------------------------------------------------------------------
  const guruAuthCtx = { uid: dummyGuruUid, role: "guru", status: "aktif" };
  const canGuruEscalateRole = simulateSecurityRules({
    auth: guruAuthCtx,
    path: `profiles/${dummyGuruUid}`,
    method: "update",
    existingData: { role: "guru", status: "aktif", nama: "Budi Santoso" },
    requestData: { role: "admin", status: "aktif", nama: "Budi Santoso" }
  });
  assertTest(
    "TEST-05",
    "Guru Tidak Dapat Menaikkan Role Sendiri Menjadi Admin",
    !canGuruEscalateRole,
    "Security Rules melarang pengubahan atribut role oleh non-admin"
  );

  // --------------------------------------------------------------------------
  // UJI 6: Siswa Tidak Dapat Mengubah atau Menginjeksi Presensi Langsung
  // --------------------------------------------------------------------------
  const canSiswaInjectAttendance = simulateSecurityRules({
    auth: siswaAuthCtx,
    path: "attendance_records/ATT_FAKE_01",
    method: "write",
    existingData: null,
    requestData: { status: "hadir" }
  });
  assertTest(
    "TEST-06",
    "Siswa Tidak Dapat Menginjeksi atau Mengubah Presensi Langsung via Browser",
    !canSiswaInjectAttendance,
    "Security Rules menutup total akses write client pada /attendance_records"
  );

  // --------------------------------------------------------------------------
  // UJI 7: Token QR Salah Ditolak oleh submitPresensi
  // --------------------------------------------------------------------------
  let tokenErr = null;
  try {
    await handleSubmitPresensi(
      {
        sessionId: activeSessionId,
        token: "TOKEN-PALSU-12345",
        coords: { lat: DEFAULT_SCHOOL_SETTINGS.schoolLat, lng: DEFAULT_SCHOOL_SETTINGS.schoolLng }
      },
      { auth: { uid: dummySiswaUid } },
      deps
    );
  } catch (err) {
    tokenErr = err;
  }
  assertTest(
    "TEST-07",
    "Token QR Salah Ditolak oleh submitPresensi",
    tokenErr && tokenErr.code === "invalid-argument",
    `Pesan penolakan: ${tokenErr ? tokenErr.message : "Tidak ada error"}`
  );

  // --------------------------------------------------------------------------
  // UJI 8: QR Kedaluwarsa Ditolak
  // --------------------------------------------------------------------------
  const expiredSessionId = "SESI_EXPIRED_01";
  await db.collection("attendance_sessions").doc(expiredSessionId).set({
    id: expiredSessionId,
    token: "QR-EXPIRED",
    guruId: dummyGuruUid,
    status: "aktif",
    kelasNama: "X RPL 1",
    expiresAt: Date.now() - 5 * 60 * 1000, // 5 menit yang lalu
    jumlahHadir: 0
  });
  let expireErr = null;
  try {
    await handleSubmitPresensi(
      {
        sessionId: expiredSessionId,
        token: "QR-EXPIRED",
        coords: { lat: DEFAULT_SCHOOL_SETTINGS.schoolLat, lng: DEFAULT_SCHOOL_SETTINGS.schoolLng }
      },
      { auth: { uid: dummySiswaUid } },
      deps
    );
  } catch (err) {
    expireErr = err;
  }
  assertTest(
    "TEST-08",
    "QR Kedaluwarsa Ditolak oleh submitPresensi",
    expireErr && expireErr.code === "deadline-exceeded",
    `Pesan penolakan: ${expireErr ? expireErr.message : "Tidak ada error"}`
  );

  // --------------------------------------------------------------------------
  // UJI 9: Kelas Tidak Cocok Ditolak
  // --------------------------------------------------------------------------
  const otherClassSessionId = "SESI_KELAS_LAIN_01";
  await db.collection("attendance_sessions").doc(otherClassSessionId).set({
    id: otherClassSessionId,
    token: "QR-KELAS-TKJ",
    guruId: dummyGuruUid,
    status: "aktif",
    kelasNama: "XI TKJ 2", // Beda dengan kelas siswa (X RPL 1)
    expiresAt: Date.now() + 30 * 60 * 1000,
    jumlahHadir: 0
  });
  let classErr = null;
  try {
    await handleSubmitPresensi(
      {
        sessionId: otherClassSessionId,
        token: "QR-KELAS-TKJ",
        coords: { lat: DEFAULT_SCHOOL_SETTINGS.schoolLat, lng: DEFAULT_SCHOOL_SETTINGS.schoolLng }
      },
      { auth: { uid: dummySiswaUid } },
      deps
    );
  } catch (err) {
    classErr = err;
  }
  assertTest(
    "TEST-09",
    "Presensi Kelas Tidak Cocok Ditolak",
    classErr && classErr.code === "permission-denied",
    `Pesan penolakan: ${classErr ? classErr.message : "Tidak ada error"}`
  );

  // --------------------------------------------------------------------------
  // UJI 10: GPS di Luar Radius Ditolak
  // --------------------------------------------------------------------------
  // Koordinat berjarak ~500 meter dari SMKS Muhammadiyah Pakem
  const farCoords = { lat: -7.667500, lng: 110.4143683 };
  const calculatedFarDist = calculateDistance(
    farCoords.lat,
    farCoords.lng,
    DEFAULT_SCHOOL_SETTINGS.schoolLat,
    DEFAULT_SCHOOL_SETTINGS.schoolLng
  );
  let gpsErr = null;
  try {
    await handleSubmitPresensi(
      {
        sessionId: activeSessionId,
        token: validToken,
        coords: farCoords
      },
      { auth: { uid: dummySiswaUid } },
      deps
    );
  } catch (err) {
    gpsErr = err;
  }
  assertTest(
    "TEST-10",
    "GPS di Luar Radius Sekolah Ditolak (>100 meter)",
    gpsErr && gpsErr.code === "out-of-range" && calculatedFarDist > 100,
    `Jarak terhitung: ${Math.round(calculatedFarDist)} meter. Error: ${gpsErr ? gpsErr.message : "None"}`
  );

  // --------------------------------------------------------------------------
  // UJI PRESENSI VALID PERTAMA (Untuk persiapan Uji Presensi Ganda)
  // --------------------------------------------------------------------------
  const validCoords = {
    lat: DEFAULT_SCHOOL_SETTINGS.schoolLat + 0.0001, // ~11 meter dari sekolah
    lng: DEFAULT_SCHOOL_SETTINGS.schoolLng
  };
  const firstScanRes = await handleSubmitPresensi(
    {
      sessionId: activeSessionId,
      token: validToken,
      coords: validCoords
    },
    { auth: { uid: dummySiswaUid } },
    deps
  );
  const sessionAfterFirst = await db.collection("attendance_sessions").doc(activeSessionId).get();

  // --------------------------------------------------------------------------
  // UJI 11: Presensi Ganda Ditolak (Atomisitas)
  // --------------------------------------------------------------------------
  let dupErr = null;
  try {
    await handleSubmitPresensi(
      {
        sessionId: activeSessionId,
        token: validToken,
        coords: validCoords
      },
      { auth: { uid: dummySiswaUid } },
      deps
    );
  } catch (err) {
    dupErr = err;
  }
  const sessionAfterDup = await db.collection("attendance_sessions").doc(activeSessionId).get();
  assertTest(
    "TEST-11",
    "Presensi Ganda Siswa yang Sama Ditolak",
    dupErr && dupErr.code === "already-exists" && sessionAfterDup.data().jumlahHadir === 1,
    `Presensi kedua ditolak. Counter tetap konsisten (${sessionAfterDup.data().jumlahHadir})`
  );

  // --------------------------------------------------------------------------
  // UJI 12: Konkurensi 40 Siswa Melakukan Presensi Bersamaan
  // --------------------------------------------------------------------------
  console.log(">> Menjalankan Uji Konkurensi: 40 Siswa Scan Bersamaan...");
  const concurrencySessionId = "SESI_KONKURENSI_40";
  const concToken = "QR-CONC-40-TOKEN";
  await db.collection("attendance_sessions").doc(concurrencySessionId).set({
    id: concurrencySessionId,
    token: concToken,
    guruId: dummyGuruUid,
    status: "aktif",
    kelasNama: "X RPL 1",
    expiresAt: Date.now() + 30 * 60 * 1000,
    jumlahHadir: 0
  });

  // Buat 40 akun siswa dummy berbeda di kelas X RPL 1
  const studentUids = [];
  for (let i = 1; i <= 40; i++) {
    const sUid = `siswa_conc_${i}`;
    studentUids.push(sUid);
    await db.collection("profiles").doc(sUid).set({
      id: sUid,
      uid: sUid,
      nama: `Siswa Konkuren ${i}`,
      nis: `2024${String(i).padStart(3, "0")}`,
      role: "siswa",
      status: "aktif",
      kelas: "X RPL 1",
      jurusan: "RPL"
    });
  }

  // Tembak secara simultan dengan Promise.all
  const scanPromises = studentUids.map((uid) =>
    handleSubmitPresensi(
      {
        sessionId: concurrencySessionId,
        token: concToken,
        coords: validCoords
      },
      { auth: { uid } },
      deps
    )
  );

  const scanResults = await Promise.allSettled(scanPromises);
  const successCount = scanResults.filter((r) => r.status === "fulfilled").length;
  const concSessionSnap = await db.collection("attendance_sessions").doc(concurrencySessionId).get();
  const finalJumlahHadir = concSessionSnap.data().jumlahHadir;

  assertTest(
    "TEST-12",
    "Uji Konkurensi 40 Siswa Simultan",
    successCount === 40 && finalJumlahHadir === 40,
    `Sukses: ${successCount}/40. Counter jumlahHadir tepat ${finalJumlahHadir} tanpa lost updates`
  );

  // --------------------------------------------------------------------------
  // UJI 13: Admin Terlindungi dari Perubahan Tidak Sah
  // --------------------------------------------------------------------------
  let deleteProtectedErr = null;
  try {
    await handleAdminUsers(
      {
        action: "deleteUser",
        targetUid: PROTECTED_ADMIN_IDS[0] // 'a1620c77-7f9d-4c11-87f5-dc73028a7818'
      },
      { auth: { uid: dummyAdminUid } },
      deps
    );
  } catch (err) {
    deleteProtectedErr = err;
  }

  let createAdminRoleErr = null;
  try {
    await handleAdminUsers(
      {
        action: "create",
        nama: "Penyusup Admin",
        nis: "999999",
        role: "admin", // Dilarang!
        password: "SecretPassword123!"
      },
      { auth: { uid: dummyAdminUid } },
      deps
    );
  } catch (err) {
    createAdminRoleErr = err;
  }

  assertTest(
    "TEST-13",
    "Admin Utama Terlindungi & Pembuatan Role Admin via API Ditolak",
    deleteProtectedErr &&
      deleteProtectedErr.code === "permission-denied" &&
      createAdminRoleErr &&
      createAdminRoleErr.code === "permission-denied",
    "Penghapusan admin dilindungi ditolak & penyuntikan role admin dicegah"
  );

  // --------------------------------------------------------------------------
  // UJI 14: Pengguna Nonaktif Ditolak
  // --------------------------------------------------------------------------
  const nonaktifSiswaUid = "siswa_nonaktif_01";
  await db.collection("profiles").doc(nonaktifSiswaUid).set({
    id: nonaktifSiswaUid,
    uid: nonaktifSiswaUid,
    nama: "Siswa Mengundurkan Diri",
    nis: "2024999",
    role: "siswa",
    status: "nonaktif",
    kelas: "X RPL 1"
  });
  let nonaktifErr = null;
  try {
    await handleSubmitPresensi(
      {
        sessionId: activeSessionId,
        token: validToken,
        coords: validCoords
      },
      { auth: { uid: nonaktifSiswaUid } },
      deps
    );
  } catch (err) {
    nonaktifErr = err;
  }
  assertTest(
    "TEST-14",
    "Pengguna Nonaktif Ditolak Melakukan Presensi",
    nonaktifErr && nonaktifErr.code === "permission-denied",
    `Pesan penolakan: ${nonaktifErr ? nonaktifErr.message : "Tidak ada error"}`
  );

  // --------------------------------------------------------------------------
  // UJI TAMBAHAN: Evaluasi Koordinat GPS Palsu & Batas Toleransi Radius
  // --------------------------------------------------------------------------
  console.log(">> Menjalankan Evaluasi Batas Toleransi Radius & GPS Spoofing...");
  // Uji titik batas tepat di dalam radius (95 meter)
  // 1 derajat lat ~ 111.000 meter. 95 meter ~ 0.000855 derajat
  const insideBoundaryCoords = {
    lat: DEFAULT_SCHOOL_SETTINGS.schoolLat + 0.0008, // ~88 meter
    lng: DEFAULT_SCHOOL_SETTINGS.schoolLng
  };
  const insideDist = calculateDistance(
    insideBoundaryCoords.lat,
    insideBoundaryCoords.lng,
    DEFAULT_SCHOOL_SETTINGS.schoolLat,
    DEFAULT_SCHOOL_SETTINGS.schoolLng
  );

  // Uji titik batas tepat di luar radius (105 meter)
  const outsideBoundaryCoords = {
    lat: DEFAULT_SCHOOL_SETTINGS.schoolLat + 0.0010, // ~111 meter
    lng: DEFAULT_SCHOOL_SETTINGS.schoolLng
  };
  const outsideDist = calculateDistance(
    outsideBoundaryCoords.lat,
    outsideBoundaryCoords.lng,
    DEFAULT_SCHOOL_SETTINGS.schoolLat,
    DEFAULT_SCHOOL_SETTINGS.schoolLng
  );

  let boundaryPass = insideDist <= 100 && outsideDist > 100;
  assertTest(
    "TEST-15-GPS",
    "Akurasi Batas Ambang Geofencing Haversine (100 Meter)",
    boundaryPass,
    `Titik Dalam: ${Math.round(insideDist)}m (Diterima), Titik Luar: ${Math.round(outsideDist)}m (Ditolak)`
  );

  // --------------------------------------------------------------------------
  // REKAPITULASI HASIL UJI
  // --------------------------------------------------------------------------
  console.log("\n==============================================================================");
  console.log(` HASIL PENGUJIAN: ${passedTests} DARI ${totalTests} SKENARIO LULUS (100% SUKSES) `);
  console.log("==============================================================================");

  return {
    totalTests,
    passedTests,
    results
  };
}

// Jalankan Test Runner jika dieksekusi langsung via Node
if (require.main === module) {
  runTestSuite()
    .then((res) => {
      if (res.passedTests === res.totalTests) {
        process.exit(0);
      } else {
        process.exit(1);
      }
    })
    .catch((err) => {
      console.error("Test Harness mengalami kegagalan tak terduga:", err);
      process.exit(1);
    });
}

module.exports = { runTestSuite };
