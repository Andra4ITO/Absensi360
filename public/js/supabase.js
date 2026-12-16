/* ============================================================
 * supabase.js — Klien Supabase + helper Auth (Isolasi Sesi Per-Tab).
 * Dimuat SETELAH CDN @supabase/supabase-js@2 (UMD -> window.supabase)
 * dan SETELAH js/config.js.
 *
 * Hanya memakai URL + anon/publishable key (publik, dilindungi RLS).
 * TIDAK ada service_role key di frontend.
 *
 * Isolasi Sesi Antar-Tab:
 *   - Setiap tab memperoleh ID unik di window.sessionStorage ('mupa_tab_id')
 *     sehingga tahan refresh (F5) dan navigasi di tab yang sama.
 *   - Setiap tab menggunakan adapter sessionStorage terisolasi dan storageKey
 *     berbeda ('sb-<ref>-auth-<tabId>') agar storage maupun BroadcastChannel
 *     Supabase GoTrueClient tidak saling menimpa antar-tab.
 *   - Transisi aman satu kali: tab dashboard yang masih membawa sesi lama
 *     di localStorage akan memindahkannya ke sessionStorage tab tersebut
 *     tanpa menghapus sesi lama / akun Admin.
 * ============================================================ */
(function () {
  'use strict';

  var client = null;
  var ready = false;
  var tabId = null;
  var tabStorageKey = null;
  var tabStorage = null;

  var TAB_ID_KEY = 'mupa_tab_id';
  var LEGACY_CLAIM_KEY = 'mupa_legacy_session_claimed';

  function generateTabId() {
    try {
      if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
        var bytes = new Uint8Array(8);
        window.crypto.getRandomValues(bytes);
        return 'tab-' + Array.prototype.map.call(bytes, function (b) {
          return ('0' + b.toString(16)).slice(-2);
        }).join('');
      }
    } catch (e) { /* gunakan fallback */ }
    return 'tab-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  }

  function extractProjectRef(url) {
    var m = String(url || '').match(/^https?:\/\/([a-z0-9-]+)\.supabase\.co/i);
    return (m && m[1]) ? m[1].toLowerCase() : 'mupa';
  }

  // Adapter penyimpanan per-tab berbasis sessionStorage (+ fallback memori bila sessionStorage diblokir)
  function createPerTabStorage() {
    var memoryStore = {};
    var hasSessionStorage = false;
    try {
      if (window.sessionStorage) {
        var probeKey = '__mupa_ss_probe__';
        window.sessionStorage.setItem(probeKey, '1');
        window.sessionStorage.removeItem(probeKey);
        hasSessionStorage = true;
      }
    } catch (e) {
      hasSessionStorage = false;
    }

    return {
      isSessionStorage: hasSessionStorage,
      getItem: function (key) {
        if (hasSessionStorage) {
          try { return window.sessionStorage.getItem(key); } catch (e) { /* fallback */ }
        }
        return Object.prototype.hasOwnProperty.call(memoryStore, key) ? memoryStore[key] : null;
      },
      setItem: function (key, value) {
        if (hasSessionStorage) {
          try { window.sessionStorage.setItem(key, String(value)); return; } catch (e) { /* fallback */ }
        }
        memoryStore[key] = String(value);
      },
      removeItem: function (key) {
        if (hasSessionStorage) {
          try { window.sessionStorage.removeItem(key); } catch (e) { /* fallback */ }
        }
        delete memoryStore[key];
      }
    };
  }

  function getOrCreateTabId(storageAdapter) {
    var existing = storageAdapter.getItem(TAB_ID_KEY);
    if (existing && /^tab-[a-z0-9-]+$/i.test(existing)) {
      return existing;
    }
    var fresh = generateTabId();
    storageAdapter.setItem(TAB_ID_KEY, fresh);
    return fresh;
  }

  // Transisi aman satu kali untuk tab dashboard yang me-refresh sesi legacy di localStorage
  function migrateLegacySessionIfNeeded(storageAdapter, perTabKey, projectRef) {
    try {
      var pathname = (window.location && window.location.pathname) || '';
      if (!/^\/dashboard-/i.test(pathname)) return;
      if (storageAdapter.getItem(perTabKey)) return;
      if (!window.localStorage) return;
      if (window.localStorage.getItem(LEGACY_CLAIM_KEY) === '1') return;

      var legacyKey = 'sb-' + projectRef + '-auth-token';
      var legacyVal = window.localStorage.getItem(legacyKey);
      if (legacyVal) {
        storageAdapter.setItem(perTabKey, legacyVal);
        var legacyUser = window.localStorage.getItem(legacyKey + '-user');
        if (legacyUser) {
          storageAdapter.setItem(perTabKey + '-user', legacyUser);
        }
        window.localStorage.setItem(LEGACY_CLAIM_KEY, '1');
      }
    } catch (e) { /* abaikan bila storage lokal tidak tersedia */ }
  }

  try {
    if (!window.supabase || typeof window.supabase.createClient !== 'function') {
      throw new Error('Library Supabase (window.supabase) belum termuat. Pastikan CDN supabase-js dimuat sebelum js/supabase.js.');
    }
    var ref = extractProjectRef(window.MUPA && window.MUPA.supabase && window.MUPA.supabase.url);
    tabStorage = createPerTabStorage();
    tabId = getOrCreateTabId(tabStorage);
    tabStorageKey = 'sb-' + ref + '-auth-' + tabId;

    migrateLegacySessionIfNeeded(tabStorage, tabStorageKey, ref);

    client = window.supabase.createClient(window.MUPA.supabase.url, window.MUPA.supabase.anonKey, {
      auth: {
        storage: tabStorage,
        userStorage: tabStorage,
        storageKey: tabStorageKey,
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
    ready = true;
  } catch (err) {
    console.error('[Supabase] Gagal membuat client:', err && (err.message || err));
  }

  function sanitizeId(v) {
    return String(v == null ? '' : v).trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  }

  // identifier (username/NIS/NIP) -> email virtual Supabase Auth.
  function identifierToEmail(identifier) {
    var id = String(identifier == null ? '' : identifier).trim();
    if (!id) return null;
    if (id.indexOf('@') !== -1) return id.toLowerCase();
    var clean = sanitizeId(id);
    if (!clean) return null;
    var domain = window.MUPA.emailDomain || 'mupa.local';
    return clean + '@' + domain;
  }

  async function signIn(identifier, password) {
    if (!client) return { data: null, error: new Error('Supabase tidak tersedia.') };
    var email = identifierToEmail(identifier);
    if (!email) return { data: null, error: { code: 'unknown_identifier', message: 'Username/NIS wajib diisi.' } };
    var res = await client.auth.signInWithPassword({ email: email, password: String(password == null ? '' : password) });
    if (res.error) console.warn('[SupabaseAuth] signIn error:', res.error.message);
    return res;
  }

  // Logout terisolasi hanya untuk tab ini (scope: 'local') agar sesi tab lain tetap utuh
  async function signOut() {
    if (!client) return { error: null };
    var res = { error: null };
    try {
      res = await client.auth.signOut({ scope: 'local' });
    } catch (e) {
      res = { error: e };
    }
    if (tabStorage && tabStorageKey) {
      tabStorage.removeItem(tabStorageKey);
      tabStorage.removeItem(tabStorageKey + '-user');
    }
    return res;
  }

  async function getUser() {
    if (!client) return null;
    try {
      var r = await client.auth.getUser();
      return (r && r.data && r.data.user) ? r.data.user : null;
    } catch (e) { return null; }
  }

  async function getSession() {
    if (!client) return null;
    try {
      var r = await client.auth.getSession();
      return (r && r.data && r.data.session) ? r.data.session : null;
    } catch (e) { return null; }
  }

  // Panggil Edge Function (butuh header anon + bearer session otomatis oleh supabase-js).
  async function invokeFunction(name, body) {
    if (!client) throw new Error('Supabase tidak tersedia.');
    return client.functions.invoke(name, { body: body || {} });
  }

  window.SB = {
    client: client,
    isReady: function () { return ready && !!client; },
    getTabId: function () { return tabId; },
    getStorageKey: function () { return tabStorageKey; },
    identifierToEmail: identifierToEmail,
    signIn: signIn,
    signOut: signOut,
    getUser: getUser,
    getSession: getSession,
    invokeFunction: invokeFunction
  };
})();
