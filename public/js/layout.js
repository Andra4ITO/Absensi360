/* ============================================================
 * layout.js — Kerangka dashboard bersama (sidebar + topbar).
 * Dipakai dashboard admin/guru/siswa. Memuat SETELAH auth.js.
 *
 * Pemakaian: <body data-page="admin" data-title="Dashboard"> <div id="app"></div>
 * Lalu: Layout.mount(onReady, requiredRole) -> render shell, guard role,
 * panggil onReady({ user, root }) saat siap.
 * ============================================================ */
(function () {
  'use strict';

  var NAV = {
    admin: [
      { href: '/dashboard-admin.html', label: 'Ringkasan', icon: 'home', key: 'ringkasan' },
      { href: '/dashboard-admin.html#pengguna', label: 'Manajemen Pengguna', icon: 'users', key: 'pengguna' },
      { href: '/dashboard-admin.html#jurusan', label: 'Master Data Jurusan', icon: 'academic', key: 'jurusan' },
      { href: '/dashboard-admin.html#kelas', label: 'Data Kelas', icon: 'grid', key: 'kelas' },
      { href: '/dashboard-admin.html#mapel', label: 'Mata Pelajaran', icon: 'book', key: 'mapel' },
      { href: '/dashboard-admin.html#informasi', label: 'Informasi Sekolah', icon: 'bell', key: 'informasi' },
      { href: '/dashboard-admin.html#rekap', label: 'Rekap Presensi', icon: 'chart', key: 'rekap' }
    ],
    guru: [
      { href: '/dashboard-guru.html', label: 'Ringkasan', icon: 'home', key: 'ringkasan' },
      { href: '/dashboard-guru.html#sesi', label: 'Sesi Presensi QR', icon: 'qr', key: 'sesi' },
      { href: '/dashboard-guru.html#hadir', label: 'Daftar Hadir', icon: 'users', key: 'hadir' },
      { href: '/dashboard-guru.html#riwayat', label: 'Riwayat Sesi', icon: 'clock', key: 'riwayat' }
    ],
    siswa: [
      { href: '/dashboard-siswa.html', label: 'Beranda', icon: 'home', key: 'beranda' },
      { href: '/dashboard-siswa.html#scan', label: 'Presensi QR', icon: 'qr', key: 'scan' },
      { href: '/dashboard-siswa.html#riwayat', label: 'Riwayat Saya', icon: 'clock', key: 'riwayat' },
      { href: '/dashboard-siswa.html#parkir', label: 'Parkir', icon: 'car', key: 'parkir' }
    ]
  };

  var ICONS = {
    home: '<path stroke-linecap="round" stroke-linejoin="round" d="M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6"/>',
    users: '<path stroke-linecap="round" stroke-linejoin="round" d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"/>',
    academic: '<path stroke-linecap="round" stroke-linejoin="round" d="M12 14l9-5-9-5-9 5 9 5z"/><path stroke-linecap="round" stroke-linejoin="round" d="M12 14l6.16-3.422a12.083 12.083 0 01.665 6.479A11.952 11.952 0 0012 20.055a11.952 11.952 0 00-6.824-2.998 12.078 12.078 0 01.665-6.479L12 14z"/><path stroke-linecap="round" stroke-linejoin="round" d="M12 14v7"/>',
    grid: '<path stroke-linecap="round" stroke-linejoin="round" d="M4 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2V6zM14 6a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2V6zM4 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2H6a2 2 0 01-2-2v-2zM14 16a2 2 0 012-2h2a2 2 0 012 2v2a2 2 0 01-2 2h-2a2 2 0 01-2-2v-2z"/>',
    book: '<path stroke-linecap="round" stroke-linejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253"/>',
    chart: '<path stroke-linecap="round" stroke-linejoin="round" d="M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2zm0 0V9a2 2 0 012-2h2a2 2 0 012 2v10m-6 0a2 2 0 002 2h2a2 2 0 002-2m0 0V5a2 2 0 012-2h2a2 2 0 012 2v14a2 2 0 002 2h2a2 2 0 002-2V5a2 2 0 012-2h2a2 2 0 012 2v14z"/>',
    qr: '<path stroke-linecap="round" stroke-linejoin="round" d="M12 4v1m6 11h2m-6 0h-2v4m0-11v3m0 0h.01M12 12h.01M4 20h4a1 1 0 001-1v-4a1 1 0 00-1-1H4a1 1 0 00-1 1v4a1 1 0 001 1zM4 8h4a1 1 0 001-1V4a1 1 0 00-1-1H4a1 1 0 00-1 1v3a1 1 0 001 1zM14 8h6M14 4h2M20 4h.01"/>',
    clock: '<path stroke-linecap="round" stroke-linejoin="round" d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"/>',
    bell: '<path stroke-linecap="round" stroke-linejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9"/>',
    car: '<path stroke-linecap="round" stroke-linejoin="round" d="M9 17a2 2 0 11-4 0 2 2 0 014 0zM19 17a2 2 0 11-4 0 2 2 0 014 0z"/><path stroke-linecap="round" stroke-linejoin="round" d="M13 16V6a1 1 0 00-1-1H4a1 1 0 00-1 1v10a1 1 0 001 1h2m0 0a2 2 0 104 0m0 0h2m0 0a2 2 0 104 0m0 0h2a1 1 0 001-1v-3.65a1 1 0 00-.22-.62l-3-3.73a1 1 0 00-.78-.37H13z"/>'
  };

  function icon(name) {
    return '<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24">' + (ICONS[name] || ICONS.home) + '</svg>';
  }

  function mount(onReady, requiredRole) {
    var role = document.body.getAttribute('data-guard') || document.body.getAttribute('data-page');
    var hash = (location.hash || '').replace('#', '');
    window.Auth.requireRole(requiredRole || role).then(function (user) {
      if (!user) return; // sudah di-redirect oleh guard
      renderShell(user, role, hash);
      window.UI.ensureToastContainer();
      if (typeof onReady === 'function') onReady({ user: user, root: document.getElementById('page-content') });
      bindMobileToggle();
    }).catch(function (err) {
      // Tangani error dari guard (mis. resolveSessionUser melempar Error).
      // Pastikan arahkan ke login agar tidak ada halaman yang terbuka tanpa autentikasi.
      console.error('[Layout] Guard error:', err && err.message ? err.message : err);
      window.location.href = '/';
    });
  }

  function renderShell(user, role, activeKey) {
    var items = NAV[role] || [];
    var firstKey = (items[0] || {}).key;
    var navHtml = items.map(function (it) {
      var active = (it.key === activeKey) || (!activeKey && it.key === firstKey);
      return '<a href="' + it.href + '" class="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition ' +
        (active ? 'bg-navy-600 text-white' : 'text-navy-100 hover:bg-white/10') + '">' +
        icon(it.icon) + '<span>' + it.label + '</span></a>';
    }).join('');

    var roleLabel = { admin: 'Admin / Kesiswaan', guru: 'Guru', siswa: 'Siswa' }[role] || role;

    var initialChar = window.UI && window.UI.initials ? window.UI.initials(user.nama || 'A') : String((user.nama || 'A').charAt(0)).toUpperCase();
    var html =
      '<div class="min-h-screen flex bg-slate-100">' +
      '<aside id="sidebar" class="mupa-sidebar mupa-no-print fixed lg:static inset-y-0 left-0 z-40 w-64 bg-navy-800 text-white flex flex-col -translate-x-full lg:translate-x-0">' +
      '<div class="p-5 flex items-center gap-3 border-b border-white/10">' +
      '<img src="/assets/logo1.png" alt="Logo Absensi360" class="w-10 h-10 rounded-lg bg-white/10 p-1 object-contain shrink-0" style="object-fit: contain;">' +
      '<div><p class="font-bold text-sm leading-tight">Presensi MUPA</p><p class="text-navy-300 text-xs">' + window.MUPA.schoolName + '</p></div>' +
      '</div>' +
      '<div class="p-4 mx-3 my-3 rounded-xl bg-white/5 border border-white/10">' +
      '<div class="flex items-center gap-3">' +
      '<button type="button" id="admin-sidebar-avatar" aria-label="Ubah foto profil" title="Klik untuk ubah foto profil" ' +
      'class="mupa-sidebar-avatar-btn relative w-10 h-10 rounded-full bg-teal-500/20 border border-teal-400/40 text-teal-300 flex items-center justify-center font-bold text-sm shrink-0 cursor-pointer group focus:outline-none focus:ring-2 focus:ring-teal-400">' +
      '<span class="mupa-avatar-frame w-full h-full rounded-full overflow-hidden flex items-center justify-center relative">' +
      '<img data-avatar-img alt="' + window.UI.esc(user.nama || 'Admin') + '" class="w-full h-full object-cover hidden" style="object-fit:cover;">' +
      '<span data-avatar-initial id="sidebar-user-initial">' + window.UI.esc(initialChar) + '</span>' +
      '<span class="mupa-avatar-hover hidden sm:flex absolute inset-0 bg-slate-900/45 opacity-0 group-hover:opacity-100 transition-opacity items-center justify-center pointer-events-none">' +
      '<svg class="w-4 h-4 text-white" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/><path stroke-linecap="round" stroke-linejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"/></svg>' +
      '</span></span>' +
      '<span aria-hidden="true" class="mupa-avatar-cam absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-teal-500 text-white border border-navy-900 shadow flex items-center justify-center pointer-events-none">' +
      '<svg class="w-2.5 h-2.5" fill="none" stroke="currentColor" stroke-width="2.2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M3 9a2 2 0 012-2h.93a2 2 0 001.664-.89l.812-1.22A2 2 0 0110.07 4h3.86a2 2 0 011.664.89l.812 1.22A2 2 0 0018.07 7H19a2 2 0 012 2v9a2 2 0 01-2 2H5a2 2 0 01-2-2V9z"/><path stroke-linecap="round" stroke-linejoin="round" d="M15 13a3 3 0 11-6 0 3 3 0 016 0z"/></svg>' +
      '</span></button>' +
      '<div class="min-w-0 flex-1">' +
      '<p id="sidebar-user-name" class="font-semibold text-sm text-white truncate leading-tight">' + window.UI.esc(user.nama || 'Admin') + '</p>' +
      '<p id="sidebar-user-sub" class="text-xs text-teal-300 truncate mt-0.5">' + roleLabel + '</p>' +
      '</div></div></div>' +
      '<nav class="flex-1 p-3 space-y-1 overflow-y-auto mupa-scroll">' + navHtml + '</nav>' +
      '<div class="p-3 border-t border-white/10">' +
      '<button id="logout-btn" class="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-rose-200 hover:bg-rose-500/20 transition">' +
      '<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="1.8" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/></svg>' +
      '<span>Keluar</span></button>' +
      '</div>' +
      '</aside>' +
      '<div id="sidebar-overlay" class="mupa-no-print fixed inset-0 z-30 bg-slate-900/40 hidden lg:hidden"></div>' +
      '<div class="flex-1 flex flex-col min-w-0 min-h-0 overflow-y-auto">' +
      '<header class="mupa-no-print bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center gap-3">' +
      '<button id="sidebar-toggle" class="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100" aria-label="Menu">' +
      '<svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 12h16M4 18h16"/></svg></button>' +
      '<div class="min-w-0">' +
      '<p class="font-semibold text-slate-800 truncate">' + window.UI.esc(document.body.getAttribute('data-title') || 'Dashboard') + '</p>' +
      '<p class="text-xs text-slate-500">' + roleLabel + '</p>' +
      '</div>' +
      '<div class="ml-auto flex items-center gap-3">' +
      '<div class="text-right hidden sm:block">' +
      '<p class="text-sm font-semibold text-slate-800 leading-tight">' + window.UI.esc(user.nama || '') + '</p>' +
      '<p class="text-xs text-slate-500">' + window.UI.esc(user.nis || user.kelas || '') + '</p>' +
      '</div>' +
      '<span id="user-avatar">' + window.UI.avatarImg(user, 40) + '</span>' +
      '</div>' +
      '</header>' +
      '<main id="page-content" class="flex-1 p-4 sm:p-6 space-y-6"></main>' +
      '<div id="toast-container" class="fixed top-4 right-4 z-[9999] space-y-2"></div>' +
      '</div>' +
      '</div>';

    document.body.innerHTML = html;
    initSidebarProfileAvatar({
      elementId: 'admin-sidebar-avatar',
      getUser: function () { return user; }
    });
    var lo = document.getElementById('logout-btn');
    if (lo) lo.addEventListener('click', function () { window.Auth.logout(); });

    // Sinkronisasi navigasi aktif ketika URL hash berubah
    window.addEventListener('hashchange', function () {
      var currentHash = (location.hash || '').replace('#', '');
      var links = document.querySelectorAll('#sidebar nav a');
      links.forEach(function (link) {
        var href = link.getAttribute('href') || '';
        var linkHash = href.indexOf('#') !== -1 ? href.split('#')[1] : '';
        var isAct = (linkHash === currentHash) || (!currentHash && !linkHash);
        if (isAct) {
          link.className = 'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition bg-navy-600 text-white';
        } else {
          link.className = 'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition text-navy-100 hover:bg-white/10';
        }
      });
      if (window.innerWidth < 1024) {
        var sb = document.getElementById('sidebar');
        var ov = document.getElementById('sidebar-overlay');
        if (sb) sb.classList.add('-translate-x-full');
        if (ov) ov.classList.add('hidden');
      }
    });
  }

  function bindMobileToggle() {
    var sb = document.getElementById('sidebar');
    var ov = document.getElementById('sidebar-overlay');
    var tg = document.getElementById('sidebar-toggle');
    function open() { sb.classList.remove('-translate-x-full'); ov.classList.remove('hidden'); }
    function close() { sb.classList.add('-translate-x-full'); ov.classList.add('hidden'); }
    if (tg) tg.addEventListener('click', open);
    if (ov) ov.addEventListener('click', close);
  }

  // ---------- Foto Profil Sidebar Kiri (Admin, Guru, Siswa) ----------
  function getInitialChar(user) {
    var nama = (user && (user.nama || user.name || user.email)) || 'U';
    if (window.UI && typeof window.UI.initials === 'function') {
      return window.UI.initials(nama);
    }
    return String(nama).trim().charAt(0).toUpperCase() || 'U';
  }

  function syncSidebarAvatar(elOrId, user) {
    var el = typeof elOrId === 'string' ? document.getElementById(elOrId) : elOrId;
    if (!el) return;
    var img = el.querySelector('[data-avatar-img]');
    var initEl = el.querySelector('[data-avatar-initial]') || document.getElementById('user-initial');
    var initialChar = getInitialChar(user);
    if (initEl) initEl.textContent = initialChar;

    var url = (window.UI && typeof window.UI.resolveAvatarUrl === 'function')
      ? window.UI.resolveAvatarUrl(user)
      : (user && (user.photo_url || user.photoUrl));
    if (img && url) {
      img.onerror = function () {
        img.onerror = null;
        img.classList.add('hidden');
        img.removeAttribute('src');
        if (initEl) initEl.classList.remove('hidden');
      };
      img.alt = (user && (user.nama || user.name)) || 'Foto Profil';
      img.src = url;
      img.classList.remove('hidden');
      if (initEl) initEl.classList.add('hidden');
    } else if (img) {
      img.classList.add('hidden');
      img.removeAttribute('src');
      if (initEl) initEl.classList.remove('hidden');
    }
  }

  function processProfileImageFile(file) {
    return new Promise(function (resolve, reject) {
      try {
        window.DB.validateProfilePhotoFile(file);
      } catch (err) {
        return reject(err);
      }
      var reader = new FileReader();
      reader.onerror = function () {
        reject(new Error('Gagal membaca file gambar dari perangkat.'));
      };
      reader.onload = function (ev) {
        var img = new Image();
        img.onerror = function () {
          reject(new Error('File bukan gambar JPG, JPEG, atau PNG yang valid.'));
        };
        img.onload = function () {
          try {
            var TARGET_MAX_BYTES = 25 * 1024; // 25 KB target kompresi
            var w = img.naturalWidth || img.width || 256;
            var h = img.naturalHeight || img.height || 256;

            function renderJpeg(maxSide, quality) {
              var scale = Math.min(1, maxSide / Math.max(w, h));
              var tw = Math.max(1, Math.round(w * scale));
              var th = Math.max(1, Math.round(h * scale));
              var c = document.createElement('canvas');
              c.width = tw;
              c.height = th;
              var cx = c.getContext('2d');
              if (!cx) throw new Error('Browser tidak mendukung pemrosesan gambar.');
              cx.fillStyle = '#FFFFFF';
              cx.fillRect(0, 0, tw, th);
              cx.drawImage(img, 0, 0, tw, th);
              var url = c.toDataURL('image/jpeg', quality);
              var b64Idx = url.indexOf(',');
              var rawBytes = b64Idx !== -1 ? Math.ceil((url.length - b64Idx - 1) * 3 / 4) : url.length;
              return { canvas: c, dataUrl: url, bytes: rawBytes, quality: quality };
            }

            // Prioritas 1: maks 256x256 px, kualitas JPEG 0.80 dengan rasio aspek tetap terjaga
            var best = renderJpeg(256, 0.80);
            var attempts = [
              [256, 0.70], [256, 0.60], [256, 0.50],
              [192, 0.70], [192, 0.55], [160, 0.55]
            ];
            for (var i = 0; i < attempts.length && best.bytes > TARGET_MAX_BYTES; i++) {
              var cand = renderJpeg(attempts[i][0], attempts[i][1]);
              if (cand.bytes < best.bytes) best = cand;
            }

            var outMime = 'image/jpeg';
            if (typeof best.canvas.toBlob === 'function') {
              best.canvas.toBlob(function (blob) {
                resolve({ dataUrl: best.dataUrl, blob: blob || null, file: file });
              }, outMime, best.quality);
            } else {
              resolve({ dataUrl: best.dataUrl, blob: null, file: file });
            }
          } catch (procErr) {
            reject(procErr);
          }
        };
        img.src = ev.target && ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function openPhotoPickerModal(opts) {
    var existing = document.getElementById('mupa-profile-photo-modal');
    if (existing) existing.remove();

    var user = opts.getUser ? opts.getUser() : opts.user;
    if (!user || !(user.id || user.uid)) {
      if (window.UI) window.UI.toast('Profil pengguna belum siap.', 'error');
      return;
    }

    var U = window.UI;
    var nama = user.nama || user.name || 'Pengguna';
    var initialChar = getInitialChar(user);
    var curUrl = (window.UI && typeof window.UI.resolveAvatarUrl === 'function')
      ? window.UI.resolveAvatarUrl(user)
      : (user.photo_url || user.photoUrl || '');
    var selectedPayload = null;

    var wrap = document.createElement('div');
    wrap.id = 'mupa-profile-photo-modal';
    wrap.className = 'fixed inset-0 z-[10002] bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4';
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    wrap.setAttribute('aria-labelledby', 'mupa-photo-modal-title');
    wrap.innerHTML =
      '<div class="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden border border-slate-100">' +
      '<div class="px-5 py-4 border-b border-slate-100 flex items-center justify-between">' +
      '<div class="min-w-0">' +
      '<h3 id="mupa-photo-modal-title" class="text-base font-bold text-slate-800">Ubah Foto Profil</h3>' +
      '<p class="text-xs text-slate-500 truncate mt-0.5">' + U.esc(nama) + '</p>' +
      '</div>' +
      '<button type="button" id="mupa-photo-close" aria-label="Tutup dialog" class="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100">' +
      '<svg class="w-5 h-5" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>' +
      '</button></div>' +
      '<div class="p-5 space-y-4">' +
      '<div class="flex flex-col items-center gap-3">' +
      '<div class="w-28 h-28 rounded-full overflow-hidden border-2 border-teal-500/40 bg-navy-800 text-teal-300 flex items-center justify-center shadow-md shrink-0">' +
      '<img id="mupa-photo-preview-img" src="' + (curUrl ? U.esc(curUrl) : '') + '" alt="Pratinjau Foto Profil" class="w-full h-full object-cover ' + (curUrl ? '' : 'hidden') + '" style="object-fit:cover;">' +
      '<span id="mupa-photo-preview-init" class="text-3xl font-bold select-none ' + (curUrl ? 'hidden' : '') + '">' + U.esc(initialChar) + '</span>' +
      '</div>' +
      '<input id="mupa-photo-file-input" type="file" accept="image/jpeg,image/png,.jpg,.jpeg,.png" class="sr-only">' +
      '<button type="button" id="mupa-photo-pick-btn" class="inline-flex items-center justify-center gap-2 px-4 py-2.5 min-h-[44px] rounded-xl text-sm font-semibold bg-navy-50 text-navy-800 hover:bg-navy-100 border border-navy-200 transition cursor-pointer">' +
      '<svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 16l4.586-4.586a2 2 0 012.828 0L16 16m-2-2l1.586-1.586a2 2 0 012.828 0L20 14m-6-6h.01M6 20h12a2 2 0 002-2V6a2 2 0 00-2-2H6a2 2 0 00-2 2v12a2 2 0 002 2z"/></svg>' +
      '<span>Pilih Foto dari Perangkat</span>' +
      '</button>' +
      '<p id="mupa-photo-filename" class="text-xs text-slate-500 text-center">Format: JPG, JPEG, PNG &bull; Maksimal 3 MB</p>' +
      '</div>' +
      '<div id="mupa-photo-error" class="hidden rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-700 font-medium"></div>' +
      '</div>' +
      '<div class="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">' +
      '<button type="button" id="mupa-photo-cancel" class="px-4 py-2 min-h-[40px] rounded-xl text-sm font-semibold text-slate-600 hover:bg-slate-200 transition">Batal</button>' +
      '<button type="button" id="mupa-photo-save" disabled class="px-4 py-2 min-h-[40px] rounded-xl text-sm font-semibold text-white bg-teal-600 hover:bg-teal-700 disabled:opacity-45 disabled:cursor-not-allowed transition">Simpan</button>' +
      '</div></div>';

    document.body.appendChild(wrap);
    var prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    var fileInput = document.getElementById('mupa-photo-file-input');
    var pickBtn = document.getElementById('mupa-photo-pick-btn');
    var previewImg = document.getElementById('mupa-photo-preview-img');
    var previewInit = document.getElementById('mupa-photo-preview-init');
    var filenameEl = document.getElementById('mupa-photo-filename');
    var errorEl = document.getElementById('mupa-photo-error');
    var saveBtn = document.getElementById('mupa-photo-save');
    var cancelBtn = document.getElementById('mupa-photo-cancel');
    var closeBtn = document.getElementById('mupa-photo-close');

    if (previewImg && curUrl) {
      previewImg.onerror = function () {
        previewImg.onerror = null;
        previewImg.classList.add('hidden');
        if (previewInit) previewInit.classList.remove('hidden');
      };
    }

    function setError(msg) {
      if (msg) {
        errorEl.textContent = msg;
        errorEl.classList.remove('hidden');
      } else {
        errorEl.textContent = '';
        errorEl.classList.add('hidden');
      }
    }

    function cleanup() {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      wrap.remove();
    }

    function onKey(e) {
      if (e.key === 'Escape') cleanup();
    }
    document.addEventListener('keydown', onKey);

    pickBtn.addEventListener('click', function () {
      fileInput.click();
    });

    fileInput.addEventListener('change', async function () {
      var file = fileInput.files && fileInput.files[0];
      if (!file) return;
      setError('');
      saveBtn.disabled = true;
      selectedPayload = null;
      filenameEl.textContent = 'Memproses ' + file.name + '...';
      try {
        var processed = await processProfileImageFile(file);
        selectedPayload = processed;
        previewImg.onerror = function () {
          previewImg.classList.add('hidden');
          if (previewInit) previewInit.classList.remove('hidden');
        };
        previewImg.src = processed.dataUrl;
        previewImg.classList.remove('hidden');
        if (previewInit) previewInit.classList.add('hidden');
        var kb = Math.max(1, Math.round(file.size / 1024));
        filenameEl.textContent = file.name + ' (' + kb + ' KB)';
        saveBtn.disabled = false;
      } catch (err) {
        selectedPayload = null;
        fileInput.value = '';
        filenameEl.textContent = 'Format: JPG, JPEG, PNG \u2022 Maksimal 3 MB';
        setError((err && err.message) || 'Foto tidak valid.');
        if (U) U.toast((err && err.message) || 'Foto tidak valid.', 'error');
      }
    });

    saveBtn.addEventListener('click', async function () {
      if (!selectedPayload) return;
      setError('');
      saveBtn.disabled = true;
      cancelBtn.disabled = true;
      saveBtn.textContent = 'Menyimpan...';
      try {
        var activeUser = opts.getUser ? opts.getUser() : user;
        var uid = activeUser && (activeUser.id || activeUser.uid);
        var saved = await window.DB.saveOwnProfilePhoto(
          uid,
          selectedPayload.dataUrl,
          selectedPayload.file,
          selectedPayload.blob
        );
        var nextUrl = (saved && saved.photo_url) || selectedPayload.dataUrl;
        if (activeUser) {
          activeUser.photo_url = nextUrl;
          if (saved && saved.updated_at) activeUser.updated_at = saved.updated_at;
        }

        var triggerEl = typeof opts.elementId === 'string'
          ? document.getElementById(opts.elementId)
          : opts.element;
        syncSidebarAvatar(triggerEl, activeUser);
        var topbarAvatar = document.getElementById('user-avatar');
        if (topbarAvatar && window.UI && typeof window.UI.avatarImg === 'function' && activeUser) {
          topbarAvatar.innerHTML = window.UI.avatarImg(activeUser, 40);
        }
        if (typeof opts.onUpdated === 'function') opts.onUpdated(nextUrl, activeUser);
        window.dispatchEvent(new CustomEvent('mupa:profile-photo-updated', {
          detail: { uid: uid, photo_url: nextUrl, updated_at: (saved && saved.updated_at) || null }
        }));
        try {
          if (typeof BroadcastChannel === 'function') {
            var syncCh = new BroadcastChannel('mupa-profile-sync');
            syncCh.postMessage({
              type: 'profile-photo-updated',
              uid: uid,
              updated_at: (saved && saved.updated_at) || new Date().toISOString()
            });
            syncCh.close();
          }
        } catch (bcErr) { /* abaikan bila browser tidak mendukung BroadcastChannel */ }
        cleanup();
        if (U) U.toast('Foto profil berhasil disimpan.', 'success');
      } catch (err) {
        saveBtn.disabled = false;
        cancelBtn.disabled = false;
        saveBtn.textContent = 'Simpan';
        var msg = (err && err.message) || 'Gagal menyimpan foto profil.';
        setError(msg);
        if (U) U.toast(msg, 'error');
      }
    });

    cancelBtn.addEventListener('click', cleanup);
    closeBtn.addEventListener('click', cleanup);
    wrap.addEventListener('click', function (e) {
      if (e.target === wrap) cleanup();
    });
  }

  function initSidebarProfileAvatar(opts) {
    if (!opts) return null;
    var el = opts.element || (opts.elementId ? document.getElementById(opts.elementId) : null);
    if (!el) return null;
    var currentUser = opts.getUser ? opts.getUser() : opts.user;
    syncSidebarAvatar(el, currentUser);
    if (!el.dataset.photoPickerBound) {
      el.dataset.photoPickerBound = '1';
      el.addEventListener('click', function () {
        openPhotoPickerModal(opts);
      });
    }
    return el;
  }

  window.Layout = {
    mount: mount,
    icon: icon,
    NAV: NAV,
    initSidebarProfileAvatar: initSidebarProfileAvatar,
    syncSidebarAvatar: syncSidebarAvatar
  };
})();


