/* ============================================================
 * firebase-firestore.js — Adapter Cloud Firestore (Modular SDK v11.6.0)
 * ------------------------------------------------------------
 * Memuat SETELAH js/firebase-init.js.
 * Menyediakan antarmuka Firestore yang kompatibel dengan window.DB.
 * Namespace terisolasi: window.FirebaseDB (tidak menimpa window.DB Supabase).
 * ============================================================ */

import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  serverTimestamp,
  runTransaction
} from 'https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js';

(function () {
  'use strict';

  // Helper mendapatkan referensi database
  function getDb() {
    if (!window.FB || !window.FB.isReady() || !window.FB.db) {
      throw new Error('Firebase Firestore tidak tersedia atau belum diinisialisasi.');
    }
    return window.FB.db;
  }

  // Helper mendapatkan auth user aktif
  function getAuthUser() {
    if (!window.FB || !window.FB.auth) return null;
    return window.FB.auth.currentUser || null;
  }

  function col(name) {
    return collection(getDb(), name);
  }

  function docRef(colName, id) {
    return doc(getDb(), colName, id);
  }

  function snapToArray(snap) {
    var out = [];
    if (!snap || snap.empty) return out;
    snap.forEach(function (d) {
      out.push({ id: d.id, ...d.data() });
    });
    return out;
  }

  function errMsg(err, fallback) {
    if (window.FirebaseError && typeof window.FirebaseError.mapError === 'function') {
      return window.FirebaseError.mapError(err, fallback);
    }
    return (err && err.message) || fallback || 'Terjadi kesalahan database.';
  }

  // Helper parsing waktu kedaluwarsa fleksibel (Firestore Timestamp, Date, ISO string)
  function parseExpiresAt(val) {
    if (!val) return null;
    if (typeof val.toMillis === 'function') return val.toMillis();
    if (typeof val.seconds === 'number') return val.seconds * 1000;
    if (val instanceof Date) return val.getTime();
    var t = new Date(val).getTime();
    return isNaN(t) ? null : t;
  }

  // Helper mendapatkan profil pengguna aktif untuk otorisasi lokal
  async function getCurrentProfile() {
    var user = getAuthUser();
    if (!user) return null;
    try {
      var snap = await getDoc(docRef('profiles', user.uid));
      return snap.exists() ? snap.data() : null;
    } catch (e) {
      console.warn('[FirebaseFirestore] Gagal membaca profil pengguna aktif:', e && e.message);
      return null;
    }
  }

  // ---------- PROFILES ----------
  async function listProfiles(filter) {
    filter = filter || {};
    try {
      var q = col('profiles');
      var constraints = [];
      if (filter.role) constraints.push(where('role', '==', filter.role));
      if (filter.kelas) constraints.push(where('kelas', '==', filter.kelas));
      if (filter.jurusan) constraints.push(where('jurusan', '==', filter.jurusan));
      if (filter.status) constraints.push(where('status', '==', filter.status));
      constraints.push(orderBy('nama', 'asc'));

      var finalQ = query(q, ...constraints);
      var snap = await getDocs(finalQ);
      return snapToArray(snap);
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memuat daftar profil.'));
    }
  }

  async function getProfile(id) {
    if (!id) return null;
    try {
      var snap = await getDoc(docRef('profiles', id));
      if (!snap || !snap.exists()) return null;
      return { id: snap.id, ...snap.data() };
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal mengambil data profil.'));
    }
  }

  async function updateProfile(id, patch) {
    if (!id) throw new Error('ID profil diperlukan.');
    patch = patch || {};

    var user = getAuthUser();
    if (!user) throw new Error('Anda belum terautentikasi.');

    var ref = docRef('profiles', id);
    var snap = await getDoc(ref);
    if (!snap.exists()) {
      throw new Error('Profil tidak ditemukan. Pembuatan profil baru dilarang via updateProfile.');
    }

    var currentProf = await getCurrentProfile();
    var isAdmin = currentProf && currentProf.role === 'admin';

    // Pengguna non-admin hanya boleh memperbarui profil miliknya sendiri
    if (!isAdmin && user.uid !== id) {
      throw new Error('Anda tidak memiliki izin untuk memperbarui profil pengguna lain.');
    }

    // Proteksi keamanan: jangan izinkan perubahan role, status, atau UID via fungsi biasa
    var protectedFields = ['role', 'status', 'uid', 'id', 'created_at'];
    for (var i = 0; i < protectedFields.length; i++) {
      var field = protectedFields[i];
      if (patch[field] !== undefined) {
        delete patch[field]; // Bersihkan field terlindungi
      }
    }

    patch.updated_at = serverTimestamp();
    try {
      await updateDoc(ref, patch);
      var updatedSnap = await getDoc(ref);
      return { id: updatedSnap.id, ...updatedSnap.data() };
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memperbarui profil.'));
    }
  }

  async function createUser() {
    // Sesuai arsitektur Spark Plan tanpa Cloud Functions / Admin SDK di browser
    throw new Error('Pembuatan akun pengguna baru hanya dapat dilakukan melalui Firebase Console atau backend administratif.');
  }

  async function deleteUser() {
    throw new Error('Penghapusan akun pengguna hanya dapat dilakukan melalui Firebase Console atau backend administratif.');
  }

  // ---------- KELAS ----------
  async function listKelas(filter) {
    filter = filter || {};
    try {
      var constraints = [];
      if (filter.jurusan) constraints.push(where('jurusan', '==', filter.jurusan));
      constraints.push(orderBy('nama', 'asc'));

      var q = query(col('kelas'), ...constraints);
      var snap = await getDocs(q);
      return snapToArray(snap);
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memuat kelas.'));
    }
  }

  async function upsertKelas(data) {
    var id = data.id || ('KLS-' + Date.now());
    var row = {
      id: id,
      nama: data.nama || '',
      tingkat: data.tingkat || '',
      jurusan: data.jurusan || '',
      rombel: data.rombel || 1,
      updated_at: serverTimestamp()
    };
    if (!data.id) row.created_at = serverTimestamp();
    try {
      await setDoc(docRef('kelas', id), row, { merge: true });
      return row;
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal menyimpan kelas.'));
    }
  }

  async function deleteKelas(id) {
    try {
      await deleteDoc(docRef('kelas', id));
      return { ok: true };
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal menghapus kelas.'));
    }
  }

  // ---------- JURUSAN ----------
  async function listJurusan() {
    try {
      var q = query(col('jurusan'), orderBy('nama', 'asc'));
      var snap = await getDocs(q);
      return snapToArray(snap);
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memuat jurusan.'));
    }
  }

  async function upsertJurusan(data) {
    var kode = data.kode || ('JUR-' + Date.now());
    var row = {
      kode: kode,
      nama: data.nama || '',
      updated_at: serverTimestamp()
    };
    if (!data.kode) row.created_at = serverTimestamp();
    try {
      await setDoc(docRef('jurusan', kode), row, { merge: true });
      return row;
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal menyimpan jurusan.'));
    }
  }

  async function deleteJurusan(kode) {
    try {
      await deleteDoc(docRef('jurusan', kode));
      return { ok: true };
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal menghapus jurusan.'));
    }
  }

  // ---------- MAPEL ----------
  async function listMapel(filter) {
    filter = filter || {};
    try {
      var constraints = [];
      if (filter.jurusan) constraints.push(where('jurusan', '==', filter.jurusan));
      constraints.push(orderBy('nama', 'asc'));

      var q = query(col('mapel'), ...constraints);
      var snap = await getDocs(q);
      return snapToArray(snap);
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memuat mata pelajaran.'));
    }
  }

  async function upsertMapel(data) {
    var id = data.id || ('MPL-' + Date.now());
    var row = {
      id: id,
      kode: data.kode || '',
      nama: data.nama || '',
      jurusan: data.jurusan || '',
      updated_at: serverTimestamp()
    };
    if (!data.id) row.created_at = serverTimestamp();
    try {
      await setDoc(docRef('mapel', id), row, { merge: true });
      return row;
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal menyimpan mata pelajaran.'));
    }
  }

  async function deleteMapel(id) {
    try {
      await deleteDoc(docRef('mapel', id));
      return { ok: true };
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal menghapus mata pelajaran.'));
    }
  }

  // ---------- SETTINGS ----------
  async function getSettings() {
    try {
      var snap = await getDoc(docRef('settings', 'school'));
      if (!snap.exists()) return null;
      return { id: snap.id, ...snap.data() };
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memuat pengaturan.'));
    }
  }

  async function updateSettings(patch) {
    try {
      var ref = docRef('settings', 'school');
      patch.updated_at = serverTimestamp();
      await setDoc(ref, patch, { merge: true });
      var snap = await getDoc(ref);
      return { id: snap.id, ...snap.data() };
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memperbarui pengaturan.'));
    }
  }

  // ---------- ATTENDANCE SESSIONS ----------
  function randomToken() {
    return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  }

  async function createSession(data) {
    var user = getAuthUser();
    if (!user) throw new Error('Anda belum terautentikasi.');

    var currentProf = await getCurrentProfile();
    if (!currentProf || currentProf.status !== 'aktif') {
      throw new Error('Profil pengguna tidak valid atau tidak aktif.');
    }
    if (currentProf.role !== 'guru' && currentProf.role !== 'admin') {
      throw new Error('Hanya akun guru atau admin yang berhak membuka sesi presensi.');
    }

    var id = data.id || ('SES-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6));
    var token = data.token || randomToken();

    // Validasi kepemilikan guru: identitas diambil dari UID auth terverifikasi
    var row = {
      id: id,
      token: token,
      guru_id: user.uid,
      guru_nama: currentProf.nama || user.displayName || 'Guru',
      mapel_id: data.mapel_id || '',
      mapel_nama: data.mapel_nama || '',
      kelas_id: data.kelas_id || '',
      kelas_nama: data.kelas_nama || '',
      jurusan: data.jurusan || '',
      tanggal: data.tanggal || new Date().toISOString().slice(0, 10),
      durasi_menit: data.durasi_menit || 10,
      status: 'aktif',
      expires_at: data.expires_at || null,
      jumlah_hadir: 0,
      created_at: serverTimestamp()
    };

    try {
      await setDoc(docRef('attendance_sessions', id), row);
      return { id: id, token: token, ok: true };
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal membuka sesi presensi.'));
    }
  }

  async function listSessionsByGuru(guruId) {
    try {
      var user = getAuthUser();
      var targetGuruId = guruId || (user ? user.uid : null);
      if (!targetGuruId) throw new Error('ID Guru diperlukan.');

      var q = query(
        col('attendance_sessions'),
        where('guru_id', '==', targetGuruId),
        orderBy('tanggal', 'desc')
      );
      var snap = await getDocs(q);
      return snapToArray(snap);
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memuat sesi guru.'));
    }
  }

  async function listActiveSessions() {
    try {
      var q = query(
        col('attendance_sessions'),
        where('status', '==', 'aktif')
      );
      var snap = await getDocs(q);
      return snapToArray(snap);
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memuat sesi aktif.'));
    }
  }

  async function closeSession(id) {
    var user = getAuthUser();
    if (!user) throw new Error('Anda belum terautentikasi.');

    try {
      var ref = docRef('attendance_sessions', id);
      var snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('Sesi tidak ditemukan.');
      var sesiData = snap.data();
      if (sesiData.status !== 'aktif') throw new Error('Sesi sudah ditutup.');

      var currentProf = await getCurrentProfile();
      var isAdmin = currentProf && currentProf.role === 'admin';
      var isOwner = sesiData.guru_id === user.uid;

      // Guru hanya berhak menutup sesi miliknya sendiri; Admin berhak menutup semua sesi
      if (!isAdmin && !isOwner) {
        throw new Error('Anda tidak memiliki hak untuk menutup sesi presensi ini.');
      }

      await updateDoc(ref, {
        status: 'ditutup',
        ditutup_pada: serverTimestamp()
      });
      return { ok: true };
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal menutup sesi.'));
    }
  }

  async function listSessionsForKelas(kelasNama) {
    try {
      var q = query(
        col('attendance_sessions'),
        where('kelas_nama', '==', kelasNama),
        where('status', '==', 'aktif')
      );
      var snap = await getDocs(q);
      return snapToArray(snap);
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memuat sesi kelas.'));
    }
  }

  // ---------- ATTENDANCE RECORDS (PRESENSI) ----------
  // Transaksional & Terlindungi: Siswa hanya dapat mempresensikan dirinya sendiri
  async function submitPresensi(data) {
    var authUser = getAuthUser();
    if (!authUser) {
      throw new Error('Anda belum terautentikasi.');
    }

    if (!data || !data.sesi_id) {
      throw new Error('ID Sesi presensi wajib disertakan.');
    }
    if (!data.token) {
      throw new Error('Token QR presensi wajib disertakan.');
    }

    var sesiId = data.sesi_id;
    var inputToken = String(data.token).trim();
    var studentUid = authUser.uid; // Wajib dari auth UID, abaikan data.siswa_id dari client
    var attId = 'ATT_' + sesiId + '_' + studentUid; // Kunci deterministik anti-duplikasi

    // Whitelist status kehadiran yang diizinkan
    var allowedStatuses = ['hadir', 'izin', 'sakit', 'alpa'];
    var statusPresensi = (data.status && allowedStatuses.indexOf(data.status) !== -1) ? data.status : 'hadir';

    try {
      return await runTransaction(getDb(), async function (tx) {
        // PERATURAN FIRESTORE: Seluruh operasi tx.get() (baca) WAJIB dilakukan sebelum operasi tx.set()/tx.update() (tulis)

        // 1. Ambil data sesi
        var sesiRef = docRef('attendance_sessions', sesiId);
        var sesiSnap = await tx.get(sesiRef);
        if (!sesiSnap.exists()) {
          throw new Error('Sesi presensi tidak ditemukan.');
        }

        // 2. Ambil profil siswa terautentikasi
        var profRef = docRef('profiles', studentUid);
        var profSnap = await tx.get(profRef);
        if (!profSnap.exists()) {
          throw new Error('Profil siswa tidak ditemukan.');
        }

        // 3. Cek catatan presensi sebelumnya (duplikasi)
        var attRef = docRef('attendance_records', attId);
        var attSnap = await tx.get(attRef);
        if (attSnap.exists()) {
          throw new Error('Anda sudah melakukan presensi pada sesi ini.');
        }

        // --- VALIDASI LOGIKA ---
        var sesiData = sesiSnap.data();
        if (sesiData.status !== 'aktif') {
          throw new Error('Sesi presensi sudah ditutup.');
        }

        // Validasi Token QR Sesi
        if (!sesiData.token || String(sesiData.token).trim() !== inputToken) {
          throw new Error('Token QR presensi tidak valid atau telah diperbarui.');
        }

        // Validasi waktu kedaluwarsa sesi (mendukung Timestamp dan ISO String)
        var expMs = parseExpiresAt(sesiData.expires_at);
        if (expMs && Date.now() > expMs) {
          throw new Error('Waktu presensi untuk sesi ini telah kedaluwarsa.');
        }

        var prof = profSnap.data();
        if (prof.status !== 'aktif') {
          throw new Error('Akun Anda tidak aktif. Hubungi Admin/Kesiswaan.');
        }
        if (prof.role !== 'siswa') {
          throw new Error('Hanya akun siswa yang dapat mencatat presensi.');
        }

        // Validasi wajib kecocokan kelas (tidak boleh dilewati meskipun salah satu kosong)
        if (!prof.kelas || !sesiData.kelas_nama || String(prof.kelas).trim() !== String(sesiData.kelas_nama).trim()) {
          throw new Error('Sesi presensi ini khusus untuk kelas ' + (sesiData.kelas_nama || 'tertentu') + ', bukan kelas Anda (' + (prof.kelas || 'belum ditentukan') + ').');
        }

        // --- OPERASI TULIS TRANSAKSI (SET & UPDATE) ---
        var nowIso = new Date().toISOString();
        var recordRow = {
          id: attId,
          sesi_id: sesiId,
          siswa_id: studentUid,
          siswa_nama: prof.nama || authUser.displayName || '',
          siswa_nis: prof.nis || '',
          kelas_id: sesiData.kelas_id || '',
          kelas_nama: sesiData.kelas_nama || prof.kelas || '',
          jurusan: sesiData.jurusan || prof.jurusan || '',
          mapel_id: sesiData.mapel_id || '',
          mapel_nama: sesiData.mapel_nama || '',
          status: statusPresensi,
          method: data.method || 'qr',
          tanggal: sesiData.tanggal || nowIso.slice(0, 10),
          jam: new Date().toLocaleTimeString('id-ID', { hour12: false }),
          waktu_scan: serverTimestamp(),
          created_at: serverTimestamp()
        };

        tx.set(attRef, recordRow);

        // Hanya tambahkan counter hadir jika status kehadiran adalah 'hadir'
        if (statusPresensi === 'hadir') {
          tx.update(sesiRef, {
            jumlah_hadir: (sesiData.jumlah_hadir || 0) + 1
          });
        }

        return { id: attId, ok: true, status: statusPresensi, message: 'Presensi berhasil dicatat.' };
      });
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal mencatat presensi.'));
    }
  }

  async function getSessionAttendees(sessionId) {
    try {
      var q = query(
        col('attendance_records'),
        where('sesi_id', '==', sessionId),
        orderBy('waktu_scan', 'asc')
      );
      var snap = await getDocs(q);
      return snapToArray(snap);
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memuat peserta sesi.'));
    }
  }

  async function listRecordsBySiswa(siswaId) {
    try {
      var user = getAuthUser();
      var targetId = siswaId || (user ? user.uid : null);
      if (!targetId) throw new Error('ID Siswa diperlukan.');

      var q = query(
        col('attendance_records'),
        where('siswa_id', '==', targetId),
        orderBy('waktu_scan', 'desc')
      );
      var snap = await getDocs(q);
      return snapToArray(snap);
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memuat riwayat presensi.'));
    }
  }

  async function listRecordsByTanggal(tanggal, kelasNama) {
    try {
      var constraints = [where('tanggal', '==', tanggal)];
      if (kelasNama) constraints.push(where('kelas_nama', '==', kelasNama));
      constraints.push(orderBy('waktu_scan', 'desc'));

      var q = query(col('attendance_records'), ...constraints);
      var snap = await getDocs(q);
      return snapToArray(snap);
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memuat presensi tanggal tersebut.'));
    }
  }

  async function listRecordsByRange(fromYmd, toYmd, kelasNama) {
    try {
      var constraints = [
        where('tanggal', '>=', fromYmd),
        where('tanggal', '<=', toYmd)
      ];
      if (kelasNama) constraints.push(where('kelas_nama', '==', kelasNama));
      constraints.push(orderBy('tanggal', 'desc'));

      var q = query(col('attendance_records'), ...constraints);
      var snap = await getDocs(q);
      return snapToArray(snap);
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memuat rekap presensi.'));
    }
  }

  // ---------- PARKING TICKETS ----------
  async function createParkingTicket(data) {
    var user = getAuthUser();
    if (!user) throw new Error('Anda belum terautentikasi.');

    var currentProf = await getCurrentProfile();
    var id = data.id || ('PK-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6));

    // Identitas siswa wajib dari auth UID terverifikasi
    var row = {
      id: id,
      nomor_tiket: data.nomor_tiket || data.nomorTiket || id,
      siswa_id: user.uid,
      siswa_nama: (currentProf && currentProf.nama) || user.displayName || '',
      nis: (currentProf && currentProf.nis) || data.nis || '',
      plat_nomor: data.plat_nomor || data.platNomor || '',
      waktu_masuk: serverTimestamp(),
      waktu_keluar: null,
      status: 'PARKIR',
      catatan: data.catatan || null,
      created_at: serverTimestamp()
    };
    try {
      await setDoc(docRef('parking_tickets', id), row);
      return row;
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal membuat tiket parkir.'));
    }
  }

  async function listParkingTickets(filter) {
    filter = filter || {};
    try {
      var constraints = [];
      if (filter.status) constraints.push(where('status', '==', filter.status));
      if (filter.siswaId) constraints.push(where('siswa_id', '==', filter.siswaId));
      constraints.push(orderBy('waktu_masuk', 'desc'));

      var q = query(col('parking_tickets'), ...constraints);
      var snap = await getDocs(q);
      return snapToArray(snap);
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memuat tiket parkir.'));
    }
  }

  async function checkoutParkingTicket(id) {
    var user = getAuthUser();
    if (!user) throw new Error('Anda belum terautentikasi.');

    try {
      var ref = docRef('parking_tickets', id);
      var snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('Tiket parkir tidak ditemukan.');
      var ticketData = snap.data();
      if (ticketData.status === 'SUDAH KELUAR') throw new Error('Tiket parkir sudah berstatus keluar.');

      var currentProf = await getCurrentProfile();
      var isAdmin = currentProf && currentProf.role === 'admin';
      var isOwner = ticketData.siswa_id === user.uid;

      if (!isAdmin && !isOwner) {
        throw new Error('Anda tidak memiliki izin untuk checkout tiket parkir ini.');
      }

      await updateDoc(ref, {
        status: 'SUDAH KELUAR',
        waktu_keluar: serverTimestamp()
      });
      var updatedSnap = await getDoc(ref);
      return { id: updatedSnap.id, ...updatedSnap.data() };
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal checkout tiket parkir.'));
    }
  }

  // ---------- STATS & LOG ----------
  async function dashboardStats(todayYmd) {
    var out = {};
    try {
      var siswaList = await listProfiles({ role: 'siswa' });
      var guruList = await listProfiles({ role: 'guru' });
      var kelasList = await listKelas();
      var recs = await listRecordsByTanggal(todayYmd);

      out.totalSiswa = siswaList.length;
      out.totalGuru = guruList.length;
      out.totalKelas = kelasList.length;
      out.presensiHariIni = recs.length;
      out.hadir = recs.filter(function (x) { return x.status === 'hadir'; }).length;
      out.izin = recs.filter(function (x) { return x.status === 'izin'; }).length;
      out.sakit = recs.filter(function (x) { return x.status === 'sakit'; }).length;
      out.alpa = recs.filter(function (x) { return x.status === 'alpa'; }).length;
      return out;
    } catch (e) {
      throw new Error(errMsg(e, 'Gagal memuat statistik dashboard.'));
    }
  }

  async function logActivity(aksi, detail) {
    try {
      var user = getAuthUser();
      var actorUid = user ? user.uid : 'anon';
      var actorEmail = user ? (user.email || 'anon') : 'anon';

      var id = 'LOG-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);
      await setDoc(docRef('activity_logs', id), {
        id: id,
        actor_uid: actorUid,
        actor_email: actorEmail,
        aksi: aksi || '',
        detail: detail || '',
        created_at: serverTimestamp()
      });
    } catch (e) {
      console.warn('[FirebaseFirestore] Gagal mencatat log aktivitas:', e && e.message);
    }
  }

  // ---------- EKSPOR KE NAMESPACE window.FirebaseDB ----------
  window.FirebaseDB = {
    errMsg: errMsg,
    listProfiles: listProfiles,
    getProfile: getProfile,
    updateProfile: updateProfile,
    createUser: createUser,
    deleteUser: deleteUser,
    listKelas: listKelas,
    upsertKelas: upsertKelas,
    deleteKelas: deleteKelas,
    listJurusan: listJurusan,
    upsertJurusan: upsertJurusan,
    deleteJurusan: deleteJurusan,
    listMapel: listMapel,
    upsertMapel: upsertMapel,
    deleteMapel: deleteMapel,
    getSettings: getSettings,
    updateSettings: updateSettings,
    createSession: createSession,
    listSessionsByGuru: listSessionsByGuru,
    listActiveSessions: listActiveSessions,
    closeSession: closeSession,
    listSessionsForKelas: listSessionsForKelas,
    randomToken: randomToken,
    submitPresensi: submitPresensi,
    getSessionAttendees: getSessionAttendees,
    listRecordsBySiswa: listRecordsBySiswa,
    listRecordsByTanggal: listRecordsByTanggal,
    listRecordsByRange: listRecordsByRange,
    createParkingTicket: createParkingTicket,
    listParkingTickets: listParkingTickets,
    checkoutParkingTicket: checkoutParkingTicket,
    dashboardStats: dashboardStats,
    logActivity: logActivity
  };

  // PENTING: Jangan menimpa window.DB Supabase.
  // window.DB tetap dipertahankan untuk sistem aktif.

  console.info('[FirebaseFirestore] Adapter Modular SDK berhasil dimuat.');
})();
