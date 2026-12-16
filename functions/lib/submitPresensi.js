const { calculateDistance } = require("./haversine");

// Default koordinat dan radius sekolah SMKS Muhammadiyah Pakem
const DEFAULT_SCHOOL_SETTINGS = {
  schoolLat: -7.663035,
  schoolLng: 110.4143683,
  radiusMeters: 100
};

/**
 * Handler otoritatif submitPresensi
 *
 * @param {Object} data Payload dari siswa: { sessionId, token, coords: { lat, lng } }
 * @param {Object} context Konteks pemanggil: { auth: { uid } }
 * @param {Object} deps Dependensi: { db, auth, HttpsError }
 */
async function handleSubmitPresensi(data, context, { db, auth, HttpsError }) {
  // 1. Validasi Autentikasi Pemanggil
  if (!context || !context.auth || !context.auth.uid) {
    throw new HttpsError(
      "unauthenticated",
      "Pengguna harus login untuk melakukan presensi."
    );
  }
  const siswaUid = context.auth.uid;

  // 2. Validasi Profil Siswa Otoritatif dari Firestore
  const siswaSnap = await db.collection("profiles").doc(siswaUid).get();
  if (!siswaSnap.exists) {
    throw new HttpsError(
      "not-found",
      "Profil siswa tidak ditemukan di sistem."
    );
  }
  const siswa = siswaSnap.data();

  if (siswa.status !== "aktif") {
    throw new HttpsError(
      "permission-denied",
      "Akun Anda berstatus nonaktif. Silakan hubungi administrator."
    );
  }

  if (siswa.role !== "siswa") {
    throw new HttpsError(
      "permission-denied",
      "Hanya pengguna dengan role siswa yang dapat mencatat kehadiran presensi."
    );
  }

  // 3. Validasi Input Payload
  const { sessionId, token, coords } = data || {};

  if (!sessionId || typeof sessionId !== "string" || !sessionId.trim()) {
    throw new HttpsError(
      "invalid-argument",
      "ID sesi presensi wajib disertakan."
    );
  }

  if (!token || typeof token !== "string" || !token.trim()) {
    throw new HttpsError(
      "invalid-argument",
      "Token QR presensi wajib disertakan."
    );
  }

  if (
    !coords ||
    typeof coords.lat !== "number" ||
    typeof coords.lng !== "number" ||
    isNaN(coords.lat) ||
    isNaN(coords.lng)
  ) {
    throw new HttpsError(
      "invalid-argument",
      "Koordinat lokasi GPS perangkat wajib disertakan secara valid."
    );
  }

  // 4. Validasi Sesi Presensi dari Firestore
  const sessionRef = db.collection("attendance_sessions").doc(sessionId);
  const sessionSnap = await sessionRef.get();
  if (!sessionSnap.exists) {
    throw new HttpsError(
      "not-found",
      "Sesi presensi tidak ditemukan di sistem."
    );
  }
  const session = sessionSnap.data();

  // 4a. Cek Status Sesi
  if (session.status !== "aktif") {
    throw new HttpsError(
      "failed-precondition",
      "Sesi presensi sudah tidak aktif atau telah ditutup."
    );
  }

  // 4b. Cek Kecocokan Token QR
  if (session.token !== token.trim()) {
    throw new HttpsError(
      "invalid-argument",
      "Token QR presensi salah atau tidak valid."
    );
  }

  // 4c. Cek Masa Berlaku (Kedaluwarsa) Berdasarkan Waktu Server
  const nowMillis = Date.now();
  let expiresMillis = 0;
  if (session.expiresAt) {
    if (typeof session.expiresAt.toMillis === "function") {
      expiresMillis = session.expiresAt.toMillis();
    } else if (session.expiresAt instanceof Date) {
      expiresMillis = session.expiresAt.getTime();
    } else if (typeof session.expiresAt === "number") {
      expiresMillis = session.expiresAt;
    } else if (typeof session.expiresAt === "string") {
      expiresMillis = new Date(session.expiresAt).getTime();
    }
  }

  if (expiresMillis > 0 && nowMillis > expiresMillis) {
    throw new HttpsError(
      "deadline-exceeded",
      "Sesi presensi telah kedaluwarsa. Silakan minta guru untuk memperbarui sesi."
    );
  }

  // 4d. Cek Kesesuaian Rombel / Kelas
  if (session.kelasNama && siswa.kelas && session.kelasNama !== siswa.kelas) {
    throw new HttpsError(
      "permission-denied",
      `Sesi presensi ini ditujukan untuk kelas ${session.kelasNama}, bukan kelas Anda (${siswa.kelas}).`
    );
  }

  // 5. Validasi Geofencing GPS Sekolah SMKS Muhammadiyah Pakem (Server-Side)
  let schoolLat = DEFAULT_SCHOOL_SETTINGS.schoolLat;
  let schoolLng = DEFAULT_SCHOOL_SETTINGS.schoolLng;
  let allowedRadius = DEFAULT_SCHOOL_SETTINGS.radiusMeters;

  try {
    const settingsSnap = await db.collection("settings").doc("school").get();
    if (settingsSnap.exists) {
      const sData = settingsSnap.data();
      if (typeof sData.schoolLat === "number") schoolLat = sData.schoolLat;
      if (typeof sData.schoolLng === "number") schoolLng = sData.schoolLng;
      if (typeof sData.parkingRadiusM === "number") allowedRadius = sData.parkingRadiusM;
    }
  } catch (err) {
    // Fallback ke default constants jika setting belum di-seed
  }

  const distance = calculateDistance(coords.lat, coords.lng, schoolLat, schoolLng);
  if (distance > allowedRadius) {
    throw new HttpsError(
      "out-of-range",
      `Lokasi Anda (${Math.round(distance)} meter) berada di luar batas radius sekolah (${allowedRadius} meter).`
    );
  }

  // 6. Transaksi Atomik: Pencegahan Presensi Ganda & Pembaruan Counter
  const recordId = `ATT_${sessionId}_${siswaUid}`;
  const recordRef = db.collection("attendance_records").doc(recordId);

  await db.runTransaction(async (transaction) => {
    // 6a. Cek apakah dokumen presensi sudah ada
    const recordDoc = await transaction.get(recordRef);
    if (recordDoc.exists) {
      throw new HttpsError(
        "already-exists",
        "Siswa sudah melakukan presensi pada sesi ini. Presensi ganda ditolak."
      );
    }

    // 6b. Verifikasi ulang sesi dalam konteks transaksi
    const freshSessionDoc = await transaction.get(sessionRef);
    if (!freshSessionDoc.exists || freshSessionDoc.data().status !== "aktif") {
      throw new HttpsError(
        "failed-precondition",
        "Sesi presensi sudah tidak aktif saat transaksi diproses."
      );
    }

    // 6c. Bentuk payload dokumen presensi
    const nowIso = new Date().toISOString();
    const recordData = {
      id: recordId,
      sesiId: sessionId,
      siswaId: siswaUid,
      siswaNama: siswa.nama || "",
      siswaNis: siswa.nis || "",
      kelasNama: siswa.kelas || "",
      jurusan: siswa.jurusan || "",
      mapelId: session.mapelId || "",
      mapelNama: session.mapelNama || "",
      status: "hadir",
      method: "qr",
      tanggal: nowIso.split("T")[0],
      jam: new Date().toTimeString().split(" ")[0],
      distanceMeters: Math.round(distance),
      coords: {
        lat: coords.lat,
        lng: coords.lng
      },
      waktuScan: (adminServerTimestamp()) || nowIso,
      createdAt: (adminServerTimestamp()) || nowIso
    };

    // 6d. Eksekusi penulisan atomik
    transaction.set(recordRef, recordData);
    transaction.update(sessionRef, {
      jumlahHadir: adminIncrement(1, freshSessionDoc.data().jumlahHadir || 0),
      updatedAt: (adminServerTimestamp()) || nowIso
    });
  });

  return {
    ok: true,
    message: "Presensi berhasil dicatat.",
    recordId: recordId,
    distanceMeters: Math.round(distance)
  };
}

function adminServerTimestamp() {
  try {
    const admin = require("firebase-admin");
    return admin.firestore.FieldValue.serverTimestamp();
  } catch (e) {
    return new Date();
  }
}

function adminIncrement(val, currentVal) {
  try {
    const admin = require("firebase-admin");
    if (admin.firestore && admin.firestore.FieldValue && typeof admin.firestore.FieldValue.increment === "function") {
      return admin.firestore.FieldValue.increment(val);
    }
  } catch (e) {
    // fallback
  }
  return { _isIncrement: true, amount: val, fallback: (currentVal || 0) + val };
}

module.exports = { handleSubmitPresensi, DEFAULT_SCHOOL_SETTINGS };
