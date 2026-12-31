/* ============================================================
 * dashboard-admin.js — Dashboard Admin/Kesiswaan.
 * Ringkasan statistik + manajemen pengguna, kelas, jurusan, mapel,
 * dan rekap presensi. Semua data lewat window.DB (satu pola).
 * ============================================================ */
(function () {
  'use strict';

  var U = window.UI;
  var state = { user: null, root: null, profiles: [], kelas: [], jurusan: [], mapel: [], informasi: [], informasiErr: '', izinSekolah: [], izinPelajaran: [], izinErr: '', todayRecs: [], settings: null, lastRekap: [] };
  var unsubIzinAdminRealtime = null;
  var isSavingInformasi = false;
  var isSavingIdentity = false;
  var isSavingLocation = false;
  var pendingSchoolLogoUrl = undefined;
  var adminGmap = null;
  var adminGmapMarker = null;
  var adminGmapCircle = null;
  var adminGmapInitPromise = null;
  var isSyncingProfiles = false;
  var activeModalUserId = null;
  var pendingProfileSyncIds = {};
  var lastProfileSyncCheckAt = 0;
  var unsubProfilesRealtime = null;
  var profileBroadcastCh = null;
  var profileSyncTimer = null;
  var syncHooksBound = false;

  document.addEventListener('DOMContentLoaded', function () {
    window.Layout.mount(function (ctx) {
      state.user = ctx.user;
      state.root = ctx.root;
      renderAll();
    });
  });

  function renderAll() {
    state.root.innerHTML =
      section('ringkasan', 'Ringkasan', statCardsHtml(), true) +
      section('pengguna', 'Manajemen Pengguna', usersSectionHtml(), true) +
      section('jurusan', 'Master Data Jurusan', jurusanSectionHtml(), true) +
      section('kelas', 'Data Kelas', kelasSectionHtml(), true) +
      section('mapel', 'Mata Pelajaran', mapelSectionHtml(), true) +
      section('informasi', 'Informasi Sekolah', informasiSectionHtml(), true) +
      section('izin', 'Data Izin', izinSectionHtml(), true) +
      section('pengaturan', 'Pengaturan Sekolah', pengaturanSectionHtml(), true) +
      section('rekap', 'Rekap Presensi', rekapSectionHtml(), false);
    bindAll();
    bindProfileSyncHooks();
    if (window.Layout && typeof window.Layout.setMobileViewHandler === 'function') {
      window.Layout.setMobileViewHandler(applyAdminMobileView);
    }
    refreshAll();
    if (window.innerWidth >= 1024 && location.hash) {
      var target = document.getElementById(location.hash.slice(1));
      if (target) setTimeout(function () { target.scrollIntoView({ behavior: 'smooth' }); }, 80);
    }
  }

  function applyAdminMobileView(viewKey) {
    if (!state.root) return;
    var sections = state.root.querySelectorAll(':scope > section[id]');
    if (!sections || !sections.length) return;
    var targetKey = viewKey || 'ringkasan';
    var hasMatch = false;
    for (var i = 0; i < sections.length; i++) {
      if (sections[i].id === targetKey) { hasMatch = true; break; }
    }
    if (!hasMatch) targetKey = 'ringkasan';
    for (var j = 0; j < sections.length; j++) {
      sections[j].classList.toggle('mupa-mobile-view-hidden', sections[j].id !== targetKey);
    }
    if (targetKey === 'pengaturan' && adminGmap && window.google && window.google.maps && window.google.maps.event) {
      setTimeout(function () {
        try {
          window.google.maps.event.trigger(adminGmap, 'resize');
          if (adminGmapMarker && adminGmapMarker.getPosition) {
            adminGmap.setCenter(adminGmapMarker.getPosition());
          }
        } catch (e) { /* abaikan */ }
      }, 60);
    }
  }

  // ---------- Bantuan render ----------
  function section(id, title, inner, noPrint) {
    return '<section id="' + id + '" class="mupa-card p-4 sm:p-6 scroll-mt-4' + (noPrint ? ' mupa-no-print' : ' mupa-print-full') + '">' +
      '<h2 class="text-lg font-bold text-slate-800 mb-4">' + title + '</h2>' + inner + '</section>';
  }
  function card(title, valueId, tone, sub) {
    var tones = {
      navy: 'from-navy-600 to-navy-700', green: 'from-emerald-500 to-emerald-600',
      amber: 'from-amber-500 to-amber-600', rose: 'from-rose-500 to-rose-600',
      sky: 'from-sky-500 to-sky-600', slate: 'from-slate-500 to-slate-600'
    };
    return '<div class="mupa-card p-4 bg-gradient-to-br ' + (tones[tone] || tones.navy) + ' text-white">' +
      '<p class="text-xs uppercase tracking-wide opacity-80">' + U.esc(title) + '</p>' +
      '<p id="' + valueId + '" class="text-3xl font-bold mt-1">—</p>' +
      (sub ? '<p class="text-xs opacity-80 mt-1">' + U.esc(sub) + '</p>' : '') + '</div>';
  }
  function statCardsHtml() {
    return '<div class="grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">' +
      card('Total Siswa', 'stat-siswa', 'navy') +
      card('Total Guru', 'stat-guru', 'sky') +
      card('Total Kelas', 'stat-kelas', 'slate') +
      card('Total Jurusan', 'stat-jurusan', 'amber') +
      card('Total Mapel', 'stat-mapel', 'rose') +
      card('Presensi Hari Ini', 'stat-presensi', 'green') +
      '</div>' +
      '<div class="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 mt-3 sm:mt-4">' +
      card('Hadir', 'stat-hadir', 'green') +
      card('Izin', 'stat-izin', 'sky') +
      card('Sakit', 'stat-sakit', 'amber') +
      card('Alpa', 'stat-alpa', 'rose') +
      '</div>';
  }
  function setStat(id, val) {
    var el = document.getElementById(id);
    if (el) el.textContent = val;
  }
  // ---------- SECTION: Manajemen Pengguna ----------
  function usersSectionHtml() {
    return '' +
      '<div class="flex flex-wrap items-center gap-2 mb-4">' +
      btn('btn-tambah-siswa', 'Tambah Siswa', 'primary', 'plus') +
      btn('btn-tambah-guru', 'Tambah Guru', 'sky', 'plus') +
      btn('btn-import-excel', 'Import Excel', 'amber', 'upload') +
      '<div class="ml-auto flex flex-wrap items-center gap-2 w-full sm:w-auto">' +
      '<input id="user-search" type="search" placeholder="Cari nama / NIS / kelas…" class="mupa-input min-w-0 flex-1 sm:w-64 px-3 py-2 rounded-lg border border-slate-300 text-sm">' +
      '<select id="user-filter-role" class="mupa-input px-3 py-2 rounded-lg border border-slate-300 text-sm">' +
      '<option value="">Semua Role</option><option value="siswa">Siswa</option><option value="guru">Guru</option>' +
      '</select>' +
      '<select id="user-filter-kelas" class="mupa-input px-3 py-2 rounded-lg border border-slate-300 text-sm"><option value="">Semua Kelas</option></select>' +
      '</div>' +
      '</div>' +
      '<div class="mupa-table-wrap mupa-scroll"><table class="mupa-table"><thead><tr>' +
      '<th>Foto</th><th>Nama</th><th>NIS/NIP</th><th>Role</th><th>Kelas / Mapel</th><th>Status</th><th>Aksi</th>' +
      '</tr></thead><tbody id="users-tbody"><tr><td colspan="7" class="text-center text-slate-400 py-6">Memuat…</td></tr></tbody></table></div>';
  }

  // ---------- SECTION: Master Data Jurusan ----------
  function jurusanSectionHtml() {
    return '<div>' +
      '<div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">' +
      '<div>' +
      '<p class="text-sm text-slate-500">Kelola kompetensi keahlian / jurusan resmi SMK Muhammadiyah Pakem.</p>' +
      '</div>' +
      btn('btn-tambah-jurusan', 'Tambah Jurusan', 'primary', 'plus') +
      '</div>' +
      '<div class="mupa-table-wrap mupa-scroll"><table class="mupa-table"><thead><tr>' +
      '<th>Kode</th><th>Nama Jurusan</th><th>Status</th><th>Aksi</th>' +
      '</tr></thead><tbody id="jurusan-tbody"><tr><td colspan="4" class="text-center text-slate-400 py-6">Memuat…</td></tr></tbody></table></div>' +
      '</div>';
  }

  // ---------- SECTION: Data Kelas ----------
  function kelasSectionHtml() {
    return '<div>' +
      '<div class="flex items-center justify-between mb-3"><h3 class="font-semibold text-slate-700">Daftar Kelas</h3>' +
      btn('btn-tambah-kelas', 'Tambah Kelas', 'primary', 'plus') + '</div>' +
      '<div class="mupa-table-wrap mupa-scroll"><table class="mupa-table"><thead><tr><th>Nama</th><th>Tingkat</th><th>Jurusan</th><th>Wali Kelas</th><th>Aksi</th></tr></thead>' +
      '<tbody id="kelas-tbody"><tr><td colspan="5" class="text-center text-slate-400 py-6">Memuat…</td></tr></tbody></table></div>' +
      '</div>';
  }

  // ---------- SECTION: Mata Pelajaran ----------
  function mapelSectionHtml() {
    return '<div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-3">' +
      '<p class="text-sm text-slate-500">Kelola mata pelajaran Umum dan Kejuruan, serta kaitkan ke guru pengampu.</p>' +
      '<div class="flex flex-wrap items-center gap-2">' +
      '<select id="filter-mapel-kategori" class="mupa-input px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium">' +
      '<option value="">Semua Kategori</option>' +
      '<option value="umum">A. Mata Pelajaran Umum</option>' +
      '<option value="kejuruan">B. Mata Pelajaran Kejuruan</option>' +
      '</select>' +
      btn('btn-tambah-mapel', 'Tambah Mapel', 'primary', 'plus') +
      '</div>' +
      '</div>' +
      '<div class="mupa-table-wrap mupa-scroll"><table class="mupa-table"><thead><tr><th>Kode</th><th>Nama Mata Pelajaran</th><th>Kategori</th><th>Jurusan</th><th>Aksi</th></tr></thead>' +
      '<tbody id="mapel-tbody"><tr><td colspan="5" class="text-center text-slate-400 py-6">Memuat…</td></tr></tbody></table></div>';
  }

  // ---------- SECTION: Informasi Sekolah ----------
  function informasiSectionHtml() {
    return '<div>' +
      '<div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">' +
      '<div>' +
      '<p class="text-sm text-slate-500">Buat dan terbitkan pengumuman sekolah untuk seluruh siswa atau kelas tertentu.</p>' +
      '</div>' +
      btn('btn-tambah-informasi', 'Buat Informasi', 'primary', 'plus') +
      '</div>' +
      '<div class="mupa-table-wrap mupa-scroll"><table class="mupa-table"><thead><tr>' +
      '<th>Judul &amp; Isi Informasi</th><th>Sasaran Penerima</th><th>Dibuat</th><th>Dipublikasikan</th><th>Aksi</th>' +
      '</tr></thead><tbody id="informasi-tbody"><tr><td colspan="5" class="text-center text-slate-400 py-6">Memuat…</td></tr></tbody></table></div>' +
      '</div>';
  }

  // ---------- SECTION: Data Izin (Monitoring & Rekap Admin) ----------
  function izinSectionHtml() {
    return '<div>' +
      '<div class="flex flex-wrap items-center justify-between gap-3 mb-3">' +
      '<p class="text-sm text-slate-500">Pemantauan seluruh pengajuan Izin Sekolah dan Izin Pelajaran beserta keputusan Wali Kelas / Guru Pengampu (khusus rekap &amp; monitoring).</p>' +
      '</div>' +
      '<div id="izin-admin-summary" class="flex flex-wrap gap-2 mb-4 text-xs"></div>' +
      '<div class="flex flex-wrap items-center gap-2 mb-4">' +
      '<input id="izin-filter-search" type="search" placeholder="Cari nama siswa, alasan, atau penyetuju…" class="mupa-input min-w-0 flex-1 sm:w-64 px-3 py-2 rounded-lg border border-slate-300 text-sm">' +
      '<select id="izin-filter-kategori" class="mupa-input px-3 py-2 rounded-lg border border-slate-300 text-sm">' +
      '<option value="">Semua Jenis</option>' +
      '<option value="sekolah">Izin Sekolah</option>' +
      '<option value="pelajaran">Izin Pelajaran</option>' +
      '</select>' +
      '<select id="izin-filter-kelas" class="mupa-input px-3 py-2 rounded-lg border border-slate-300 text-sm"><option value="">Semua Kelas</option></select>' +
      '<select id="izin-filter-status" class="mupa-input px-3 py-2 rounded-lg border border-slate-300 text-sm">' +
      '<option value="">Semua Status</option>' +
      '<option value="menunggu">Menunggu Persetujuan</option>' +
      '<option value="disetujui">Disetujui</option>' +
      '<option value="ditolak">Ditolak</option>' +
      '<option value="dibatalkan">Dibatalkan</option>' +
      '</select>' +
      '</div>' +
      '<div class="mupa-table-wrap mupa-scroll"><table class="mupa-table"><thead><tr>' +
      '<th>Nama Siswa &amp; Kelas</th><th>Jenis Izin</th><th>Alasan</th><th>Tanggal &amp; Waktu</th><th>Pemberi Persetujuan</th><th>Status</th><th>Catatan Keputusan</th>' +
      '</tr></thead><tbody id="izin-admin-tbody"><tr><td colspan="7" class="text-center text-slate-400 py-6">Memuat…</td></tr></tbody></table></div>' +
      '</div>';
  }

  // ---------- SECTION: Pengaturan Sekolah (Identitas + Lokasi & Geofence) ----------
  function pengaturanSectionHtml() {
    return '<div class="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">' +
      '<div class="p-4 sm:p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-4">' +
      '<div>' +
      '<h3 class="text-base font-bold text-slate-800">Identitas Sekolah</h3>' +
      '<p class="text-xs text-slate-500 mt-0.5">Nama dan logo tampil konsisten pada Dashboard Admin, Guru, dan Siswa.</p>' +
      '</div>' +
      '<div>' +
      '<label for="set-school-name" class="block text-sm font-medium text-slate-700 mb-1">Nama Sekolah</label>' +
      '<input id="set-school-name" type="text" required placeholder="Contoh: SMKS Muhammadiyah Pakem" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white">' +
      '</div>' +
      '<div>' +
      '<span class="block text-sm font-medium text-slate-700 mb-2">Foto / Logo Sekolah</span>' +
      '<div class="flex flex-col sm:flex-row sm:items-center gap-4">' +
      '<div class="w-20 h-20 rounded-xl bg-navy-800 border border-slate-200 p-2 flex items-center justify-center shrink-0 overflow-hidden">' +
      '<img id="set-school-logo-preview" src="/assets/logo1.png" alt="Preview Logo Sekolah" class="w-full h-full object-contain" style="object-fit:contain;">' +
      '</div>' +
      '<div class="space-y-2 flex-1 min-w-0">' +
      '<input id="set-school-logo-input" type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" class="sr-only">' +
      '<div class="flex flex-wrap items-center gap-2">' +
      '<button type="button" id="btn-pick-school-logo" class="px-3 py-2 rounded-lg text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100 transition">Pilih Gambar Logo</button>' +
      '<button type="button" id="btn-reset-school-logo" class="px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 hover:bg-slate-200 transition">Reset Logo Default</button>' +
      '</div>' +
      '<p id="set-logo-filename" class="text-xs text-slate-500">Format: JPG, JPEG, PNG &bull; Maksimal 3 MB</p>' +
      '<div id="set-logo-error" class="hidden rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700 font-medium"></div>' +
      '</div>' +
      '</div>' +
      '</div>' +
      '<div class="pt-2 flex justify-end">' +
      '<button type="button" id="btn-save-school-identity" class="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-navy-600 hover:bg-navy-700 transition">Simpan Identitas</button>' +
      '</div>' +
      '</div>' +
      '<div class="p-4 sm:p-5 rounded-xl bg-slate-50 border border-slate-200 space-y-4">' +
      '<div>' +
      '<h3 class="text-base font-bold text-slate-800">Lokasi &amp; Radius Presensi Sekolah</h3>' +
      '<p class="text-xs text-slate-500 mt-0.5">Klik peta atau geser marker untuk memilih titik sekolah. Radius tidak berubah otomatis saat lokasi digeser.</p>' +
      '</div>' +
      '<div id="admin-school-map" class="w-full h-[300px] sm:h-[340px] rounded-xl border border-slate-300 overflow-hidden bg-slate-100 flex items-center justify-center">' +
      '<p class="text-xs text-slate-500">Memuat peta lokasi sekolah…</p>' +
      '</div>' +
      '<p id="admin-gmaps-note" class="text-xs text-slate-500 hidden"></p>' +
      '<div class="grid grid-cols-1 sm:grid-cols-3 gap-3">' +
      '<div>' +
      '<label for="set-school-lat" class="block text-xs font-medium text-slate-700 mb-1">Latitude</label>' +
      '<input id="set-school-lat" type="number" step="0.0000001" min="-90" max="90" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono bg-white">' +
      '</div>' +
      '<div>' +
      '<label for="set-school-lng" class="block text-xs font-medium text-slate-700 mb-1">Longitude</label>' +
      '<input id="set-school-lng" type="number" step="0.0000001" min="-180" max="180" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono bg-white">' +
      '</div>' +
      '<div>' +
      '<label for="set-school-radius" class="block text-xs font-medium text-slate-700 mb-1">Radius Geofence (m)</label>' +
      '<input id="set-school-radius" type="number" step="5" min="10" max="10000" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono bg-white">' +
      '</div>' +
      '</div>' +
      '<div class="pt-1 flex flex-wrap items-center justify-between gap-2">' +
      '<button type="button" id="btn-reset-school-location" class="px-3 py-2 rounded-lg text-xs font-semibold text-slate-600 bg-white border border-slate-300 hover:bg-slate-100 transition">Koordinat Awal</button>' +
      '<button type="button" id="btn-save-school-location" class="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 transition">Simpan Lokasi</button>' +
      '</div>' +
      '</div>' +
      '</div>';
  }

  // ---------- SECTION: Rekap Presensi ----------
  function rekapSectionHtml() {
    return '<div class="flex flex-wrap items-end gap-3 mb-4 mupa-no-print">' +
      '<div><label class="block text-xs text-slate-500 mb-1">Kelas</label>' +
      '<select id="rekap-kelas" class="mupa-input px-3 py-2 rounded-lg border border-slate-300 text-sm"><option value="">Semua Kelas</option></select></div>' +
      '<div><label class="block text-xs text-slate-500 mb-1">Tanggal</label>' +
      '<input id="rekap-tanggal" type="date" class="mupa-input px-3 py-2 rounded-lg border border-slate-300 text-sm"></div>' +
      '<div><label class="block text-xs text-slate-500 mb-1">Dari (bulanan)</label>' +
      '<input id="rekap-from" type="date" class="mupa-input px-3 py-2 rounded-lg border border-slate-300 text-sm"></div>' +
      '<div><label class="block text-xs text-slate-500 mb-1">Sampai</label>' +
      '<input id="rekap-to" type="date" class="mupa-input px-3 py-2 rounded-lg border border-slate-300 text-sm"></div>' +
      btn('btn-rekap-harian', 'Rekap Harian', 'primary', 'chart') +
      btn('btn-rekap-bulanan', 'Rekap Bulanan', 'sky', 'chart') +
      btn('btn-rekap-csv', 'Export CSV', 'amber', 'upload') +
      btn('btn-rekap-cetak', 'Cetak', 'slate', 'print') +
      '</div>' +
      '<div id="rekap-summary" class="flex flex-wrap gap-2 mb-3 text-sm"></div>' +
      '<div class="mupa-table-wrap mupa-scroll"><table class="mupa-table"><thead><tr>' +
      '<th>No</th><th>Nama</th><th>NIS</th><th>Kelas</th><th>Jurusan</th><th>Tanggal</th><th>Waktu</th><th>Status</th>' +
      '</tr></thead><tbody id="rekap-tbody"><tr><td colspan="8" class="text-center text-slate-400 py-6">Pilih filter lalu tekan Rekap.</td></tr></tbody></table></div>';
  }

  // ---------- Tombol kecil ----------
  function btn(id, label, tone, iconName) {
    var tones = {
      primary: 'bg-navy-600 hover:bg-navy-700', sky: 'bg-sky-600 hover:bg-sky-700',
      amber: 'bg-amber-500 hover:bg-amber-600', slate: 'bg-slate-600 hover:bg-slate-700'
    };
    return '<button id="' + id + '" class="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-white text-sm font-semibold ' +
      (tones[tone] || tones.primary) + '">' + window.Layout.icon(iconName || 'plus') + label + '</button>';
  }




  async function loadProfilesWithPhotoResilience() {
    try {
      return await window.DB.listProfiles();
    } catch (primaryErr) {
      if (!window.DB || typeof window.DB.listProfiles !== 'function') throw primaryErr;
      var metaRows = await window.DB.listProfiles({ includePhoto: false });
      if (!Array.isArray(metaRows) || metaRows.length === 0) return metaRows || [];
      var hydratedById = {};
      var chunkSize = 40;
      for (var i = 0; i < metaRows.length; i += chunkSize) {
        var chunkIds = metaRows.slice(i, i + chunkSize).map(function (r) { return r.id; }).filter(Boolean);
        if (!chunkIds.length) continue;
        try {
          var chunkRows = await window.DB.listProfiles({ ids: chunkIds });
          (chunkRows || []).forEach(function (cr) {
            if (cr && cr.id) hydratedById[cr.id] = cr;
          });
        } catch (chunkErr) {
          console.warn('[Admin] Gagal memuat sebagian batch foto profil:', chunkErr && chunkErr.message);
        }
      }
      return metaRows.map(function (mr) { return hydratedById[mr.id] || mr; });
    }
  }

  function updateProfileStatsCounters() {
    setStat('stat-siswa', state.profiles.filter(function (p) { return p.role === 'siswa'; }).length);
    setStat('stat-guru', state.profiles.filter(function (p) { return p.role === 'guru'; }).length);
  }

  function patchProfileAvatarDom(profile) {
    if (!profile || !profile.id) return;
    var targetId = String(profile.id);
    Array.prototype.forEach.call(document.querySelectorAll('[data-table-avatar-uid]'), function (el) {
      if (el.getAttribute('data-table-avatar-uid') === targetId) {
        el.innerHTML = U.avatarImg(profile, 36);
      }
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-modal-avatar-uid]'), function (el) {
      if (el.getAttribute('data-modal-avatar-uid') === targetId) {
        el.innerHTML = U.avatarImg(profile, 52);
      }
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-detail-avatar-uid]'), function (el) {
      if (el.getAttribute('data-detail-avatar-uid') === targetId) {
        el.innerHTML = U.avatarImg(profile, 96);
      }
    });
    if (state.user && String(state.user.id) === targetId) {
      state.user.photo_url = profile.photo_url;
      if (profile.updated_at) state.user.updated_at = profile.updated_at;
      var topbarAvatar = document.getElementById('user-avatar');
      if (topbarAvatar) topbarAvatar.innerHTML = U.avatarImg(state.user, 40);
      if (window.Layout && typeof window.Layout.syncSidebarAvatar === 'function') {
        window.Layout.syncSidebarAvatar('admin-sidebar-avatar', state.user);
      }
    }
  }

  function sameArray(a, b) {
    var arrA = Array.isArray(a) ? a : [];
    var arrB = Array.isArray(b) ? b : [];
    if (arrA.length !== arrB.length) return false;
    for (var i = 0; i < arrA.length; i++) {
      if (String(arrA[i]) !== String(arrB[i])) return false;
    }
    return true;
  }

  function applyUpdatedProfileRow(fresh) {
    if (!fresh || !fresh.id) return false;
    var targetId = String(fresh.id);
    var idx = -1;
    for (var i = 0; i < state.profiles.length; i++) {
      if (state.profiles[i] && String(state.profiles[i].id) === targetId) {
        idx = i;
        break;
      }
    }
    if (idx === -1) {
      state.profiles.push(fresh);
      state.profiles.sort(function (a, b) { return String(a.nama || '').localeCompare(String(b.nama || '')); });
      updateProfileStatsCounters();
      renderUsers();
      renderKelas();
      if (activeModalUserId === targetId) patchProfileAvatarDom(fresh);
      return true;
    }

    var prev = state.profiles[idx];
    var photoChanged = String(prev.photo_url || '') !== String(fresh.photo_url || '') ||
      String(prev.updated_at || '') !== String(fresh.updated_at || '');
    var metaChanged =
      String(prev.nama || '') !== String(fresh.nama || '') ||
      String(prev.role || '') !== String(fresh.role || '') ||
      String(prev.nis || '') !== String(fresh.nis || '') ||
      String(prev.kelas || '') !== String(fresh.kelas || '') ||
      String(prev.jurusan || '') !== String(fresh.jurusan || '') ||
      String(prev.status || '') !== String(fresh.status || '') ||
      !sameArray(prev.subject_ids, fresh.subject_ids);

    if (!photoChanged && !metaChanged) return false;
    state.profiles[idx] = Object.assign({}, prev, fresh);

    if (metaChanged) {
      updateProfileStatsCounters();
      renderUsers();
      renderKelas();
    }
    if (photoChanged || metaChanged) {
      patchProfileAvatarDom(state.profiles[idx]);
    }
    return true;
  }

  async function syncSingleProfile(uid) {
    if (!uid || !window.DB || typeof window.DB.getProfile !== 'function') return;
    var key = String(uid);
    if (pendingProfileSyncIds[key]) return pendingProfileSyncIds[key];
    pendingProfileSyncIds[key] = (async function () {
      try {
        var fresh = await window.DB.getProfile(key);
        if (fresh && fresh.id) {
          applyUpdatedProfileRow(fresh);
        }
      } catch (e) {
        // Sinkronisasi latar belakang bersifat silent agar tidak mengganggu Admin
      } finally {
        delete pendingProfileSyncIds[key];
      }
    })();
    return pendingProfileSyncIds[key];
  }

  async function syncProfilesDelta(force) {
    if (isSyncingProfiles || !window.DB) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    var now = Date.now();
    if (!force && now - lastProfileSyncCheckAt < 2000) return;
    lastProfileSyncCheckAt = now;
    isSyncingProfiles = true;

    try {
      if (typeof window.DB.listProfileVersions === 'function' && typeof window.DB.listProfiles === 'function') {
        var versions = await window.DB.listProfileVersions();
        if (!Array.isArray(versions)) return;

        var existingById = {};
        state.profiles.forEach(function (p) {
          if (p && p.id) existingById[String(p.id)] = p;
        });

        var versionIdSet = {};
        var changedIds = [];
        versions.forEach(function (v) {
          if (!v || !v.id) return;
          var vid = String(v.id);
          versionIdSet[vid] = true;
          var cur = existingById[vid];
          if (!cur || String(cur.updated_at || '') !== String(v.updated_at || '')) {
            changedIds.push(vid);
          }
        });

        var hasRemoved = state.profiles.some(function (p) {
          return p && p.id && !versionIdSet[String(p.id)];
        });
        if (hasRemoved) {
          state.profiles = state.profiles.filter(function (p) {
            return p && p.id && versionIdSet[String(p.id)];
          });
          updateProfileStatsCounters();
          renderUsers();
          renderKelas();
        }

        if (changedIds.length > 0) {
          var chunkSize = 40;
          for (var i = 0; i < changedIds.length; i += chunkSize) {
            var batch = changedIds.slice(i, i + chunkSize);
            var rows = await window.DB.listProfiles({ ids: batch });
            (rows || []).forEach(function (row) {
              applyUpdatedProfileRow(row);
            });
          }
        }
      } else if (typeof window.DB.listProfiles === 'function') {
        var allRows = await loadProfilesWithPhotoResilience();
        if (!Array.isArray(allRows)) return;
        allRows.forEach(function (row) {
          applyUpdatedProfileRow(row);
        });
      }
    } catch (e) {
      // Abaikan error sementara pada sinkronisasi latar belakang
    } finally {
      isSyncingProfiles = false;
    }
  }

  function cleanupProfileSync() {
    if (unsubProfilesRealtime) {
      try { unsubProfilesRealtime(); } catch (e) { /* abaikan */ }
      unsubProfilesRealtime = null;
    }
    if (profileBroadcastCh) {
      try { profileBroadcastCh.close(); } catch (e) { /* abaikan */ }
      profileBroadcastCh = null;
    }
    if (profileSyncTimer) {
      if (typeof clearInterval === 'function') clearInterval(profileSyncTimer);
      profileSyncTimer = null;
    }
  }

  function bindProfileSyncHooks() {
    if (syncHooksBound) return;
    syncHooksBound = true;

    if (window.DB && typeof window.DB.subscribeProfiles === 'function') {
      unsubProfilesRealtime = window.DB.subscribeProfiles(function (payload) {
        if (!payload) return;
        var ev = String(payload.eventType || payload.event || '').toUpperCase();
        var rowNew = payload.new;
        var rowOld = payload.old;
        if (ev === 'DELETE' && rowOld && rowOld.id) {
          var delId = String(rowOld.id);
          state.profiles = state.profiles.filter(function (p) { return p && String(p.id) !== delId; });
          updateProfileStatsCounters();
          renderUsers();
          renderKelas();
          return;
        }
        if (rowNew && rowNew.id) {
          syncSingleProfile(rowNew.id);
        } else {
          syncProfilesDelta(true);
        }
      });
    }

    try {
      if (typeof BroadcastChannel === 'function') {
        profileBroadcastCh = new BroadcastChannel('mupa-profile-sync');
        profileBroadcastCh.addEventListener('message', function (ev) {
          var msg = ev && ev.data;
          if (!msg || msg.type !== 'profile-photo-updated') return;
          if (msg.uid) {
            syncSingleProfile(msg.uid);
          } else {
            syncProfilesDelta(true);
          }
        });
      }
    } catch (e) { /* abaikan bila BroadcastChannel tidak tersedia */ }

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('mupa:profile-photo-updated', function (ev) {
        var d = ev && ev.detail;
        if (!d || !d.uid) return;
        var found = findGuruById(d.uid);
        if (found) {
          applyUpdatedProfileRow(Object.assign({}, found, {
            photo_url: d.photo_url,
            updated_at: d.updated_at || found.updated_at || new Date().toISOString()
          }));
        } else if (state.user && String(state.user.id) === String(d.uid)) {
          state.user.photo_url = d.photo_url;
          if (d.updated_at) state.user.updated_at = d.updated_at;
        }
      });
      window.addEventListener('focus', function () { syncProfilesDelta(false); });
      window.addEventListener('online', function () { syncProfilesDelta(true); });
      window.addEventListener('beforeunload', cleanupProfileSync);
    }

    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') syncProfilesDelta(false);
      });
    }
    if (window.DB && typeof window.DB.subscribeIzin === 'function') {
      if (typeof unsubIzinAdminRealtime === 'function') unsubIzinAdminRealtime();
      unsubIzinAdminRealtime = window.DB.subscribeIzin(function () {
        refreshIzinAdminOnly(true);
      });
    }
    if (typeof setInterval === 'function') {
      profileSyncTimer = setInterval(function () {
        if (typeof document === 'undefined' || document.visibilityState === 'visible') {
          syncProfilesDelta(false);
        }
      }, 15000);
    }
  }

  // ---------- Memuat data dari DB (satu pola) ----------
  async function refreshAll() {
    U.showLoading('Memuat data…');
    try {
      var today = U.localYMD();

      // Muat setiap data secara independen tanpa query ganda
      var profiles = [], kelas = [], jurusan = [], mapel = [], informasi = [], izinSekolah = [], izinPelajaran = [], todayRecs = [], schoolSettings = null;
      state.informasiErr = '';
      state.izinErr = '';

      try { profiles = await loadProfilesWithPhotoResilience(); } catch (e) { U.toast('Gagal memuat daftar pengguna: ' + e.message, 'error'); }
      try { kelas = await window.DB.listKelas(); } catch (e) { U.toast('Gagal memuat daftar kelas: ' + e.message, 'error'); }
      try { jurusan = await window.DB.listJurusan(); } catch (e) { U.toast('Gagal memuat daftar jurusan: ' + e.message, 'error'); }
      try { mapel = await window.DB.listMapel(); } catch (e) { U.toast('Gagal memuat daftar mata pelajaran: ' + e.message, 'error'); }
      try {
        if (typeof window.DB.getSettings === 'function') {
          schoolSettings = await window.DB.getSettings();
        }
      } catch (e) {
        if (typeof window.DB.getCachedSettings === 'function') {
          schoolSettings = window.DB.getCachedSettings();
        }
      }
      try {
        if (typeof window.DB.listInformasiSekolah === 'function') {
          informasi = await window.DB.listInformasiSekolah();
        }
      } catch (e) {
        state.informasiErr = (e && e.message) || 'Gagal memuat informasi sekolah.';
      }
      try {
        if (typeof window.DB.listIzinSekolah === 'function' && typeof window.DB.listIzinPembelajaran === 'function') {
          var izRes = await Promise.all([
            window.DB.listIzinSekolah(),
            window.DB.listIzinPembelajaran()
          ]);
          izinSekolah = Array.isArray(izRes[0]) ? izRes[0] : [];
          izinPelajaran = Array.isArray(izRes[1]) ? izRes[1] : [];
        }
      } catch (e) {
        state.izinErr = (e && e.message) || 'Gagal memuat data izin siswa.';
      }
      try { todayRecs = await window.DB.listRecordsByTanggal(today); } catch (e) { U.toast('Gagal memuat presensi hari ini: ' + e.message, 'error'); }

      state.profiles = profiles;
      state.kelas = kelas;
      state.jurusan = jurusan;
      state.mapel = mapel;
      state.informasi = informasi;
      state.izinSekolah = izinSekolah;
      state.izinPelajaran = izinPelajaran;
      state.todayRecs = todayRecs;
      if (schoolSettings) {
        state.settings = schoolSettings;
        if (window.Layout && typeof window.Layout.applySchoolBranding === 'function') {
          window.Layout.applySchoolBranding(schoolSettings);
        }
      }

      // Hitung statistik secara akurat dan real-time dari data database yang dimuat
      var activeJurusanCount = state.jurusan.filter(function (j) { return (j.status || 'aktif') === 'aktif'; }).length;
      var activeMapelCount = state.mapel.filter(function (m) { return (m.status || 'aktif') === 'aktif'; }).length;
      var totalKelasCount = state.kelas.length;
      var totalSiswaCount = state.profiles.filter(function (p) { return p.role === 'siswa'; }).length;
      var totalGuruCount = state.profiles.filter(function (p) { return p.role === 'guru'; }).length;

      setStat('stat-siswa', totalSiswaCount);
      setStat('stat-guru', totalGuruCount);
      setStat('stat-kelas', totalKelasCount);
      setStat('stat-jurusan', activeJurusanCount);
      setStat('stat-mapel', activeMapelCount);
      setStat('stat-presensi', todayRecs.length);
      setStat('stat-hadir', todayRecs.filter(function (x) { return x.status === 'hadir'; }).length);
      setStat('stat-izin', computeTodayIzinTotal(todayRecs, izinSekolah, today));
      setStat('stat-sakit', todayRecs.filter(function (x) { return x.status === 'sakit'; }).length);
      setStat('stat-alpa', todayRecs.filter(function (x) { return x.status === 'alpa'; }).length);

      fillKelasSelects();
      renderUsers(); renderKelas(); renderJurusan(); renderMapel(); renderInformasi(); renderIzinAdmin(); renderSchoolSettings();
      var rt = document.getElementById('rekap-tanggal'); if (rt) rt.value = today;
    } catch (e) {
      U.toast(e.message || 'Gagal memuat data.', 'error');
    } finally {
      U.hideLoading();
    }
  }

  function fillKelasSelects() {
    var opts = state.kelas.map(function (k) { return '<option value="' + U.esc(k.nama) + '">' + U.esc(k.nama) + '</option>'; }).join('');
    ['user-filter-kelas', 'rekap-kelas', 'izin-filter-kelas'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el) el.innerHTML = '<option value="">Semua Kelas</option>' + opts;
    });
  }

  function resolveKelasName(val) {
    if (!val) return '';
    var found = state.kelas.find(function (k) { return k.id === val || k.nama === val; });
    return found ? found.nama : val;
  }

  function currentFilteredUsers() {
    var q = (document.getElementById('user-search').value || '').trim().toLowerCase();
    var role = document.getElementById('user-filter-role').value;
    var kelas = document.getElementById('user-filter-kelas').value;
    return state.profiles.filter(function (p) {
      if (role && p.role !== role) return false;
      if (kelas && resolveKelasName(p.kelas) !== kelas) return false;
      if (q) {
        var hay = (p.nama + ' ' + (p.nis || '') + ' ' + resolveKelasName(p.kelas) + ' ' + (p.jurusan || '')).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });
  }

  function statusAktif(s) {
    return s === 'aktif'
      ? '<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">Aktif</span>'
      : '<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-200 text-slate-600">Nonaktif</span>';
  }
  function emptyRow(cols, msg) {
    return '<tr><td colspan="' + cols + '" class="text-center text-slate-400 py-6">' + U.esc(msg) + '</td></tr>';
  }

  function formatGuruMapel(p) {
    var ids = Array.isArray(p.subject_ids) ? p.subject_ids : [];
    if (!ids.length) return '<span class="text-slate-400 italic text-xs">Belum ada mapel</span>';
    var mapById = {};
    state.mapel.forEach(function (m) { mapById[m.id] = m.nama; });
    var names = ids.map(function (id) { return mapById[id] || id; });
    if (names.length <= 2) return U.esc(names.join(', '));
    return U.esc(names.slice(0, 2).join(', ')) + ' <span class="text-xs text-slate-500 font-semibold">(+' + (names.length - 2) + ')</span>';
  }

  function findWaliKelasByGuru(guruId) {
    if (!guruId) return null;
    return state.kelas.find(function (k) {
      return k && k.wali_kelas_id && String(k.wali_kelas_id) === String(guruId);
    }) || null;
  }

  function findGuruById(guruId) {
    if (!guruId) return null;
    return state.profiles.find(function (p) {
      return p && String(p.id) === String(guruId);
    }) || null;
  }

  function renderUsers() {
    var tb = document.getElementById('users-tbody');
    var list = currentFilteredUsers();
    if (!list.length) { tb.innerHTML = emptyRow(7, 'Tidak ada pengguna yang cocok.'); return; }
    var selfId = state.user && state.user.id;
    tb.innerHTML = list.map(function (p) {
      var isProtectedAdmin = (p.role === 'admin') || (selfId && p.id === selfId);
      var waliRow = p.role === 'guru' ? findWaliKelasByGuru(p.id) : null;
      var infoCol = p.role === 'siswa'
        ? U.esc((resolveKelasName(p.kelas) || '-') + (p.jurusan ? ' / ' + p.jurusan : ''))
        : (p.role === 'guru'
          ? '<div>' + formatGuruMapel(p) + '</div>' +
          (waliRow
            ? '<div class="mt-1"><span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-teal-700 border border-teal-200">Wali Kelas: ' + U.esc(waliRow.nama) + '</span></div>'
            : '<div class="mt-1 text-[11px] text-slate-400">Guru Mapel Biasa</div>')
          : '<span class="text-slate-400 text-xs">Administrator</span>');
      var actionCol = isProtectedAdmin
        ? '<span class="text-xs text-slate-400 italic">Dilindungi</span>'
        : '<button data-act="edit" data-id="' + p.id + '" class="px-2 py-1 rounded-lg text-xs font-semibold text-navy-700 bg-navy-50 hover:bg-navy-100">Edit</button>' +
        '<button data-act="toggle" data-id="' + p.id + '" class="px-2 py-1 rounded-lg text-xs font-semibold ' +
        (p.status === 'aktif' ? 'text-amber-700 bg-amber-50 hover:bg-amber-100' : 'text-emerald-700 bg-emerald-50 hover:bg-emerald-100') + '">' +
        (p.status === 'aktif' ? 'Nonaktifkan' : 'Aktifkan') + '</button>' +
        '<button data-act="del" data-id="' + p.id + '" class="px-2 py-1 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100">Hapus</button>';

      var avatarBtn =
        '<button type="button" data-act="detail" data-id="' + U.esc(p.id) + '" ' +
        'title="Lihat detail profil ' + U.esc(p.nama) + '" ' +
        'aria-label="Lihat detail profil ' + U.esc(p.nama) + '" ' +
        'class="inline-flex items-center justify-center rounded-full focus:outline-none focus:ring-2 focus:ring-navy-500 hover:ring-2 hover:ring-navy-200 transition cursor-pointer">' +
        '<span data-table-avatar-uid="' + U.esc(p.id) + '" class="inline-flex rounded-full overflow-hidden shrink-0">' +
        U.avatarImg(p, 36) +
        '</span>' +
        '</button>';

      return '<tr>' +
        '<td>' + avatarBtn + '</td>' +
        '<td class="font-medium text-slate-800">' + U.esc(p.nama) + '</td>' +
        '<td>' + U.esc(p.nis || '-') + '</td>' +
        '<td><span class="px-2 py-0.5 rounded-full text-xs font-semibold ' +
        (p.role === 'admin' ? 'bg-purple-100 text-purple-700' : p.role === 'guru' ? 'bg-sky-100 text-sky-700' : 'bg-emerald-100 text-emerald-700') + '">' +
        U.esc(p.role) + '</span></td>' +
        '<td>' + infoCol + '</td>' +
        '<td>' + statusAktif(p.status) + '</td>' +
        '<td class="space-x-1 whitespace-nowrap">' + actionCol + '</td></tr>';
    }).join('');
  }

  function renderKelas() {
    var tb = document.getElementById('kelas-tbody');
    if (!state.kelas.length) { tb.innerHTML = emptyRow(5, 'Belum ada kelas.'); return; }
    tb.innerHTML = state.kelas.map(function (k) {
      var waliGuru = k.wali_kelas_id ? findGuruById(k.wali_kelas_id) : null;
      var waliCol = waliGuru
        ? '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-teal-50 text-teal-700 border border-teal-200">' + U.esc(waliGuru.nama) + '</span>'
        : '<span class="text-xs text-slate-400">Belum ditetapkan</span>';
      return '<tr><td class="font-medium">' + U.esc(k.nama) + '</td><td>' + U.esc(k.tingkat || '-') + '</td>' +
        '<td>' + U.esc(k.jurusan || '-') + '</td>' +
        '<td>' + waliCol + '</td>' +
        '<td class="space-x-1 whitespace-nowrap">' +
        '<button data-k-act="edit" data-k-id="' + U.esc(k.id) + '" class="px-2 py-1 rounded-lg text-xs font-semibold text-navy-700 bg-navy-50 hover:bg-navy-100">Edit</button>' +
        '<button data-k-act="del" data-k-id="' + U.esc(k.id) + '" class="px-2 py-1 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100">Hapus</button>' +
        '</td></tr>';
    }).join('');
  }

  function renderJurusan() {
    var tb = document.getElementById('jurusan-tbody');
    if (!state.jurusan.length) { tb.innerHTML = emptyRow(4, 'Belum ada jurusan.'); return; }
    tb.innerHTML = state.jurusan.map(function (j) {
      var isAktif = (j.status || 'aktif') === 'aktif';
      var statusBadge = isAktif
        ? '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">Aktif</span>'
        : '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600">Nonaktif</span>';
      var toggleBtn = isAktif
        ? '<button data-j-act="toggle" data-j-kode="' + U.esc(j.kode) + '" class="px-2 py-1 rounded-lg text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100" title="Nonaktifkan jurusan">Nonaktifkan</button>'
        : '<button data-j-act="toggle" data-j-kode="' + U.esc(j.kode) + '" class="px-2 py-1 rounded-lg text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100" title="Aktifkan jurusan">Aktifkan</button>';

      return '<tr><td class="font-medium">' + U.esc(j.kode) + '</td><td>' + U.esc(j.nama) + '</td>' +
        '<td>' + statusBadge + '</td>' +
        '<td class="space-x-1 whitespace-nowrap">' +
        '<button data-j-act="edit" data-j-kode="' + U.esc(j.kode) + '" class="px-2 py-1 rounded-lg text-xs font-semibold text-navy-700 bg-navy-50 hover:bg-navy-100">Edit</button>' +
        toggleBtn +
        '<button data-j-act="del" data-j-kode="' + U.esc(j.kode) + '" class="px-2 py-1 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100">Hapus</button>' +
        '</td></tr>';
    }).join('');
  }

  function renderMapel() {
    var tb = document.getElementById('mapel-tbody');
    if (!tb) return;
    var filterEl = document.getElementById('filter-mapel-kategori');
    var filterKat = filterEl ? filterEl.value : '';

    var filtered = state.mapel.filter(function (m) {
      if (!filterKat) return true;
      var kat = m.kategori || (m.jurusan ? 'kejuruan' : 'umum');
      return kat === filterKat;
    });

    if (!filtered.length) {
      tb.innerHTML = emptyRow(5, filterKat ? 'Tidak ada mata pelajaran untuk kategori yang dipilih.' : 'Belum ada mata pelajaran.');
      return;
    }

    tb.innerHTML = filtered.map(function (m) {
      var isUmum = (m.kategori || (m.jurusan ? 'kejuruan' : 'umum')) === 'umum';
      var katBadge = isUmum
        ? '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-sky-100 text-sky-800">Umum</span>'
        : '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-purple-100 text-purple-800">Kejuruan</span>';
      var jurDisplay = m.jurusan
        ? '<span class="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-amber-50 text-amber-800 border border-amber-200">' + U.esc(m.jurusan) + '</span>'
        : '<span class="text-slate-400 text-xs italic">Semua Jurusan</span>';

      return '<tr>' +
        '<td><span class="font-mono text-xs font-bold text-slate-700 bg-slate-100 px-2 py-0.5 rounded">' + U.esc(m.kode || '-') + '</span></td>' +
        '<td class="font-medium text-slate-900">' + U.esc(m.nama) + '</td>' +
        '<td>' + katBadge + '</td>' +
        '<td>' + jurDisplay + '</td>' +
        '<td class="space-x-1 whitespace-nowrap">' +
        '<button data-m-act="edit" data-m-id="' + U.esc(m.id) + '" class="px-2 py-1 rounded-lg text-xs font-semibold text-navy-700 bg-navy-50 hover:bg-navy-100">Edit</button>' +
        '<button data-m-act="del" data-m-id="' + U.esc(m.id) + '" class="px-2 py-1 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100">Hapus</button>' +
        '</td></tr>';
    }).join('');
  }

  function formatInfoTime(iso) {
    if (!iso) return '-';
    if (U && typeof U.formatDateTime === 'function') return U.formatDateTime(iso);
    try {
      return new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    } catch (e) { return String(iso); }
  }

  function renderInformasi() {
    var tb = document.getElementById('informasi-tbody');
    if (!tb) return;
    if (state.informasiErr) {
      tb.innerHTML = emptyRow(5, state.informasiErr);
      return;
    }
    if (!state.informasi.length) {
      tb.innerHTML = emptyRow(5, 'Belum ada informasi sekolah yang diterbitkan.');
      return;
    }
    tb.innerHTML = state.informasi.map(function (info) {
      var targetBadge = info.target_type === 'kelas'
        ? '<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-50 text-teal-700 border border-teal-200">Kelas: ' + U.esc(info.target_kelas_nama || resolveKelasName(info.target_kelas_id) || '-') + '</span>'
        : '<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-100 text-sky-800">Semua Siswa</span>';
      var isiPreview = String(info.isi || '').trim();
      if (isiPreview.length > 110) isiPreview = isiPreview.slice(0, 110) + '…';
      return '<tr>' +
        '<td class="max-w-xs">' +
        '<div class="font-semibold text-slate-800">' + U.esc(info.judul) + '</div>' +
        '<div class="text-xs text-slate-500 mt-0.5 line-clamp-2">' + U.esc(isiPreview) + '</div>' +
        '</td>' +
        '<td>' + targetBadge + '</td>' +
        '<td class="text-xs text-slate-600 whitespace-nowrap">' + U.esc(formatInfoTime(info.created_at)) + '</td>' +
        '<td class="text-xs text-slate-600 whitespace-nowrap">' + U.esc(formatInfoTime(info.published_at)) + '</td>' +
        '<td class="space-x-1 whitespace-nowrap">' +
        '<button data-i-act="edit" data-i-id="' + U.esc(info.id) + '" class="px-2 py-1 rounded-lg text-xs font-semibold text-navy-700 bg-navy-50 hover:bg-navy-100">Edit</button>' +
        '<button data-i-act="del" data-i-id="' + U.esc(info.id) + '" class="px-2 py-1 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100">Hapus</button>' +
        '</td></tr>';
    }).join('');
  }

  function izinStatusBadgeAdmin(status) {
    var s = String(status || '').trim().toLowerCase();
    var label = (window.DB && typeof window.DB.formatIzinStatusLabel === 'function')
      ? window.DB.formatIzinStatusLabel(s)
      : (s || '-');
    var tones = {
      menunggu: 'bg-amber-100 text-amber-800',
      disetujui: 'bg-emerald-100 text-emerald-700',
      ditolak: 'bg-rose-100 text-rose-700',
      dibatalkan: 'bg-slate-200 text-slate-600'
    };
    return '<span class="px-2.5 py-0.5 rounded-full text-xs font-semibold ' + (tones[s] || 'bg-slate-100 text-slate-700') + '">' + U.esc(label) + '</span>';
  }

  function computeTodayIzinTotal(todayRecs, izinSekolahList, todayYmd) {
    var seen = {};
    var recIzinCount = 0;
    (todayRecs || []).forEach(function (x) {
      if (!x || x.status !== 'izin') return;
      recIzinCount++;
      if (x.siswa_id) {
        var xTgl = x.tanggal ? String(x.tanggal).slice(0, 10) : todayYmd;
        seen[String(x.siswa_id) + '|' + xTgl] = true;
      }
    });
    var approvedFullCount = 0;
    (izinSekolahList || []).forEach(function (iz) {
      if (!iz || iz.status !== 'disetujui' || iz.jenis_izin !== 'tidak_masuk') return;
      var izTgl = iz.tanggal ? String(iz.tanggal).slice(0, 10) : '';
      if (izTgl !== todayYmd) return;
      var key = iz.siswa_id ? (String(iz.siswa_id) + '|' + izTgl) : ('ID|' + String(iz.id || ''));
      if (seen[key]) return;
      seen[key] = true;
      approvedFullCount++;
    });
    return recIzinCount + approvedFullCount;
  }

  async function refreshIzinAdminOnly(notifyToast) {
    if (!window.DB || typeof window.DB.listIzinSekolah !== 'function' || typeof window.DB.listIzinPembelajaran !== 'function') return;
    try {
      var res = await Promise.all([
        window.DB.listIzinSekolah(),
        window.DB.listIzinPembelajaran()
      ]);
      state.izinErr = '';
      state.izinSekolah = Array.isArray(res[0]) ? res[0] : [];
      state.izinPelajaran = Array.isArray(res[1]) ? res[1] : [];
      var today = U.localYMD();
      var latestTodayRecs = state.todayRecs || [];
      if (typeof window.DB.listRecordsByTanggal === 'function') {
        try {
          latestTodayRecs = await window.DB.listRecordsByTanggal(today);
          state.todayRecs = latestTodayRecs;
        } catch (recErr) { /* gunakan cache todayRecs yang sudah dimuat */ }
      }
      setStat('stat-izin', computeTodayIzinTotal(latestTodayRecs, state.izinSekolah, today));
      renderIzinAdmin();
      if (notifyToast) U.toast('Data izin siswa diperbarui.', 'info');
    } catch (e) {
      state.izinErr = (e && e.message) || 'Gagal memuat data izin.';
      renderIzinAdmin();
    }
  }

  function buildUnifiedIzinAdminRows() {
    var rows = [];
    (state.izinSekolah || []).forEach(function (r) {
      var jenisLabel = (window.DB && window.DB.formatJenisIzinSekolahLabel)
        ? window.DB.formatJenisIzinSekolahLabel(r.jenis_izin)
        : (r.jenis_izin || '-');
      rows.push({
        id: r.id,
        kategori: 'sekolah',
        kategoriLabel: 'Izin Sekolah',
        siswaNama: r.siswa_nama || '-',
        siswaNis: r.siswa_nis || '',
        kelasNama: r.kelas_nama || resolveKelasName(r.kelas_id) || '-',
        jenisDisplay: jenisLabel,
        alasan: r.alasan || '-',
        tanggal: r.tanggal || '-',
        waktu: r.jam_perkiraan ? ('Perkiraan ' + r.jam_perkiraan) : '1 Hari Penuh',
        approver: r.decided_by_nama || r.wali_kelas_nama || 'Wali Kelas',
        status: r.status || 'menunggu',
        catatan: r.catatan_wali || '',
        buktiUrl: r.bukti_url || null,
        ts: new Date(r.created_at || r.tanggal || 0).getTime()
      });
    });
    (state.izinPelajaran || []).forEach(function (r) {
      rows.push({
        id: r.id,
        kategori: 'pelajaran',
        kategoriLabel: 'Izin Pelajaran',
        siswaNama: r.siswa_nama || '-',
        siswaNis: r.siswa_nis || '',
        kelasNama: r.kelas_nama || resolveKelasName(r.kelas_id) || '-',
        jenisDisplay: 'Izin Pelajaran: ' + (r.mapel_nama || '-'),
        alasan: r.alasan || '-',
        tanggal: r.tanggal || '-',
        waktu: r.jam_pelajaran || '-',
        approver: r.decided_by_nama || r.guru_nama || 'Guru Pengampu',
        status: r.status || 'menunggu',
        catatan: r.catatan_guru || '',
        buktiUrl: r.bukti_url || null,
        ts: new Date(r.created_at || r.tanggal || 0).getTime()
      });
    });
    rows.sort(function (a, b) { return b.ts - a.ts; });
    return rows;
  }

  function renderIzinAdmin() {
    var tb = document.getElementById('izin-admin-tbody');
    var sumEl = document.getElementById('izin-admin-summary');
    if (!tb) return;

    if (state.izinErr) {
      if (sumEl) sumEl.innerHTML = '';
      tb.innerHTML = emptyRow(7, state.izinErr);
      return;
    }

    var all = buildUnifiedIzinAdminRows();
    if (sumEl) {
      var counts = { menunggu: 0, disetujui: 0, ditolak: 0, dibatalkan: 0 };
      all.forEach(function (x) { if (counts[x.status] !== undefined) counts[x.status]++; });
      sumEl.innerHTML =
        badge('Total Pengajuan', all.length, 'slate') +
        badge('Menunggu Persetujuan', counts.menunggu, 'amber') +
        badge('Disetujui', counts.disetujui, 'emerald') +
        badge('Ditolak', counts.ditolak, 'rose') +
        badge('Dibatalkan', counts.dibatalkan, 'slate');
    }

    var qEl = document.getElementById('izin-filter-search');
    var katEl = document.getElementById('izin-filter-kategori');
    var klsEl = document.getElementById('izin-filter-kelas');
    var stEl = document.getElementById('izin-filter-status');
    var q = qEl ? qEl.value.trim().toLowerCase() : '';
    var kat = katEl ? katEl.value : '';
    var kls = klsEl ? klsEl.value : '';
    var st = stEl ? stEl.value : '';

    var filtered = all.filter(function (r) {
      if (kat && r.kategori !== kat) return false;
      if (kls && r.kelasNama !== kls) return false;
      if (st && r.status !== st) return false;
      if (q) {
        var hay = (r.siswaNama + ' ' + r.siswaNis + ' ' + r.kelasNama + ' ' + r.jenisDisplay + ' ' + r.alasan + ' ' + r.approver).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      return true;
    });

    if (!filtered.length) {
      tb.innerHTML = emptyRow(7, 'Tidak ada data pengajuan izin untuk filter ini.');
      return;
    }

    tb.innerHTML = filtered.map(function (r) {
      var katBadge = r.kategori === 'sekolah'
        ? '<span class="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-navy-50 text-navy-800 mr-1">Izin Sekolah</span>'
        : '<span class="inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-teal-800 mr-1">Izin Pelajaran</span>';
      var buktiBtn = r.buktiUrl
        ? '<button type="button" data-iz-adm-bukti="' + U.esc(r.id) + '" class="mt-1 inline-block px-2 py-0.5 rounded text-[11px] font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700">Lihat Bukti</button>'
        : '';
      return '<tr>' +
        '<td>' +
        '<div class="font-semibold text-slate-800">' + U.esc(r.siswaNama) + '</div>' +
        '<div class="text-xs text-slate-500">' + U.esc(r.kelasNama) + (r.siswaNis ? (' • ' + U.esc(r.siswaNis)) : '') + '</div>' +
        '</td>' +
        '<td class="max-w-xs">' + katBadge + '<div class="text-xs font-medium text-slate-700 mt-0.5 whitespace-normal">' + U.esc(r.jenisDisplay) + '</div></td>' +
        '<td class="max-w-xs text-xs text-slate-700 whitespace-normal">' + U.esc(r.alasan) + (buktiBtn ? ('<div>' + buktiBtn + '</div>') : '') + '</td>' +
        '<td class="text-xs text-slate-700 whitespace-nowrap"><div>' + U.esc(r.tanggal) + '</div><div class="text-slate-500">' + U.esc(r.waktu) + '</div></td>' +
        '<td class="text-xs font-medium text-slate-700">' + U.esc(r.approver) + '</td>' +
        '<td>' + izinStatusBadgeAdmin(r.status) + '</td>' +
        '<td class="max-w-xs text-xs text-slate-600 whitespace-normal">' + (r.catatan ? U.esc(r.catatan) : '<span class="text-slate-400">-</span>') + '</td>' +
        '</tr>';
    }).join('');
  }

  // ---------- Modal generik ----------
  var modalEscHandler = null;
  function openModal(title, bodyHtml, footerHtml) {
    closeModal();
    var wrap = document.createElement('div');
    wrap.id = 'mupa-modal';
    wrap.className = 'fixed inset-0 z-[9990] bg-slate-900/50 overflow-y-auto p-4';
    wrap.innerHTML =
      '<div class="mx-auto my-6 bg-white rounded-2xl shadow-2xl w-full max-w-lg">' +
      '<div class="flex items-center justify-between p-4 border-b border-slate-200">' +
      '<h3 class="text-lg font-bold text-slate-800">' + U.esc(title) + '</h3>' +
      '<button data-close class="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100" aria-label="Tutup">' +
      '<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/></svg></button>' +
      '</div>' +
      '<div class="p-4">' + bodyHtml + '</div>' +
      (footerHtml ? '<div class="p-4 bg-slate-50 flex justify-end gap-2 rounded-b-2xl">' + footerHtml + '</div>' : '') +
      '</div>';
    document.body.style.overflow = 'hidden';
    document.body.appendChild(wrap);
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap || e.target.closest('[data-close]')) closeModal();
    });
    modalEscHandler = function (e) { if (e.key === 'Escape') closeModal(); };
    document.addEventListener('keydown', modalEscHandler);
    return wrap;
  }
  function closeModal() {
    activeModalUserId = null;
    var m = document.getElementById('mupa-modal');
    if (m) m.remove();
    if (modalEscHandler) {
      document.removeEventListener('keydown', modalEscHandler);
      modalEscHandler = null;
    }
    document.body.style.overflow = '';
  }

  function openUserDetailModal(p) {
    if (!p) return;
    var roleText = p.role === 'admin' ? 'Admin / Kesiswaan' : (p.role === 'guru' ? 'Guru' : 'Siswa');
    var idLabel = p.role === 'guru' ? 'NIP' : (p.role === 'siswa' ? 'NIS' : 'Identitas');
    var waliRow = p.role === 'guru' ? findWaliKelasByGuru(p.id) : null;
    var extraRow = '';
    if (p.role === 'siswa') {
      extraRow =
        '<div><span class="text-slate-500">Kelas:</span> <strong>' + U.esc(resolveKelasName(p.kelas) || '-') + '</strong></div>' +
        '<div><span class="text-slate-500">Jurusan:</span> <strong>' + U.esc(p.jurusan || '-') + '</strong></div>';
    } else if (p.role === 'guru') {
      extraRow =
        '<div><span class="text-slate-500">Mata Pelajaran:</span> ' + formatGuruMapel(p) + '</div>' +
        '<div><span class="text-slate-500">Penugasan:</span> <strong>' +
        (waliRow ? ('Wali Kelas ' + U.esc(waliRow.nama)) : 'Guru Mapel Biasa') +
        '</strong></div>';
    }

    var body =
      '<div class="flex flex-col sm:flex-row items-center sm:items-start gap-4">' +
      '<span data-detail-avatar-uid="' + U.esc(p.id) + '" class="inline-flex rounded-full overflow-hidden ring-2 ring-navy-100 shadow-sm shrink-0">' +
      U.avatarImg(p, 96) +
      '</span>' +
      '<div class="flex-1 min-w-0 w-full space-y-2 text-sm">' +
      '<div class="text-center sm:text-left">' +
      '<h4 class="text-base font-bold text-slate-800 break-words">' + U.esc(p.nama) + '</h4>' +
      '<div class="flex flex-wrap items-center justify-center sm:justify-start gap-2 mt-1">' +
      '<span class="px-2 py-0.5 rounded-full text-xs font-semibold ' +
      (p.role === 'admin' ? 'bg-purple-100 text-purple-700' : p.role === 'guru' ? 'bg-sky-100 text-sky-700' : 'bg-emerald-100 text-emerald-700') + '">' +
      U.esc(roleText) +
      '</span>' +
      statusAktif(p.status) +
      '</div>' +
      '</div>' +
      '<div class="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5">' +
      '<div><span class="text-slate-500">' + idLabel + ':</span> <strong class="font-mono">' + U.esc(p.nis || '-') + '</strong></div>' +
      extraRow +
      '</div>' +
      '</div>' +
      '</div>';

    var canEdit = p.role !== 'admin' && !(state.user && String(p.id) === String(state.user.id));
    var footer =
      '<button data-close class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-200">Tutup</button>' +
      (canEdit ? '<button id="u-detail-edit" class="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-navy-600 hover:bg-navy-700">Edit Profil</button>' : '');

    openModal('Detail Profil Pengguna', body, footer);
    activeModalUserId = String(p.id);
    var editBtn = document.getElementById('u-detail-edit');
    if (editBtn) {
      editBtn.addEventListener('click', function () {
        var latest = state.profiles.find(function (x) { return String(x.id) === String(p.id); }) || p;
        openUserModal(latest.role, latest);
      });
    }
  }

  function field(label, inputHtml) {
    return '<label class="block mb-3"><span class="block text-sm font-medium text-slate-700 mb-1">' + U.esc(label) + '</span>' + inputHtml + '</label>';
  }
  function input(id, type, val, extra) {
    return '<input id="' + id + '" type="' + (type || 'text') + '" value="' + U.esc(val || '') + '" ' +
      'class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm" ' + (extra || '') + '>';
  }

  // ---------- Modal Tambah/Edit Pengguna ----------
  function openUserModal(role, existing) {
    if (role !== 'guru' && role !== 'siswa') {
      U.toast('Pembuatan atau perubahan akun Admin melalui menu ini tidak diizinkan.', 'warning');
      return;
    }
    if (existing && existing.role === 'admin') {
      U.toast('Akun Admin dilindungi dan tidak dapat diubah.', 'warning');
      return;
    }
    var isEdit = !!existing;

    // Periksa ketersediaan data referensi sebelum membuka modal
    if (role === 'siswa') {
      if (state.kelas.length === 0) {
        U.toast('Data kelas belum tersedia. Admin harus menambahkan kelas terlebih dahulu.', 'warning');
        return;
      }
      if (state.jurusan.length === 0) {
        U.toast('Data jurusan belum tersedia. Admin harus menambahkan jurusan terlebih dahulu.', 'warning');
        return;
      }
    }
    if (role === 'guru' && state.mapel.length === 0) {
      U.toast('Data mata pelajaran belum tersedia. Admin harus menambahkan mata pelajaran terlebih dahulu.', 'warning');
      return;
    }

    var activeJurusans = state.jurusan.filter(function (j) {
      return (j.status || 'aktif') === 'aktif' || (existing && existing.jurusan === j.kode);
    });
    // Simpan nama kelas (k.nama) agar konsisten dengan schema profiles.kelas, RLS, & RPC submit_presensi
    var kelasOpts = state.kelas.map(function (k) { return '<option value="' + U.esc(k.nama) + '">' + U.esc(k.nama) + '</option>'; }).join('');
    var jurOpts = activeJurusans.map(function (j) {
      return '<option value="' + U.esc(j.kode) + '">' + U.esc(j.kode) + ' — ' + U.esc(j.nama) + (j.status === 'nonaktif' ? ' (Nonaktif)' : '') + '</option>';
    }).join('');

    // Kelompokkan mapel untuk pilihan guru: A. Umum & B. Kejuruan per Jurusan
    var mapelUmum = state.mapel.filter(function (m) {
      return (m.kategori || (m.jurusan ? 'kejuruan' : 'umum')) === 'umum';
    });
    var mapelKejuruan = state.mapel.filter(function (m) {
      return (m.kategori || (m.jurusan ? 'kejuruan' : 'umum')) === 'kejuruan';
    });

    var mapelOpts = '';
    if (mapelUmum.length > 0) {
      mapelOpts += '<optgroup label="A. Mata Pelajaran Umum">' +
        mapelUmum.map(function (m) {
          return '<option value="' + U.esc(m.id) + '">' + U.esc(m.nama) + (m.kode ? ' (' + U.esc(m.kode) + ')' : '') + '</option>';
        }).join('') +
        '</optgroup>';
    }

    state.jurusan.forEach(function (j) {
      var forJur = mapelKejuruan.filter(function (m) { return m.jurusan === j.kode; });
      if (forJur.length > 0) {
        mapelOpts += '<optgroup label="B. Kejuruan: ' + U.esc(j.kode) + ' — ' + U.esc(j.nama) + '">' +
          forJur.map(function (m) {
            return '<option value="' + U.esc(m.id) + '">' + U.esc(m.nama) + (m.kode ? ' (' + U.esc(m.kode) + ')' : '') + '</option>';
          }).join('') +
          '</optgroup>';
      }
    });

    var otherKejuruan = mapelKejuruan.filter(function (m) {
      return !m.jurusan || !state.jurusan.some(function (j) { return j.kode === m.jurusan; });
    });
    if (otherKejuruan.length > 0) {
      mapelOpts += '<optgroup label="B. Kejuruan Lainnya">' +
        otherKejuruan.map(function (m) {
          return '<option value="' + U.esc(m.id) + '">' + U.esc(m.nama) + '</option>';
        }).join('') +
        '</optgroup>';
    }

    var selKelas = resolveKelasName((existing && existing.kelas) || '');
    var selJur = (existing && existing.jurusan) || '';
    var selMapel = (existing && (existing.subject_ids || existing.subjectIds)) || [];
    var currentWaliKelas = (role === 'guru' && existing && existing.id) ? findWaliKelasByGuru(existing.id) : null;
    var currentPenugasan = currentWaliKelas ? 'wali' : 'mapel';
    var waliKelasOpts = buildWaliKelasOptionsHtml(existing && existing.id);

    var nisExtra = isEdit
      ? 'readonly title="Identitas login tidak dapat diubah saat edit profil" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-200 bg-slate-100 text-slate-500 text-sm cursor-not-allowed"'
      : 'required inputmode="numeric"';

    var editHeaderHtml = isEdit
      ? '<div class="flex items-center gap-3 p-3 mb-4 rounded-xl bg-slate-50 border border-slate-200">' +
      '<span data-modal-avatar-uid="' + U.esc(existing.id) + '" class="inline-flex rounded-full overflow-hidden shrink-0 ring-1 ring-slate-200">' +
      U.avatarImg(existing, 52) +
      '</span>' +
      '<div class="min-w-0 flex-1">' +
      '<p class="font-semibold text-sm text-slate-800 truncate">' + U.esc(existing.nama) + '</p>' +
      '<p class="text-xs text-slate-500 truncate">' + U.esc(role === 'guru' ? 'NIP: ' : 'NIS: ') + U.esc(existing.nis || '-') + '</p>' +
      '</div>' +
      '</div>'
      : '';

    var body =
      editHeaderHtml +
      field('Nama Lengkap', input('u-nama', 'text', existing && existing.nama, 'required')) +
      (isEdit
        ? field((role === 'guru' ? 'NIP / Identitas Guru' : 'NIS') + ' (identitas login tetap)',
          '<input id="u-nis" type="text" value="' + U.esc(existing && existing.nis || '') + '" ' + nisExtra + '>')
        : field(role === 'guru' ? 'NIP / Identitas Guru' : 'NIS', input('u-nis', 'text', '', 'required inputmode="numeric"'))) +
      (role === 'siswa'
        ? field('Kelas', '<select id="u-kelas" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"><option value="">— pilih —</option>' + kelasOpts + '</select>') +
        field('Jurusan', '<select id="u-jurusan" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"><option value="">— pilih —</option>' + jurOpts + '</select>')
        : field('Mata Pelajaran yang Diajar', '<select id="u-mapel" multiple class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm h-32">' + mapelOpts + '</select>') +
        field('Jenis Penugasan Guru',
          '<select id="u-penugasan" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">' +
          '<option value="mapel">Guru Mapel Biasa</option>' +
          '<option value="wali">Guru Wali Kelas</option>' +
          '</select>') +
        '<div id="u-wali-kelas-wrap" class="hidden">' +
        field('Kelas Tanggung Jawab (Wali Kelas)',
          '<select id="u-wali-kelas" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">' +
          '<option value="">— Pilih Kelas —</option>' + waliKelasOpts +
          '</select>' +
          '<p class="text-[11px] text-slate-400 mt-1">Opsional. Satu kelas hanya memiliki satu wali kelas aktif, dan satu guru maksimal mengampu satu kelas.</p>') +
        '</div>' +
        '<div id="u-wali-partial-alert" class="hidden mb-3 p-3 rounded-xl border border-amber-300 bg-amber-50 text-xs text-amber-900 space-y-2"></div>') +
      (!isEdit
        ? field('Password Awal',
          '<div class="relative">' +
          '<input id="u-password" type="password" autocomplete="new-password" minlength="6" required placeholder="Minimal 6 karakter" class="mupa-input w-full px-3 py-2 pr-16 rounded-lg border border-slate-300 text-sm">' +
          '<button type="button" id="u-toggle-pw" class="absolute right-2 top-1/2 -translate-y-1/2 text-xs font-medium text-slate-500 hover:text-slate-700 px-1.5 py-1">Lihat</button>' +
          '</div>' +
          '<p class="text-[11px] text-slate-400 mt-1">Minimal 6 karakter. Tetapkan password khusus untuk disampaikan kepada ' + (role === 'guru' ? 'Guru' : 'Siswa') + ' (tidak disimpan sebagai teks biasa).</p>')
        : '') +
      field('Status', '<select id="u-status" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"><option value="aktif">Aktif</option><option value="nonaktif">Nonaktif</option></select>');

    var footer =
      '<button data-close class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-200">Batal</button>' +
      '<button id="u-save" class="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-navy-600 hover:bg-navy-700">Simpan</button>';

    openModal((isEdit ? 'Edit ' : 'Tambah ') + (role === 'guru' ? 'Guru' : 'Siswa'), body, footer);
    if (isEdit && existing && existing.id) {
      activeModalUserId = String(existing.id);
    }

    var togglePwBtn = document.getElementById('u-toggle-pw');
    var pwInput = document.getElementById('u-password');
    if (togglePwBtn && pwInput) {
      togglePwBtn.addEventListener('click', function () {
        var nextType = pwInput.type === 'password' ? 'text' : 'password';
        pwInput.type = nextType;
        togglePwBtn.textContent = nextType === 'password' ? 'Lihat' : 'Tutup';
      });
    }

    if (existing) {
      var ks = document.getElementById('u-kelas'); if (ks) ks.value = selKelas;
      var js = document.getElementById('u-jurusan'); if (js) js.value = selJur;
      var st = document.getElementById('u-status'); if (st) st.value = existing.status || 'aktif';
      var ms = document.getElementById('u-mapel');
      if (ms) Array.prototype.forEach.call(ms.options, function (o) { if (selMapel.indexOf(o.value) !== -1) o.selected = true; });
    }

    var penugasanEl = document.getElementById('u-penugasan');
    var waliWrapEl = document.getElementById('u-wali-kelas-wrap');
    var waliSelectEl = document.getElementById('u-wali-kelas');
    function syncWaliVisibility() {
      if (!penugasanEl || !waliWrapEl) return;
      if (penugasanEl.value === 'wali') {
        waliWrapEl.classList.remove('hidden');
      } else {
        waliWrapEl.classList.add('hidden');
        if (waliSelectEl) waliSelectEl.value = '';
      }
    }
    if (penugasanEl) {
      penugasanEl.value = currentPenugasan;
      if (waliSelectEl && currentWaliKelas) waliSelectEl.value = currentWaliKelas.id;
      syncWaliVisibility();
      penugasanEl.addEventListener('change', syncWaliVisibility);
    }

    document.getElementById('u-save').addEventListener('click', function () { saveUser(role, existing); });
  }

  function showCreatedCredentialsModal(info) {
    var idLabel = info.role === 'guru' ? 'NIP' : 'NIS';
    var roleText = info.role === 'guru' ? 'Guru' : 'Siswa';
    var body =
      '<div class="space-y-3 text-sm">' +
      '<p class="text-slate-600">Akun <strong>' + U.esc(roleText) + '</strong> berhasil dibuat. Catat atau salin password awal berikut untuk disampaikan kepada pengguna:</p>' +
      '<div class="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-1.5">' +
      '<div><span class="text-slate-500">Nama:</span> <strong>' + U.esc(info.nama) + '</strong></div>' +
      '<div><span class="text-slate-500">' + idLabel + ' (Username Login):</span> <code class="px-1.5 py-0.5 bg-white border border-slate-200 rounded font-mono">' + U.esc(info.nis) + '</code></div>' +
      '<div class="flex items-center justify-between gap-2 pt-1">' +
      '<div><span class="text-slate-500">Password Awal:</span> <code id="created-pw-val" class="px-2 py-0.5 bg-white border border-slate-200 rounded font-mono font-semibold text-navy-800">' + U.esc(info.password) + '</code></div>' +
      '<button type="button" id="copy-created-pw" class="px-2.5 py-1 rounded-lg text-xs font-semibold bg-navy-600 hover:bg-navy-700 text-white">Salin Password</button>' +
      '</div>' +
      '</div>' +
      '<p class="text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5">Demi keamanan, password tidak disimpan sebagai teks biasa di database dan tidak dapat dilihat kembali setelah jendela ini ditutup.</p>' +
      '</div>';
    var footer = '<button data-close class="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-navy-600 hover:bg-navy-700">Selesai</button>';
    openModal('Akun Berhasil Dibuat', body, footer);
    var copyBtn = document.getElementById('copy-created-pw');
    if (copyBtn) {
      copyBtn.addEventListener('click', function () {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          navigator.clipboard.writeText(info.password).then(function () {
            U.toast('Password awal disalin.', 'success');
          }).catch(function () {
            U.toast('Silakan salin password secara manual.', 'info');
          });
        } else {
          U.toast('Silakan salin password secara manual.', 'info');
        }
      });
    }
  }

  function buildWaliKelasOptionsHtml(existingGuruId) {
    return state.kelas.map(function (k) {
      var occupiedByOther = k.wali_kelas_id && (!existingGuruId || String(k.wali_kelas_id) !== String(existingGuruId));
      var owner = occupiedByOther ? findGuruById(k.wali_kelas_id) : null;
      var suffix = occupiedByOther ? ' (Diampu: ' + ((owner && owner.nama) || 'Guru lain') + ')' : '';
      return '<option value="' + U.esc(k.id) + '"' + (occupiedByOther ? ' disabled data-occupied="1"' : '') + '>' +
        U.esc(k.nama + suffix) + '</option>';
    }).join('');
  }

  function showPartialWaliAlert(existing, waliMsg) {
    var alertBox = document.getElementById('u-wali-partial-alert');
    var waliSelectEl = document.getElementById('u-wali-kelas');
    if (waliSelectEl && existing) {
      var selectedVal = waliSelectEl.value;
      waliSelectEl.innerHTML = '<option value="">— Pilih Kelas —</option>' + buildWaliKelasOptionsHtml(existing.id);
      waliSelectEl.value = selectedVal;
    }
    var closeBtns = document.querySelectorAll('#mupa-modal [data-close]');
    Array.prototype.forEach.call(closeBtns, function (b) {
      if (b.textContent && b.textContent.trim() === 'Batal') b.textContent = 'Tutup';
    });
    if (!alertBox) return;
    alertBox.classList.remove('hidden');
    alertBox.innerHTML =
      '<div class="font-semibold text-amber-900">Profil dasar guru sudah tersimpan, tetapi penugasan wali kelas gagal.</div>' +
      '<div>' + U.esc(waliMsg) + '</div>' +
      '<div class="text-[11px] text-amber-800">Perubahan nama, mapel, dan status tidak dibatalkan. Anda dapat memilih kelas yang tersedia lalu mencoba ulang penugasan wali kelas di bawah ini.</div>' +
      '<div class="pt-1 flex flex-wrap items-center gap-2">' +
      '<button type="button" id="u-retry-wali" class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-amber-600 hover:bg-amber-700 text-white">Coba Ulang Penugasan Wali Kelas</button>' +
      '</div>';

    var retryBtn = document.getElementById('u-retry-wali');
    if (retryBtn && existing) {
      retryBtn.addEventListener('click', async function () {
        var penugasanEl = document.getElementById('u-penugasan');
        var waliEl = document.getElementById('u-wali-kelas');
        var statusEl = document.getElementById('u-status');
        var penugasan = penugasanEl ? penugasanEl.value : 'mapel';
        var status = statusEl ? statusEl.value : existing.status;
        var targetKelasId = (penugasan === 'wali' && waliEl) ? waliEl.value : null;

        if (penugasan === 'wali') {
          if (!targetKelasId) {
            U.toast('Pilih kelas yang menjadi tanggung jawab wali kelas.', 'warning');
            return;
          }
          if (status !== 'aktif') {
            U.toast('Guru berstatus nonaktif tidak dapat ditugaskan sebagai wali kelas.', 'warning');
            return;
          }
          var targetKelasObj = state.kelas.find(function (k) { return String(k.id) === String(targetKelasId); });
          if (targetKelasObj && targetKelasObj.wali_kelas_id && String(targetKelasObj.wali_kelas_id) !== String(existing.id)) {
            var holder = findGuruById(targetKelasObj.wali_kelas_id);
            U.toast('Kelas "' + targetKelasObj.nama + '" sudah memiliki wali kelas aktif (' + ((holder && holder.nama) || 'Guru lain') + ').', 'warning');
            return;
          }
        }

        U.showLoading('Mencoba ulang penugasan wali kelas…');
        try {
          var prevWaliLatest = findWaliKelasByGuru(existing.id);
          if (penugasan === 'wali' && targetKelasId) {
            await window.DB.assignWaliKelas(existing.id, targetKelasId, { pindah: Boolean(prevWaliLatest) });
          } else {
            await window.DB.assignWaliKelas(existing.id, null);
          }
          U.toast('Penugasan wali kelas berhasil disimpan.', 'success');
          closeModal();
          await refreshAll();
        } catch (retryErr) {
          var retryMsg = (retryErr && retryErr.message) || 'Penugasan wali kelas gagal.';
          try { await refreshAll(); } catch (_) { /* abaikan error refresh */ }
          showPartialWaliAlert(existing, retryMsg);
          U.toast('Penugasan wali kelas masih gagal: ' + retryMsg, 'error');
        } finally {
          U.hideLoading();
        }
      });
    }
  }

  // ---------- Simpan pengguna (create/edit) ----------
  async function saveUser(role, existing) {
    if (role !== 'guru' && role !== 'siswa') {
      U.toast('Pembuatan atau perubahan role Admin tidak diizinkan.', 'error');
      return;
    }
    if (existing && existing.role === 'admin') {
      U.toast('Akun Admin dilindungi dan tidak dapat diubah.', 'warning');
      return;
    }
    var nama = document.getElementById('u-nama').value.trim();
    var nis = document.getElementById('u-nis').value.trim();
    var status = document.getElementById('u-status').value;
    var idLabel = role === 'guru' ? 'NIP' : 'NIS';
    if (!nama) { U.toast('Nama lengkap wajib diisi.', 'warning'); return; }
    if (!nis) { U.toast(idLabel + ' wajib diisi.', 'warning'); return; }

    var password = '';
    if (!existing) {
      var pwEl = document.getElementById('u-password');
      password = pwEl ? pwEl.value : '';
      if (!password) { U.toast('Password awal wajib diisi.', 'warning'); return; }
      if (password.length < 6) { U.toast('Password awal minimal 6 karakter.', 'warning'); return; }
    }

    // Validasi keunikan NIS/NIP
    var isDuplicate = state.profiles.some(function (p) {
      return p.nis === nis && (!existing || p.id !== existing.id);
    });
    if (isDuplicate) {
      U.toast(idLabel + ' "' + nis + '" sudah digunakan pengguna lain.', 'warning');
      return;
    }

    var penugasan = 'mapel';
    var waliKelasId = null;
    var subjectIds = [];
    var createPayload = { nama: nama, nis: nis, role: role, status: status };
    var editPatch = { nama: nama, status: status };

    if (!existing) {
      createPayload.password = password;
    }
    if (role === 'siswa') {
      var siswaKelas = document.getElementById('u-kelas').value;
      var siswaJurusan = document.getElementById('u-jurusan').value;
      if (!siswaKelas) { U.toast('Kelas wajib dipilih.', 'warning'); return; }
      if (!siswaJurusan) { U.toast('Jurusan wajib dipilih.', 'warning'); return; }
      createPayload.kelas = siswaKelas;
      createPayload.jurusan = siswaJurusan;
      editPatch.kelas = siswaKelas;
      editPatch.jurusan = siswaJurusan;
    } else {
      var ms = document.getElementById('u-mapel');
      subjectIds = Array.prototype.filter.call(ms.options, function (o) { return o.selected; }).map(function (o) { return o.value; });
      if (!subjectIds.length) { U.toast('Pilih minimal satu mata pelajaran.', 'warning'); return; }
      createPayload.nip = nis;
      createPayload.subjectIds = subjectIds;
      createPayload.subject_ids = subjectIds;
      editPatch.subject_ids = subjectIds;

      var penugasanEl = document.getElementById('u-penugasan');
      var waliSelectEl = document.getElementById('u-wali-kelas');
      penugasan = penugasanEl ? penugasanEl.value : 'mapel';
      waliKelasId = (penugasan === 'wali' && waliSelectEl) ? waliSelectEl.value : null;

      if (penugasan === 'wali') {
        if (!waliKelasId) {
          U.toast('Pilih kelas yang menjadi tanggung jawab wali kelas.', 'warning');
          return;
        }
        if (status !== 'aktif') {
          U.toast('Guru berstatus nonaktif tidak dapat ditugaskan sebagai wali kelas.', 'warning');
          return;
        }
        var targetKelasObj = state.kelas.find(function (k) { return String(k.id) === String(waliKelasId); });
        if (!targetKelasObj) {
          U.toast('Kelas yang dipilih tidak ditemukan.', 'warning');
          return;
        }
        if (targetKelasObj.wali_kelas_id && (!existing || String(targetKelasObj.wali_kelas_id) !== String(existing.id))) {
          var holder = findGuruById(targetKelasObj.wali_kelas_id);
          U.toast('Kelas "' + targetKelasObj.nama + '" sudah memiliki wali kelas aktif (' + ((holder && holder.nama) || 'Guru lain') + ').', 'warning');
          return;
        }
      }
    }

    U.showLoading('Menyimpan…');
    try {
      if (existing) {
        await window.DB.updateProfile(existing.id, editPatch);
        existing.nama = editPatch.nama;
        existing.status = editPatch.status;
        if (editPatch.kelas !== undefined) existing.kelas = editPatch.kelas;
        if (editPatch.jurusan !== undefined) existing.jurusan = editPatch.jurusan;
        if (editPatch.subject_ids !== undefined) existing.subject_ids = editPatch.subject_ids;

        if (role === 'guru') {
          var prevWali = findWaliKelasByGuru(existing.id);
          var needsAssign = (penugasan === 'wali' && waliKelasId && (!prevWali || String(prevWali.id) !== String(waliKelasId)));
          var needsClear = (penugasan !== 'wali' && Boolean(prevWali));
          if (needsAssign || needsClear) {
            try {
              if (needsAssign) {
                await window.DB.assignWaliKelas(existing.id, waliKelasId, { pindah: Boolean(prevWali) });
              } else {
                await window.DB.assignWaliKelas(existing.id, null);
              }
            } catch (waliErr) {
              // M-2: Profil dasar sudah tersimpan; tampilkan status parsial secara jujur + opsi coba ulang aman
              var waliMsg = (waliErr && waliErr.message) || 'Gagal memperbarui penugasan wali kelas.';
              try { await refreshAll(); } catch (_) { /* pertahankan modal agar admin bisa mencoba ulang */ }
              showPartialWaliAlert(existing, waliMsg);
              U.toast('Perubahan profil dasar guru sudah tersimpan, tetapi penugasan wali kelas gagal: ' + waliMsg, 'warning');
              return;
            }
          }
        }
        U.toast('Data pengguna diperbarui.', 'success');
        closeModal();
        await refreshAll();
      } else {
        var created = await window.DB.createUser(createPayload);
        var waliWarning = '';
        if (role === 'guru' && penugasan === 'wali' && waliKelasId) {
          try {
            if (!created || !created.userId) {
              throw new Error('ID guru baru tidak dikembalikan server.');
            }
            await window.DB.assignWaliKelas(created.userId, waliKelasId, { pindah: false });
          } catch (waliErr) {
            waliWarning = (waliErr && waliErr.message) || 'Penugasan wali kelas gagal.';
          }
        }
        U.toast(waliWarning ? ('Guru dibuat, tetapi penugasan wali kelas gagal: ' + waliWarning) : 'Pengguna berhasil ditambahkan.', waliWarning ? 'warning' : 'success');
        closeModal();
        await refreshAll();
        showCreatedCredentialsModal({ nama: nama, role: role, nis: nis, password: password });
      }
    } catch (e) { U.toast(e.message || 'Gagal menyimpan.', 'error'); } finally { U.hideLoading(); }
  }

  // ---------- Kelas CRUD ----------
  function openKelasModal(existing) {
    var isEdit = !!existing;
    var activeJurusans = state.jurusan.filter(function (j) {
      return (j.status || 'aktif') === 'aktif' || (existing && existing.jurusan === j.kode);
    });
    var jurOpts = activeJurusans.map(function (j) {
      return '<option value="' + U.esc(j.kode) + '">' + U.esc(j.kode) + ' — ' + U.esc(j.nama) + '</option>';
    }).join('');
    var body =
      field('Nama Kelas', input('k-nama', 'text', existing && existing.nama, 'required placeholder="X RPL 1"')) +
      field('Tingkat', '<select id="k-tingkat" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"><option value="X">X</option><option value="XI">XI</option><option value="XII">XII</option></select>') +
      field('Jurusan', '<select id="k-jurusan" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"><option value="">—</option>' + jurOpts + '</select>') +
      field('Rombel', input('k-rombel', 'number', existing && existing.rombel, 'min="1"'));
    var footer = '<button data-close class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-200">Batal</button>' +
      '<button id="k-save" class="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-navy-600 hover:bg-navy-700">Simpan</button>';
    openModal(isEdit ? 'Edit Kelas' : 'Tambah Kelas', body, footer);
    if (existing) { document.getElementById('k-tingkat').value = existing.tingkat || 'X'; document.getElementById('k-jurusan').value = existing.jurusan || ''; }
    document.getElementById('k-save').addEventListener('click', function () { saveKelas(existing); });
  }
  async function saveKelas(existing) {
    var nama = document.getElementById('k-nama').value.trim();
    if (!nama) { U.toast('Nama kelas wajib diisi.', 'warning'); return; }
    var row = {
      id: existing ? existing.id : ('KLS-' + Date.now().toString(36).toUpperCase()), nama: nama,
      tingkat: document.getElementById('k-tingkat').value, jurusan: document.getElementById('k-jurusan').value || null,
      rombel: parseInt(document.getElementById('k-rombel').value, 10) || null
    };
    U.showLoading('Menyimpan…');
    try { await window.DB.upsertKelas(row); U.toast('Kelas disimpan.', 'success'); closeModal(); await refreshAll(); }
    catch (e) { U.toast(e.message, 'error'); } finally { U.hideLoading(); }
  }

  // ---------- Jurusan CRUD ----------
  function openJurusanModal(existing) {
    var isEdit = !!existing;
    var statusVal = (existing && existing.status) || 'aktif';
    var body = field('Kode Jurusan', input('j-kode', 'text', existing && existing.kode, (isEdit ? 'readonly ' : 'required ') + 'placeholder="Contoh: RPL"')) +
      field('Nama Jurusan', input('j-nama', 'text', existing && existing.nama, 'required placeholder="Contoh: Rekayasa Perangkat Lunak"')) +
      field('Status Jurusan', '<select id="j-status" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">' +
        '<option value="aktif"' + (statusVal === 'aktif' ? ' selected' : '') + '>Aktif (Ditampilkan pada formulir)</option>' +
        '<option value="nonaktif"' + (statusVal === 'nonaktif' ? ' selected' : '') + '>Nonaktif (Disembunyikan dari formulir baru)</option>' +
        '</select>');
    var footer = '<button data-close class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-200">Batal</button>' +
      '<button id="j-save" class="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-navy-600 hover:bg-navy-700">Simpan</button>';
    openModal(existing ? 'Edit Jurusan' : 'Tambah Jurusan', body, footer);
    document.getElementById('j-save').addEventListener('click', function () { saveJurusan(existing); });
  }
  async function saveJurusan(existing) {
    var kode = document.getElementById('j-kode').value.trim().toUpperCase();
    var nama = document.getElementById('j-nama').value.trim();
    var status = document.getElementById('j-status').value || 'aktif';
    if (!kode || !nama) { U.toast('Kode & nama jurusan wajib diisi.', 'warning'); return; }
    U.showLoading('Menyimpan…');
    try {
      await window.DB.upsertJurusan({ kode: kode, nama: nama, status: status });
      U.toast('Jurusan berhasil disimpan.', 'success');
      closeModal();
      await refreshAll();
    } catch (e) {
      U.toast(e.message, 'error');
    } finally {
      U.hideLoading();
    }
  }

  // ---------- Mapel CRUD ----------
  function openMapelModal(existing) {
    var isEdit = !!existing;
    var currentKat = (existing && existing.kategori) || (existing && existing.jurusan ? 'kejuruan' : 'umum');
    var currentJur = (existing && existing.jurusan) || '';

    var jurOpts = state.jurusan.map(function (j) {
      return '<option value="' + U.esc(j.kode) + '"' + (currentJur === j.kode ? ' selected' : '') + '>' + U.esc(j.kode) + ' — ' + U.esc(j.nama) + '</option>';
    }).join('');

    var body = field('Kode Mapel (opsional)', input('m-kode', 'text', existing && existing.kode, 'placeholder="Contoh: BIN, RPL-01"')) +
      field('Nama Mata Pelajaran', input('m-nama', 'text', existing && existing.nama, 'required placeholder="Contoh: Bahasa Indonesia"')) +
      field('Kategori Mata Pelajaran',
        '<select id="m-kategori" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">' +
        '<option value="umum"' + (currentKat === 'umum' ? ' selected' : '') + '>A. Mata Pelajaran Umum</option>' +
        '<option value="kejuruan"' + (currentKat === 'kejuruan' ? ' selected' : '') + '>B. Mata Pelajaran Kejuruan / Produktif</option>' +
        '</select>') +
      '<div id="m-jurusan-wrap" class="' + (currentKat === 'kejuruan' ? '' : 'hidden') + '">' +
      field('Keterkaitan Jurusan',
        '<select id="m-jurusan" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">' +
        '<option value="">— Pilih Jurusan —</option>' + jurOpts +
        '</select>') +
      '</div>';

    var footer = '<button data-close class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-200">Batal</button>' +
      '<button id="m-save" class="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-navy-600 hover:bg-navy-700">Simpan</button>';
    openModal(existing ? 'Edit Mata Pelajaran' : 'Tambah Mata Pelajaran', body, footer);

    var katSelect = document.getElementById('m-kategori');
    var jurWrap = document.getElementById('m-jurusan-wrap');
    if (katSelect && jurWrap) {
      katSelect.addEventListener('change', function () {
        if (this.value === 'kejuruan') {
          jurWrap.classList.remove('hidden');
        } else {
          jurWrap.classList.add('hidden');
          var mj = document.getElementById('m-jurusan');
          if (mj) mj.value = '';
        }
      });
    }

    document.getElementById('m-save').addEventListener('click', function () { saveMapel(existing); });
  }
  async function saveMapel(existing) {
    var nama = document.getElementById('m-nama').value.trim();
    if (!nama) { U.toast('Nama mata pelajaran wajib diisi.', 'warning'); return; }
    var kategori = document.getElementById('m-kategori').value;
    var jurusan = kategori === 'kejuruan' ? document.getElementById('m-jurusan').value.trim() : null;
    if (kategori === 'kejuruan' && !jurusan) {
      U.toast('Mata pelajaran kejuruan wajib memilih jurusan terkait.', 'warning');
      return;
    }

    var row = {
      id: existing ? existing.id : ('MPL-' + Date.now().toString(36).toUpperCase()),
      kode: document.getElementById('m-kode').value.trim().toUpperCase() || null,
      nama: nama,
      kategori: kategori,
      jurusan: jurusan,
      status: (existing && existing.status) || 'aktif'
    };
    U.showLoading('Menyimpan…');
    try {
      await window.DB.upsertMapel(row);
      U.toast('Mata pelajaran disimpan.', 'success');
      closeModal();
      await refreshAll();
    } catch (e) {
      U.toast(e.message, 'error');
    } finally {
      U.hideLoading();
    }
  }

  // ---------- Rekap Presensi ----------
  function rekapRowHtml(rec, i) {
    return '<tr><td>' + (i + 1) + '</td><td class="font-medium">' + U.esc(rec.siswa_nama) + '</td>' +
      '<td>' + U.esc(rec.siswa_nis || '-') + '</td><td>' + U.esc(rec.kelas_nama || '-') + '</td>' +
      '<td>' + U.esc(rec.jurusan || '-') + '</td><td>' + U.esc(rec.tanggal) + '</td>' +
      '<td>' + U.esc(rec.jam ? String(rec.jam).slice(0, 5) : '-') + '</td>' +
      '<td>' + U.statusBadge(rec.status) + '</td></tr>';
  }
  function renderRekapSummary(recs) {
    var s = { hadir: 0, izin: 0, sakit: 0, alpa: 0, terlambat: 0 };
    recs.forEach(function (r) { if (s[r.status] !== undefined) s[r.status]++; });
    var el = document.getElementById('rekap-summary');
    if (el) el.innerHTML =
      badge('Total', recs.length, 'slate') + badge('Hadir', s.hadir, 'emerald') +
      badge('Izin', s.izin, 'sky') + badge('Sakit', s.sakit, 'amber') + badge('Alpa', s.alpa, 'rose');
  }
  function badge(label, val, tone) {
    var tones = {
      slate: 'bg-slate-100 text-slate-700', emerald: 'bg-emerald-100 text-emerald-700',
      sky: 'bg-sky-100 text-sky-700', amber: 'bg-amber-100 text-amber-700', rose: 'bg-rose-100 text-rose-700'
    };
    return '<span class="px-3 py-1 rounded-full text-xs font-semibold ' + (tones[tone] || tones.slate) + '">' +
      U.esc(label) + ': ' + val + '</span>';
  }
  async function loadRekap(mode) {
    var kelas = document.getElementById('rekap-kelas').value || null;
    var tb = document.getElementById('rekap-tbody');
    U.showLoading('Memuat rekap…');
    try {
      var recs;
      var approvedIzinList = [];
      if (mode === 'bulanan') {
        var from = document.getElementById('rekap-from').value;
        var to = document.getElementById('rekap-to').value;
        if (!from || !to) { U.toast('Isi rentang tanggal (Dari & Sampai).', 'warning'); U.hideLoading(); return; }
        recs = await window.DB.listRecordsByRange(from, to, kelas);
        if (typeof window.DB.listIzinSekolah === 'function') {
          try {
            approvedIzinList = await window.DB.listIzinSekolah({ status: 'disetujui', jenisIzin: 'tidak_masuk', fromYmd: from, toYmd: to });
          } catch (e) { approvedIzinList = []; }
        }
      } else {
        var tgl = document.getElementById('rekap-tanggal').value;
        if (!tgl) { U.toast('Pilih tanggal.', 'warning'); U.hideLoading(); return; }
        recs = await window.DB.listRecordsByTanggal(tgl, kelas);
        if (typeof window.DB.listIzinSekolah === 'function') {
          try {
            approvedIzinList = await window.DB.listIzinSekolah({ status: 'disetujui', jenisIzin: 'tidak_masuk', tanggal: tgl });
          } catch (e) { approvedIzinList = []; }
        }
      }

      var merged = Array.isArray(recs) ? recs.slice() : [];
      var existingIzinKey = {};
      merged.forEach(function (r) {
        if (r && r.status === 'izin' && r.siswa_id && r.tanggal) {
          existingIzinKey[String(r.siswa_id) + '|' + String(r.tanggal).slice(0, 10)] = true;
        }
      });

      (approvedIzinList || []).forEach(function (iz) {
        if (!iz || iz.status !== 'disetujui' || iz.jenis_izin !== 'tidak_masuk') return;
        var kNama = iz.kelas_nama || resolveKelasName(iz.kelas_id) || '';
        if (kelas && kNama !== kelas) return;
        var izTgl = iz.tanggal ? String(iz.tanggal).slice(0, 10) : '';
        var dedupKey = iz.siswa_id ? (String(iz.siswa_id) + '|' + izTgl) : ('ID|' + String(iz.id || ''));
        if (existingIzinKey[dedupKey]) return;
        existingIzinKey[dedupKey] = true;
        merged.push({
          id: iz.id,
          siswa_id: iz.siswa_id,
          siswa_nama: iz.siswa_nama || '-',
          siswa_nis: iz.siswa_nis || '-',
          kelas_nama: kNama || '-',
          jurusan: iz.jurusan || '-',
          tanggal: iz.tanggal,
          jam: null,
          status: 'izin'
        });
      });

      merged.sort(function (a, b) {
        return String(b.tanggal || '').localeCompare(String(a.tanggal || '')) ||
          String(a.siswa_nama || '').localeCompare(String(b.siswa_nama || ''));
      });

      state.lastRekap = merged;
      renderRekapSummary(merged);
      tb.innerHTML = merged.length ? merged.map(rekapRowHtml).join('') : emptyRow(8, 'Tidak ada data presensi untuk filter ini.');
    } catch (e) { U.toast(e.message, 'error'); } finally { U.hideLoading(); }
  }

  function exportRekapCsv() {
    var recs = state.lastRekap || [];
    if (!recs.length) {
      U.toast('Muat data rekap terlebih dahulu sebelum export CSV.', 'warning');
      return;
    }
    var rows = [['No', 'Nama', 'NIS', 'Kelas', 'Jurusan', 'Tanggal', 'Waktu', 'Status']];
    recs.forEach(function (r, i) {
      rows.push([
        i + 1,
        r.siswa_nama || '-',
        r.siswa_nis || '-',
        r.kelas_nama || '-',
        r.jurusan || '-',
        r.tanggal || '-',
        r.jam ? String(r.jam).slice(0, 5) : '-',
        r.status || '-'
      ]);
    });
    var csv = rows.map(function (row) {
      return row.map(function (v) { return '"' + String(v).replace(/"/g, '""') + '"'; }).join(';');
    }).join('\r\n');
    var blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'rekap-presensi-' + U.localYMD() + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  }

  // ---------- Bind semua event ----------
  function bindAll() {
    var $ = function (id) { return document.getElementById(id); };

    if ($('btn-tambah-siswa')) $('btn-tambah-siswa').addEventListener('click', function () { openUserModal('siswa'); });
    if ($('btn-tambah-guru')) $('btn-tambah-guru').addEventListener('click', function () { openUserModal('guru'); });
    if ($('btn-tambah-kelas')) $('btn-tambah-kelas').addEventListener('click', function () { openKelasModal(null); });
    if ($('btn-tambah-jurusan')) $('btn-tambah-jurusan').addEventListener('click', function () { openJurusanModal(null); });
    if ($('btn-tambah-mapel')) $('btn-tambah-mapel').addEventListener('click', function () { openMapelModal(null); });
    if ($('btn-tambah-informasi')) $('btn-tambah-informasi').addEventListener('click', function () { openInformasiModal(null); });
    if ($('btn-import-excel')) $('btn-import-excel').addEventListener('click', function () {
      U.toast('Import Excel akan diaktifkan pada FASE 4.', 'info');
    });

    ['user-search', 'user-filter-role', 'user-filter-kelas'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener('input', renderUsers);
    });

    var fmk = $('filter-mapel-kategori');
    if (fmk) fmk.addEventListener('change', renderMapel);

    ['izin-filter-search', 'izin-filter-kategori', 'izin-filter-kelas', 'izin-filter-status'].forEach(function (id) {
      var el = $(id);
      if (el) el.addEventListener(id === 'izin-filter-search' ? 'input' : 'change', renderIzinAdmin);
    });

    if ($('btn-rekap-harian')) $('btn-rekap-harian').addEventListener('click', function () { loadRekap('harian'); });
    if ($('btn-rekap-bulanan')) $('btn-rekap-bulanan').addEventListener('click', function () { loadRekap('bulanan'); });
    if ($('btn-rekap-csv')) $('btn-rekap-csv').addEventListener('click', exportRekapCsv);
    if ($('btn-rekap-cetak')) $('btn-rekap-cetak').addEventListener('click', function () { window.print(); });
    bindSchoolSettingsEvents();

    // Delegasi aksi tabel pengguna & lihat bukti izin
    document.addEventListener('click', async function (e) {
      var buktiBtn = e.target.closest('button[data-iz-adm-bukti]');
      if (buktiBtn) {
        var bid = buktiBtn.getAttribute('data-iz-adm-bukti');
        var found = buildUnifiedIzinAdminRows().find(function (x) { return String(x.id) === String(bid); });
        if (found && found.buktiUrl) {
          openModal('Bukti Pendukung Izin — ' + found.siswaNama,
            '<div class="flex justify-center bg-slate-50 rounded-xl p-2"><img src="' + U.esc(found.buktiUrl) + '" alt="Bukti Pendukung" class="max-h-[65vh] object-contain rounded-lg"></div>',
            '<button data-close class="px-4 py-2 rounded-lg text-sm font-semibold bg-navy-600 text-white hover:bg-navy-700">Tutup</button>');
        }
        return;
      }
      var t = e.target.closest('button[data-act], button[data-k-act], button[data-j-act], button[data-m-act], button[data-i-act]');
      if (!t) return;
      if (t.dataset.act) return handleUserAction(t);
      if (t.dataset.kAct) return handleKelasAction(t);
      if (t.dataset.jAct) return handleJurusanAction(t);
      if (t.dataset.mAct) return handleMapelAction(t);
      if (t.dataset.iAct) return handleInformasiAction(t);
    });
  }

  // ---------- Aksi tabel: pengguna ----------
  async function handleUserAction(t) {
    var id = t.getAttribute('data-id');
    var act = t.getAttribute('data-act');
    var p = state.profiles.find(function (x) { return x.id === id; });
    if (!p) return;
    if (act === 'detail') return openUserDetailModal(p);
    if (p.role === 'admin' || (state.user && p.id === state.user.id)) {
      U.toast('Akun Admin dilindungi dan tidak dapat diubah melalui menu ini.', 'warning');
      return;
    }
    if (act === 'edit') return openUserModal(p.role, p);
    if (act === 'toggle') {
      var newStatus = p.status === 'aktif' ? 'nonaktif' : 'aktif';
      U.showLoading('Menyimpan…');
      try {
        await window.DB.updateProfile(id, { status: newStatus });
        var hadWali = (p.role === 'guru' && newStatus === 'nonaktif' && Boolean(findWaliKelasByGuru(id)));
        var clearWaliErr = null;
        if (hadWali) {
          try {
            await window.DB.assignWaliKelas(id, null);
          } catch (wErr) {
            clearWaliErr = wErr;
          }
        }
        await refreshAll();
        var stillWaliAfterSync = hadWali && Boolean(findWaliKelasByGuru(id));
        if (clearWaliErr && stillWaliAfterSync) {
          U.toast('Status guru diubah menjadi nonaktif, tetapi pembersihan penugasan wali kelas gagal: ' + ((clearWaliErr && clearWaliErr.message) || 'Error'), 'warning');
        } else {
          U.toast('Status diperbarui.', 'success');
        }
      }
      catch (e) { U.toast(e.message, 'error'); U.hideLoading(); }
      return;
    }
    if (act === 'del') {
      var ok = await U.confirm({ title: 'Hapus Pengguna', message: 'Hapus "' + p.nama + '"? Tindakan ini tidak dapat dibatalkan.', confirmText: 'Ya, hapus' });
      if (!ok) return;
      U.showLoading('Menghapus…');
      try { await window.DB.deleteUser(id); U.toast('Pengguna dihapus.', 'success'); await refreshAll(); }
      catch (e) { U.toast(e.message, 'error'); U.hideLoading(); }
    }
  }

  // ---------- Aksi tabel: kelas ----------
  async function handleKelasAction(t) {
    var id = t.getAttribute('data-k-id');
    var act = t.getAttribute('data-k-act');
    var k = state.kelas.find(function (x) { return x.id === id; });
    if (!k) return;
    if (act === 'edit') return openKelasModal(k);
    if (act === 'del') {
      var used = state.profiles.some(function (p) { return p.kelas === k.nama || p.kelas === k.id; });
      if (used) { U.toast('Kelas masih dipakai siswa. Pindahkan siswa terlebih dahulu.', 'warning'); return; }
      if (k.wali_kelas_id) { U.toast('Kelas masih memiliki wali kelas aktif. Lepas penugasan wali kelas terlebih dahulu.', 'warning'); return; }
      var ok = await U.confirm({ title: 'Hapus Kelas', message: 'Hapus kelas "' + k.nama + '"?', confirmText: 'Ya, hapus' });
      if (!ok) return;
      U.showLoading('Menghapus…');
      try { await window.DB.deleteKelas(id); U.toast('Kelas dihapus.', 'success'); await refreshAll(); }
      catch (e) { U.toast(e.message, 'error'); U.hideLoading(); }
    }
  }

  // ---------- Aksi tabel: jurusan ----------
  async function handleJurusanAction(t) {
    var kode = t.getAttribute('data-j-kode');
    var act = t.getAttribute('data-j-act');
    var j = state.jurusan.find(function (x) { return x.kode === kode; });
    if (!j) return;
    if (act === 'edit') return openJurusanModal(j);
    if (act === 'toggle') {
      var nextStatus = (j.status === 'aktif' || !j.status) ? 'nonaktif' : 'aktif';
      U.showLoading('Memperbarui status…');
      try {
        await window.DB.upsertJurusan({ kode: j.kode, nama: j.nama, status: nextStatus });
        U.toast('Status jurusan "' + j.kode + '" diubah menjadi ' + nextStatus + '.', 'success');
        await refreshAll();
      } catch (e) {
        U.toast(e.message, 'error');
      } finally {
        U.hideLoading();
      }
      return;
    }
    if (act === 'del') {
      var usedByStudent = state.profiles.some(function (p) { return p.role === 'siswa' && p.jurusan === j.kode; });
      var usedByTeacher = state.profiles.some(function (p) { return p.role === 'guru' && p.jurusan === j.kode; });
      var usedByClass = state.kelas.some(function (k) { return k.jurusan === j.kode; });
      if (usedByStudent || usedByTeacher || usedByClass) {
        var reason = usedByStudent ? 'siswa' : (usedByTeacher ? 'guru' : 'kelas');
        U.toast('Jurusan "' + j.kode + '" tidak dapat dihapus karena masih digunakan oleh data ' + reason + '. Anda dapat menonaktifkannya.', 'warning');
        return;
      }
      var ok = await U.confirm({ title: 'Hapus Jurusan', message: 'Hapus jurusan "' + j.kode + ' — ' + j.nama + '"?', confirmText: 'Ya, hapus' });
      if (!ok) return;
      U.showLoading('Menghapus…');
      try { await window.DB.deleteJurusan(kode); U.toast('Jurusan dihapus.', 'success'); await refreshAll(); }
      catch (e) { U.toast(e.message, 'error'); U.hideLoading(); }
    }
  }

  // ---------- Aksi tabel: mapel ----------
  async function handleMapelAction(t) {
    var id = t.getAttribute('data-m-id');
    var act = t.getAttribute('data-m-act');
    var m = state.mapel.find(function (x) { return x.id === id; });
    if (!m) return;
    if (act === 'edit') return openMapelModal(m);
    if (act === 'del') {
      var usedByTeacher = state.profiles.some(function (p) {
        return p.role === 'guru' && Array.isArray(p.subject_ids) && p.subject_ids.indexOf(m.id) !== -1;
      });
      if (usedByTeacher) {
        U.toast('Mata pelajaran "' + m.nama + '" tidak dapat dihapus karena masih diampu oleh guru.', 'warning');
        return;
      }
      var ok = await U.confirm({ title: 'Hapus Mata Pelajaran', message: 'Hapus "' + m.nama + '"?', confirmText: 'Ya, hapus' });
      if (!ok) return;
      U.showLoading('Menghapus…');
      try { await window.DB.deleteMapel(id); U.toast('Mata pelajaran dihapus.', 'success'); await refreshAll(); }
      catch (e) { U.toast(e.message, 'error'); U.hideLoading(); }
    }
  }

  // ---------- Informasi Sekolah CRUD ----------
  function openInformasiModal(existing) {
    var isEdit = !!existing;
    var currentTarget = existing ? (existing.target_type || 'semua_siswa') : '';
    var currentKelasId = existing ? (existing.target_kelas_id || '') : '';

    var kelasOpts = state.kelas.map(function (k) {
      return '<option value="' + U.esc(k.id) + '"' + (String(currentKelasId) === String(k.id) ? ' selected' : '') + '>' +
        U.esc(k.nama) + (k.jurusan ? ' (' + U.esc(k.jurusan) + ')' : '') + '</option>';
    }).join('');

    var body =
      field('Judul Informasi', input('inf-judul', 'text', existing && existing.judul, 'required placeholder="Contoh: Jadwal Penilaian Akhir Semester"')) +
      field('Isi / Deskripsi Informasi',
        '<textarea id="inf-isi" rows="4" required placeholder="Tulis isi informasi secara lengkap…" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">' +
        U.esc((existing && existing.isi) || '') +
        '</textarea>') +
      field('Sasaran Penerima',
        '<select id="inf-target" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">' +
        '<option value=""' + (!currentTarget ? ' selected' : '') + '>— Pilih Sasaran Penerima —</option>' +
        '<option value="semua_siswa"' + (currentTarget === 'semua_siswa' ? ' selected' : '') + '>Semua Siswa</option>' +
        '<option value="kelas"' + (currentTarget === 'kelas' ? ' selected' : '') + '>Kelas Tertentu</option>' +
        '</select>') +
      '<div id="inf-kelas-wrap" class="' + (currentTarget === 'kelas' ? '' : 'hidden') + '">' +
      field('Pilih Kelas Tujuan',
        '<select id="inf-kelas" class="mupa-input w-full px-3 py-2 rounded-lg border border-slate-300 text-sm">' +
        '<option value="">— Pilih Kelas —</option>' + kelasOpts +
        '</select>') +
      '</div>' +
      (isEdit
        ? '<div class="text-xs text-slate-500 bg-slate-50 border border-slate-200 rounded-lg p-2.5 space-y-1">' +
        '<div>Dibuat: <strong>' + U.esc(formatInfoTime(existing.created_at)) + '</strong></div>' +
        '<div>Dipublikasikan: <strong>' + U.esc(formatInfoTime(existing.published_at)) + '</strong></div>' +
        '</div>'
        : '');

    var footer =
      '<button data-close class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-200">Batal</button>' +
      '<button id="inf-save" class="px-4 py-2 rounded-lg text-sm font-semibold text-white bg-navy-600 hover:bg-navy-700">' +
      (isEdit ? 'Simpan Perubahan' : 'Terbitkan Informasi') +
      '</button>';

    openModal(isEdit ? 'Edit Informasi Sekolah' : 'Buat Informasi Sekolah', body, footer);

    var targetEl = document.getElementById('inf-target');
    var kelasWrapEl = document.getElementById('inf-kelas-wrap');
    var kelasEl = document.getElementById('inf-kelas');
    if (targetEl && kelasWrapEl) {
      targetEl.addEventListener('change', function () {
        if (this.value === 'kelas') {
          kelasWrapEl.classList.remove('hidden');
        } else {
          kelasWrapEl.classList.add('hidden');
          if (kelasEl) kelasEl.value = '';
        }
      });
    }

    var saveBtn = document.getElementById('inf-save');
    if (saveBtn) {
      saveBtn.addEventListener('click', function () { saveInformasi(existing); });
    }
  }

  async function saveInformasi(existing) {
    if (isSavingInformasi) return;
    var judul = (document.getElementById('inf-judul').value || '').trim();
    var isi = (document.getElementById('inf-isi').value || '').trim();
    var targetType = (document.getElementById('inf-target').value || '').trim();
    var kelasEl = document.getElementById('inf-kelas');
    var targetKelasId = targetType === 'kelas' && kelasEl ? (kelasEl.value || '').trim() : '';

    if (!judul) { U.toast('Judul informasi wajib diisi.', 'warning'); return; }
    if (!isi) { U.toast('Isi informasi wajib diisi.', 'warning'); return; }
    if (targetType !== 'semua_siswa' && targetType !== 'kelas') {
      U.toast('Sasaran penerima wajib dipilih.', 'warning');
      return;
    }
    if (targetType === 'kelas' && !targetKelasId) {
      U.toast('Kelas wajib dipilih jika sasaran adalah kelas tertentu.', 'warning');
      return;
    }

    var targetKelasObj = targetKelasId ? state.kelas.find(function (k) { return String(k.id) === String(targetKelasId); }) : null;
    if (targetType === 'kelas' && !targetKelasObj) {
      U.toast('Kelas yang dipilih tidak valid.', 'warning');
      return;
    }

    var saveBtn = document.getElementById('inf-save');
    isSavingInformasi = true;
    if (saveBtn) saveBtn.disabled = true;
    U.showLoading(existing ? 'Menyimpan perubahan…' : 'Menerbitkan informasi…');
    try {
      var payload = {
        judul: judul,
        isi: isi,
        target_type: targetType,
        target_kelas_id: targetType === 'kelas' ? targetKelasObj.id : null,
        target_kelas_nama: targetType === 'kelas' ? targetKelasObj.nama : null
      };
      if (existing) {
        await window.DB.updateInformasiSekolah(existing.id, payload);
        U.toast('Informasi sekolah diperbarui.', 'success');
      } else {
        await window.DB.createInformasiSekolah(payload);
        U.toast('Informasi sekolah berhasil diterbitkan.', 'success');
      }
      closeModal();
      await refreshAll();
    } catch (e) {
      U.toast((e && e.message) || 'Gagal menyimpan informasi sekolah.', 'error');
    } finally {
      isSavingInformasi = false;
      if (saveBtn) saveBtn.disabled = false;
      U.hideLoading();
    }
  }

  async function handleInformasiAction(t) {
    var id = t.getAttribute('data-i-id');
    var act = t.getAttribute('data-i-act');
    var info = state.informasi.find(function (x) { return String(x.id) === String(id); });
    if (!info) return;
    if (act === 'edit') return openInformasiModal(info);
    if (act === 'del') {
      var ok = await U.confirm({
        title: 'Hapus Informasi Sekolah',
        message: 'Hapus informasi "' + info.judul + '"? Tindakan ini tidak dapat dibatalkan.',
        confirmText: 'Ya, hapus'
      });
      if (!ok) return;
      U.showLoading('Menghapus…');
      try {
        await window.DB.deleteInformasiSekolah(id);
        U.toast('Informasi sekolah dihapus.', 'success');
        await refreshAll();
      } catch (e) {
        U.toast((e && e.message) || 'Gagal menghapus informasi.', 'error');
        U.hideLoading();
      }
    }
  }

  // ---------- Pengaturan Sekolah (Identitas + Google Maps Lokasi) ----------
  function getEffectiveSchoolSettings() {
    if (state.settings) return state.settings;
    if (window.DB && typeof window.DB.getDefaultSchoolSettings === 'function') {
      return window.DB.getDefaultSchoolSettings();
    }
    var m = window.MUPA || {};
    var sch = m.school || {};
    return {
      nama_sekolah: m.schoolName || 'SMKS Muhammadiyah Pakem',
      school_lat: isFinite(Number(sch.lat)) ? Number(sch.lat) : -7.663035,
      school_lng: isFinite(Number(sch.lng)) ? Number(sch.lng) : 110.4143683,
      parking_radius_m: Number(sch.radiusM) || 100,
      logo_url: null
    };
  }

  function setAdminGmapsNote(msg, tone) {
    var note = document.getElementById('admin-gmaps-note');
    if (!note) return;
    if (!msg) {
      note.textContent = '';
      note.classList.add('hidden');
      return;
    }
    note.textContent = msg;
    note.className = 'text-xs font-medium ' + (tone === 'error' ? 'text-rose-600' : 'text-amber-700');
    note.classList.remove('hidden');
  }

  function updateAdminMapFromInputs(recenter) {
    if (!adminGmap || !adminGmapMarker || !adminGmapCircle) return;
    var latEl = document.getElementById('set-school-lat');
    var lngEl = document.getElementById('set-school-lng');
    var radEl = document.getElementById('set-school-radius');
    var lat = latEl ? Number(latEl.value) : NaN;
    var lng = lngEl ? Number(lngEl.value) : NaN;
    var rad = radEl ? Number(radEl.value) : NaN;

    if (isFinite(lat) && lat >= -90 && lat <= 90 && isFinite(lng) && lng >= -180 && lng <= 180) {
      var pos = { lat: lat, lng: lng };
      adminGmapMarker.setPosition(pos);
      adminGmapCircle.setCenter(pos);
      if (recenter) adminGmap.panTo(pos);
    }
    if (isFinite(rad) && rad >= 10 && rad <= 10000) {
      adminGmapCircle.setRadius(Math.round(rad));
    }
  }

  function syncCoordinateInputsFromLatLng(lat, lng) {
    var latEl = document.getElementById('set-school-lat');
    var lngEl = document.getElementById('set-school-lng');
    if (latEl) latEl.value = Number(lat).toFixed(7);
    if (lngEl) lngEl.value = Number(lng).toFixed(7);
    // Sengaja TIDAK mengubah #set-school-radius agar radius geofence tetap terjaga
    if (adminGmapCircle) {
      adminGmapCircle.setCenter({ lat: Number(lat), lng: Number(lng) });
    }
  }

  function initOrSyncAdminMap() {
    var mapEl = document.getElementById('admin-school-map');
    if (!mapEl) return;
    var s = getEffectiveSchoolSettings();
    var latEl = document.getElementById('set-school-lat');
    var lngEl = document.getElementById('set-school-lng');
    var radEl = document.getElementById('set-school-radius');
    var lat = (latEl && latEl.value !== '' && isFinite(Number(latEl.value))) ? Number(latEl.value) : Number(s.school_lat);
    var lng = (lngEl && lngEl.value !== '' && isFinite(Number(lngEl.value))) ? Number(lngEl.value) : Number(s.school_lng);
    var rad = (radEl && radEl.value !== '' && Number(radEl.value) >= 10) ? Number(radEl.value) : Number(s.parking_radius_m || 100);

    if (adminGmap && adminGmapMarker && adminGmapCircle) {
      updateAdminMapFromInputs(true);
      return;
    }

    if (!window.Layout || typeof window.Layout.loadGoogleMapsApi !== 'function') {
      setAdminGmapsNote('Loader Google Maps tidak tersedia. Gunakan input latitude & longitude manual.', 'warn');
      return;
    }
    if (adminGmapInitPromise) return;

    adminGmapInitPromise = window.Layout.loadGoogleMapsApi().then(function (gmaps) {
      var container = document.getElementById('admin-school-map');
      if (!container || !gmaps || typeof gmaps.Map !== 'function') return;
      container.className = 'w-full h-[300px] sm:h-[340px] rounded-xl border border-slate-300 overflow-hidden bg-slate-100';
      container.innerHTML = '';

      var centerPos = { lat: lat, lng: lng };
      adminGmap = new gmaps.Map(container, {
        center: centerPos,
        zoom: 17,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true
      });
      adminGmapMarker = new gmaps.Marker({
        position: centerPos,
        map: adminGmap,
        draggable: true,
        title: s.nama_sekolah || 'Lokasi Sekolah'
      });
      adminGmapCircle = new gmaps.Circle({
        map: adminGmap,
        center: centerPos,
        radius: rad,
        strokeColor: '#0D9488',
        strokeOpacity: 0.85,
        strokeWeight: 2,
        fillColor: '#0D9488',
        fillOpacity: 0.16
      });

      adminGmapMarker.addListener('dragend', function (ev) {
        if (!ev || !ev.latLng) return;
        syncCoordinateInputsFromLatLng(ev.latLng.lat(), ev.latLng.lng());
      });

      adminGmap.addListener('click', function (ev) {
        if (!ev || !ev.latLng) return;
        adminGmapMarker.setPosition(ev.latLng);
        syncCoordinateInputsFromLatLng(ev.latLng.lat(), ev.latLng.lng());
      });

      setAdminGmapsNote('');
    }).catch(function (err) {
      adminGmapInitPromise = null;
      adminGmap = null;
      adminGmapMarker = null;
      adminGmapCircle = null;
      var container = document.getElementById('admin-school-map');
      if (container) {
        container.innerHTML = '<div class="flex flex-col items-center justify-center h-full px-4 text-center text-xs text-slate-500 space-y-1">' +
          '<p class="font-semibold text-slate-700">Google Maps belum dapat dimuat di browser ini.</p>' +
          '<p>Periksa koneksi internet atau pembatasan HTTP Referrer / billing API key pada Google Cloud Console. Input koordinat manual di bawah tetap dapat disimpan.</p>' +
          '</div>';
      }
      var code = err && err.message ? err.message : '';
      setAdminGmapsNote(code === 'AUTH_FAILED'
        ? 'Google Maps ditolak (cek HTTP Referrer / Maps JavaScript API / Billing di Google Cloud Console). Input koordinat manual tetap aktif.'
        : 'Peta Google Maps tidak tersedia sementara (' + (code || 'LOAD_FAIL') + '). Anda tetap dapat mengisi Latitude & Longitude secara manual.', 'error');
    });
  }

  function renderSchoolSettings() {
    var s = getEffectiveSchoolSettings();
    var nameEl = document.getElementById('set-school-name');
    var prevEl = document.getElementById('set-school-logo-preview');
    var latEl = document.getElementById('set-school-lat');
    var lngEl = document.getElementById('set-school-lng');
    var radEl = document.getElementById('set-school-radius');

    if (nameEl) nameEl.value = s.nama_sekolah || '';
    if (prevEl && pendingSchoolLogoUrl === undefined) {
      var defLogo = (window.Layout && window.Layout.DEFAULT_SCHOOL_LOGO) || '/assets/logo1.png';
      prevEl.onerror = function () {
        prevEl.onerror = null;
        if (prevEl.getAttribute('src') !== defLogo) prevEl.src = defLogo;
      };
      prevEl.src = (s.logo_url && String(s.logo_url).trim()) || defLogo;
    }
    if (latEl) latEl.value = isFinite(Number(s.school_lat)) ? String(Number(s.school_lat)) : '-7.663035';
    if (lngEl) lngEl.value = isFinite(Number(s.school_lng)) ? String(Number(s.school_lng)) : '110.4143683';
    if (radEl) radEl.value = String(Number(s.parking_radius_m) || 100);

    initOrSyncAdminMap();
  }

  function setSchoolLogoError(msg) {
    var errEl = document.getElementById('set-logo-error');
    if (!errEl) return;
    if (msg) {
      errEl.textContent = msg;
      errEl.classList.remove('hidden');
    } else {
      errEl.textContent = '';
      errEl.classList.add('hidden');
    }
  }

  function bindSchoolSettingsEvents() {
    var pickBtn = document.getElementById('btn-pick-school-logo');
    var resetLogoBtn = document.getElementById('btn-reset-school-logo');
    var fileInput = document.getElementById('set-school-logo-input');
    var prevImg = document.getElementById('set-school-logo-preview');
    var fileLabel = document.getElementById('set-logo-filename');
    var saveIdentityBtn = document.getElementById('btn-save-school-identity');
    var saveLocationBtn = document.getElementById('btn-save-school-location');
    var resetLocBtn = document.getElementById('btn-reset-school-location');
    var latInput = document.getElementById('set-school-lat');
    var lngInput = document.getElementById('set-school-lng');
    var radInput = document.getElementById('set-school-radius');

    if (pickBtn && fileInput) {
      pickBtn.addEventListener('click', function () { fileInput.click(); });
    }

    if (fileInput) {
      fileInput.addEventListener('change', async function () {
        var file = fileInput.files && fileInput.files[0];
        if (!file) return;
        setSchoolLogoError('');
        if (fileLabel) fileLabel.textContent = 'Memproses ' + file.name + '…';
        try {
          if (!window.Layout || typeof window.Layout.processSchoolLogoFile !== 'function') {
            throw new Error('Pemroses gambar tidak tersedia.');
          }
          var processed = await window.Layout.processSchoolLogoFile(file);
          pendingSchoolLogoUrl = processed.dataUrl;
          if (prevImg) prevImg.src = processed.dataUrl;
          var kb = Math.max(1, Math.round(file.size / 1024));
          if (fileLabel) fileLabel.textContent = file.name + ' (' + kb + ' KB) — siap disimpan';
        } catch (err) {
          fileInput.value = '';
          if (fileLabel) fileLabel.textContent = 'Format: JPG, JPEG, PNG • Maksimal 3 MB';
          var msg = (err && err.message) || 'Gambar logo tidak valid.';
          setSchoolLogoError(msg);
          U.toast(msg, 'error');
        }
      });
    }

    if (resetLogoBtn) {
      resetLogoBtn.addEventListener('click', function () {
        setSchoolLogoError('');
        pendingSchoolLogoUrl = null;
        if (fileInput) fileInput.value = '';
        var defLogo = (window.Layout && window.Layout.DEFAULT_SCHOOL_LOGO) || '/assets/logo1.png';
        if (prevImg) prevImg.src = defLogo;
        if (fileLabel) fileLabel.textContent = 'Logo default akan diterapkan setelah klik Simpan Identitas.';
      });
    }

    if (saveIdentityBtn) {
      saveIdentityBtn.addEventListener('click', async function () {
        if (isSavingIdentity) return;
        var nameEl = document.getElementById('set-school-name');
        var namaSekolah = nameEl ? nameEl.value.trim() : '';
        if (!namaSekolah) {
          U.toast('Nama sekolah wajib diisi.', 'warning');
          return;
        }
        isSavingIdentity = true;
        saveIdentityBtn.disabled = true;
        U.showLoading('Menyimpan identitas sekolah…');
        try {
          var patch = { nama_sekolah: namaSekolah };
          if (pendingSchoolLogoUrl !== undefined) {
            patch.logo_url = pendingSchoolLogoUrl;
          }
          var updated = await window.DB.updateSettings(patch);
          state.settings = updated;
          pendingSchoolLogoUrl = undefined;
          if (window.Layout && typeof window.Layout.applySchoolBranding === 'function') {
            window.Layout.applySchoolBranding(updated);
          }
          if (fileLabel) fileLabel.textContent = 'Format: JPG, JPEG, PNG • Maksimal 3 MB';
          renderSchoolSettings();
          U.toast('Identitas sekolah berhasil disimpan.', 'success');
        } catch (e) {
          U.toast((e && e.message) || 'Gagal menyimpan identitas sekolah.', 'error');
        } finally {
          isSavingIdentity = false;
          saveIdentityBtn.disabled = false;
          U.hideLoading();
        }
      });
    }

    [latInput, lngInput].forEach(function (el) {
      if (el) {
        el.addEventListener('input', function () { updateAdminMapFromInputs(true); });
      }
    });
    if (radInput) {
      radInput.addEventListener('input', function () { updateAdminMapFromInputs(false); });
    }

    if (resetLocBtn) {
      resetLocBtn.addEventListener('click', function () {
        if (latInput) latInput.value = '-7.663035';
        if (lngInput) lngInput.value = '110.4143683';
        // Radius tetap sesuai nilai sekarang (tidak diubah otomatis)
        updateAdminMapFromInputs(true);
        U.toast('Koordinat awal sekolah (-7.663035, 110.4143683) dimuat. Klik Simpan Lokasi untuk menyimpan.', 'info');
      });
    }

    if (saveLocationBtn) {
      saveLocationBtn.addEventListener('click', async function () {
        if (isSavingLocation) return;
        var lat = latInput ? Number(latInput.value) : NaN;
        var lng = lngInput ? Number(lngInput.value) : NaN;
        var rad = radInput ? Math.round(Number(radInput.value)) : NaN;

        if (!isFinite(lat) || lat < -90 || lat > 90) {
          U.toast('Latitude tidak valid (harus antara -90 dan 90).', 'warning');
          return;
        }
        if (!isFinite(lng) || lng < -180 || lng > 180) {
          U.toast('Longitude tidak valid (harus antara -180 dan 180).', 'warning');
          return;
        }
        if (!isFinite(rad) || rad < 10 || rad > 10000) {
          U.toast('Radius geofence harus antara 10 sampai 10000 meter.', 'warning');
          return;
        }

        isSavingLocation = true;
        saveLocationBtn.disabled = true;
        U.showLoading('Menyimpan lokasi sekolah…');
        try {
          var updated = await window.DB.updateSettings({
            school_lat: lat,
            school_lng: lng,
            parking_radius_m: rad
          });
          state.settings = updated;
          if (window.Layout && typeof window.Layout.applySchoolBranding === 'function') {
            window.Layout.applySchoolBranding(updated);
          }
          renderSchoolSettings();
          U.toast('Lokasi dan radius sekolah berhasil disimpan.', 'success');
        } catch (e) {
          U.toast((e && e.message) || 'Gagal menyimpan lokasi sekolah.', 'error');
        } finally {
          isSavingLocation = false;
          saveLocationBtn.disabled = false;
          U.hideLoading();
        }
      });
    }
  }
})();
















