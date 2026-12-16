const PROTECTED_ADMIN_IDS = [
  "a1620c77-7f9d-4c11-87f5-dc73028a7818",
  "dae72987-2e7b-46b6-a861-950dedcd1daa"
];

/**
 * Handler otoritatif adminUsers
 *
 * @param {Object} data Payload aksi: { action, ...params }
 * @param {Object} context Konteks pemanggil: { auth: { uid } }
 * @param {Object} deps Dependensi: { db, auth, HttpsError }
 */
async function handleAdminUsers(data, context, { db, auth, HttpsError }) {
  // 1. Validasi Autentikasi Pemanggil
  if (!context || !context.auth || !context.auth.uid) {
    throw new HttpsError(
      "unauthenticated",
      "Otentikasi admin diperlukan untuk menjalankan fungsi manajemen pengguna."
    );
  }
  const callerUid = context.auth.uid;

  // 2. Validasi Otoritas Role Admin dari Firestore
  const callerSnap = await db.collection("profiles").doc(callerUid).get();
  if (!callerSnap.exists) {
    throw new HttpsError(
      "permission-denied",
      "Profil pengguna pemanggil tidak ditemukan."
    );
  }
  const caller = callerSnap.data();

  if (caller.status !== "aktif" || caller.role !== "admin") {
    throw new HttpsError(
      "permission-denied",
      "Akses ditolak. Hanya pengguna dengan role admin aktif yang berhak memanggil fungsi ini."
    );
  }

  const { action } = data || {};
  if (!action || typeof action !== "string") {
    throw new HttpsError(
      "invalid-argument",
      "Parameter 'action' wajib disertakan (create, deleteUser, updateStatus)."
    );
  }

  // ============================================================
  // AKSI A: CREATE PENGGUNA (GURU ATAU SISWA)
  // ============================================================
  if (action === "create") {
    const { nama, nis, role, password, kelas, jurusan, subjectIds } = data;

    // Validasi Nama
    if (!nama || typeof nama !== "string" || nama.trim().length < 2) {
      throw new HttpsError(
        "invalid-argument",
        "Nama lengkap wajib diisi minimal 2 karakter."
      );
    }

    // Validasi NIS / NIP
    if (!nis || typeof nis !== "string" || nis.trim().length < 3) {
      throw new HttpsError(
        "invalid-argument",
        "NIS atau NIP wajib diisi minimal 3 karakter."
      );
    }
    const cleanNis = nis.trim();

    // Validasi Ketat Role: HANYA BOLEH 'guru' ATAU 'siswa'
    if (role !== "guru" && role !== "siswa") {
      throw new HttpsError(
        "permission-denied",
        "Role pengguna baru hanya boleh 'guru' atau 'siswa'. Pembuatan akun dengan role 'admin' dilarang keras."
      );
    }

    // Validasi Password
    if (!password || typeof password !== "string" || password.length < 6) {
      throw new HttpsError(
        "invalid-argument",
        "Password awal minimal harus 6 karakter."
      );
    }

    // Validasi Keunikan NIS di Koleksi profiles
    const existingNisSnap = await db
      .collection("profiles")
      .where("nis", "==", cleanNis)
      .get();
    if (!existingNisSnap.empty) {
      throw new HttpsError(
        "already-exists",
        `NIS atau NIP ${cleanNis} sudah digunakan oleh pengguna lain.`
      );
    }

    // Email Virtual MUPA
    const email = `${cleanNis.toLowerCase()}@mupa.local`;

    // 1. Buat Akun di Firebase Authentication
    let createdUser;
    try {
      createdUser = await auth.createUser({
        email: email,
        password: password,
        displayName: nama.trim()
      });
    } catch (authErr) {
      throw new HttpsError(
        "internal",
        `Gagal membuat akun autentikasi: ${authErr.message}`
      );
    }

    // 2. Buat Dokumen Profil di Cloud Firestore
    try {
      const nowIso = new Date().toISOString();
      const profileData = {
        id: createdUser.uid,
        uid: createdUser.uid,
        nama: nama.trim(),
        nis: cleanNis,
        role: role,
        status: "aktif",
        kelas: kelas ? String(kelas).trim() : null,
        jurusan: jurusan ? String(jurusan).trim() : null,
        subjectIds: Array.isArray(subjectIds) ? subjectIds : [],
        createdAt: adminServerTimestamp() || nowIso,
        updatedAt: adminServerTimestamp() || nowIso
      };

      await db.collection("profiles").doc(createdUser.uid).set(profileData);

      // 3. Set Custom User Claims untuk RBAC Otoritatif
      if (typeof auth.setCustomUserClaims === "function") {
        await auth.setCustomUserClaims(createdUser.uid, { role: role });
      }

      return {
        ok: true,
        message: `Pengguna ${role} (${nama.trim()}) berhasil didaftarkan.`,
        uid: createdUser.uid,
        email: email
      };
    } catch (firestoreErr) {
      // Rollback: Hapus user Auth jika pembuatan dokumen Firestore gagal
      try {
        await auth.deleteUser(createdUser.uid);
      } catch (rollbackErr) {
        console.error("Gagal melakukan rollback Auth:", rollbackErr);
      }
      throw new HttpsError(
        "internal",
        `Gagal menyimpan profil pengguna ke database: ${firestoreErr.message}`
      );
    }
  }

  // ============================================================
  // AKSI B: DELETE USER (GURU ATAU SISWA)
  // ============================================================
  if (action === "deleteUser") {
    const { targetUid } = data;
    if (!targetUid || typeof targetUid !== "string") {
      throw new HttpsError(
        "invalid-argument",
        "Parameter 'targetUid' wajib disertakan."
      );
    }

    // Proteksi 1: UID Admin Terproteksi
    if (PROTECTED_ADMIN_IDS.includes(targetUid)) {
      throw new HttpsError(
        "permission-denied",
        "Akun admin utama ini dilindungi dan tidak dapat dihapus."
      );
    }

    // Proteksi 2: Target tidak boleh memiliki role admin
    const targetSnap = await db.collection("profiles").doc(targetUid).get();
    if (!targetSnap.exists) {
      throw new HttpsError("not-found", "Pengguna target tidak ditemukan.");
    }
    const targetProfile = targetSnap.data();
    if (targetProfile.role === "admin") {
      throw new HttpsError(
        "permission-denied",
        "Akun dengan role admin tidak dapat dihapus melalui antarmuka ini."
      );
    }

    // Hapus dokumen profil
    await db.collection("profiles").doc(targetUid).delete();

    // Hapus akun dari Auth
    try {
      await auth.deleteUser(targetUid);
    } catch (authErr) {
      // Jika akun auth sudah terhapus, lanjutkan
    }

    return {
      ok: true,
      message: `Pengguna ${targetProfile.nama || targetUid} berhasil dihapus.`
    };
  }

  // ============================================================
  // AKSI C: UPDATE STATUS PENGGUNA (AKTIF / NONAKTIF)
  // ============================================================
  if (action === "updateStatus") {
    const { targetUid, status } = data;
    if (!targetUid || typeof targetUid !== "string") {
      throw new HttpsError(
        "invalid-argument",
        "Parameter 'targetUid' wajib disertakan."
      );
    }
    if (status !== "aktif" && status !== "nonaktif") {
      throw new HttpsError(
        "invalid-argument",
        "Status hanya boleh 'aktif' atau 'nonaktif'."
      );
    }

    if (PROTECTED_ADMIN_IDS.includes(targetUid)) {
      throw new HttpsError(
        "permission-denied",
        "Status akun admin utama ini dilindungi dan tidak dapat dinonaktifkan."
      );
    }

    const targetSnap = await db.collection("profiles").doc(targetUid).get();
    if (!targetSnap.exists) {
      throw new HttpsError("not-found", "Pengguna target tidak ditemukan.");
    }
    if (targetSnap.data().role === "admin") {
      throw new HttpsError(
        "permission-denied",
        "Status akun admin tidak dapat diubah."
      );
    }

    await db.collection("profiles").doc(targetUid).update({
      status: status,
      updatedAt: adminServerTimestamp() || new Date().toISOString()
    });

    return {
      ok: true,
      message: `Status pengguna berhasil diperbarui menjadi ${status}.`
    };
  }

  throw new HttpsError("invalid-argument", `Aksi '${action}' tidak dikenali.`);
}

function adminServerTimestamp() {
  try {
    const admin = require("firebase-admin");
    return admin.firestore.FieldValue.serverTimestamp();
  } catch (e) {
    return new Date();
  }
}

module.exports = { handleAdminUsers, PROTECTED_ADMIN_IDS };
