/* ============================================================
 * db.js — LAPISAN DATA TERPUSAT (satu-satunya pola akses data).
 * Semua halaman memakai window.DB — TIDAK memanggil supabase
 * client langsung. Memuat SETELAH js/supabase.js.
 *
 * Tabel: profiles, kelas, jurusan, mapel, attendance_sessions,
 *        attendance_records, parking_tickets, settings, activity_log.
 * Penulisan sensitif (presensi) lewat RPC submit_presensi.
 * Buat/hapus akun auth lewat Edge Function admin-users.
 * ============================================================ */
(function () {
  'use strict';

  function sb() {
    if (!window.SB || !window.SB.isReady()) throw new Error('Koneksi database tidak tersedia.');
    return window.SB.client;
  }

  // Ubah error Supabase menjadi pesan Indonesia yang jelas.
  function errMsg(error, fallback) {
    if (!error) return fallback || 'Terjadi kesalahan.';
    var m = error.message || '';
    if (/jwt|token/i.test(m)) return 'Sesi berakhir. Silakan login kembali.';
    if (/row-level security|RLS|permission/i.test(m)) return 'Anda tidak memiliki izin untuk tindakan ini.';
    if (/idx_izin_sekolah_pending_uniq|idx_izin_pembelajaran_pending_uniq/i.test(m) ||
        (/izin_sekolah|izin_pembelajaran|pengajuan izin/i.test(m) && /duplicate key|already exists|unique/i.test(m))) {
      return 'Pengajuan izin aktif dengan jenis dan periode tersebut sudah ada dan masih menunggu persetujuan.';
    }
    if (/duplicate key|already exists|unique/i.test(m)) return 'Data dengan NIS/identitas tersebut sudah ada.';
    if (/Failed to fetch|network/i.test(m)) return 'Gagal terhubung ke server. Periksa koneksi internet.';
    if (/Failed to send a request to the Edge Function/i.test(m)) {
      return "Gagal terhubung ke Edge Function 'admin-users'. Pastikan Edge Function sudah di-deploy ke project Supabase.";
    }
    return m || fallback || 'Terjadi kesalahan.';
  }

  async function parseFunctionError(error, defaultMsg) {
    if (!error) return defaultMsg;
    if (error.context && typeof error.context.json === 'function') {
      try {
        var body = await error.context.json();
        if (body && body.message) return body.message;
      } catch (e) { /* abaikan parsing */ }
    }
    var m = error.message || '';
    if (/Failed to send a request to the Edge Function/i.test(m)) {
      return "Gagal terhubung ke Edge Function 'admin-users'. Pastikan Edge Function sudah di-deploy ke project Supabase.";
    }
    return errMsg(error, defaultMsg);
  }

  // ---------- PROFILES (pengguna: siswa & guru; admin juga) ----------
  // Sertakan photo_url agar Dashboard Admin menampilkan foto profil Guru dan Siswa.
  // Query ringan metadata (tanpa photo_url) tersedia lewat includePhoto: false atau listProfileVersions().
  var PROFILE_LIST_COLUMNS = 'id,role,nama,nis,kelas,jurusan,subject_ids,status,photo_url,created_at,updated_at';
  var PROFILE_META_COLUMNS = 'id,role,nama,nis,kelas,jurusan,subject_ids,status,created_at,updated_at';

  async function listProfiles(filter) {
    filter = filter || {};
    if (Array.isArray(filter.ids) && filter.ids.length === 0) return [];
    var cols = filter.includePhoto === false ? PROFILE_META_COLUMNS : PROFILE_LIST_COLUMNS;
    var q = sb().from('profiles').select(cols);
    if (Array.isArray(filter.ids) && filter.ids.length > 0) q = q.in('id', filter.ids);
    if (filter.role) q = q.eq('role', filter.role);
    if (filter.kelas) q = q.eq('kelas', filter.kelas);
    if (filter.jurusan) q = q.eq('jurusan', filter.jurusan);
    if (filter.status) q = q.eq('status', filter.status);
    q = q.order('nama', { ascending: true });
    var r = await q;
    if (r.error) throw new Error(errMsg(r.error));
    return r.data || [];
  }

  async function listProfileVersions() {
    var r = await sb().from('profiles').select('id,updated_at').order('nama', { ascending: true });
    if (r.error) throw new Error(errMsg(r.error));
    return r.data || [];
  }

  async function getProfile(id) {
    var r = await sb().from('profiles').select('*').eq('id', id).maybeSingle();
    if (r.error) throw new Error(errMsg(r.error));
    return r.data || null;
  }

  // Update profil (admin). Petakan camelCase -> snake_case & buang field non-kolom (mis. nip/password).
  async function updateProfile(id, patch) {
    var src = patch || {};
    var cleanPatch = {};
    var allowedCols = ['nama', 'nis', 'role', 'kelas', 'jurusan', 'subject_ids', 'status', 'photo_url'];
    allowedCols.forEach(function (k) {
      if (Object.prototype.hasOwnProperty.call(src, k) && src[k] !== undefined) {
        cleanPatch[k] = src[k];
      }
    });
    if (cleanPatch.subject_ids === undefined && Array.isArray(src.subjectIds)) {
      cleanPatch.subject_ids = src.subjectIds;
    }
    var r = await sb().from('profiles').update(cleanPatch).eq('id', id).select().maybeSingle();
    if (r.error) throw new Error(errMsg(r.error));
    return r.data;
  }

  // Buat akun (auth + profil) via Edge Function. Butuh caller admin.
  async function createUser(data) {
    var role = String(data.role || '').trim().toLowerCase();
    var identifier = String(
      data.nis != null && data.nis !== '' ? data.nis : (data.nip != null && data.nip !== '' ? data.nip : (data.username || ''))
    ).trim();
    var nama = String(data.nama || '').trim();
    if (!nama) {
      throw new Error('Nama lengkap wajib diisi.');
    }
    if (!identifier) {
      throw new Error((role === 'guru' ? 'NIP' : 'NIS') + ' wajib diisi.');
    }
    var cleanId = identifier.toLowerCase().replace(/[^a-z0-9._-]/g, '');
    if (!cleanId) {
      throw new Error((role === 'guru' ? 'NIP' : 'NIS') + ' harus mengandung huruf atau angka yang valid.');
    }
    var domain = (window.MUPA && window.MUPA.emailDomain) || 'mupa.local';
    var email = (data.email && String(data.email).trim()) ||
      (window.SB && typeof window.SB.identifierToEmail === 'function' ? window.SB.identifierToEmail(cleanId) : null) ||
      (cleanId + '@' + domain);

    var body = {
      action: 'create',
      email: email,
      username: cleanId,
      nama: nama,
      role: role,
      nis: identifier,
      kelas: data.kelas,
      jurusan: data.jurusan,
      subjectIds: Array.isArray(data.subjectIds) ? data.subjectIds : (Array.isArray(data.subject_ids) ? data.subject_ids : []),
      subject_ids: Array.isArray(data.subject_ids) ? data.subject_ids : (Array.isArray(data.subjectIds) ? data.subjectIds : []),
      status: data.status || 'aktif'
    };
    if (role === 'guru') {
      body.nip = identifier;
    }
    if (data.password) {
      body.password = data.password;
    }
    var res = await window.SB.invokeFunction('admin-users', body);
    // supabase-js: error di res.error; body fungsi di res.data.
    if (res.error) {
      var msg = await parseFunctionError(res.error, 'Gagal membuat pengguna.');
      throw new Error(msg);
    }
    var d = res.data || {};
    if (d && d.ok === false) throw new Error(d.message || 'Gagal membuat pengguna.');
    return d;
  }

  async function deleteUser(userId) {
    var res = await window.SB.invokeFunction('admin-users', { action: 'delete', userId: userId });
    if (res.error) {
      var msg = await parseFunctionError(res.error, 'Gagal menghapus pengguna.');
      throw new Error(msg);
    }
    var d = res.data || {};
    if (d && d.ok === false) throw new Error(d.message || 'Gagal menghapus pengguna.');
    return d;
  }

  // ---------- KELAS ----------
  async function listKelas() {
    var r = await sb().from('kelas').select('*').order('nama', { ascending: true });
    if (r.error) throw new Error(errMsg(r.error));
    return r.data || [];
  }
  async function upsertKelas(row) {
    var r = await sb().from('kelas').upsert(row).select().maybeSingle();
    if (r.error) throw new Error(errMsg(r.error));
    return r.data;
  }
  async function deleteKelas(id) {
    var r = await sb().from('kelas').delete().eq('id', id);
    if (r.error) throw new Error(errMsg(r.error));
    return true;
  }

  // ---------- DEFAULT MASTER DATA (SMK Muhammadiyah Pakem) ----------
  var DEFAULT_JURUSAN = [
    { kode: 'DPIB', nama: 'Desain Pemodelan dan Informasi Bangunan', status: 'aktif' },
    { kode: 'ANIMASI', nama: 'Animasi', status: 'aktif' },
    { kode: 'TKRO', nama: 'Teknik Kendaraan Ringan Otomotif', status: 'aktif' },
    { kode: 'TSM', nama: 'Teknik Sepeda Motor', status: 'aktif' },
    { kode: 'PBS', nama: 'Perbankan Syariah', status: 'aktif' },
    { kode: 'RPL', nama: 'Rekayasa Perangkat Lunak', status: 'aktif' }
  ];

  var DEFAULT_MAPEL_UMUM = [
    { id: 'MPL-BIN', kode: 'BIN', nama: 'Bahasa Indonesia', kategori: 'umum', jurusan: null, status: 'aktif' },
    { id: 'MPL-BIG', kode: 'BIG', nama: 'Bahasa Inggris', kategori: 'umum', jurusan: null, status: 'aktif' },
    { id: 'MPL-MAT', kode: 'MAT', nama: 'Matematika', kategori: 'umum', jurusan: null, status: 'aktif' },
    { id: 'MPL-PAI', kode: 'PAI', nama: 'Pendidikan Agama Islam', kategori: 'umum', jurusan: null, status: 'aktif' },
    { id: 'MPL-PPN', kode: 'PPN', nama: 'Pendidikan Pancasila', kategori: 'umum', jurusan: null, status: 'aktif' },
    { id: 'MPL-SEJ', kode: 'SEJ', nama: 'Sejarah', kategori: 'umum', jurusan: null, status: 'aktif' },
    { id: 'MPL-PJK', kode: 'PJK', nama: 'PJOK', kategori: 'umum', jurusan: null, status: 'aktif' },
    { id: 'MPL-INF', kode: 'INF', nama: 'Informatika', kategori: 'umum', jurusan: null, status: 'aktif' },
    { id: 'MPL-SNB', kode: 'SNB', nama: 'Seni Budaya', kategori: 'umum', jurusan: null, status: 'aktif' },
    { id: 'MPL-KMH', kode: 'KMH', nama: 'Kemuhammadiyahan', kategori: 'umum', jurusan: null, status: 'aktif' },
    { id: 'MPL-ARB', kode: 'ARB', nama: 'Bahasa Arab', kategori: 'umum', jurusan: null, status: 'aktif' }
  ];

  function getMetaMap(storageKey) {
    try {
      return JSON.parse(localStorage.getItem(storageKey) || '{}');
    } catch (e) { return {}; }
  }
  function saveMetaEntry(storageKey, key, meta) {
    try {
      var map = getMetaMap(storageKey);
      if (meta === null) {
        delete map[key];
      } else {
        map[key] = Object.assign(map[key] || {}, meta);
      }
      localStorage.setItem(storageKey, JSON.stringify(map));
    } catch (e) { }
  }

  // ---------- JURUSAN ----------
  async function listJurusan() {
    var r = await sb().from('jurusan').select('*').order('kode', { ascending: true });
    if (r.error) throw new Error(errMsg(r.error));
    var list = r.data || [];

    // Jika tabel jurusan di database masih kosong, seed 6 jurusan awal sekali
    if (list.length === 0) {
      var seedRows = DEFAULT_JURUSAN.map(function (j) { return { kode: j.kode, nama: j.nama }; });
      var ins = await sb().from('jurusan').upsert(seedRows, { onConflict: 'kode' }).select();
      if (!ins.error && Array.isArray(ins.data) && ins.data.length > 0) {
        list = ins.data.sort(function (a, b) { return String(a.kode).localeCompare(String(b.kode)); });
      }
    }

    // Sinkronkan status (aktif/nonaktif) dari metadata lokal bila kolom 'status' belum ada di tabel Postgres
    var meta = getMetaMap('mupa_jurusan_meta');
    list.forEach(function (j) {
      if (!j.status) {
        j.status = (meta[j.kode] && meta[j.kode].status) ? meta[j.kode].status : 'aktif';
      }
    });

    try { localStorage.setItem('mupa_jurusan', JSON.stringify(list)); } catch (e) { }
    return list;
  }

  async function upsertJurusan(row) {
    var status = row.status || 'aktif';
    var payload = { kode: row.kode, nama: row.nama, status: status };
    var r = await sb().from('jurusan').upsert(payload).select().maybeSingle();
    if (r.error) {
      // Fallback jika tabel public.jurusan belum memiliki kolom 'status'
      if (/status/i.test(r.error.message || '')) {
        var safeRow = { kode: row.kode, nama: row.nama };
        var r2 = await sb().from('jurusan').upsert(safeRow).select().maybeSingle();
        if (r2.error) throw new Error(errMsg(r2.error));
        saveMetaEntry('mupa_jurusan_meta', row.kode, { status: status });
        return Object.assign({}, r2.data || safeRow, { status: status });
      }
      throw new Error(errMsg(r.error));
    }
    saveMetaEntry('mupa_jurusan_meta', row.kode, { status: status });
    return Object.assign({}, r.data || payload, { status: (r.data && r.data.status) || status });
  }

  async function deleteJurusan(kode) {
    var r = await sb().from('jurusan').delete().eq('kode', kode);
    if (r.error) throw new Error(errMsg(r.error));
    saveMetaEntry('mupa_jurusan_meta', kode, null);
    return true;
  }

  // ---------- MATA PELAJARAN ----------
  async function listMapel() {
    var r = await sb().from('mapel').select('*').order('nama', { ascending: true });
    if (r.error) throw new Error(errMsg(r.error));
    var list = r.data || [];

    // Jika tabel mapel di database masih kosong, seed 11 mapel umum sekali
    if (list.length === 0) {
      var seedRows = DEFAULT_MAPEL_UMUM.map(function (dm) {
        return { id: dm.id, kode: dm.kode, nama: dm.nama, jurusan: null };
      });
      var insM = await sb().from('mapel').upsert(seedRows, { onConflict: 'id' }).select();
      if (!insM.error && Array.isArray(insM.data) && insM.data.length > 0) {
        list = insM.data.sort(function (a, b) { return String(a.nama).localeCompare(String(b.nama)); });
      }
    }

    // Normalkan kategori & status (ambil status dari metadata lokal bila kolom belum ada di DB)
    var metaM = getMetaMap('mupa_mapel_meta');
    list.forEach(function (m) {
      if (!m.kategori) {
        m.kategori = (metaM[m.id] && metaM[m.id].kategori) || (m.jurusan ? 'kejuruan' : 'umum');
      }
      if (!m.status) {
        m.status = (metaM[m.id] && metaM[m.id].status) || 'aktif';
      }
    });

    try { localStorage.setItem('mupa_mapel', JSON.stringify(list)); } catch (e) { }
    return list;
  }

  async function upsertMapel(row) {
    var kategori = row.kategori || (row.jurusan ? 'kejuruan' : 'umum');
    var status = row.status || 'aktif';
    var payload = {
      id: row.id,
      kode: row.kode || null,
      nama: row.nama,
      jurusan: row.jurusan || null,
      kategori: kategori,
      status: status
    };

    var r = await sb().from('mapel').upsert(payload).select().maybeSingle();
    if (r.error) {
      // Fallback jika kolom 'kategori' atau 'status' belum ada di tabel Postgres
      if (/kategori|status/i.test(r.error.message || '')) {
        var safeRow = { id: row.id, kode: row.kode || null, nama: row.nama, jurusan: row.jurusan || null };
        var r2 = await sb().from('mapel').upsert(safeRow).select().maybeSingle();
        if (r2.error) throw new Error(errMsg(r2.error));
        saveMetaEntry('mupa_mapel_meta', row.id, { kategori: kategori, status: status });
        return Object.assign({}, r2.data || safeRow, { kategori: kategori, status: status });
      }
      throw new Error(errMsg(r.error));
    }
    saveMetaEntry('mupa_mapel_meta', row.id, { kategori: kategori, status: status });
    return Object.assign({}, r.data || payload, {
      kategori: (r.data && r.data.kategori) || kategori,
      status: (r.data && r.data.status) || status
    });
  }

  async function deleteMapel(id) {
    var r = await sb().from('mapel').delete().eq('id', id);
    if (r.error) throw new Error(errMsg(r.error));
    saveMetaEntry('mupa_mapel_meta', id, null);
    return true;
  }

  // ---------- SETTINGS ----------
  var SCHOOL_SETTINGS_CACHE_KEY = 'mupa_school_settings_cache';

  function getDefaultSchoolSettings() {
    var m = window.MUPA || {};
    var sch = m.school || {};
    return {
      id: 'school',
      nama_sekolah: m.schoolName || 'SMKS Muhammadiyah Pakem',
      school_lat: isFinite(Number(sch.lat)) ? Number(sch.lat) : -7.663035,
      school_lng: isFinite(Number(sch.lng)) ? Number(sch.lng) : 110.4143683,
      parking_radius_m: (Number(sch.radiusM) >= 10) ? Number(sch.radiusM) : 100,
      jam_masuk: sch.jamMasuk || '07:00',
      qr_duration_default: Number(m.qrDurationDefault) || 10,
      logo_url: null,
      updated_at: null
    };
  }

  function getCachedSettings() {
    var defs = getDefaultSchoolSettings();
    try {
      var raw = localStorage.getItem(SCHOOL_SETTINGS_CACHE_KEY);
      if (!raw) return defs;
      var parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return defs;
      return Object.assign({}, defs, parsed);
    } catch (e) {
      return defs;
    }
  }

  function writeCachedSettings(s) {
    if (!s || typeof s !== 'object') return;
    try {
      localStorage.setItem(SCHOOL_SETTINGS_CACHE_KEY, JSON.stringify({
        nama_sekolah: s.nama_sekolah || getDefaultSchoolSettings().nama_sekolah,
        school_lat: s.school_lat,
        school_lng: s.school_lng,
        parking_radius_m: s.parking_radius_m,
        jam_masuk: s.jam_masuk,
        qr_duration_default: s.qr_duration_default,
        logo_url: s.logo_url || null,
        updated_at: s.updated_at || null
      }));
    } catch (e) { /* abaikan kuota localStorage */ }
  }

  function validateSchoolLogoFile(file) {
    if (!file) throw new Error('Pilih file gambar logo sekolah terlebih dahulu.');
    var mime = String(file.type || '').toLowerCase();
    var name = String(file.name || '').toLowerCase();
    var hasExt = /\.[a-z0-9]+$/i.test(name);
    var validExt = !hasExt || /\.(jpe?g|png)$/i.test(name);
    var validMime = !mime || mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/png';
    if (!validMime || !validExt || (!mime && !/\.(jpe?g|png)$/i.test(name))) {
      throw new Error('Format logo tidak didukung. Gunakan file JPG, JPEG, atau PNG.');
    }
    if (typeof file.size !== 'number' || file.size <= 0) {
      throw new Error('File gambar logo kosong atau tidak valid.');
    }
    if (file.size > PROFILE_PHOTO_MAX_BYTES) {
      throw new Error('Ukuran file logo maksimal 3 MB.');
    }
    return true;
  }

  function normalizeSettingsRows(rows) {
    var defs = getDefaultSchoolSettings();
    var list = Array.isArray(rows) ? rows : (rows ? [rows] : []);
    var schoolRow = list.find(function (x) { return x && x.id === 'school'; }) || null;
    var logoRow = list.find(function (x) { return x && x.id === 'school_logo'; }) || null;
    var merged = {
      id: 'school',
      nama_sekolah: (schoolRow && schoolRow.nama_sekolah && String(schoolRow.nama_sekolah).trim()) || defs.nama_sekolah,
      school_lat: (schoolRow && schoolRow.school_lat !== null && schoolRow.school_lat !== undefined && isFinite(Number(schoolRow.school_lat)))
        ? Number(schoolRow.school_lat) : defs.school_lat,
      school_lng: (schoolRow && schoolRow.school_lng !== null && schoolRow.school_lng !== undefined && isFinite(Number(schoolRow.school_lng)))
        ? Number(schoolRow.school_lng) : defs.school_lng,
      parking_radius_m: (schoolRow && schoolRow.parking_radius_m !== null && schoolRow.parking_radius_m !== undefined && Number(schoolRow.parking_radius_m) >= 10)
        ? Number(schoolRow.parking_radius_m) : defs.parking_radius_m,
      jam_masuk: (schoolRow && schoolRow.jam_masuk) || defs.jam_masuk,
      qr_duration_default: (schoolRow && Number(schoolRow.qr_duration_default)) || defs.qr_duration_default,
      logo_url: (logoRow && logoRow.nama_sekolah && String(logoRow.nama_sekolah).trim()) ? String(logoRow.nama_sekolah).trim() : null,
      updated_at: (logoRow && logoRow.updated_at && (!schoolRow || !schoolRow.updated_at || String(logoRow.updated_at) > String(schoolRow.updated_at)))
        ? logoRow.updated_at
        : ((schoolRow && schoolRow.updated_at) || (logoRow && logoRow.updated_at) || null)
    };
    return merged;
  }

  async function getSettings() {
    var r = await sb().from('settings').select('*').in('id', ['school', 'school_logo']);
    if (r.error) throw new Error(errMsg(r.error));
    var merged = normalizeSettingsRows(r.data || []);
    writeCachedSettings(merged);
    return merged;
  }

  async function updateSettings(patch) {
    var src = patch || {};
    var schoolPatch = {};

    if (Object.prototype.hasOwnProperty.call(src, 'nama_sekolah') && src.nama_sekolah !== undefined) {
      var cleanNama = String(src.nama_sekolah || '').trim();
      if (!cleanNama) throw new Error('Nama sekolah wajib diisi.');
      schoolPatch.nama_sekolah = cleanNama;
    }
    if (Object.prototype.hasOwnProperty.call(src, 'school_lat') && src.school_lat !== undefined) {
      var latNum = Number(src.school_lat);
      if (!isFinite(latNum) || latNum < -90 || latNum > 90) {
        throw new Error('Koordinat latitude tidak valid (-90 sampai 90).');
      }
      schoolPatch.school_lat = latNum;
    }
    if (Object.prototype.hasOwnProperty.call(src, 'school_lng') && src.school_lng !== undefined) {
      var lngNum = Number(src.school_lng);
      if (!isFinite(lngNum) || lngNum < -180 || lngNum > 180) {
        throw new Error('Koordinat longitude tidak valid (-180 sampai 180).');
      }
      schoolPatch.school_lng = lngNum;
    }
    if (Object.prototype.hasOwnProperty.call(src, 'parking_radius_m') && src.parking_radius_m !== undefined) {
      var radNum = Math.round(Number(src.parking_radius_m));
      if (!isFinite(radNum) || radNum < 10 || radNum > 10000) {
        throw new Error('Radius geofence harus antara 10 sampai 10000 meter.');
      }
      schoolPatch.parking_radius_m = radNum;
    }
    if (Object.prototype.hasOwnProperty.call(src, 'jam_masuk') && src.jam_masuk !== undefined) {
      schoolPatch.jam_masuk = src.jam_masuk;
    }
    if (Object.prototype.hasOwnProperty.call(src, 'qr_duration_default') && src.qr_duration_default !== undefined) {
      schoolPatch.qr_duration_default = src.qr_duration_default;
    }

    var hasLogoPatch = Object.prototype.hasOwnProperty.call(src, 'logo_url') && src.logo_url !== undefined;
    var cleanLogo = null;
    if (hasLogoPatch) {
      var rawLogo = src.logo_url === null ? '' : String(src.logo_url).trim();
      if (rawLogo) {
        var validDataLogo = /^data:image\/(jpeg|jpg|png);base64,[A-Za-z0-9+/=]+$/i.test(rawLogo) && rawLogo.length <= 200000;
        var validHttpLogo = /^https?:\/\//i.test(rawLogo);
        if (!validDataLogo && !validHttpLogo) {
          throw new Error('Format URL atau gambar logo sekolah tidak valid.');
        }
        cleanLogo = rawLogo;
      }
    }

    if (Object.keys(schoolPatch).length > 0) {
      // Ambil nilai saat ini terlebih dahulu agar pembaruan parsial tidak menimpa kolom lain saat upsert
      var curSchool = null;
      try {
        var curRes = await sb().from('settings').select('*').eq('id', 'school').maybeSingle();
        if (!curRes.error && curRes.data) curSchool = curRes.data;
      } catch (e) { /* lanjutkan dengan default */ }
      var defs = getDefaultSchoolSettings();
      var baseSchool = curSchool || {
        id: 'school',
        nama_sekolah: defs.nama_sekolah,
        school_lat: defs.school_lat,
        school_lng: defs.school_lng,
        parking_radius_m: defs.parking_radius_m,
        jam_masuk: defs.jam_masuk,
        qr_duration_default: defs.qr_duration_default
      };
      var upsertSchoolRow = Object.assign({}, baseSchool, schoolPatch, { id: 'school' });
      var r = await sb().from('settings').upsert(upsertSchoolRow, { onConflict: 'id' }).select().maybeSingle();
      if (r.error) throw new Error(errMsg(r.error, 'Gagal menyimpan pengaturan sekolah.'));
    }

    if (hasLogoPatch) {
      var rLogo = await sb().from('settings').upsert(
        { id: 'school_logo', nama_sekolah: cleanLogo },
        { onConflict: 'id' }
      ).select().maybeSingle();
      if (rLogo.error) throw new Error(errMsg(rLogo.error, 'Gagal menyimpan logo sekolah.'));
    }

    var latest = await getSettings();
    try {
      if (typeof BroadcastChannel === 'function') {
        var ch = new BroadcastChannel('mupa-school-settings');
        ch.postMessage({ type: 'school-settings-updated', updated_at: latest.updated_at || new Date().toISOString() });
        ch.close();
      }
    } catch (bcErr) { /* abaikan bila BroadcastChannel tidak didukung */ }
    return latest;
  }

  function subscribeSettings(onEvent) {
    try {
      var client = sb();
      if (!client || typeof client.channel !== 'function') return null;
      var ch = client.channel('mupa-school-settings-' + Date.now().toString(36))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'settings' }, function (payload) {
          if (typeof onEvent === 'function') onEvent(payload);
        });
      if (typeof ch.subscribe === 'function') ch.subscribe();
      return function unsubscribe() {
        try {
          if (typeof client.removeChannel === 'function') client.removeChannel(ch);
          else if (typeof ch.unsubscribe === 'function') ch.unsubscribe();
        } catch (e) { /* abaikan cleanup */ }
      };
    } catch (e) {
      return null;
    }
  }

  // ---------- SESI PRESENSI (guru) ----------
  function randomToken() {
    var arr = new Uint8Array(16);
    (window.crypto || window.msCrypto).getRandomValues(arr);
    return 'QR-' + Array.prototype.map.call(arr, function (b) {
      return ('0' + b.toString(16)).slice(-2);
    }).join('').toUpperCase();
  }
  async function createSession(data) {
    var defaultDurasi = (window.MUPA && window.MUPA.qrDurationDefault) || 10;
    var allowedDurasi = (window.MUPA && Array.isArray(window.MUPA.qrDurationOptions))
      ? window.MUPA.qrDurationOptions : [5, 10, 15, 30];
    var parsedDurasi = parseInt(data.durasiMenit, 10);
    var durasi = allowedDurasi.indexOf(parsedDurasi) !== -1 ? parsedDurasi : defaultDurasi;
    var token = randomToken();
    var row = {
      id: data.id, token: token,
      guru_id: data.guruId, guru_nama: data.guruNama,
      mapel_id: data.mapelId || null, mapel_nama: data.mapelNama || null,
      kelas_id: data.kelasId || null, kelas_nama: data.kelasNama || null,
      jurusan: data.jurusan || null, tanggal: data.tanggal,
      durasi_menit: durasi, status: 'aktif',
      expires_at: new Date(Date.now() + durasi * 60000).toISOString()
    };
    var r = await sb().from('attendance_sessions').insert(row).select().maybeSingle();
    if (r.error) throw new Error(errMsg(r.error, 'Gagal membuat sesi.'));
    if (!r.data || !r.data.token) {
      throw new Error('Data sesi dan token tidak dikembalikan oleh database.');
    }
    return r.data;
  }
  async function listSessionsByGuru(guruId) {
    var r = await sb().from('attendance_sessions').select('*')
      .eq('guru_id', guruId).order('dibuka_pada', { ascending: false });
    if (r.error) throw new Error(errMsg(r.error));
    return r.data || [];
  }
  async function listActiveSessions() {
    var r = await sb().from('attendance_sessions').select('*')
      .eq('status', 'aktif').order('dibuka_pada', { ascending: false });
    if (r.error) throw new Error(errMsg(r.error));
    return r.data || [];
  }
  async function closeSession(id) {
    var r = await sb().from('attendance_sessions')
      .update({ status: 'ditutup', ditutup_pada: new Date().toISOString() })
      .eq('id', id).select().maybeSingle();
    if (r.error) throw new Error(errMsg(r.error));
    return r.data;
  }
  async function listSessionsForKelas(kelasNama) {
    var r = await sb().from('attendance_sessions').select('*')
      .eq('kelas_nama', kelasNama).eq('status', 'aktif')
      .order('dibuka_pada', { ascending: false });
    if (r.error) throw new Error(errMsg(r.error));
    return r.data || [];
  }

  // ---------- PRESENSI ----------
  async function submitPresensi(token) {
    var r = await sb().rpc('submit_presensi', { p_token: token });
    if (r.error) throw new Error(errMsg(r.error, 'Gagal mencatat presensi.'));
    return r.data;
  }
  async function getSessionAttendees(sesiId) {
    var r = await sb().rpc('get_session_attendees', { p_sesi_id: sesiId });
    if (r.error) throw new Error(errMsg(r.error));
    return r.data || [];
  }
  async function listRecordsBySiswa(siswaId) {
    var r = await sb().from('attendance_records').select('*')
      .eq('siswa_id', siswaId).order('waktu_scan', { ascending: false });
    if (r.error) throw new Error(errMsg(r.error));
    return r.data || [];
  }
  async function listRecordsByTanggal(tanggal, kelasNama) {
    var q = sb().from('attendance_records').select('*').eq('tanggal', tanggal);
    if (kelasNama) q = q.eq('kelas_nama', kelasNama);
    var r = await q.order('waktu_scan', { ascending: false });
    if (r.error) throw new Error(errMsg(r.error));
    return r.data || [];
  }
  async function listRecordsByRange(fromYmd, toYmd, kelasNama) {
    var q = sb().from('attendance_records').select('*').gte('tanggal', fromYmd).lte('tanggal', toYmd);
    if (kelasNama) q = q.eq('kelas_nama', kelasNama);
    var r = await q.order('tanggal', { ascending: false });
    if (r.error) throw new Error(errMsg(r.error));
    return r.data || [];
  }


  // ---------- PARKIR ----------
  async function createParkingTicket(data) {
    var row = {
      id: data.id, nomor_tiket: data.nomorTiket,
      siswa_id: data.siswaId || null, siswa_nama: data.siswaNama || null,
      nis: data.nis || null, plat_nomor: data.platNomor || null,
      status: 'PARKIR', catatan: data.catatan || null
    };
    var r = await sb().from('parking_tickets').insert(row).select().maybeSingle();
    if (r.error) throw new Error(errMsg(r.error, 'Gagal membuat tiket parkir.'));
    return r.data;
  }
  async function listParkingTickets(filter) {
    filter = filter || {};
    var q = sb().from('parking_tickets').select('*');
    if (filter.status) q = q.eq('status', filter.status);
    if (filter.siswaId) q = q.eq('siswa_id', filter.siswaId);
    var r = await q.order('waktu_masuk', { ascending: false });
    if (r.error) throw new Error(errMsg(r.error));
    return r.data || [];
  }
  async function checkoutParkingTicket(id) {
    var r = await sb().from('parking_tickets')
      .update({ status: 'SUDAH KELUAR', waktu_keluar: new Date().toISOString() })
      .eq('id', id).select().maybeSingle();
    if (r.error) throw new Error(errMsg(r.error));
    return r.data;
  }

  // ---------- STATISTIK DASHBOARD ADMIN ----------
  async function dashboardStats(todayYmd) {
    var out = {
      totalSiswa: 0, totalGuru: 0, totalKelas: 0, totalJurusan: 0, totalMapel: 0,
      presensiHariIni: 0, hadir: 0, izin: 0, sakit: 0, alpa: 0
    };
    async function count(table, apply) {
      var q = sb().from(table).select('*', { count: 'exact', head: true });
      if (apply) apply(q);
      var r = await q;
      if (r.error) throw new Error(errMsg(r.error));
      return r.count || 0;
    }

    try { out.totalSiswa = await count('profiles', function (q) { return q.eq('role', 'siswa'); }); } catch (e) { console.warn('[dashboardStats] totalSiswa:', e.message); }
    try { out.totalGuru = await count('profiles', function (q) { return q.eq('role', 'guru'); }); } catch (e) { console.warn('[dashboardStats] totalGuru:', e.message); }
    try { out.totalKelas = await count('kelas'); } catch (e) { console.warn('[dashboardStats] totalKelas:', e.message); }

    // Hitung seluruh jurusan aktif dari tabel jurusan
    try {
      var jurList = await listJurusan();
      out.totalJurusan = jurList.filter(function (j) { return (j.status || 'aktif') === 'aktif'; }).length;
    } catch (e) { console.warn('[dashboardStats] totalJurusan:', e.message); }

    // Hitung seluruh mata pelajaran aktif (Umum & Kejuruan) dari tabel mapel
    try {
      var mapelList = await listMapel();
      out.totalMapel = mapelList.filter(function (m) { return (m.status || 'aktif') === 'aktif'; }).length;
    } catch (e) { console.warn('[dashboardStats] totalMapel:', e.message); }

    try { out.presensiHariIni = await count('attendance_records', function (q) { return q.eq('tanggal', todayYmd); }); } catch (e) { console.warn('[dashboardStats] presensiHariIni:', e.message); }
    try {
      var recs = await listRecordsByTanggal(todayYmd);
      out.hadir = recs.filter(function (x) { return x.status === 'hadir'; }).length;
      out.izin = recs.filter(function (x) { return x.status === 'izin'; }).length;
      out.sakit = recs.filter(function (x) { return x.status === 'sakit'; }).length;
      out.alpa = recs.filter(function (x) { return x.status === 'alpa'; }).length;
    } catch (e) { console.warn('[dashboardStats] attendance records:', e.message); }
    return out;
  }

  // Log aktivitas (best-effort).
  async function logActivity(aksi, detail) {
    try { await sb().rpc('log_activity', { p_aksi: aksi, p_detail: detail }); } catch (e) { /* abaikan */ }
  }

  // ---------- Foto Profil Mandiri (UID = auth.uid() saja) ----------
  var PROFILE_PHOTO_MAX_BYTES = 3 * 1024 * 1024; // 3 MB
  var _hasAvatarsBucket = null;

  function validateProfilePhotoFile(file) {
    if (!file) throw new Error('Pilih file foto terlebih dahulu.');
    var name = String(file.name || '').trim();
    var mime = String(file.type || '').trim().toLowerCase();
    var hasExt = /\.[a-z0-9]+$/i.test(name);
    var validExt = !hasExt || /\.(jpe?g|png)$/i.test(name);
    var validMime = !mime || mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/png';
    if (!validMime || !validExt || (!mime && !/\.(jpe?g|png)$/i.test(name))) {
      throw new Error('Format foto tidak didukung. Gunakan file JPG, JPEG, atau PNG.');
    }
    if (typeof file.size !== 'number' || file.size <= 0) {
      throw new Error('File foto kosong atau tidak valid.');
    }
    if (file.size > PROFILE_PHOTO_MAX_BYTES) {
      throw new Error('Ukuran file foto maksimal 3 MB.');
    }
    return true;
  }

  async function detectAvatarsBucket() {
    if (_hasAvatarsBucket !== null) return _hasAvatarsBucket;
    try {
      var res = await sb().storage.listBuckets();
      if (res && !res.error && Array.isArray(res.data)) {
        _hasAvatarsBucket = res.data.some(function (b) {
          return b && (b.id === 'avatars' || b.name === 'avatars');
        });
      } else {
        _hasAvatarsBucket = false;
      }
    } catch (e) {
      _hasAvatarsBucket = false;
    }
    return _hasAvatarsBucket;
  }

  async function saveOwnProfilePhoto(targetUid, photoDataUrl, rawFile, uploadBlob) {
    if (rawFile) validateProfilePhotoFile(rawFile);

    var authRes = await sb().auth.getUser();
    var authUser = authRes && authRes.data && authRes.data.user;
    if (!authUser || !authUser.id) {
      throw new Error('Sesi login tidak valid. Silakan login ulang.');
    }
    if (targetUid && String(targetUid) !== String(authUser.id)) {
      throw new Error('Akses ditolak: Anda hanya boleh mengubah foto profil akun sendiri.');
    }

    var urlStr = String(photoDataUrl || '');
    if (!/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(urlStr)) {
      throw new Error('Data gambar tidak valid. Gunakan format JPG, JPEG, atau PNG.');
    }

    var finalUrl = urlStr;
    var ts = Date.now();

    // Gunakan Storage bucket 'avatars' bila tersedia & policy upload mengizinkan;
    // fallback permanen ke kolom profiles.photo_url di PostgreSQL Supabase.
    if (uploadBlob && await detectAvatarsBucket()) {
      try {
        var ext = uploadBlob.type === 'image/png' ? 'png' : 'jpg';
        var path = authUser.id + '/avatar-' + ts + '.' + ext;
        var up = await sb().storage.from('avatars').upload(path, uploadBlob, {
          upsert: true,
          contentType: uploadBlob.type || 'image/jpeg',
          cacheControl: '3600'
        });
        if (!up.error) {
          var pub = sb().storage.from('avatars').getPublicUrl(path);
          if (pub && pub.data && pub.data.publicUrl) {
            finalUrl = pub.data.publicUrl + '?v=' + ts;
          }
        }
      } catch (storageErr) {
        console.warn('[DB.saveOwnProfilePhoto] Storage fallback ke profiles.photo_url:', storageErr && storageErr.message);
      }
    }

    var upd = await sb()
      .from('profiles')
      .update({ photo_url: finalUrl })
      .eq('id', authUser.id)
      .select('id, photo_url, updated_at')
      .single();

    if (upd.error) throw new Error(errMsg(upd.error));
    return upd.data || { id: authUser.id, photo_url: finalUrl, updated_at: new Date(ts).toISOString() };
  }

  // ---------- WALI KELAS (Tahap 1) ----------
  async function assignWaliKelas(guruId, kelasId, opts) {
    if (!guruId) throw new Error('ID guru wajib diisi.');
    var targetKelas = kelasId ? String(kelasId).trim() : null;
    var pindah = Boolean(opts && opts.pindah);

    var r = await sb().rpc('assign_wali_kelas', {
      p_guru_id: guruId,
      p_kelas_id: targetKelas,
      p_pindah: pindah
    });

    if (!r.error) {
      return r.data || { ok: true, is_wali_kelas: Boolean(targetKelas), kelas: null };
    }

    var rawMsg = String((r.error && r.error.message) || '');
    var rawCode = String((r.error && r.error.code) || '');
    var missingRpc = rawCode === 'PGRST202' || rawCode === '42883' || /Could not find the function|function .*assign_wali_kelas.* does not exist/i.test(rawMsg);
    if (!missingRpc) {
      throw new Error(errMsg(r.error, 'Gagal menyimpan penugasan wali kelas.'));
    }

    // Fallback bila RPC belum terpasang namun kolom kelas.wali_kelas_id sudah ada (tetap butuh RLS Admin)
    var colProbe = await sb().from('kelas').select('wali_kelas_id').limit(1);
    if (colProbe && colProbe.error) {
      throw new Error('Skema wali kelas belum aktif di database. Jalankan migrasi supabase/tahap1_wali_kelas.sql terlebih dahulu.');
    }

    var kelasList = await listKelas();

    if (!targetKelas) {
      if (!kelasList.length) {
        return { ok: true, is_wali_kelas: false, kelas: null };
      }
      var prevOnly = await sb().from('kelas').update({ wali_kelas_id: null }).eq('wali_kelas_id', guruId);
      if (prevOnly.error) throw new Error(errMsg(prevOnly.error));
      return { ok: true, is_wali_kelas: false, kelas: null };
    }

    if (!kelasList.length) {
      throw new Error('Daftar kelas masih kosong atau kelas tujuan tidak ditemukan.');
    }

    var targetRow = kelasList.find(function (k) { return String(k.id) === targetKelas; });
    if (!targetRow) throw new Error('Kelas tujuan tidak ditemukan.');
    if (targetRow.wali_kelas_id && String(targetRow.wali_kelas_id) !== String(guruId)) {
      throw new Error('Kelas ' + targetRow.nama + ' sudah memiliki wali kelas aktif.');
    }

    var prevRow = kelasList.find(function (k) {
      return k.wali_kelas_id && String(k.wali_kelas_id) === String(guruId) && String(k.id) !== targetKelas;
    });
    if (prevRow) {
      if (!pindah) {
        throw new Error('Guru ini sudah menjadi wali kelas di kelas ' + prevRow.nama + '.');
      }
      var clr = await sb().from('kelas').update({ wali_kelas_id: null }).eq('id', prevRow.id);
      if (clr.error) throw new Error(errMsg(clr.error));
    }

    var upd = await sb().from('kelas').update({ wali_kelas_id: guruId }).eq('id', targetKelas).select().single();
    if (upd.error) throw new Error(errMsg(upd.error));
    return { ok: true, is_wali_kelas: true, kelas: upd.data };
  }

  async function getMyWaliKelas(optionalGuruId) {
    var r = await sb().rpc('get_my_wali_kelas');
    if (!r.error && r.data) {
      return r.data;
    }
    var rawMsg = String((r.error && r.error.message) || '');
    var rawCode = String((r.error && r.error.code) || '');
    var missingRpc = rawCode === 'PGRST202' || rawCode === '42883' || /Could not find the function|function .*get_my_wali_kelas.* does not exist/i.test(rawMsg);
    if (!missingRpc && r.error) {
      console.warn('[DB.getMyWaliKelas] RPC error:', rawMsg);
      return { ok: false, is_wali_kelas: false, kelas: null };
    }

    var gid = optionalGuruId;
    if (!gid) {
      var authRes = await sb().auth.getUser();
      gid = authRes && authRes.data && authRes.data.user ? authRes.data.user.id : null;
    }
    if (!gid) return { ok: true, is_wali_kelas: false, kelas: null };

    try {
      var kelasList = await listKelas();
      var found = kelasList.find(function (k) { return k && k.wali_kelas_id && String(k.wali_kelas_id) === String(gid); }) || null;
      return { ok: true, is_wali_kelas: Boolean(found), kelas: found };
    } catch (e) {
      return { ok: false, is_wali_kelas: false, kelas: null };
    }
  }

  // ---------- INFORMASI SEKOLAH ----------
  function isMissingInformasiSchema(error) {
    var msg = String((error && error.message) || '');
    var code = String((error && error.code) || '');
    return code === '42P01' || code === 'PGRST205' || /informasi_sekolah.*does not exist|Could not find the table.*informasi_sekolah/i.test(msg);
  }

  async function listInformasiSekolah() {
    var r = await sb().from('informasi_sekolah')
      .select('id, judul, isi, target_type, target_kelas_id, target_kelas_nama, created_by, created_by_nama, is_published, published_at, created_at, updated_at')
      .order('published_at', { ascending: false })
      .order('created_at', { ascending: false });
    if (r.error) {
      if (isMissingInformasiSchema(r.error)) {
        throw new Error('Skema Informasi Sekolah belum aktif di database. Jalankan migrasi supabase/informasi_sekolah.sql terlebih dahulu.');
      }
      throw new Error(errMsg(r.error));
    }
    return r.data || [];
  }

  async function createInformasiSekolah(payload) {
    var targetType = String((payload && payload.target_type) || '').trim();
    var targetKelasId = targetType === 'kelas' ? String((payload && payload.target_kelas_id) || '').trim() : null;
    var targetKelasNama = targetType === 'kelas' ? String((payload && payload.target_kelas_nama) || '').trim() : null;
    var row = {
      id: (payload && payload.id) || ('INF-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase()),
      judul: String((payload && payload.judul) || '').trim(),
      isi: String((payload && payload.isi) || '').trim(),
      target_type: targetType,
      target_kelas_id: targetKelasId || null,
      target_kelas_nama: targetKelasNama || null,
      is_published: true,
      published_at: (payload && payload.published_at) || new Date().toISOString()
    };
    var r = await sb().from('informasi_sekolah').insert(row).select().single();
    if (r.error) {
      if (isMissingInformasiSchema(r.error)) {
        throw new Error('Skema Informasi Sekolah belum aktif di database. Jalankan migrasi supabase/informasi_sekolah.sql terlebih dahulu.');
      }
      throw new Error(errMsg(r.error, 'Gagal menerbitkan informasi sekolah.'));
    }
    return r.data;
  }

  async function updateInformasiSekolah(id, patch) {
    if (!id) throw new Error('ID informasi wajib diisi.');
    var targetType = String((patch && patch.target_type) || '').trim();
    var cleanPatch = {
      judul: String((patch && patch.judul) || '').trim(),
      isi: String((patch && patch.isi) || '').trim(),
      target_type: targetType,
      target_kelas_id: targetType === 'kelas' ? (String((patch && patch.target_kelas_id) || '').trim() || null) : null,
      target_kelas_nama: targetType === 'kelas' ? (String((patch && patch.target_kelas_nama) || '').trim() || null) : null
    };
    var r = await sb().from('informasi_sekolah').update(cleanPatch).eq('id', id).select().single();
    if (r.error) throw new Error(errMsg(r.error, 'Gagal memperbarui informasi sekolah.'));
    return r.data;
  }

  async function deleteInformasiSekolah(id) {
    if (!id) throw new Error('ID informasi wajib diisi.');
    var r = await sb().from('informasi_sekolah').delete().eq('id', id);
    if (r.error) throw new Error(errMsg(r.error, 'Gagal menghapus informasi sekolah.'));
    return true;
  }

  async function listMyInformasiReads(siswaId) {
    var uid = siswaId;
    if (!uid) {
      var authRes = await sb().auth.getUser();
      uid = authRes && authRes.data && authRes.data.user ? authRes.data.user.id : null;
    }
    if (!uid) return [];
    var r = await sb().from('informasi_sekolah_reads')
      .select('informasi_id, read_at')
      .eq('siswa_id', uid);
    if (r.error) {
      if (isMissingInformasiSchema(r.error)) return [];
      throw new Error(errMsg(r.error));
    }
    return r.data || [];
  }

  async function markInformasiRead(informasiId, siswaId) {
    if (!informasiId) return null;
    var uid = siswaId;
    if (!uid) {
      var authRes = await sb().auth.getUser();
      uid = authRes && authRes.data && authRes.data.user ? authRes.data.user.id : null;
    }
    if (!uid) return null;
    var nowIso = new Date().toISOString();
    var r = await sb().from('informasi_sekolah_reads')
      .upsert(
        { informasi_id: informasiId, siswa_id: uid, read_at: nowIso },
        { onConflict: 'informasi_id,siswa_id' }
      )
      .select()
      .maybeSingle();
    if (r.error) throw new Error(errMsg(r.error));
    return r.data || { informasi_id: informasiId, siswa_id: uid, read_at: nowIso };
  }

  function subscribeInformasiSekolah(onEvent) {
    try {
      var client = sb();
      if (!client || typeof client.channel !== 'function') return null;
      var ch = client.channel('mupa-informasi-sekolah-' + Date.now().toString(36))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'informasi_sekolah' }, function (payload) {
          if (typeof onEvent === 'function') onEvent(payload);
        });
      if (typeof ch.subscribe === 'function') ch.subscribe();
      return function unsubscribe() {
        try {
          if (typeof client.removeChannel === 'function') client.removeChannel(ch);
          else if (typeof ch.unsubscribe === 'function') ch.unsubscribe();
        } catch (e) { /* abaikan cleanup channel */ }
      };
    } catch (e) {
      return null;
    }
  }

  function subscribeProfiles(onEvent) {
    try {
      var client = sb();
      if (!client || typeof client.channel !== 'function') return null;
      var ch = client.channel('mupa-profiles-sync-' + Date.now().toString(36))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, function (payload) {
          if (typeof onEvent === 'function') onEvent(payload);
        });
      if (typeof ch.subscribe === 'function') ch.subscribe();
      return function unsubscribe() {
        try {
          if (typeof client.removeChannel === 'function') client.removeChannel(ch);
          else if (typeof ch.unsubscribe === 'function') ch.unsubscribe();
        } catch (e) { /* abaikan cleanup channel */ }
      };
    } catch (e) {
      return null;
    }
  }

  // ---------- FITUR IZIN (IZIN SEKOLAH & IZIN PELAJARAN) ----------
  var IZIN_SCHEMA_ERR_MSG = 'Skema Fitur Izin belum aktif di database. Jalankan migrasi supabase/fitur_izin.sql terlebih dahulu.';
  var IZIN_STATUS_MAP = {
    menunggu: 'Menunggu Persetujuan',
    disetujui: 'Disetujui',
    ditolak: 'Ditolak',
    dibatalkan: 'Dibatalkan'
  };
  var IZIN_SEKOLAH_JENIS_MAP = {
    tidak_masuk: 'Izin tidak masuk satu hari penuh',
    terlambat: 'Izin terlambat masuk sekolah',
    pulang_awal: 'Izin pulang lebih awal'
  };

  function isMissingIzinSchema(error) {
    var msg = String((error && error.message) || '');
    var code = String((error && error.code) || '');
    return code === '42P01' || code === 'PGRST205' || code === 'PGRST202' || code === '42883' ||
      /(?:izin_sekolah|izin_pembelajaran|list_guru_mapel_for_izin|get_wali_kelas_students|ajukan_izin_|proses_izin_|batalkan_izin_).*(?:does not exist|Could not find)/i.test(msg);
  }

  function formatIzinStatusLabel(status) {
    var k = String(status || '').trim().toLowerCase();
    return IZIN_STATUS_MAP[k] || (status ? String(status) : '-');
  }

  function formatJenisIzinSekolahLabel(jenis) {
    var k = String(jenis || '').trim().toLowerCase();
    return IZIN_SEKOLAH_JENIS_MAP[k] || (jenis ? String(jenis) : '-');
  }

  async function listGuruMapelForIzin() {
    var r = await sb().rpc('list_guru_mapel_for_izin');
    if (r.error) {
      if (isMissingIzinSchema(r.error)) throw new Error(IZIN_SCHEMA_ERR_MSG);
      throw new Error(errMsg(r.error, 'Gagal memuat daftar guru pengampu.'));
    }
    return Array.isArray(r.data) ? r.data : [];
  }

  async function getWaliKelasStudents() {
    var r = await sb().rpc('get_wali_kelas_students');
    if (r.error) {
      if (isMissingIzinSchema(r.error)) throw new Error(IZIN_SCHEMA_ERR_MSG);
      throw new Error(errMsg(r.error, 'Gagal memuat daftar siswa kelas perwalian.'));
    }
    return Array.isArray(r.data) ? r.data : [];
  }

  async function listIzinSekolah(filter) {
    filter = filter || {};
    var q = sb().from('izin_sekolah').select('*');
    if (filter.siswaId) q = q.eq('siswa_id', filter.siswaId);
    if (filter.kelasId) q = q.eq('kelas_id', filter.kelasId);
    if (filter.status) q = q.eq('status', filter.status);
    if (filter.jenisIzin) q = q.eq('jenis_izin', filter.jenisIzin);
    if (filter.tanggal) q = q.eq('tanggal', filter.tanggal);
    if (filter.fromYmd) q = q.gte('tanggal', filter.fromYmd);
    if (filter.toYmd) q = q.lte('tanggal', filter.toYmd);
    var r = await q.order('tanggal', { ascending: false }).order('created_at', { ascending: false });
    if (r.error) {
      if (isMissingIzinSchema(r.error)) throw new Error(IZIN_SCHEMA_ERR_MSG);
      throw new Error(errMsg(r.error, 'Gagal memuat data izin sekolah.'));
    }
    return r.data || [];
  }

  async function ajukanIzinSekolah(payload) {
    payload = payload || {};
    var r = await sb().rpc('ajukan_izin_sekolah', {
      p_jenis_izin: payload.jenis_izin,
      p_tanggal: payload.tanggal,
      p_jam_perkiraan: payload.jam_perkiraan || null,
      p_alasan: payload.alasan,
      p_bukti_url: payload.bukti_url || null
    });
    if (r.error) {
      if (isMissingIzinSchema(r.error)) throw new Error(IZIN_SCHEMA_ERR_MSG);
      throw new Error(errMsg(r.error, 'Gagal mengirim pengajuan izin sekolah.'));
    }
    return r.data;
  }

  async function batalkanIzinSekolah(izinId) {
    var r = await sb().rpc('batalkan_izin_sekolah', { p_izin_id: izinId });
    if (r.error) {
      if (isMissingIzinSchema(r.error)) throw new Error(IZIN_SCHEMA_ERR_MSG);
      throw new Error(errMsg(r.error, 'Gagal membatalkan pengajuan izin sekolah.'));
    }
    return r.data;
  }

  async function prosesIzinSekolah(izinId, keputusan, catatan) {
    var r = await sb().rpc('proses_izin_sekolah', {
      p_izin_id: izinId,
      p_keputusan: keputusan,
      p_catatan: catatan || null
    });
    if (r.error) {
      if (isMissingIzinSchema(r.error)) throw new Error(IZIN_SCHEMA_ERR_MSG);
      throw new Error(errMsg(r.error, 'Gagal memproses persetujuan izin sekolah.'));
    }
    return r.data;
  }

  async function listIzinPembelajaran(filter) {
    filter = filter || {};
    var q = sb().from('izin_pembelajaran').select('*');
    if (filter.siswaId) q = q.eq('siswa_id', filter.siswaId);
    if (filter.guruId) q = q.eq('guru_id', filter.guruId);
    if (filter.kelasId) q = q.eq('kelas_id', filter.kelasId);
    if (filter.status) q = q.eq('status', filter.status);
    if (Array.isArray(filter.statuses) && filter.statuses.length) q = q.in('status', filter.statuses);
    if (filter.tanggal) q = q.eq('tanggal', filter.tanggal);
    if (filter.fromYmd) q = q.gte('tanggal', filter.fromYmd);
    if (filter.toYmd) q = q.lte('tanggal', filter.toYmd);
    var r = await q.order('tanggal', { ascending: false }).order('created_at', { ascending: false });
    if (r.error) {
      if (isMissingIzinSchema(r.error)) throw new Error(IZIN_SCHEMA_ERR_MSG);
      throw new Error(errMsg(r.error, 'Gagal memuat data izin pelajaran.'));
    }
    return r.data || [];
  }

  async function ajukanIzinPembelajaran(payload) {
    payload = payload || {};
    var r = await sb().rpc('ajukan_izin_pembelajaran', {
      p_mapel_id: payload.mapel_id,
      p_guru_id: payload.guru_id,
      p_tanggal: payload.tanggal,
      p_jam_pelajaran: payload.jam_pelajaran,
      p_alasan: payload.alasan,
      p_bukti_url: payload.bukti_url || null
    });
    if (r.error) {
      if (isMissingIzinSchema(r.error)) throw new Error(IZIN_SCHEMA_ERR_MSG);
      throw new Error(errMsg(r.error, 'Gagal mengirim pengajuan izin pelajaran.'));
    }
    return r.data;
  }

  async function batalkanIzinPembelajaran(izinId) {
    var r = await sb().rpc('batalkan_izin_pembelajaran', { p_izin_id: izinId });
    if (r.error) {
      if (isMissingIzinSchema(r.error)) throw new Error(IZIN_SCHEMA_ERR_MSG);
      throw new Error(errMsg(r.error, 'Gagal membatalkan pengajuan izin pelajaran.'));
    }
    return r.data;
  }

  async function prosesIzinPembelajaran(izinId, keputusan, catatan) {
    var r = await sb().rpc('proses_izin_pembelajaran', {
      p_izin_id: izinId,
      p_keputusan: keputusan,
      p_catatan: catatan || null
    });
    if (r.error) {
      if (isMissingIzinSchema(r.error)) throw new Error(IZIN_SCHEMA_ERR_MSG);
      throw new Error(errMsg(r.error, 'Gagal memproses persetujuan izin pelajaran.'));
    }
    return r.data;
  }

  function subscribeIzin(onEvent) {
    try {
      var client = sb();
      if (!client || typeof client.channel !== 'function') return null;
      var ch = client.channel('mupa-izin-sync-' + Date.now().toString(36))
        .on('postgres_changes', { event: '*', schema: 'public', table: 'izin_sekolah' }, function (payload) {
          if (typeof onEvent === 'function') onEvent('izin_sekolah', payload);
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'izin_pembelajaran' }, function (payload) {
          if (typeof onEvent === 'function') onEvent('izin_pembelajaran', payload);
        });
      if (typeof ch.subscribe === 'function') ch.subscribe();
      return function unsubscribe() {
        try {
          if (typeof client.removeChannel === 'function') client.removeChannel(ch);
          else if (typeof ch.unsubscribe === 'function') ch.unsubscribe();
        } catch (e) { /* abaikan cleanup channel */ }
      };
    } catch (e) {
      return null;
    }
  }

  window.DB = {
    errMsg: errMsg,
    // profiles / users
    listProfiles: listProfiles, listProfileVersions: listProfileVersions, getProfile: getProfile,
    updateProfile: updateProfile, createUser: createUser, deleteUser: deleteUser,
    validateProfilePhotoFile: validateProfilePhotoFile,
    saveOwnProfilePhoto: saveOwnProfilePhoto,
    subscribeProfiles: subscribeProfiles,
    // kelas / jurusan / mapel / wali kelas
    listKelas: listKelas, upsertKelas: upsertKelas, deleteKelas: deleteKelas,
    assignWaliKelas: assignWaliKelas, getMyWaliKelas: getMyWaliKelas,
    listJurusan: listJurusan, upsertJurusan: upsertJurusan, deleteJurusan: deleteJurusan,
    listMapel: listMapel, upsertMapel: upsertMapel, deleteMapel: deleteMapel,
    // informasi sekolah
    listInformasiSekolah: listInformasiSekolah,
    createInformasiSekolah: createInformasiSekolah,
    updateInformasiSekolah: updateInformasiSekolah,
    deleteInformasiSekolah: deleteInformasiSekolah,
    listMyInformasiReads: listMyInformasiReads,
    markInformasiRead: markInformasiRead,
    subscribeInformasiSekolah: subscribeInformasiSekolah,
    // izin siswa (izin sekolah & izin pelajaran)
    formatIzinStatusLabel: formatIzinStatusLabel,
    formatJenisIzinSekolahLabel: formatJenisIzinSekolahLabel,
    listGuruMapelForIzin: listGuruMapelForIzin,
    getWaliKelasStudents: getWaliKelasStudents,
    listIzinSekolah: listIzinSekolah,
    ajukanIzinSekolah: ajukanIzinSekolah,
    batalkanIzinSekolah: batalkanIzinSekolah,
    prosesIzinSekolah: prosesIzinSekolah,
    listIzinPembelajaran: listIzinPembelajaran,
    ajukanIzinPembelajaran: ajukanIzinPembelajaran,
    batalkanIzinPembelajaran: batalkanIzinPembelajaran,
    prosesIzinPembelajaran: prosesIzinPembelajaran,
    subscribeIzin: subscribeIzin,
    // settings
    getSettings: getSettings, updateSettings: updateSettings,
    getCachedSettings: getCachedSettings, getDefaultSchoolSettings: getDefaultSchoolSettings,
    validateSchoolLogoFile: validateSchoolLogoFile, subscribeSettings: subscribeSettings,
    // sesi
    createSession: createSession, listSessionsByGuru: listSessionsByGuru,
    listActiveSessions: listActiveSessions, closeSession: closeSession,
    listSessionsForKelas: listSessionsForKelas, randomToken: randomToken,
    // presensi
    submitPresensi: submitPresensi, getSessionAttendees: getSessionAttendees,
    listRecordsBySiswa: listRecordsBySiswa, listRecordsByTanggal: listRecordsByTanggal,
    listRecordsByRange: listRecordsByRange,
    // parkir
    createParkingTicket: createParkingTicket, listParkingTickets: listParkingTickets,
    checkoutParkingTicket: checkoutParkingTicket,
    // stats & log
    dashboardStats: dashboardStats, logActivity: logActivity
  };
})();
