/* ============================================================
 * ui.js — Helper antarmuka bersama (toast, loading, format,
 * avatar fallback, suara). Classic script, diekspos ke window.UI.
 * Dipakai konsisten di semua halaman.
 * ============================================================ */
(function () {
  'use strict';

  // ---------- Escape HTML (cegah XSS saat render data) ----------
  function esc(v) {
    if (v === null || v === undefined) return '';
    return String(v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  // ---------- Toast / notifikasi ----------
  function ensureToastContainer() {
    var c = document.getElementById('toast-container');
    if (!c) {
      c = document.createElement('div');
      c.id = 'toast-container';
      c.className = 'fixed top-4 right-4 z-[9999] space-y-2 w-[min(92vw,22rem)]';
      document.body.appendChild(c);
    }
    return c;
  }

  var TOAST_STYLE = { success: 'bg-emerald-600', error: 'bg-rose-600', warning: 'bg-amber-500', info: 'bg-slate-800' };
  var TOAST_ICON = { success: '✓', error: '✕', warning: '!', info: 'i' };

  function toast(message, type, duration) {
    type = type || 'info';
    var container = ensureToastContainer();
    var el = document.createElement('div');
    el.setAttribute('role', 'status');
    el.className = (TOAST_STYLE[type] || TOAST_STYLE.info) +
      ' text-white rounded-xl shadow-lg px-4 py-3 flex items-start gap-3 text-sm ' +
      'transform transition-all duration-200 translate-x-3 opacity-0';
    el.innerHTML =
      '<span class="shrink-0 w-5 h-5 rounded-full bg-white/25 grid place-items-center text-xs font-bold">' +
      esc(TOAST_ICON[type] || 'i') + '</span>' +
      '<span class="flex-1 leading-snug">' + esc(message) + '</span>' +
      '<button type="button" class="shrink-0 opacity-70 hover:opacity-100" aria-label="Tutup">' +
      '<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24">' +
      '<path stroke-linecap="round" stroke-linejoin="round" d="M6 18L18 6M6 6l12 12"/></svg></button>';
    container.appendChild(el);
    requestAnimationFrame(function () { el.classList.remove('translate-x-3', 'opacity-0'); });
    var removed = false;
    function dismiss() {
      if (removed) return; removed = true;
      el.classList.add('opacity-0', 'translate-x-3');
      setTimeout(function () { el.remove(); }, 220);
    }
    el.querySelector('button').addEventListener('click', dismiss);
    setTimeout(dismiss, duration || 4200);
  }

  // ---------- Format tanggal & waktu (konsisten, id-ID) ----------
  var BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
    'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

  // "2026-08-04" -> "4 Agustus 2026" (tanpa pergeseran zona waktu)
  function formatTanggal(ymd) {
    if (!ymd) return '-';
    var p = String(ymd).split('-');
    if (p.length < 3) return ymd;
    return parseInt(p[2], 10) + ' ' + BULAN[parseInt(p[1], 10) - 1] + ' ' + p[0];
  }
  // ISO/datetime -> "4 Agu 2026, 20:11" (lokal)
  function formatDateTime(iso) {
    if (!iso) return '-';
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '-';
    return d.toLocaleString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  // Tanggal lokal (YYYY-MM-DD) dari Date — hindari toISOString (UTC shift).
  function localYMD(date) {
    var d = date || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  // Waktu lokal HH:MM:SS dari Date.
  function localHMS(date) {
    var d = date || new Date();
    return [d.getHours(), d.getMinutes(), d.getSeconds()].map(function (n) { return String(n).padStart(2, '0'); }).join(':');
  }

  // ---------- Inisial & warna avatar fallback ----------
  function initials(nama) {
    if (!nama) return '?';
    var parts = String(nama).trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
    return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
  }
  function avatarColor(seed) {
    var colors = ['#416F94', '#0ea5e9', '#10b981', '#f59e0b', '#8b5cf6', '#ef4444', '#14b8a6'];
    var h = 0, s = String(seed || '');
    for (var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return colors[h % colors.length];
  }
  function avatarDataUri(initial, bg) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">' +
      '<rect width="128" height="128" rx="64" fill="' + (bg || '#416F94') + '"/>' +
      '<text x="64" y="64" dy="0.35em" text-anchor="middle" font-family="Segoe UI,Arial" ' +
      'font-size="56" font-weight="700" fill="#fff">' + esc(initial || '?') + '</text></svg>';
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }


  // ---------- Loading overlay (global) ----------
  function showLoading(text) {
    var el = document.getElementById('mupa-loading');
    if (!el) {
      el = document.createElement('div');
      el.id = 'mupa-loading';
      el.className = 'fixed inset-0 z-[10000] bg-slate-900/40 backdrop-blur-sm grid place-items-center';
      el.innerHTML =
        '<div class="bg-white rounded-2xl shadow-2xl px-6 py-5 flex items-center gap-3">' +
        '<svg class="animate-spin h-6 w-6 text-navy-600" viewBox="0 0 24 24" fill="none">' +
        '<circle cx="12" cy="12" r="10" stroke="currentColor" stroke-opacity="0.25" stroke-width="4"/>' +
        '<path d="M22 12a10 10 0 0 1-10 10" stroke="currentColor" stroke-width="4" stroke-linecap="round"/></svg>' +
        '<span id="mupa-loading-text" class="text-sm font-medium text-slate-700">Memproses…</span></div>';
      document.body.appendChild(el);
    }
    var t = document.getElementById('mupa-loading-text');
    if (t) t.textContent = text || 'Memproses…';
    el.classList.remove('hidden');
  }
  function hideLoading() { var el = document.getElementById('mupa-loading'); if (el) el.classList.add('hidden'); }

  function resolveAvatarUrl(person) {
    var raw = person && (person.photo_url || person.photoUrl);
    if (!raw) return '';
    var url = String(raw).trim();
    if (!url) return '';
    if (/^https?:\/\//i.test(url) && person && person.updated_at && !/([?&])(v|cb)=/i.test(url)) {
      url += (url.indexOf('?') === -1 ? '?' : '&') + 'v=' + encodeURIComponent(String(person.updated_at));
    }
    return url;
  }

  // Render <img> aman: foto atau fallback inisial; onerror -> fallback.
  function avatarImg(person, size) {
    size = size || 40;
    var nama = (person && person.nama) || '';
    var url = resolveAvatarUrl(person);
    var bg = avatarColor(nama || (person && person.nis) || 'x');
    var initChar = initials(nama);
    var sizeStyle = 'width:' + size + 'px;height:' + size + 'px;min-width:' + size + 'px;min-height:' + size + 'px;object-fit:cover';
    if (url) {
      return '<img src="' + esc(url) + '" alt="' + esc(nama) + '" style="' + sizeStyle + '" ' +
        'loading="lazy" decoding="async" class="rounded-full object-cover shrink-0" ' +
        'data-init="' + esc(initChar) + '" data-bg="' + esc(bg) + '" ' +
        'onerror="this.onerror=null;this.src=UI.avatarDataUri(this.dataset.init,this.dataset.bg)">';
    }
    return '<img src="' + avatarDataUri(initChar, bg) + '" alt="' + esc(nama) + '" ' +
      'style="' + sizeStyle + '" decoding="async" class="rounded-full object-cover shrink-0">';
  }

  // ---------- Suara (sukses/gagal) — senyap bila tidak didukung ----------
  var audioCtx = null;
  function beep(kind) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = audioCtx || new AC();
      var o = audioCtx.createOscillator(), g = audioCtx.createGain();
      o.connect(g); g.connect(audioCtx.destination);
      if (kind === 'success') { o.frequency.value = 880; o.type = 'sine'; }
      else { o.frequency.value = 220; o.type = 'square'; }
      g.gain.setValueAtTime(0.0001, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.2, audioCtx.currentTime + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.25);
      o.start(); o.stop(audioCtx.currentTime + 0.26);
    } catch (e) { /* senyap */ }
  }

  // ---------- Badge status presensi ----------
  var STATUS_BADGE = {
    'hadir': 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300',
    'izin': 'bg-sky-100 text-sky-700 dark:bg-sky-900/40 dark:text-sky-300',
    'sakit': 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
    'alpa': 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300',
    'terlambat': 'bg-orange-100 text-orange-700 dark:bg-orange-900/40 dark:text-orange-300'
  };
  function statusBadge(status) {
    var s = String(status || '').toLowerCase();
    var cls = STATUS_BADGE[s] || 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300';
    var label = s ? s.charAt(0).toUpperCase() + s.slice(1) : '-';
    return '<span class="px-2 py-0.5 rounded-full text-xs font-semibold ' + cls + '">' + esc(label) + '</span>';
  }

  // ---------- Modal konfirmasi sederhana ----------
  function confirmDialog(opts) {
    return new Promise(function (resolve) {
      var title = (opts && opts.title) || 'Konfirmasi';
      var message = (opts && opts.message) || 'Apakah Anda yakin?';
      var confirmText = (opts && opts.confirmText) || 'Ya, lanjutkan';
      var danger = !opts || opts.danger !== false;
      var wrap = document.createElement('div');
      wrap.className = 'fixed inset-0 z-[10001] bg-slate-900/50 grid place-items-center p-4';
      wrap.innerHTML =
        '<div class="bg-white rounded-2xl shadow-2xl w-full max-w-sm overflow-hidden">' +
        '<div class="p-5"><h3 class="text-lg font-bold text-slate-800">' + esc(title) + '</h3>' +
        '<p class="mt-2 text-sm text-slate-600 leading-relaxed">' + esc(message) + '</p></div>' +
        '<div class="px-5 py-4 bg-slate-50 flex justify-end gap-2">' +
        '<button type="button" data-act="cancel" class="px-4 py-2 rounded-lg text-sm font-semibold text-slate-600 hover:bg-slate-200">Batal</button>' +
        '<button type="button" data-act="ok" class="px-4 py-2 rounded-lg text-sm font-semibold text-white ' +
        (danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-navy-600 hover:bg-navy-700') + '">' + esc(confirmText) + '</button>' +
        '</div></div>';
      document.body.style.overflow = 'hidden';
      document.body.appendChild(wrap);
      function done(val) { wrap.remove(); document.body.style.overflow = ''; resolve(val); }
      wrap.querySelector('[data-act="cancel"]').addEventListener('click', function () { done(false); });
      wrap.querySelector('[data-act="ok"]').addEventListener('click', function () { done(true); });
      wrap.addEventListener('click', function (e) { if (e.target === wrap) done(false); });
    });
  }

  // ---------- Tema Light / Dark Mode ----------
  var THEME_STORAGE_KEY = 'mupa_theme';
  var ICON_SUN = '<svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364-6.364l-.707.707M6.343 17.657l-.707.707m12.728 0l-.707-.707M6.343 6.343l-.707-.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"/></svg>';
  var ICON_MOON = '<svg class="w-4 h-4 shrink-0" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path stroke-linecap="round" stroke-linejoin="round" d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"/></svg>';

  function getSavedTheme() {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
    } catch (e) {
      return 'light';
    }
  }

  function syncThemeButtons(currentTheme) {
    var mode = currentTheme === 'dark' ? 'dark' : 'light';
    var isDark = mode === 'dark';
    var label = isDark ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap';
    var shortText = isDark ? 'Terang' : 'Gelap';
    var btns = document.querySelectorAll('[data-theme-toggle]');
    btns.forEach(function (btn) {
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
      btn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
      btn.setAttribute('data-theme-state', mode);
      var iconSlot = btn.querySelector('[data-theme-icon]');
      if (iconSlot) {
        iconSlot.innerHTML = isDark ? ICON_SUN : ICON_MOON;
      }
      var textSlot = btn.querySelector('[data-theme-label]');
      if (textSlot) {
        textSlot.textContent = shortText;
      }
    });
  }

  function applyTheme(theme, persist) {
    var mode = theme === 'dark' ? 'dark' : 'light';
    var isDark = mode === 'dark';
    var rootEl = document.documentElement;
    if (rootEl) {
      rootEl.setAttribute('data-theme', mode);
      rootEl.classList.toggle('dark', isDark);
    }
    var metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#0B1424' : '#1E3A5F');
    }
    if (persist !== false) {
      try {
        localStorage.setItem(THEME_STORAGE_KEY, mode);
      } catch (e) { /* abaikan storage penuh/privat */ }
    }
    syncThemeButtons(mode);
    return mode;
  }

  function toggleTheme() {
    var next = getSavedTheme() === 'dark' ? 'light' : 'dark';
    return applyTheme(next, true);
  }

  function themeToggleButtonHtml(options) {
    options = options || {};
    var variant = options.variant === 'surface' ? 'mupa-theme-toggle-btn--surface' : 'mupa-theme-toggle-btn--header';
    var showLabel = Boolean(options.showLabel);
    var mode = getSavedTheme();
    var isDark = mode === 'dark';
    var label = isDark ? 'Aktifkan Mode Terang' : 'Aktifkan Mode Gelap';
    var shortText = isDark ? 'Terang' : 'Gelap';
    return '<button type="button" id="' + esc(options.id || 'theme-toggle-btn') + '" data-theme-toggle="1" ' +
      'class="mupa-theme-toggle-btn ' + variant + ' shrink-0" ' +
      'aria-label="' + esc(label) + '" title="' + esc(label) + '" aria-pressed="' + (isDark ? 'true' : 'false') + '" data-theme-state="' + mode + '">' +
      '<span data-theme-icon class="inline-flex items-center justify-center">' + (isDark ? ICON_SUN : ICON_MOON) + '</span>' +
      (showLabel ? '<span data-theme-label>' + esc(shortText) + '</span>' : '') +
      '</button>';
  }

  applyTheme(getSavedTheme(), false);

  document.addEventListener('click', function (e) {
    var btn = e.target && e.target.closest ? e.target.closest('[data-theme-toggle]') : null;
    if (!btn) return;
    e.preventDefault();
    toggleTheme();
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', function () {
      applyTheme(getSavedTheme(), false);
    });
  }

  window.addEventListener('storage', function (e) {
    if (e && e.key === THEME_STORAGE_KEY) {
      applyTheme(getSavedTheme(), false);
    }
  });

  window.MUPATheme = {
    STORAGE_KEY: THEME_STORAGE_KEY,
    getTheme: getSavedTheme,
    applyTheme: applyTheme,
    toggleTheme: toggleTheme,
    syncButtons: function () { syncThemeButtons(getSavedTheme()); },
    buttonHtml: themeToggleButtonHtml
  };

  // ---------- Ekspor ----------
  window.UI = {
    esc: esc, toast: toast, showLoading: showLoading, hideLoading: hideLoading,
    ensureToastContainer: ensureToastContainer,
    formatTanggal: formatTanggal, formatDateTime: formatDateTime,
    localYMD: localYMD, localHMS: localHMS,
    initials: initials, avatarColor: avatarColor, avatarImg: avatarImg, avatarDataUri: avatarDataUri, resolveAvatarUrl: resolveAvatarUrl,
    beep: beep, statusBadge: statusBadge, confirm: confirmDialog
  };
})();

