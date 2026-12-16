// ===== DASHBOARD GURU LOGIC =====
let currentSesi = null;
let guruWaliKelas = null;
// Helper notifikasi (delegasi ke window.UI bila ada)
function showToast(message, type) {
    if (window.UI && typeof window.UI.toast === 'function') {
        window.UI.toast(message, type);
    } else {
        console.log('[' + (type || 'info') + '] ' + message);
    }
}

// Helper badge status (delegasi ke window.UI bila ada)
function getStatusBadge(status) {
    if (window.UI && typeof window.UI.statusBadge === 'function') {
        return window.UI.statusBadge(status);
    }
    const s = String(status || '').toLowerCase();
    if (s === 'aktif') return '<span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-700">Aktif</span>';
    if (s === 'ditutup') return '<span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-700">Ditutup</span>';
    if (s === 'expired') return '<span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-rose-100 text-rose-700">Selesai</span>';
    return '<span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-100 text-slate-600">' + s + '</span>';
}

// ===== AttendanceStore (Kompatibilitas localStorage & window.DB) =====
const AttendanceStore = {
    subjects: [],
    getSubjects() {
        if (this.subjects.length > 0) return this.subjects;
        try {
            const local = JSON.parse(localStorage.getItem('mupa_mapel') || '[]');
            if (Array.isArray(local) && local.length > 0) return local;
        } catch (e) { }
        return [
            { id: 'MPL-BIN', nama: 'Bahasa Indonesia' },
            { id: 'MPL-BIG', nama: 'Bahasa Inggris' },
            { id: 'MPL-MAT', nama: 'Matematika' },
            { id: 'MPL-PAI', nama: 'Pendidikan Agama Islam' },
            { id: 'MPL-PPN', nama: 'Pendidikan Pancasila' },
            { id: 'MPL-SEJ', nama: 'Sejarah' },
            { id: 'MPL-PJK', nama: 'PJOK' },
            { id: 'MPL-INF', nama: 'Informatika' },
            { id: 'MPL-SNB', nama: 'Seni Budaya' },
            { id: 'MPL-KMH', nama: 'Kemuhammadiyahan' },
            { id: 'MPL-ARB', nama: 'Bahasa Arab' },
            { id: 'MPL-DPIB', nama: 'Konsentrasi Keahlian DPIB' },
            { id: 'MPL-ANI', nama: 'Konsentrasi Keahlian Animasi' },
            { id: 'MPL-TKRO', nama: 'Konsentrasi Keahlian TKRO' },
            { id: 'MPL-TSM', nama: 'Konsentrasi Keahlian TSM' },
            { id: 'MPL-PBS', nama: 'Konsentrasi Keahlian PBS' },
            { id: 'MPL-RPL', nama: 'Konsentrasi Keahlian RPL' }
        ];
    },
    isValidQrToken(token) {
        return typeof token === 'string' && token.indexOf('QR-') === 0 && token.length > 3;
    },
    async createSession(opts) {
        const id = 'SESI-' + Date.now().toString(36).toUpperCase();
        const defaultDurasi = (window.MUPA && window.MUPA.qrDurationDefault) || 10;
        const allowedDurasi = (window.MUPA && Array.isArray(window.MUPA.qrDurationOptions)) ? window.MUPA.qrDurationOptions : [5, 10, 15, 30];
        const parsedDurasi = parseInt(opts.durasiMenit, 10);
        const durasi = allowedDurasi.indexOf(parsedDurasi) !== -1 ? parsedDurasi : defaultDurasi;
        const now = new Date();

        if (!window.DB || typeof window.DB.createSession !== 'function') {
            return { success: false, error: 'Layanan database Supabase tidak tersedia. Muat ulang halaman.' };
        }

        let dbSession;
        const resolvedKelasNama = opts.kelasNama || (opts.kelas + ' ' + opts.jurusan);
        try {
            dbSession = await window.DB.createSession({
                id: id,
                guruId: opts.guruId,
                guruNama: opts.guruNama,
                mapelId: opts.mapelId || null,
                mapelNama: opts.mataPelajaran,
                kelasId: opts.kelasId || null,
                kelasNama: resolvedKelasNama,
                jurusan: opts.jurusan,
                tanggal: opts.tanggal || now.toISOString().split('T')[0],
                durasiMenit: durasi
            });
        } catch (err) {
            return { success: false, error: (err && err.message) || 'Gagal menyimpan sesi presensi ke Supabase.' };
        }

        if (!dbSession || !this.isValidQrToken(dbSession.token)) {
            return { success: false, error: 'Token sesi tidak valid atau tidak diterima dari server Supabase.' };
        }

        const savedDurasi = parseInt(dbSession.durasi_menit, 10) || durasi;
        const expiresAt = dbSession.expires_at || new Date(now.getTime() + savedDurasi * 60000).toISOString();
        const session = {
            id: dbSession.id || id,
            sessionId: dbSession.id || id,
            token: dbSession.token,
            guruId: dbSession.guru_id || opts.guruId,
            guruNama: dbSession.guru_nama || opts.guruNama,
            kelasId: dbSession.kelas_id || opts.kelasId || null,
            kelasNama: dbSession.kelas_nama || resolvedKelasNama,
            kelas: opts.kelas,
            jurusan: dbSession.jurusan || opts.jurusan,
            mataPelajaran: dbSession.mapel_nama || opts.mataPelajaran,
            tanggal: dbSession.tanggal || opts.tanggal || now.toISOString().split('T')[0],
            jamMulai: opts.jamMulai || now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }),
            durasiMenit: savedDurasi,
            status: dbSession.status || 'aktif',
            createdAt: dbSession.dibuka_pada || dbSession.created_at || now.toISOString(),
            expiresAt: expiresAt
        };
        try {
            const sessions = JSON.parse(localStorage.getItem('mupa_attendance_sessions') || '[]');
            sessions.unshift(session);
            localStorage.setItem('mupa_attendance_sessions', JSON.stringify(sessions));
        } catch (e) { }
        return { success: true, session: session };
    },
    getSessionsByGuru(guruId) {
        try {
            const list = JSON.parse(localStorage.getItem('mupa_attendance_sessions') || '[]');
            if (!guruId) return list;
            return list.filter(s => !s.guruId || s.guruId === guruId || s.guruNama === (guruUser && guruUser.nama));
        } catch (e) {
            return [];
        }
    },
    async closeSession(id) {
        if (!window.DB || typeof window.DB.closeSession !== 'function') {
            return { success: false, error: 'Layanan database Supabase tidak tersedia.' };
        }
        let closedRow;
        try {
            closedRow = await window.DB.closeSession(id);
        } catch (err) {
            return { success: false, error: (err && err.message) || 'Gagal menutup sesi di Supabase.' };
        }
        if (!closedRow || closedRow.status !== 'ditutup') {
            return { success: false, error: 'Penutupan sesi tidak dikonfirmasi oleh server Supabase.' };
        }
        try {
            const list = JSON.parse(localStorage.getItem('mupa_attendance_sessions') || '[]');
            const found = list.find(s => s.id === id);
            if (found) {
                found.status = 'ditutup';
                localStorage.setItem('mupa_attendance_sessions', JSON.stringify(list));
            }
        } catch (e) { }
        return { success: true, session: closedRow };
    },
    expireExpiredSessions() {
        try {
            const list = JSON.parse(localStorage.getItem('mupa_attendance_sessions') || '[]');
            let changed = false;
            const now = Date.now();
            list.forEach(s => {
                if (s.status === 'aktif') {
                    const expMs = s.expiresAt ? new Date(s.expiresAt).getTime() : 0;
                    if (!expMs || expMs <= now || !this.isValidQrToken(s.token)) {
                        s.status = 'expired';
                        changed = true;
                    }
                }
            });
            if (changed) localStorage.setItem('mupa_attendance_sessions', JSON.stringify(list));
        } catch (e) { }
    },
    computeStats(session) {
        const attended = this.getRecordsBySession(session.id).length;
        const total = 36;
        return { total: total, hadir: attended, belum: Math.max(0, total - attended) };
    },
    getRecordsBySession(sessionId) {
        try {
            const list = JSON.parse(localStorage.getItem('mupa_presensi_records') || '[]');
            return list.filter(r => r.sesi_id === sessionId || r.sessionId === sessionId);
        } catch (e) {
            return [];
        }
    }
};

// ===== UserStore (Kompatibilitas Pengguna & Rombel) =====
const UserStore = {
    getUsers() {
        try {
            const list = JSON.parse(localStorage.getItem('mupa_users') || '[]');
            if (Array.isArray(list) && list.length > 0) return list;
        } catch (e) { }
        return [];
    },
    ensureAcademicFields() { },
    getSubjectIdsOf(guru) {
        if (guru && Array.isArray(guru.subjectIds) && guru.subjectIds.length > 0) {
            return guru.subjectIds;
        }
        return AttendanceStore.getSubjects().map(s => s.id);
    }
};

// ===== Tampilan Header & Identitas Guru =====
function updateGuruHeader() {
    if (!guruUser) return;
    const nama = guruUser.nama || guruUser.name || 'Bapak/Ibu Guru';
    const sub = guruUser.jurusan || guruUser.mapel || 'Guru Pengampu';

    const nameEl = document.getElementById('user-name');
    const sideNameEl = document.getElementById('sidebar-user-name');
    const sideSubEl = document.getElementById('sidebar-user-sub');
    const initialEl = document.getElementById('user-initial');

    if (nameEl) nameEl.textContent = nama;
    if (sideNameEl) sideNameEl.textContent = nama;
    if (sideSubEl) sideSubEl.textContent = sub;
    if (initialEl) initialEl.textContent = nama.charAt(0).toUpperCase();
    if (window.Layout && typeof window.Layout.initSidebarProfileAvatar === 'function') {
        window.Layout.initSidebarProfileAvatar({
            elementId: 'sidebar-avatar',
            getUser: function () { return guruUser; }
        });
    }
}

function applyWaliKelasUI(waliInfo) {
    const navWali = document.getElementById('nav-wali-kelas');
    const secWali = document.getElementById('section-wali-kelas');
    const badgeSide = document.getElementById('sidebar-wali-badge');
    const sideSubEl = document.getElementById('sidebar-user-sub');
    const badgeNama = document.getElementById('wali-kelas-badge-nama');
    const detNama = document.getElementById('wali-kelas-detail-nama');
    const detJur = document.getElementById('wali-kelas-detail-jurusan');

    const roleOk = guruUser && String(guruUser.role || '').trim().toLowerCase() === 'guru';
    const statusOk = guruUser && String(guruUser.status || '').trim().toLowerCase() === 'aktif';
    const kelasObj = (roleOk && statusOk && waliInfo && waliInfo.is_wali_kelas && waliInfo.kelas && waliInfo.kelas.id)
        ? waliInfo.kelas
        : null;

    guruWaliKelas = kelasObj;

    if (kelasObj) {
        const kelasLabel = kelasObj.nama || kelasObj.id;
        const jurLabel = [kelasObj.tingkat ? ('Tingkat ' + kelasObj.tingkat) : '', kelasObj.jurusan || '']
            .filter(Boolean).join(' • ') || 'Kelas Perwalian Aktif';
        if (navWali) navWali.classList.remove('hidden');
        if (secWali) secWali.classList.remove('hidden');
        if (badgeSide) {
            badgeSide.textContent = 'Wali Kelas ' + kelasLabel;
            badgeSide.classList.remove('hidden');
        }
        if (sideSubEl) sideSubEl.textContent = 'Wali Kelas • ' + kelasLabel;
        if (badgeNama) badgeNama.textContent = 'Kelas: ' + kelasLabel;
        if (detNama) detNama.textContent = kelasLabel;
        if (detJur) detJur.textContent = jurLabel;
    } else {
        if (navWali) navWali.classList.add('hidden');
        if (secWali) secWali.classList.add('hidden');
        if (badgeSide) badgeSide.classList.add('hidden');
        const defaultSub = (guruUser && (guruUser.jurusan || guruUser.mapel)) || 'Guru Pengampu';
        if (sideSubEl) sideSubEl.textContent = defaultSub;
        if (badgeNama) badgeNama.textContent = 'Kelas: -';
        if (detNama) detNama.textContent = '-';
        if (detJur) detJur.textContent = '-';
    }
}

async function loadWaliKelasStatus() {
    applyWaliKelasUI(null);
    if (!guruUser || !window.DB || typeof window.DB.getMyWaliKelas !== 'function') return;
    try {
        const info = await window.DB.getMyWaliKelas(guruUser.id || guruUser.refId);
        applyWaliKelasUI(info);
    } catch (e) {
        console.warn('[Guru] Gagal memuat status wali kelas:', e && e.message);
        applyWaliKelasUI(null);
    }
}

// ===== Live Waktu & Tanggal =====
function updateDateTime() {
    const dateEl = document.getElementById('current-date');
    const timeEl = document.getElementById('current-time');
    const now = new Date();

    if (dateEl) {
        const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
        dateEl.textContent = now.toLocaleDateString('id-ID', options);
    }
    if (timeEl) {
        timeEl.textContent = now.toLocaleTimeString('id-ID') + ' WIB';
    }
}

// ===== Inisialisasi Sidebar Mobile & Navigasi =====
function initSidebar() {
    const sidebar = document.getElementById('sidebar-guru');
    const overlay = document.getElementById('sidebar-overlay');
    const toggleBtn = document.getElementById('sidebar-toggle');
    const logoutBtn = document.getElementById('sidebar-logout-btn');

    if (toggleBtn && sidebar && overlay) {
        toggleBtn.addEventListener('click', () => {
            const isClosed = sidebar.classList.contains('-translate-x-full');
            if (isClosed) {
                sidebar.classList.remove('-translate-x-full');
                overlay.classList.remove('hidden');
            } else {
                sidebar.classList.add('-translate-x-full');
                overlay.classList.add('hidden');
            }
        });

        overlay.addEventListener('click', () => {
            sidebar.classList.add('-translate-x-full');
            overlay.classList.add('hidden');
        });
    }

    if (logoutBtn) {
        logoutBtn.addEventListener('click', async () => {
            if (confirm('Yakin ingin keluar dari dashboard guru?')) {
                if (typeof Auth !== 'undefined' && typeof Auth.logout === 'function') {
                    await Auth.logout();
                } else {
                    localStorage.clear();
                    window.location.href = '/login.html';
                }
            }
        });
    }

    // Active nav highlighting
    const navLinks = document.querySelectorAll('#sidebar-guru nav a');
    navLinks.forEach(link => {
        link.addEventListener('click', () => {
            navLinks.forEach(l => {
                l.classList.remove('bg-teal-500/20', 'text-teal-300', 'border-l-4', 'border-teal-400');
                l.classList.add('text-slate-300');
            });
            link.classList.remove('text-slate-300');
            link.classList.add('bg-teal-500/20', 'text-teal-300', 'border-l-4', 'border-teal-400');

            if (window.innerWidth < 1024 && sidebar && overlay) {
                sidebar.classList.add('-translate-x-full');
                overlay.classList.add('hidden');
            }
        });
    });
}

let daftarHadir = [];
let riwayatSesi = [];
let guruKelasList = [];
var guruUser = null;

function escGuru(v) {
    if (window.UI && typeof window.UI.esc === 'function') return window.UI.esc(v);
    return String(v == null ? '' : v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function formatSessionKelasLabel(sesi) {
    if (!sesi) return '-';
    if (sesi.kelasNama && String(sesi.kelasNama).trim()) {
        return String(sesi.kelasNama).trim();
    }
    return ((sesi.kelas || '') + (sesi.jurusan ? ' ' + sesi.jurusan : '')).trim() || '-';
}

function mapDbSessionToUi(row) {
    const jur = row.jurusan || '';
    let kls = row.kelas_nama || '';
    if (jur && kls.endsWith(' ' + jur)) {
        kls = kls.slice(0, kls.length - jur.length - 1);
    }
    const openedAt = row.dibuka_pada || row.created_at || new Date().toISOString();
    const openedDate = new Date(openedAt);
    const jamStr = isNaN(openedDate.getTime())
        ? '-'
        : openedDate.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    return {
        id: row.id,
        sessionId: row.id,
        token: row.token,
        guruId: row.guru_id,
        guruNama: row.guru_nama || (guruUser && guruUser.nama) || '-',
        kelasId: row.kelas_id || null,
        kelasNama: row.kelas_nama || '',
        kelas: kls,
        jurusan: jur,
        mataPelajaran: row.mapel_nama || row.mapel_id || '-',
        tanggal: row.tanggal || '',
        jamMulai: jamStr,
        durasiMenit: parseInt(row.durasi_menit, 10) || ((window.MUPA && window.MUPA.qrDurationDefault) || 10),
        status: row.status || 'aktif',
        createdAt: openedAt,
        expiresAt: row.expires_at,
        jumlahHadir: Number(row.jumlah_hadir || 0)
    };
}

function isSessionActiveNow(s) {
    if (!s || s.status !== 'aktif') return false;
    return !s.expiresAt || new Date(s.expiresAt).getTime() > Date.now();
}

function getEffectiveHadirCount(s) {
    if (!s) return 0;
    const base = Number(s.jumlahHadir != null ? s.jumlahHadir : (s.jumlah_hadir || 0));
    if (currentSesi && currentSesi.id === s.id && Array.isArray(daftarHadir)) {
        return Math.max(base, daftarHadir.length);
    }
    return base;
}

document.addEventListener('DOMContentLoaded', async () => {
    // Cek autentikasi & role via Supabase Auth (fallback: sesi lokal lama)
    const user = await Auth.requireAuthAsync('guru');
    if (!user) return;
    guruUser = user;
    // Fallback refId agar fitur lama (mapel/sesi) tetap berfungsi
    // meskipun user berasal dari manajemen pengguna (mupa_users).
    guruUser.refId = user.refId || user.id || guruUser.id;

    // Set user info di header & sidebar
    updateGuruHeader();
    updateDateTime();
    setInterval(updateDateTime, 1000);
    initSidebar();

    // Setup form
    const formBuka = document.getElementById('form-buka-sesi');
    if (formBuka) formBuka.addEventListener('submit', bukaSesi);

    // Setup logout button di header
    const btnLogout = document.getElementById('btn-logout-guru');
    if (btnLogout) {
        btnLogout.addEventListener('click', async () => {
            if (confirm('Yakin ingin keluar dari dashboard guru?')) {
                if (typeof Auth !== 'undefined' && typeof Auth.logout === 'function') {
                    await Auth.logout();
                } else {
                    localStorage.clear();
                    window.location.href = '/login.html';
                }
            }
        });
    }

    // Load data & identitas Supabase (jika tersedia), lalu fresh-load sesi/riwayat
    await initGuruSupabase();
});

// ===== SUPABASE - IDENTITAS & HELPER (Stage 5 Presensi QR) =====
// Supabase Database tidak dipakai lagi untuk data guru/mapel/sesi.
// Semua fitur menuju AttendanceStore / UserStore (localStorage).

// Resolve identitas guru dari session Auth, lalu fresh-load sesi & riwayat.
// ===== IDENTITAS GURU (dari data aplikasi lokal) =====
// Lengkapi identitas guru dari mupa_users bila belum ada
// (mis. ketika login via Supabase Auth, sedangkan data akademik
//  guru ada di mupa_users / localStorage).
async function initGuruSupabase() {
    fillDatetimeDefaults();
    if (guruUser && !Array.isArray(guruUser.subjectIds)) {
        if (Array.isArray(guruUser.subject_ids) && guruUser.subject_ids.length > 0) {
            guruUser.subjectIds = guruUser.subject_ids;
        } else {
            const local = UserStore.getUsers().find(function (u) {
                return u.role === 'guru' && String(u.nama || '').toLowerCase() === String(guruUser.nama || '').toLowerCase();
            });
            if (local) {
                guruUser.subjectIds = local.subjectIds || [];
                if (!guruUser.nis) guruUser.nis = local.nis;
            }
        }
    }
    if (window.DB) {
        try {
            if (typeof window.DB.listMapel === 'function') {
                const dbMapel = await window.DB.listMapel();
                if (Array.isArray(dbMapel) && dbMapel.length > 0) {
                    AttendanceStore.subjects = dbMapel;
                }
            }
        } catch (e) { /* gunakan fallback lokal */ }
        try {
            if (typeof window.DB.listJurusan === 'function') {
                const dbJurusan = await window.DB.listJurusan();
                const selJur = document.getElementById('select-jurusan');
                if (selJur && Array.isArray(dbJurusan) && dbJurusan.length > 0) {
                    const aktifJ = dbJurusan.filter(j => (j.status || 'aktif') === 'aktif');
                    if (aktifJ.length > 0) {
                        selJur.innerHTML = '<option value="">Pilih Jurusan</option>' +
                            aktifJ.map(j => '<option value="' + escGuru(j.kode) + '">' + escGuru(j.kode) + ' — ' + escGuru(j.nama) + '</option>').join('');
                    }
                }
            }
        } catch (e) { /* gunakan opsi HTML default */ }
        try {
            if (typeof window.DB.listKelas === 'function') {
                const dbKelas = await window.DB.listKelas();
                if (Array.isArray(dbKelas) && dbKelas.length > 0) {
                    guruKelasList = dbKelas.filter(k => k && k.id && k.nama);
                    populateGuruKelasDropdown(guruKelasList);
                }
            }
        } catch (e) { /* gunakan opsi HTML default */ }
    }
    loadMapelGuru();
    await loadWaliKelasStatus();
    await loadSesiAktif();
    await loadRiwayatSesi();
}

function populateGuruKelasDropdown(kelasRows) {
    const selKelas = document.getElementById('select-kelas');
    if (!selKelas || !Array.isArray(kelasRows) || kelasRows.length === 0) return;

    selKelas.innerHTML = '<option value="">Pilih Kelas</option>' +
        kelasRows.map(k => {
            const labelJur = k.jurusan && String(k.nama).toUpperCase().indexOf(String(k.jurusan).toUpperCase()) === -1
                ? ' (' + escGuru(k.jurusan) + ')'
                : '';
            return '<option value="' + escGuru(k.id) + '" data-nama="' + escGuru(k.nama) +
                '" data-tingkat="' + escGuru(k.tingkat || '') +
                '" data-jurusan="' + escGuru(k.jurusan || '') + '">' +
                escGuru(k.nama) + labelJur + '</option>';
        }).join('');

    if (!selKelas.dataset.kelasSyncBound) {
        selKelas.dataset.kelasSyncBound = '1';
        selKelas.addEventListener('change', function () {
            const opt = selKelas.options[selKelas.selectedIndex];
            const jurFromOpt = opt && opt.dataset ? opt.dataset.jurusan : '';
            const selJur = document.getElementById('select-jurusan');
            if (jurFromOpt && selJur) {
                const hasOpt = Array.from(selJur.options).some(o => o.value === jurFromOpt);
                if (hasOpt) selJur.value = jurFromOpt;
            }
        });
    }
}

// ===== LIGHT MODE (dashboard guru selalu terang - dark mode dinonaktifkan) =====
document.documentElement.classList.remove('dark');

// ===== LOAD MATA PELAJARAN GURU (hanya yang diajar guru) =====
function loadMapelGuru() {
    const select = document.getElementById('select-mapel');
    if (!select) return;

    // Pastikan data guru siap
    if (guruUser) UserStore.ensureAcademicFields();

    const myIds = UserStore.getSubjectIdsOf(guruUser);
    const all = AttendanceStore.getSubjects();

    // Jika guru belum punya mapel terdaftar - tampilkan pesan
    if (!myIds || myIds.length === 0) {
        select.innerHTML = '<option value="">Guru ini belum memiliki mata pelajaran yang terdaftar</option>';
        return;
    }

    const byId = {};
    all.forEach(function (s) { byId[s.id] = s; });

    const mine = myIds.map(function (id) { return byId[id]; }).filter(Boolean);

    if (mine.length === 0) {
        select.innerHTML = '<option value="">Guru ini belum memiliki mata pelajaran yang terdaftar</option>';
        return;
    }

    select.innerHTML = '<option value="">Pilih Mata Pelajaran</option>' +
        mine.map(function (s) { return '<option value="' + s.id + '">' + s.nama + '</option>'; }).join('');
}

// Isi tanggal & jam default saat halaman dimuat
function fillDatetimeDefaults() {
    const tanggalEl = document.getElementById('select-tanggal');
    const jamEl = document.getElementById('select-jam');
    const now = new Date();
    if (tanggalEl && !tanggalEl.value) {
        tanggalEl.value = now.getFullYear() + '-' +
            String(now.getMonth() + 1).padStart(2, '0') + '-' +
            String(now.getDate()).padStart(2, '0');
    }
    if (jamEl && !jamEl.value) {
        jamEl.value = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    }
}

// ===== BUKA SESI (Buat Sesi & Generate QR) =====
async function bukaSesi(e) {
    e.preventDefault();

    const mapelId = document.getElementById('select-mapel').value;
    const selectKelasEl = document.getElementById('select-kelas');
    const selectedKelasValue = selectKelasEl ? selectKelasEl.value : '';
    const selectedKelasOpt = selectKelasEl && selectKelasEl.selectedIndex >= 0
        ? selectKelasEl.options[selectKelasEl.selectedIndex]
        : null;
    const matchedKelasObj = guruKelasList.find(k => String(k.id) === String(selectedKelasValue)) || null;
    const jurusanInput = document.getElementById('select-jurusan').value;
    const tanggal = document.getElementById('select-tanggal').value;
    const jamMulai = document.getElementById('select-jam').value;
    const durasiMenit = document.getElementById('select-durasi').value;

    const kelasId = matchedKelasObj
        ? matchedKelasObj.id
        : (selectedKelasOpt && selectedKelasOpt.dataset && selectedKelasOpt.dataset.nama ? selectedKelasValue : null);
    const kelasNama = matchedKelasObj
        ? matchedKelasObj.nama
        : (selectedKelasOpt && selectedKelasOpt.dataset && selectedKelasOpt.dataset.nama
            ? selectedKelasOpt.dataset.nama
            : (selectedKelasValue && jurusanInput ? (selectedKelasValue + ' ' + jurusanInput) : ''));
    const kelasTingkat = matchedKelasObj
        ? (matchedKelasObj.tingkat || matchedKelasObj.nama)
        : ((selectedKelasOpt && selectedKelasOpt.dataset && selectedKelasOpt.dataset.tingkat) || selectedKelasValue);
    const jurusan = (matchedKelasObj && matchedKelasObj.jurusan) ||
        (selectedKelasOpt && selectedKelasOpt.dataset && selectedKelasOpt.dataset.jurusan) ||
        jurusanInput;

    if (!mapelId || !selectedKelasValue || !jurusan || !tanggal) {
        showToast('Silakan lengkapi kelas dan mata pelajaran.', 'warning');
        return;
    }

    const mapel = AttendanceStore.getSubjects().find(s => s.id === mapelId);
    const mapelNama = mapel ? mapel.nama : mapelId;

    const submitBtn = e.target && e.target.querySelector ? e.target.querySelector('button[type="submit"]') : null;
    if (submitBtn) submitBtn.disabled = true;

    try {
        // Buat sesi presensi di Supabase dan sinkronkan ke AttendanceStore memakai token server.
        const result = await AttendanceStore.createSession({
            guruId: guruUser.id || guruUser.refId,
            guruNama: guruUser.nama,
            kelasId: kelasId,
            kelasNama: kelasNama,
            kelas: kelasTingkat,
            jurusan: jurusan,
            mapelId: mapelId,
            mataPelajaran: mapelNama,
            tanggal: tanggal,
            jamMulai: jamMulai,
            durasiMenit: durasiMenit
        });

        if (!result || !result.success) {
            showToast((result && result.error) || 'Gagal membuka sesi presensi.', 'error');
            return;
        }

        currentSesi = result.session;
        if (typeof ActivityLog !== 'undefined') { ActivityLog.log('sesi_dibuka', result.session.mataPelajaran + ' - ' + formatSessionKelasLabel(result.session), guruUser.nama); }
        await displayActiveSession();
        showToast('QR Presensi berhasil dibuat.', 'success');
        await loadRiwayatSesi();
    } finally {
        if (submitBtn) submitBtn.disabled = false;
    }
}

// ===== TAMPILKAN SESI AKTIF + QR =====
async function displayActiveSession() {
    if (!currentSesi) return;

    document.getElementById('sesi-mapel').textContent = currentSesi.mataPelajaran;
    document.getElementById('sesi-kelas').textContent = formatSessionKelasLabel(currentSesi);
    document.getElementById('sesi-tanggal').textContent = currentSesi.tanggal || '-';
    document.getElementById('sesi-waktu').textContent = currentSesi.jamMulai || '-';
    document.getElementById('sesi-durasi').textContent = currentSesi.durasiMenit;
    document.getElementById('sesi-durasi-hint').textContent = currentSesi.durasiMenit;

    // Generate QR nyata
    resetSesiCardState();
    generateQR(currentSesi);
    startCountdown(currentSesi);

    // Statistik & daftar hadir (dari Supabase bila tersedia) + pembaruan otomatis
    await loadDaftarHadir(currentSesi.id);
    await renderStats();
    startAttendeeAutoRefresh(currentSesi.id);

    document.getElementById('form-sesi-card').classList.add('hidden');
    document.getElementById('qr-sesi-card').classList.remove('hidden');
    const daftarCard = document.getElementById('daftar-hadir-card');
    if (daftarCard) daftarCard.classList.remove('hidden');
}

// Generate QR menggunakan library qrcodejs (cdnjs).
// API library ini: new QRCode(element, { text, width, height, correctLevel }).
// Library merender <canvas> (+<img> fallback) langsung ke dalam element.
function generateQR(session) {
    const s = session || currentSesi;
    if (!s) return;

    // Library harus sudah dimuat sebelum dashboard-guru.js
    if (typeof QRCode === 'undefined') {
        showToast('Library QRCode gagal dimuat. Periksa koneksi internet lalu muat ulang halaman.', 'error');
        console.error('[QR] window.QRCode tidak tersedia - CDN library belum termuat.');
        return;
    }
    if (typeof AttendanceStore === 'undefined') {
        showToast('Data presensi tidak tersedia. Muat ulang halaman.', 'error');
        return;
    }

    const container = document.getElementById('qr-container');
    if (!container) {
        console.error('[QR] #qr-container tidak ditemukan di DOM.');
        showToast('Container QR tidak ditemukan. Muat ulang halaman.', 'error');
        return;
    }

    // Bersihkan render lama agar tidak menumpuk beberapa canvas
    container.innerHTML = '';

    if (!AttendanceStore.isValidQrToken(s.token)) {
        showToast('Token QR tidak valid atau tidak tersedia untuk sesi ini. Tutup lalu buka sesi baru.', 'error');
        console.error('[QR] Session tidak memiliki token yang valid:', s.id);
        return;
    }

    // Payload QR: berisi session identifier, token unik dari Supabase, serta metadata kelas non-rahasia.
    //   { type, sessionId, token, kelasId, kelasNama, mapelNama, timestamp }
    const qrKelasNama = formatSessionKelasLabel(s);
    const payloadText = JSON.stringify({
        type: 'MUPA_ATTENDANCE',
        sessionId: s.sessionId || s.id,
        token: s.token,
        kelasId: s.kelasId || null,
        kelasNama: qrKelasNama !== '-' ? qrKelasNama : null,
        mapelNama: s.mataPelajaran || null,
        timestamp: Date.now()
    });
    try {
        new QRCode(container, {
            text: payloadText,
            width: 260,
            height: 260,
            // Warna QR: navy gelap (tema MUPA) - TIDAK memakai hijau.
            colorDark: '#172F4D',
            colorLight: '#ffffff',
            correctLevel: QRCode.CorrectLevel.M
        });
        container.title = s.id; // id sesi tersemat untuk inspeksi cepat
    } catch (err) {
        console.error('[QR] Gagal membuat QR:', err);
        showToast('Gagal membuat QR Code: ' + err.message, 'error');
    }
}

// ===== COUNTDOWN MASA BERLAKU QR (live) =====
// Menghitung sisa waktu dari currentSesi.expiresAt (data asli sesi).
// Saat waktu habis:
//   - sesi di-expire di storage (data tetap utuh, tidak ada yang dihapus)
//   - QR tidak berlaku lagi + kartu menampilkan status "Selesai"
// Timer ini murni tampilan; validasi QR tetap dilakukan AttendanceStore.validateQR().
let countdownTimer = null;

// Kembalikan tampilan kartu QR ke kondisi "sesi aktif" (dipakai saat sesi baru dibuat)
function resetSesiCardState() {
    const label = document.getElementById('sesi-status-label');
    if (label) {
        label.textContent = 'Aktif';
        label.className = 'px-2 py-1 bg-blue-100 text-blue-700 rounded-full text-xs font-semibold';
    }
    const live = document.querySelector('#qr-sesi-card .animate-pulse');
    if (live) {
        live.textContent = 'LIVE';
        live.className = 'px-3 py-1 bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-full text-xs font-semibold animate-pulse';
    }
    const btn = document.querySelector('#qr-sesi-card button[onclick="tutupSesi()"]');
    if (btn) btn.textContent = 'Tutup Sesi';
    const el = document.getElementById('sesi-countdown');
    if (el) el.className = 'font-mono text-xl font-bold text-navy-700 px-3 py-1 rounded-lg bg-[#EAF1F7] border border-[#D9E5F0]';
}

function stopCountdown() {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
    const el = document.getElementById('sesi-countdown');
    if (el) {
        el.textContent = '--:--';
        el.className = 'font-mono text-xl font-bold text-navy-700 px-3 py-1 rounded-lg bg-[#EAF1F7] border border-[#D9E5F0]';
    }
}

function startCountdown(session) {
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
    const s = session || currentSesi;
    if (!s || !s.expiresAt) return;

    const el = document.getElementById('sesi-countdown');
    if (!el) return;

    const tick = function () {
        const sisa = new Date(s.expiresAt).getTime() - Date.now();
        if (sisa <= 0) {
            if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
            el.textContent = '00:00';
            handleSessionExpired(s);
            return;
        }
        const total = Math.floor(sisa / 1000);
        el.textContent = String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
        // 1 menit terakhir: peringatan amber (bukan hijau)
        if (total <= 60) {
            el.className = 'font-mono text-xl font-bold text-amber-700 px-3 py-1 rounded-lg bg-amber-50 border border-amber-200';
        }
    };

    tick();
    countdownTimer = setInterval(tick, 1000);
}

// Sesi berakhir karena waktu habis: QR tidak berlaku, kartu menampilkan status selesai.
function handleSessionExpired(session) {
    if (!session) return;
    stopAttendeeAutoRefresh();

    // Tandai sesi sebagai expired di storage lokal (tidak menghapus data apapun)
    if (typeof AttendanceStore !== 'undefined' && AttendanceStore.expireExpiredSessions) {
        AttendanceStore.expireExpiredSessions();
    }

    const label = document.getElementById('sesi-status-label');
    if (label) {
        label.textContent = 'Selesai';
        label.className = 'px-2 py-1 bg-slate-200 text-slate-700 rounded-full text-xs font-semibold';
    }
    const live = document.querySelector('#qr-sesi-card .animate-pulse');
    if (live) {
        live.textContent = 'SELESAI';
        live.className = 'px-3 py-1 bg-slate-100 text-slate-600 border border-slate-200 rounded-full text-xs font-semibold';
    }
    const qr = document.getElementById('qr-container');
    if (qr) {
        qr.innerHTML = '<p class="text-center text-sm font-semibold text-slate-600 px-4 py-8" style="max-width:240px">Sesi telah berakhir.<br>QR Code tidak berlaku lagi.</p>';
    }
    const hint = document.getElementById('sesi-durasi-hint');
    if (hint) hint.textContent = '0';
    const btn = document.querySelector('#qr-sesi-card button[onclick="tutupSesi()"]');
    if (btn) btn.textContent = 'Tutup & Reset';

    showToast('Waktu sesi habis. QR Code sudah tidak berlaku lagi.', 'warning');
    loadRiwayatSesi();
}

// ===== TUTUP SESI (Menunggu konfirmasi Supabase) =====
async function tutupSesi() {
    if (!currentSesi) return;
    if (!confirm('Tutup sesi ' + currentSesi.mataPelajaran + ' - ' + formatSessionKelasLabel(currentSesi) + '?')) return;

    const btn = document.querySelector('#qr-sesi-card button[onclick="tutupSesi()"]');
    if (btn) btn.disabled = true;

    try {
        const result = await AttendanceStore.closeSession(currentSesi.id);
        if (!result || !result.success) {
            showToast((result && result.error) || 'Gagal menutup sesi di Supabase.', 'error');
            return;
        }

        stopCountdown();
        stopAttendeeAutoRefresh();
        showToast('Sesi ditutup.', 'success');
        if (typeof ActivityLog !== 'undefined') { ActivityLog.log('sesi_ditutup', currentSesi.mataPelajaran + ' - ' + formatSessionKelasLabel(currentSesi), guruUser.nama); }
        currentSesi = null;
        daftarHadir = [];
        document.getElementById('qr-sesi-card').classList.add('hidden');
        const daftarCard = document.getElementById('daftar-hadir-card');
        if (daftarCard) daftarCard.classList.add('hidden');
        document.getElementById('form-sesi-card').classList.remove('hidden');
        await loadRiwayatSesi();
    } finally {
        if (btn) btn.disabled = false;
    }
}

// ===== LOAD SESI AKTIF (dari Supabase; fallback localStorage tervalidasi) =====
async function loadSesiAktif() {
    AttendanceStore.expireExpiredSessions();
    const guruId = guruUser.id || guruUser.refId;
    const nowMs = Date.now();

    if (window.DB && typeof window.DB.listSessionsByGuru === 'function') {
        try {
            const dbList = await window.DB.listSessionsByGuru(guruId);
            const dbById = {};
            (dbList || []).forEach(function (row) { if (row && row.id) dbById[row.id] = row; });

            // Sinkronkan status sesi aktif di localStorage agar sesi/token lama tidak dipakai ulang
            try {
                const cached = JSON.parse(localStorage.getItem('mupa_attendance_sessions') || '[]');
                let changed = false;
                cached.forEach(function (item) {
                    if (item && item.status === 'aktif') {
                        const remote = dbById[item.id];
                        if (!remote || remote.status !== 'aktif' || !AttendanceStore.isValidQrToken(item.token)) {
                            item.status = remote && remote.status ? remote.status : 'expired';
                            changed = true;
                        }
                    }
                });
                if (changed) localStorage.setItem('mupa_attendance_sessions', JSON.stringify(cached));
            } catch (e) { }

            const aktifDb = (dbList || []).find(function (s) {
                if (!s || s.status !== 'aktif' || !AttendanceStore.isValidQrToken(s.token)) return false;
                return !s.expires_at || new Date(s.expires_at).getTime() > nowMs;
            });

            if (aktifDb) {
                currentSesi = mapDbSessionToUi(aktifDb);
                await displayActiveSession();
            }
            return;
        } catch (e) {
            console.warn('[Guru] Gagal memuat sesi aktif dari Supabase, memakai fallback lokal tervalidasi:', e);
        }
    }

    const sessions = AttendanceStore.getSessionsByGuru(guruId);
    const aktif = sessions.find(function (s) {
        return s.status === 'aktif' &&
            AttendanceStore.isValidQrToken(s.token) &&
            s.expiresAt &&
            new Date(s.expiresAt).getTime() > nowMs;
    });
    if (aktif) {
        currentSesi = aktif;
        await displayActiveSession();
    }
}

// ===== STATISTIK & AUTO-REFRESH DAFTAR HADIR SESI AKTIF =====
let attendeeRefreshTimer = null;
let attendeeVisibilityBound = false;
let isLoadingDaftarHadir = false;

function stopAttendeeAutoRefresh() {
    if (attendeeRefreshTimer) {
        clearInterval(attendeeRefreshTimer);
        attendeeRefreshTimer = null;
    }
}

function startAttendeeAutoRefresh(sessionId) {
    stopAttendeeAutoRefresh();
    if (!sessionId) return;

    attendeeRefreshTimer = setInterval(function () {
        if (!currentSesi || currentSesi.id !== sessionId || !isSessionActiveNow(currentSesi)) {
            stopAttendeeAutoRefresh();
            return;
        }
        if (typeof document !== 'undefined' && document.hidden) return;
        loadDaftarHadir(sessionId, { silent: true });
    }, 4000);

    if (!attendeeVisibilityBound && typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
        attendeeVisibilityBound = true;
        document.addEventListener('visibilitychange', function () {
            if (!document.hidden && currentSesi && isSessionActiveNow(currentSesi)) {
                loadDaftarHadir(currentSesi.id, { silent: true });
            }
        });
    }
}

async function renderStats() {
    if (!currentSesi) return;
    const t = document.getElementById('stat-total');
    const h = document.getElementById('stat-hadir');
    const b = document.getElementById('stat-belum');

    const hadir = Array.isArray(daftarHadir) ? daftarHadir.length : Number(currentSesi.jumlahHadir || 0);
    const knownTotal = Number(currentSesi.totalSiswa || 0);
    if (t) t.textContent = knownTotal > 0 ? String(knownTotal) : '-';
    if (h) h.textContent = String(hadir);
    if (b) b.textContent = knownTotal > 0 ? String(Math.max(0, knownTotal - hadir)) : '-';
}

// ===== LOAD DAFTAR HADIR (dari Supabase via DB.getSessionAttendees) =====
async function loadDaftarHadir(sessionId, opts) {
    const silent = !!(opts && opts.silent);
    const targetId = sessionId || (currentSesi && currentSesi.id);
    if (!targetId) {
        daftarHadir = [];
        renderDaftarHadir();
        return;
    }
    if (!window.DB || typeof window.DB.getSessionAttendees !== 'function') {
        daftarHadir = [];
        renderDaftarHadir();
        if (!silent) showToast('Layanan database Supabase tidak tersedia.', 'error');
        return;
    }
    if (isLoadingDaftarHadir) return;
    isLoadingDaftarHadir = true;
    try {
        const rows = await window.DB.getSessionAttendees(targetId);
        const list = Array.isArray(rows) ? rows : [];
        daftarHadir = list.map(function (r) {
            return {
                id: r.id,
                sesiId: r.sesi_id || targetId,
                siswaId: r.siswa_id,
                nis: r.siswa_nis || r.nis || '',
                studentNama: r.siswa_nama || r.studentNama || '-',
                waktuScan: r.waktu_scan || r.waktuScan || r.created_at || null,
                status: r.status || 'hadir'
            };
        });
        if (currentSesi && currentSesi.id === targetId) {
            currentSesi.jumlahHadir = daftarHadir.length;
        }
        renderDaftarHadir();
        await renderStats();
    } catch (err) {
        console.error('[Guru] Gagal memuat daftar hadir:', err);
        if (!silent) {
            daftarHadir = [];
            renderDaftarHadir();
            showToast('Gagal memuat daftar hadir: ' + ((err && err.message) || 'Terjadi kesalahan server.'), 'error');
        }
    } finally {
        isLoadingDaftarHadir = false;
    }
}

function getAttendanceStatusBadge(statusRaw) {
    const norm = String(statusRaw || 'hadir').trim().toLowerCase();
    if (norm === 'terlambat') {
        return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200">Terlambat</span>';
    }
    if (norm === 'hadir') {
        return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">Hadir</span>';
    }
    const label = norm ? norm.charAt(0).toUpperCase() + norm.slice(1) : 'Hadir';
    return '<span class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">' + escGuru(label) + '</span>';
}

// ===== RENDER DAFTAR HADIR =====
function renderDaftarHadir() {
    const tbody = document.getElementById('daftar-hadir-body');
    if (!tbody) return;

    if (!currentSesi) {
        tbody.innerHTML = '<tr><td colspan="4" class="text-center py-6 text-slate-400 text-sm">Belum ada siswa yang melakukan presensi</td></tr>';
        return;
    }

    const records = daftarHadir || [];
    if (records.length === 0) {
        tbody.innerHTML = '<tr><td colspan="4" class="text-center py-6 text-slate-400 text-sm">Belum ada siswa yang melakukan presensi</td></tr>';
        return;
    }

    tbody.innerHTML = records.map((log, index) => {
        const dt = log.waktuScan ? new Date(log.waktuScan) : null;
        const jamTampil = dt && !isNaN(dt.getTime())
            ? dt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' })
            : '-';
        const cleanNis = log.nis && String(log.nis).trim() && String(log.nis).trim() !== '-'
            ? String(log.nis).trim()
            : '';
        const nisHtml = cleanNis
            ? '<div class="text-xs text-slate-500 font-mono mt-0.5">NIS: ' + escGuru(cleanNis) + '</div>'
            : '';
        return '<tr class="table-row border-b border-slate-100 animate-fade-in">' +
            '<td class="py-2.5 px-3 text-center text-slate-600 font-medium">' + (index + 1) + '</td>' +
            '<td class="py-2.5 px-3"><div class="text-slate-800 font-semibold leading-snug">' + escGuru(log.studentNama || '-') + '</div>' + nisHtml + '</td>' +
            '<td class="py-2.5 px-3 text-center">' + getAttendanceStatusBadge(log.status) + '</td>' +
            '<td class="py-2.5 px-3 text-center text-xs text-slate-500 font-mono whitespace-nowrap">' + escGuru(jamTampil) + '</td>' +
            '</tr>';
    }).join('');
}

// ===== LOAD RIWAYAT SESI (dari Supabase via DB.listSessionsByGuru) =====
async function loadRiwayatSesi() {
    const tbody = document.getElementById('riwayat-sesi-body');
    if (!tbody) return;
    if (!guruUser) return;

    const guruId = guruUser.id || guruUser.refId;
    if (!window.DB || typeof window.DB.listSessionsByGuru !== 'function') {
        riwayatSesi = [];
        renderRiwayatSesi([]);
        updateGuruStats([]);
        showToast('Layanan database Supabase tidak tersedia.', 'error');
        return;
    }

    try {
        const dbRows = await window.DB.listSessionsByGuru(guruId);
        riwayatSesi = (Array.isArray(dbRows) ? dbRows : []).map(mapDbSessionToUi);
        renderRiwayatSesi(riwayatSesi);
        updateGuruStats(riwayatSesi);
    } catch (err) {
        console.error('[Guru] Gagal memuat riwayat sesi:', err);
        riwayatSesi = [];
        renderRiwayatSesi([]);
        updateGuruStats([]);
        showToast('Gagal memuat riwayat sesi: ' + ((err && err.message) || 'Terjadi kesalahan server.'), 'error');
    }
}

function renderRiwayatSesi(data) {
    const tbody = document.getElementById('riwayat-sesi-body');
    if (!tbody) return;

    if (!data || data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="5" class="text-center py-4 text-gray-500">Belum ada sesi presensi</td></tr>';
        return;
    }

    tbody.innerHTML = data.map(sesi => {
        const jumlah = getEffectiveHadirCount(sesi);
        const kelasDisplay = formatSessionKelasLabel(sesi);
        return '<tr class="table-row border-b border-gray-100">' +
            '<td class="py-3 px-4 text-gray-800">' + escGuru(sesi.mataPelajaran || '-') + '</td>' +
            '<td class="py-3 px-4 text-gray-800">' + escGuru(kelasDisplay) + '</td>' +
            '<td class="py-3 px-4 text-center">' + getStatusBadge(sesi.status) + '</td>' +
            '<td class="py-3 px-4 text-center text-gray-800">' + jumlah + '</td>' +
            '<td class="py-3 px-4 text-center text-xs text-gray-500">' +
            escGuru(((sesi.tanggal || '') + ' ' + (sesi.jamMulai || '')).trim() || '-') +
            '</td>' +
            '</tr>';
    }).join('');
}


// ===== STATISTIK GURU (berbasis data Supabase: sesi, presensi, mapel) =====
function updateGuruStats(sessionsInput) {
    if (!guruUser) return;
    const sesi = Array.isArray(sessionsInput) ? sessionsInput : (Array.isArray(riwayatSesi) ? riwayatSesi : []);
    const aktif = sesi.filter(isSessionActiveNow).length;
    let presensi = 0;
    sesi.forEach(function (s) { presensi += getEffectiveHadirCount(s); });

    let mapel = 0;
    if (Array.isArray(guruUser.subject_ids)) {
        mapel = guruUser.subject_ids.length;
    } else if (Array.isArray(guruUser.subjectIds)) {
        mapel = guruUser.subjectIds.length;
    }

    const set = function (id, v) { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('guru-stat-sesi', sesi.length);
    set('guru-stat-aktif', aktif);
    set('guru-stat-presensi', presensi);
    set('guru-stat-mapel', mapel);

    // Rekap strip (Riwayat & Rekap Sesi)
    set('guru-rekap-sesi', sesi.length);
    set('guru-rekap-kehadiran', presensi);
    set('guru-rekap-aktif', aktif);

    // Kartu Presensi Aktif
    const wrap = document.getElementById('guru-presensi-aktif');
    if (wrap) {
        const aktifSesi = sesi.find(isSessionActiveNow) || (isSessionActiveNow(currentSesi) ? currentSesi : null);
        if (aktifSesi) {
            const sudah = getEffectiveHadirCount(aktifSesi);
            const kelasBanner = ((aktifSesi.kelas || '') + (aktifSesi.jurusan ? ' ' + aktifSesi.jurusan : '')).trim() || '-';
            const knownTotal = Number(aktifSesi.totalSiswa || 0);
            wrap.classList.remove('hidden');
            wrap.innerHTML =
                '<div class="bg-white border border-[#E2E8F0] rounded-xl shadow-sm p-6 animate-fade-in">' +
                '<div class="flex items-center justify-between mb-4"><h2 class="text-lg font-bold text-slate-800">Presensi Aktif</h2>' +
                '<span class="px-3 py-1 bg-indigo-50 text-indigo-700 border border-indigo-100 rounded-full text-xs font-semibold animate-pulse">LIVE</span></div>' +
                '<div class="grid grid-cols-2 md:grid-cols-3 gap-4 text-sm">' +
                '<div><p class="text-xs text-slate-500">Mata Pelajaran</p><p class="font-semibold text-slate-800">' + escGuru(aktifSesi.mataPelajaran || '-') + '</p></div>' +
                '<div><p class="text-xs text-slate-500">Kelas</p><p class="font-semibold text-slate-800">' + escGuru(kelasBanner) + '</p></div>' +
                '<div><p class="text-xs text-slate-500">Waktu Mulai</p><p class="font-semibold text-slate-800">' + escGuru(aktifSesi.jamMulai || '-') + '</p></div>' +
                '<div><p class="text-xs text-slate-500">Jumlah Siswa Kelas</p><p class="font-semibold text-slate-800">' + (knownTotal > 0 ? knownTotal : '-') + '</p></div>' +
                '<div><p class="text-xs text-slate-500">Sudah Presensi</p><p class="font-semibold text-blue-600">' + sudah + '</p></div>' +
                '<div><p class="text-xs text-slate-500">Status</p><p class="font-semibold text-indigo-600">Aktif</p></div>' +
                '</div></div>' +
                '';
        } else {
            wrap.classList.add('hidden');
            wrap.innerHTML = '';
        }
    }
}

// ===== EXPORT RIWAYAT SESI (CSV berbasis data Supabase yang dimuat) =====
async function exportRiwayatGuru() {
    if (!guruUser) return;
    if ((!Array.isArray(riwayatSesi) || riwayatSesi.length === 0) && window.DB && typeof window.DB.listSessionsByGuru === 'function') {
        await loadRiwayatSesi();
    }
    const sesi = Array.isArray(riwayatSesi) ? riwayatSesi : [];
    if (sesi.length === 0) { showToast('Belum ada data untuk diexport.', 'warning'); return; }
    const rows = [['No', 'Sesi', 'Mata Pelajaran', 'Kelas', 'Jurusan', 'Tanggal', 'Jam Mulai', 'Status', 'Jumlah Hadir']];
    sesi.forEach(function (s, i) {
        const kelasDisplay = ((s.kelas || '') + (s.jurusan ? ' ' + s.jurusan : '')).trim() || '-';
        rows.push([
            i + 1,
            s.id,
            s.mataPelajaran || '-',
            kelasDisplay,
            s.jurusan || '-',
            s.tanggal || '-',
            s.jamMulai || '-',
            s.status || '-',
            getEffectiveHadirCount(s)
        ]);
    });
    const csv = rows.map(function (r) {
        return r.map(function (v) { return '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"'; }).join(';');
    }).join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'rekap-presensi-guru-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
}
