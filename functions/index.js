const { onCall, HttpsError } = require("firebase-functions/v2/https");
const admin = require("firebase-admin");
const { calculateDistance } = require("./lib/haversine");
const { handleSubmitPresensi } = require("./lib/submitPresensi");
const { handleAdminUsers, PROTECTED_ADMIN_IDS } = require("./lib/adminUsers");

// Inisialisasi Firebase Admin SDK secara aman dan terisolasi
if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.firestore();
const auth = admin.auth();

/**
 * Callable Function: submitPresensi
 * Otoritas tunggal pencatatan presensi siswa SMKS Muhammadiyah Pakem
 */
exports.submitPresensi = onCall({ cors: true }, async (request) => {
  return await handleSubmitPresensi(
    request.data,
    { auth: request.auth },
    { db, auth, HttpsError }
  );
});

/**
 * Callable Function: adminUsers
 * Manajemen pembuatan dan pemeliharaan akun guru/siswa oleh Admin terverifikasi
 */
exports.adminUsers = onCall({ cors: true }, async (request) => {
  return await handleAdminUsers(
    request.data,
    { auth: request.auth },
    { db, auth, HttpsError }
  );
});

// Ekspor modul internal untuk pengujian terisolasi di Test Runner
exports.handleSubmitPresensi = handleSubmitPresensi;
exports.handleAdminUsers = handleAdminUsers;
exports.calculateDistance = calculateDistance;
exports.PROTECTED_ADMIN_IDS = PROTECTED_ADMIN_IDS;
