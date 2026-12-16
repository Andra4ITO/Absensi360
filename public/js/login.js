/* ============================================================
 * login.js — Logika halaman login (satu form, semua role).
 * Memuat SETELAH js/auth.js.
 * ============================================================ */
(function () {
  'use strict';

  document.addEventListener('DOMContentLoaded', function () {
    var form = document.getElementById('login-form');
    var btn = document.getElementById('login-btn');
    var btnText = document.getElementById('btn-text');
    var btnLoading = document.getElementById('btn-loading');
    var errBox = document.getElementById('login-error');
    var username = document.getElementById('username');
    var password = document.getElementById('password');
    var toggle = document.getElementById('toggle-password');

    var busy = false;

    function showError(msg) {
      if (!errBox) return;
      errBox.textContent = msg;
      errBox.classList.remove('hidden');
    }
    function clearError() { if (errBox) errBox.classList.add('hidden'); }

    function setBusy(v) {
      busy = v;
      if (btn) btn.disabled = v;
      if (btnText) btnText.classList.toggle('hidden', v);
      if (btnLoading) btnLoading.classList.toggle('hidden', !v);
      if (btnLoading) btnLoading.classList.toggle('flex', v);
    }

    window.addEventListener('pageshow', function () { setBusy(false); });

    if (toggle && password) {
      toggle.addEventListener('click', function () {
        password.type = password.type === 'password' ? 'text' : 'password';
      });
    }

    // Cek session saat halaman dimuat: jika sudah login, arahkan ke dashboard.
    (async function () {
      try {
        if (window.Auth && await window.Auth.hasSession()) {
          var user = await window.Auth.resolveSessionUser();
          if (user) { window.location.href = window.Auth.roleHome(user.role); return; }
        }
      } catch (e) { /* tetap di halaman login */ }
    })();

    if (form) {
      form.addEventListener('submit', async function (e) {
        e.preventDefault();
        if (busy) return; // cegah submit ganda
        clearError();

        var id = username.value.trim();
        var pw = password.value;
        if (!id) { showError('Username/NIS/NIP wajib diisi.'); username.focus(); return; }
        if (!pw) { showError('Password wajib diisi.'); password.focus(); return; }
        setBusy(true);
        try {
          var res = await window.Auth.login(id, pw);
          window.location.href = window.Auth.roleHome(res.user.role);
        } catch (err) {
          showError(err.message || 'Gagal login. Silakan coba lagi.');
          setBusy(false);
        }
      });
    }
  });
})();
