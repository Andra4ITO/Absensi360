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
      { href: '/dashboard-admin.html#izin', label: 'Data Izin', icon: 'clipboard', key: 'izin' },
      { href: '/dashboard-admin.html#pengaturan', label: 'Pengaturan Sekolah', icon: 'cog', key: 'pengaturan' },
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
    cog: '<path stroke-linecap="round" stroke-linejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/>',
    clipboard: '<path stroke-linecap="round" stroke-linejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/>',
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
      '<div class="mupa-sidebar-bg" aria-hidden="true"><div class="mupa-sidebar-bg-img"></div><div class="mupa-sidebar-bg-overlay"></div></div>' +
      '<div class="p-5 flex items-center gap-3 border-b border-white/10">' +
      '<img id="school-brand-logo" src="/assets/logo1.png" alt="Logo Absensi360" class="w-10 h-10 rounded-lg bg-white/10 p-1 object-contain shrink-0" style="object-fit: contain;">' +
      '<div class="min-w-0 flex-1"><p class="font-bold text-sm leading-tight">Presensi MUPA</p><p id="school-brand-name" class="text-navy-300 text-xs truncate">' + window.UI.esc(window.MUPA.schoolName) + '</p></div>' +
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
      (role === 'admin'
        ? '<header id="admin-header" class="mupa-no-print header-admin border-b border-navy-700/30 shadow-md px-4 sm:px-6 py-3 flex items-center gap-3" style="background-color: #1E3A5F; background-image: linear-gradient(135deg, #1E3A5F 0%, #172F4D 100%); color: #FFFFFF;">' +
        '<button id="sidebar-toggle" class="lg:hidden p-2 -ml-2 rounded-lg text-white/80 hover:bg-white/10" aria-label="Menu">' +
        '<svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 12h16M4 18h16"/></svg></button>' +
        '<div class="min-w-0">' +
        '<p class="font-semibold text-white truncate">' + window.UI.esc(document.body.getAttribute('data-title') || 'Dashboard') + '</p>' +
        '<p class="text-xs text-navy-200">' + roleLabel + '</p>' +
        '</div>' +
        '<div class="ml-auto flex items-center gap-2.5 sm:gap-3">' +
        '<div class="text-right hidden sm:block">' +
        '<p class="text-sm font-semibold text-white leading-tight">' + window.UI.esc(user.nama || '') + '</p>' +
        '<p class="text-xs text-navy-200">' + window.UI.esc(user.nis || user.kelas || '') + '</p>' +
        '</div>' +
        (window.MUPATheme && typeof window.MUPATheme.buttonHtml === 'function' ? window.MUPATheme.buttonHtml({ id: 'theme-toggle-btn' }) : '') +
        '<span id="user-avatar" class="inline-flex rounded-full ring-2 ring-white/25 shrink-0">' + window.UI.avatarImg(user, 40) + '</span>' +
        '</div>' +
        '</header>'
        : '<header class="mupa-no-print bg-white border-b border-slate-200 px-4 sm:px-6 py-3 flex items-center gap-3">' +
        '<button id="sidebar-toggle" class="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100" aria-label="Menu">' +
        '<svg class="w-6 h-6" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M4 6h16M4 12h16M4 18h16"/></svg></button>' +
        '<div class="min-w-0">' +
        '<p class="font-semibold text-slate-800 truncate">' + window.UI.esc(document.body.getAttribute('data-title') || 'Dashboard') + '</p>' +
        '<p class="text-xs text-slate-500">' + roleLabel + '</p>' +
        '</div>' +
        '<div class="ml-auto flex items-center gap-2.5 sm:gap-3">' +
        '<div class="text-right hidden sm:block">' +
        '<p class="text-sm font-semibold text-slate-800 leading-tight">' + window.UI.esc(user.nama || '') + '</p>' +
        '<p class="text-xs text-slate-500">' + window.UI.esc(user.nis || user.kelas || '') + '</p>' +
        '</div>' +
        (window.MUPATheme && typeof window.MUPATheme.buttonHtml === 'function' ? window.MUPATheme.buttonHtml({ id: 'theme-toggle-btn', variant: 'surface' }) : '') +
        '<span id="user-avatar">' + window.UI.avatarImg(user, 40) + '</span>' +
        '</div>' +
        '</header>') +
      '<main id="page-content" class="flex-1 p-4 sm:p-6 space-y-6"></main>' +
      '<div id="toast-container" class="fixed top-4 right-4 z-[9999] space-y-2"></div>' +
      '</div>' +
      '</div>';

    document.body.innerHTML = html;
    if (window.MUPATheme && typeof window.MUPATheme.syncButtons === 'function') {
      window.MUPATheme.syncButtons();
    }
    if (window.DB && typeof window.DB.getCachedSettings === 'function') {
      applySchoolBranding(window.DB.getCachedSettings());
    }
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

    initBottomNav({
      sidebarNavSelector: '#sidebar nav',
      sidebarSelector: '#sidebar',
      overlaySelector: '#sidebar-overlay',
      activeClasses: ['bg-navy-600', 'text-white'],
      inactiveClasses: ['text-navy-100', 'hover:bg-white/10'],
      defaultKey: 'ringkasan',
      clearHashForDefault: true,
      isAdminShell: true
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

  // ---------- Identitas Sekolah & Google Maps Loader Bersama ----------
  var DEFAULT_SCHOOL_LOGO = '/assets/logo1.png';
  var gmapsLoaderPromise = null;
  var schoolSyncBound = false;

  function applySchoolBranding(settings) {
    var s = settings || {};
    var defName = (window.MUPA && window.MUPA.schoolName) || 'SMKS Muhammadiyah Pakem';
    var nextName = (s.nama_sekolah && String(s.nama_sekolah).trim()) || defName;
    var nextLogo = (s.logo_url && String(s.logo_url).trim()) || DEFAULT_SCHOOL_LOGO;

    if (window.MUPA) {
      window.MUPA.schoolName = nextName;
      window.MUPA.school = window.MUPA.school || {};
      if (isFinite(Number(s.school_lat))) window.MUPA.school.lat = Number(s.school_lat);
      if (isFinite(Number(s.school_lng))) window.MUPA.school.lng = Number(s.school_lng);
      if (Number(s.parking_radius_m) >= 10) window.MUPA.school.radiusM = Number(s.parking_radius_m);
      window.MUPA.school.logoUrl = s.logo_url || null;
    }

    var nameEls = document.querySelectorAll('#school-brand-name, [data-school-name]');
    Array.prototype.forEach.call(nameEls, function (el) {
      el.textContent = nextName;
    });

    var logoEls = document.querySelectorAll('#school-brand-logo, [data-school-logo]');
    Array.prototype.forEach.call(logoEls, function (img) {
      img.onerror = function () {
        img.onerror = null;
        if (img.getAttribute('src') !== DEFAULT_SCHOOL_LOGO) img.src = DEFAULT_SCHOOL_LOGO;
      };
      img.alt = 'Logo ' + nextName;
      img.src = nextLogo;
    });
  }

  async function syncSchoolBrandingFromDb(onUpdated) {
    if (window.DB && typeof window.DB.getCachedSettings === 'function') {
      var cached = window.DB.getCachedSettings();
      applySchoolBranding(cached);
    }

    var runFetch = async function () {
      if (!window.DB || typeof window.DB.getSettings !== 'function') return null;
      try {
        var fresh = await window.DB.getSettings();
        if (fresh) {
          applySchoolBranding(fresh);
          if (typeof onUpdated === 'function') onUpdated(fresh);
        }
        return fresh;
      } catch (e) {
        return null;
      }
    };

    if (!schoolSyncBound) {
      schoolSyncBound = true;
      try {
        if (typeof BroadcastChannel === 'function') {
          var ch = new BroadcastChannel('mupa-school-settings');
          ch.addEventListener('message', function (ev) {
            if (ev && ev.data && ev.data.type === 'school-settings-updated') {
              runFetch();
            }
          });
        }
      } catch (e) { /* abaikan BroadcastChannel */ }

      if (window.DB && typeof window.DB.subscribeSettings === 'function') {
        window.DB.subscribeSettings(function () { runFetch(); });
      }
    }

    return runFetch();
  }

  function processSchoolLogoFile(file) {
    return new Promise(function (resolve, reject) {
      try {
        window.DB.validateSchoolLogoFile(file);
      } catch (err) {
        return reject(err);
      }
      var reader = new FileReader();
      reader.onerror = function () {
        reject(new Error('Gagal membaca file gambar logo.'));
      };
      reader.onload = function (ev) {
        var img = new Image();
        img.onerror = function () {
          reject(new Error('File bukan gambar JPG, JPEG, atau PNG yang valid.'));
        };
        img.onload = function () {
          try {
            var MAX_DATA_BYTES = 45 * 1024;
            var w = img.naturalWidth || img.width || 256;
            var h = img.naturalHeight || img.height || 256;
            var isPng = String(file.type || '').toLowerCase() === 'image/png' || /\.png$/i.test(String(file.name || ''));

            function renderLogo(maxSide, mime, quality) {
              var scale = Math.min(1, maxSide / Math.max(w, h));
              var tw = Math.max(1, Math.round(w * scale));
              var th = Math.max(1, Math.round(h * scale));
              var c = document.createElement('canvas');
              c.width = tw;
              c.height = th;
              var cx = c.getContext('2d');
              if (!cx) throw new Error('Browser tidak mendukung pemrosesan gambar.');
              if (mime !== 'image/png') {
                cx.fillStyle = '#FFFFFF';
                cx.fillRect(0, 0, tw, th);
              } else {
                cx.clearRect(0, 0, tw, th);
              }
              cx.drawImage(img, 0, 0, tw, th);
              var url = mime === 'image/png' ? c.toDataURL('image/png') : c.toDataURL('image/jpeg', quality);
              var idx = url.indexOf(',');
              var rawBytes = idx !== -1 ? Math.ceil((url.length - idx - 1) * 3 / 4) : url.length;
              return { dataUrl: url, bytes: rawBytes };
            }

            var best = null;
            var candidates = isPng
              ? [
                [256, 'image/png', 1], [192, 'image/png', 1], [160, 'image/png', 1],
                [256, 'image/jpeg', 0.85], [256, 'image/jpeg', 0.72], [192, 'image/jpeg', 0.70]
              ]
              : [
                [256, 'image/jpeg', 0.85], [256, 'image/jpeg', 0.75], [256, 'image/jpeg', 0.65],
                [192, 'image/jpeg', 0.70], [160, 'image/jpeg', 0.60]
              ];

            for (var i = 0; i < candidates.length; i++) {
              var cand = renderLogo(candidates[i][0], candidates[i][1], candidates[i][2]);
              if (!best || cand.bytes < best.bytes) best = cand;
              if (cand.bytes <= MAX_DATA_BYTES) {
                best = cand;
                break;
              }
            }
            resolve({ dataUrl: best.dataUrl, bytes: best.bytes, file: file });
          } catch (procErr) {
            reject(procErr);
          }
        };
        img.src = ev.target && ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function installGmapsAuthHook() {
    if (window.__mupaGmapsAuthHooked) return;
    window.__mupaGmapsAuthHooked = true;
    var prev = typeof window.gm_authFailure === 'function' ? window.gm_authFailure : null;
    window.gm_authFailure = function () {
      window.__mupaGmapsAuthFailed = true;
      gmapsLoaderPromise = null;
      if (prev) {
        try { prev(); } catch (e) { /* abaikan */ }
      }
      if (typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
        window.dispatchEvent(new CustomEvent('mupa:gmaps-auth-failure'));
      }
    };
  }

  function loadGoogleMapsApi() {
    var apiKey = (window.MUPA && window.MUPA.googleMapsApiKey) || '';
    if (!apiKey) return Promise.reject(new Error('NO_KEY'));
    if (window.__mupaGmapsAuthFailed) return Promise.reject(new Error('AUTH_FAILED'));
    installGmapsAuthHook();

    if (window.google && window.google.maps && typeof window.google.maps.Map === 'function') {
      return Promise.resolve(window.google.maps);
    }
    if (gmapsLoaderPromise) return gmapsLoaderPromise;

    gmapsLoaderPromise = new Promise(function (resolve, reject) {
      var settled = false;
      function finishOk() {
        if (settled) return;
        settled = true;
        resolve(window.google.maps);
      }
      function finishErr(code) {
        if (settled) return;
        settled = true;
        gmapsLoaderPromise = null;
        reject(new Error(code));
      }

      var timer = setTimeout(function () { finishErr('TIMEOUT'); }, 12000);
      var onAuthFail = function () {
        clearTimeout(timer);
        finishErr('AUTH_FAILED');
      };
      if (typeof window.addEventListener === 'function') {
        window.addEventListener('mupa:gmaps-auth-failure', onAuthFail, { once: true });
      }

      window.__mupaGmapsReady = async function () {
        try {
          if (window.google && window.google.maps && typeof window.google.maps.Map !== 'function' && typeof window.google.maps.importLibrary === 'function') {
            await window.google.maps.importLibrary('maps');
          }
          clearTimeout(timer);
          if (window.__mupaGmapsAuthFailed) return finishErr('AUTH_FAILED');
          if (window.google && window.google.maps && typeof window.google.maps.Map === 'function') {
            return finishOk();
          }
          return finishErr('MAP_CLASS_MISSING');
        } catch (err) {
          clearTimeout(timer);
          return finishErr('IMPORT_FAILED');
        }
      };

      if (window.google && window.google.maps) {
        window.__mupaGmapsReady();
        return;
      }

      var existing = document.getElementById('mupa-google-maps-sdk');
      if (existing) existing.remove();
      var s = document.createElement('script');
      s.id = 'mupa-google-maps-sdk';
      s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(apiKey) + '&callback=__mupaGmapsReady&loading=async';
      s.async = true;
      s.defer = true;
      s.onerror = function () {
        clearTimeout(timer);
        finishErr('LOAD_FAIL');
      };
      document.head.appendChild(s);
    });

    return gmapsLoaderPromise;
  }

  function processIzinBuktiFile(file) {
    return new Promise(function (resolve, reject) {
      try {
        window.DB.validateProfilePhotoFile(file);
      } catch (err) {
        return reject(err);
      }
      var reader = new FileReader();
      reader.onerror = function () { reject(new Error('Gagal membaca file bukti pendukung.')); };
      reader.onload = function (ev) {
        var img = new Image();
        img.onerror = function () { reject(new Error('File bukti harus berupa gambar JPG, JPEG, atau PNG yang valid.')); };
        img.onload = function () {
          try {
            var MAX_DATA_LEN = 400000;
            var w = img.naturalWidth || img.width || 800;
            var h = img.naturalHeight || img.height || 800;
            var sides = [960, 720, 540];
            var quals = [0.78, 0.65, 0.52];
            var bestUrl = null;
            for (var s = 0; s < sides.length; s++) {
              var scale = Math.min(1, sides[s] / Math.max(w, h));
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
              for (var q = 0; q < quals.length; q++) {
                var url = c.toDataURL('image/jpeg', quals[q]);
                bestUrl = url;
                if (url.length <= MAX_DATA_LEN) {
                  return resolve({ dataUrl: url, bytes: url.length, file: file });
                }
              }
            }
            if (!bestUrl || bestUrl.length > 440000) {
              return reject(new Error('Ukuran bukti gambar masih terlalu besar setelah kompresi.'));
            }
            resolve({ dataUrl: bestUrl, bytes: bestUrl.length, file: file });
          } catch (procErr) {
            reject(procErr);
          }
        };
        img.src = ev.target && ev.target.result;
      };
      reader.readAsDataURL(file);
    });
  }

  var BOTTOM_NAV_SHORT_LABELS = {
    'Manajemen Pengguna': 'Pengguna',
    'Master Data Jurusan': 'Jurusan',
    'Mata Pelajaran': 'Mapel',
    'Informasi Sekolah': 'Informasi',
    'Pengaturan Sekolah': 'Pengaturan',
    'Rekap Presensi': 'Rekap',
    'Sesi Presensi QR': 'Presensi QR',
    'Daftar Hadir Live': 'Daftar Hadir',
    'Riwayat Sesi': 'Riwayat',
    'Permintaan Izin Pelajaran': 'Izin Mapel',
    'Persetujuan Izin Sekolah': 'Wali Kelas',
    'Informasi Izin Pelajaran': 'Info Izin',
    'Riwayat Presensi': 'Riwayat',
    'Riwayat Saya': 'Riwayat',
    'Pengajuan Izin': 'Izin',
    'Parkir & GPS': 'Parkir'
  };

  function getSidebarLinkLabel(link) {
    if (!link) return '';
    var spans = link.querySelectorAll('span');
    for (var i = 0; i < spans.length; i++) {
      var sid = spans[i].id || '';
      if (sid.indexOf('badge') === -1 && !spans[i].classList.contains('mupa-bottom-nav-badge')) {
        var t = (spans[i].textContent || '').replace(/\s+/g, ' ').trim();
        if (t) return t;
      }
    }
    return (link.textContent || '').replace(/\s+/g, ' ').trim();
  }

  function isSidebarLinkActive(link, activeClasses) {
    if (!link) return false;
    if (Array.isArray(activeClasses) && activeClasses.length > 0) {
      return activeClasses.every(function (cls) { return link.classList.contains(cls); });
    }
    return link.classList.contains('bg-navy-600') || link.classList.contains('bg-white/15') || link.classList.contains('text-teal-300');
  }

  var bottomNavCtrl = null;

  function getLinkViewKey(link, defaultKey) {
    if (!link) return defaultKey || '';
    var href = link.getAttribute('href') || '';
    var idx = href.indexOf('#');
    if (idx !== -1) {
      var hashKey = href.slice(idx + 1).trim();
      if (hashKey) return hashKey;
    }
    return defaultKey || '';
  }

  function scrollBottomTabHorizontally(scroller, activeBtn) {
    if (!scroller || !activeBtn) return;
    var left = activeBtn.offsetLeft - (scroller.clientWidth - activeBtn.offsetWidth) / 2;
    if (left < 0) left = 0;
    var maxLeft = scroller.scrollWidth - scroller.clientWidth;
    if (maxLeft < 0) maxLeft = 0;
    if (left > maxLeft) left = maxLeft;
    if (typeof scroller.scrollTo === 'function') {
      scroller.scrollTo({ left: left, behavior: 'smooth' });
    } else {
      scroller.scrollLeft = left;
    }
  }

  function initBottomNav(opts) {
    opts = opts || {};
    var navEl = document.querySelector(opts.sidebarNavSelector || '');
    if (!navEl) return null;

    var existing = document.getElementById('mupa-bottom-nav');
    if (existing) existing.remove();

    var bar = document.createElement('nav');
    bar.id = 'mupa-bottom-nav';
    bar.className = 'mupa-bottom-nav mupa-no-print';
    bar.setAttribute('aria-label', 'Navigasi Cepat Mobile');

    var scroller = document.createElement('div');
    scroller.className = 'mupa-bottom-nav-scroll';
    bar.appendChild(scroller);
    document.body.appendChild(bar);

    var defaultKey = opts.defaultKey || '';
    var lastVisibleKey = '';
    var btnEntries = [];
    var currentViewKey = '';
    var viewHandler = typeof opts.onApplyView === 'function' ? opts.onApplyView : null;

    function getVisibleLinks() {
      var links = Array.prototype.slice.call(navEl.querySelectorAll('a'));
      return links.filter(function (a) { return !a.classList.contains('hidden'); });
    }

    function findLinkByKey(key) {
      var visible = getVisibleLinks();
      if (!visible.length) return null;
      var normKey = String(key || '').replace(/^#/, '');
      for (var i = 0; i < visible.length; i++) {
        if (getLinkViewKey(visible[i], defaultKey) === normKey) return visible[i];
      }
      return visible[0];
    }

    function resolveCurrentViewKey() {
      var rawHash = (window.location.hash || '').replace(/^#/, '');
      var target = findLinkByKey(rawHash || defaultKey);
      return getLinkViewKey(target, defaultKey);
    }

    function applySidebarClasses(activeLink) {
      var links = Array.prototype.slice.call(navEl.querySelectorAll('a'));
      var actCls = Array.isArray(opts.activeClasses) ? opts.activeClasses : [];
      var inactCls = Array.isArray(opts.inactiveClasses) ? opts.inactiveClasses : [];
      links.forEach(function (a) {
        var isAct = (a === activeLink);
        if (isAct) {
          inactCls.forEach(function (c) { a.classList.remove(c); });
          actCls.forEach(function (c) { a.classList.add(c); });
        } else {
          actCls.forEach(function (c) { a.classList.remove(c); });
          inactCls.forEach(function (c) { a.classList.add(c); });
        }
      });
    }

    function closeMobileDrawer() {
      if (window.innerWidth >= 1024) return;
      var sb = opts.sidebarSelector ? document.querySelector(opts.sidebarSelector) : document.getElementById('sidebar');
      var ov = opts.overlaySelector ? document.querySelector(opts.overlaySelector) : document.getElementById('sidebar-overlay');
      if (sb) sb.classList.add('-translate-x-full');
      if (ov) ov.classList.add('hidden');
    }

    function resetMobileScrollPosition() {
      if (window.innerWidth >= 1024) return;
      try { window.scrollTo(0, 0); } catch (e) { /* abaikan */ }
      if (opts.scrollContainerSelector) {
        var sc = document.querySelector(opts.scrollContainerSelector);
        if (sc) sc.scrollTop = 0;
      }
    }

    function buildEntriesIfNeeded() {
      var visibleLinks = getVisibleLinks();
      var visibleKey = visibleLinks.map(function (a) {
        return (a.id || '') + '|' + (a.getAttribute('href') || '') + '|' + getSidebarLinkLabel(a);
      }).join(';;');

      if (visibleKey !== lastVisibleKey) {
        lastVisibleKey = visibleKey;
        scroller.innerHTML = '';
        btnEntries = visibleLinks.map(function (link) {
          var fullLabel = getSidebarLinkLabel(link);
          var shortLabel = BOTTOM_NAV_SHORT_LABELS[fullLabel] || fullLabel;
          var href = link.getAttribute('href') || '#';
          var linkKey = getLinkViewKey(link, defaultKey);

          var item = document.createElement('a');
          item.href = href;
          item.className = 'mupa-bottom-nav-item';
          item.setAttribute('title', fullLabel);
          item.setAttribute('aria-label', fullLabel);
          item.setAttribute('data-view-key', linkKey);
          if (link.id) item.setAttribute('data-target-nav', link.id);

          var iconWrap = document.createElement('span');
          iconWrap.className = 'mupa-bottom-nav-icon';
          var origSvg = link.querySelector('svg');
          if (origSvg) {
            var cloned = origSvg.cloneNode(true);
            cloned.removeAttribute('class');
            iconWrap.appendChild(cloned);
          }

          var badgeEl = document.createElement('span');
          badgeEl.className = 'mupa-bottom-nav-badge hidden';
          iconWrap.appendChild(badgeEl);

          var labelEl = document.createElement('span');
          labelEl.className = 'mupa-bottom-nav-label';
          labelEl.textContent = shortLabel;

          item.appendChild(iconWrap);
          item.appendChild(labelEl);

          item.addEventListener('click', function (e) {
            e.preventDefault();
            activateView(linkKey, { pushHistory: true, resetScroll: true, animateTab: true });
          });

          scroller.appendChild(item);
          return { link: link, item: item, badgeEl: badgeEl, viewKey: linkKey };
        });
      }
    }

    function sync(shouldScrollActive) {
      buildEntriesIfNeeded();

      var activeBtn = null;
      btnEntries.forEach(function (entry) {
        var active = isSidebarLinkActive(entry.link, opts.activeClasses);
        entry.item.classList.toggle('is-active', active);
        if (active) {
          entry.item.setAttribute('aria-current', 'page');
          activeBtn = entry.item;
        } else {
          entry.item.removeAttribute('aria-current');
        }

        var srcBadge = entry.link.querySelector('[id*="badge"]');
        if (srcBadge) {
          var bText = (srcBadge.textContent || '').trim();
          var bHidden = srcBadge.classList.contains('hidden') || !bText || bText === '0';
          entry.badgeEl.textContent = bText;
          entry.badgeEl.classList.toggle('hidden', bHidden);
        } else {
          entry.badgeEl.classList.add('hidden');
        }
      });

      if (shouldScrollActive && activeBtn) {
        scrollBottomTabHorizontally(scroller, activeBtn);
      }
    }

    function activateView(targetKey, activateOpts) {
      activateOpts = activateOpts || {};
      var targetLink = findLinkByKey(targetKey || defaultKey);
      if (!targetLink) return;
      var resolvedKey = getLinkViewKey(targetLink, defaultKey);
      var changed = (resolvedKey !== currentViewKey);
      currentViewKey = resolvedKey;

      applySidebarClasses(targetLink);
      closeMobileDrawer();

      if (activateOpts.pushHistory) {
        var useClean = Boolean(opts.clearHashForDefault && resolvedKey === defaultKey);
        var nextHash = useClean ? '' : ('#' + resolvedKey);
        var nextUrl = window.location.pathname + window.location.search + nextHash;
        var currUrl = window.location.pathname + window.location.search + (window.location.hash || '');
        if (nextUrl !== currUrl) {
          try {
            window.history.pushState({ mupaView: resolvedKey }, '', nextUrl);
          } catch (e) {
            if (nextHash) window.location.hash = nextHash;
          }
        }
      }

      if (typeof viewHandler === 'function') {
        viewHandler(resolvedKey, targetLink);
      }

      sync(Boolean(activateOpts.animateTab || changed));

      if (activateOpts.resetScroll && changed) {
        resetMobileScrollPosition();
      }
    }

    if (!navEl.__mupaNavBound) {
      navEl.__mupaNavBound = true;
      navEl.addEventListener('click', function (e) {
        var link = e.target && e.target.closest ? e.target.closest('a') : null;
        if (!link || !navEl.contains(link)) return;
        if (window.innerWidth < 1024) {
          e.preventDefault();
          activateView(getLinkViewKey(link, defaultKey), { pushHistory: true, resetScroll: true, animateTab: true });
        }
      });
    }

    if (typeof MutationObserver === 'function') {
      var obs = new MutationObserver(function () {
        var beforeKey = lastVisibleKey;
        sync(false);
        if (beforeKey !== lastVisibleKey && window.innerWidth < 1024) {
          activateView(resolveCurrentViewKey(), { pushHistory: false, resetScroll: false });
        }
      });
      obs.observe(navEl, {
        attributes: true,
        attributeFilter: ['class'],
        childList: true,
        characterData: true,
        subtree: true
      });
    }

    function onHistoryNav() {
      activateView(resolveCurrentViewKey(), { pushHistory: false, resetScroll: true, animateTab: true });
    }
    window.addEventListener('popstate', onHistoryNav);
    window.addEventListener('hashchange', onHistoryNav);

    var wasMobile = window.innerWidth < 1024;
    window.addEventListener('resize', function () {
      var isMob = window.innerWidth < 1024;
      if (isMob && !wasMobile) {
        activateView(resolveCurrentViewKey(), { pushHistory: false, resetScroll: false });
      } else if (isMob && typeof viewHandler === 'function') {
        viewHandler(currentViewKey || resolveCurrentViewKey(), findLinkByKey(currentViewKey || resolveCurrentViewKey()));
      }
      wasMobile = isMob;
    });

    activateView(resolveCurrentViewKey(), { pushHistory: false, resetScroll: false });
    if (window.innerWidth < 1024 && window.location.hash) {
      resetMobileScrollPosition();
    }

    bottomNavCtrl = {
      sync: sync,
      element: bar,
      activateView: activateView,
      refreshView: function () { activateView(resolveCurrentViewKey(), { pushHistory: false, resetScroll: false }); },
      setViewHandler: function (fn) {
        viewHandler = typeof fn === 'function' ? fn : null;
        activateView(resolveCurrentViewKey(), { pushHistory: false, resetScroll: false });
      }
    };
    return bottomNavCtrl;
  }

  window.Layout = {
    mount: mount,
    icon: icon,
    NAV: NAV,
    initBottomNav: initBottomNav,
    setMobileViewHandler: function (fn) { if (bottomNavCtrl) bottomNavCtrl.setViewHandler(fn); },
    refreshMobileView: function () { if (bottomNavCtrl) bottomNavCtrl.refreshView(); },
    navigateMobileView: function (key) { if (bottomNavCtrl) bottomNavCtrl.activateView(key, { pushHistory: true, resetScroll: true, animateTab: true }); },
    initSidebarProfileAvatar: initSidebarProfileAvatar,
    syncSidebarAvatar: syncSidebarAvatar,
    applySchoolBranding: applySchoolBranding,
    syncSchoolBrandingFromDb: syncSchoolBrandingFromDb,
    processSchoolLogoFile: processSchoolLogoFile,
    processIzinBuktiFile: processIzinBuktiFile,
    loadGoogleMapsApi: loadGoogleMapsApi,
    DEFAULT_SCHOOL_LOGO: DEFAULT_SCHOOL_LOGO
  };
})();


