// ===== DASHBOARD SISWA LOGIC =====
let html5QrCode = null;
let scanning = true;
var siswaUser = null;
let lastScanTime = 0;

function normalizeUserRole(role) {
    if (typeof window !== 'undefined' && window.Auth && typeof window.Auth.normalizeRole === 'function') {
        return window.Auth.normalizeRole(role);
    }
    return String(role == null ? '' : role).trim().toLowerCase();
}

function isAuthorizedSiswaProfile(user) {
    if (!user) return false;
    var role = normalizeUserRole(user.role);
    var status = String(user.status == null ? '' : user.status).trim().toLowerCase();
    return role === 'siswa' && status === 'aktif';
}

function normKelasNamaSiswa(value) {
    if (typeof window !== 'undefined' && window.Auth && typeof window.Auth.normalizeClassName === 'function') {
        return window.Auth.normalizeClassName(value);
    }
    return String(value == null ? '' : value).trim().replace(/\s+/g, ' ').toUpperCase();
}

function isKelasIdFormatSiswa(value) {
    if (typeof window !== 'undefined' && window.Auth && typeof window.Auth.isLikelyKelasId === 'function') {
        return window.Auth.isLikelyKelasId(value);
    }
    return /^KLS[-_]/i.test(String(value == null ? '' : value).trim());
}

function resolveKelasSiswa(rawKelas, rawJurusan, kelasList) {
    if (typeof window !== 'undefined' && window.Auth && typeof window.Auth.resolveKelasInfo === 'function') {
        return window.Auth.resolveKelasInfo(rawKelas, rawJurusan, kelasList);
    }
    var raw = String(rawKelas == null ? '' : rawKelas).trim();
    var jur = String(rawJurusan == null ? '' : rawJurusan).trim();
    var list = Array.isArray(kelasList) ? kelasList : [];
    if (!raw && !jur) return { kelas_id: null, kelas_nama: null };
    for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].id != null && String(list[i].id).trim() === raw) {
            return { kelas_id: String(list[i].id).trim(), kelas_nama: String(list[i].nama || raw).trim() };
        }
    }
    var normRaw = raw && !isKelasIdFormatSiswa(raw) ? normKelasNamaSiswa(raw) : '';
    var normComb = raw && jur && /^(X|XI|XII)$/i.test(raw) ? normKelasNamaSiswa(raw + ' ' + jur) : '';
    var cands = normComb && normRaw ? [normRaw, normComb] : [normRaw || normComb];
    for (var c = 0; c < cands.length; c++) {
        if (!cands[c]) continue;
        var matches = list.filter(function (r) { return r && r.nama && normKelasNamaSiswa(r.nama) === cands[c]; });
        if (matches.length === 1) {
            return { kelas_id: matches[0].id != null ? String(matches[0].id).trim() : null, kelas_nama: String(matches[0].nama).trim() };
        }
    }
    if (isKelasIdFormatSiswa(raw)) return { kelas_id: raw, kelas_nama: null };
    return { kelas_id: null, kelas_nama: (raw && jur && /^(X|XI|XII)$/i.test(raw) ? (raw + ' ' + jur).replace(/\s+/g, ' ').trim() : raw) || null };
}

function formatSiswaKelasLabel(user) {
    if (!user) return '';
    var kls = String(user.kelas_nama || user.kelas || '').trim();
    var jur = String(user.jurusan || '').trim();
    if (!kls) return jur;
    if (!jur) return kls;
    var normK = normKelasNamaSiswa(kls);
    var normJ = normKelasNamaSiswa(jur);
    if (normK === normJ || normK.indexOf(' ' + normJ) !== -1) return kls;
    return kls + ' ' + jur;
}

// ===== AttendanceStore (kompatibilitas dengan window.DB) ====
const AttendanceStore = {
    parseQRPayload(token) {
        try {
            const data = typeof token === 'string' ? JSON.parse(token) : token;
            if (!data || !data.type || data.type !== 'MUPA_ATTENDANCE') {
                return { success: false, message: 'QR Presensi tidak valid.' };
            }
            return { success: true, data: data };
        } catch (e) {
            return { success: false, message: 'QR Presensi tidak valid.' };
        }
    },
    validateQR(data) {
        if (!data || !data.sessionId) {
            return { valid: false, message: 'QR Presensi tidak valid.' };
        }
        return { valid: true, session: data };
    },
    validateStudentMatch(session, activeUser, kelasList) {
        if (!isAuthorizedSiswaProfile(activeUser)) {
            return {
                valid: false,
                kode: 'FORBIDDEN_ROLE',
                message: 'Hanya siswa dengan akun aktif yang dapat melakukan presensi.'
            };
        }

        var rawStudentKelas = activeUser.raw_kelas != null ? activeUser.raw_kelas : activeUser.kelas;
        var studentResolved = resolveKelasSiswa(rawStudentKelas, activeUser.jurusan, kelasList);
        var studentKelasId = (activeUser.kelas_id ? String(activeUser.kelas_id).trim() : null) || studentResolved.kelas_id || null;
        var studentKelasNama = studentResolved.kelas_nama ||
            (activeUser.kelas_nama && !isKelasIdFormatSiswa(activeUser.kelas_nama) ? String(activeUser.kelas_nama).trim() : null);
        var studentInfo = { kelas_id: studentKelasId, kelas_nama: studentKelasNama };

        if (!studentInfo.kelas_id && !studentInfo.kelas_nama) {
            return {
                valid: false,
                kode: 'WRONG_CLASS',
                message: 'Kelas siswa belum diatur. Hubungi Admin/Kesiswaan.',
                studentClass: studentInfo,
                sessionClass: { kelas_id: null, kelas_nama: null }
            };
        }

        var rawSessionId = session && (session.kelas_id || session.kelasId)
            ? String(session.kelas_id || session.kelasId).trim()
            : null;
        var rawSessionNama = session && (session.kelas_nama || session.kelasNama || session.kelas)
            ? String(session.kelas_nama || session.kelasNama || session.kelas).trim()
            : null;

        if (!rawSessionId && !rawSessionNama) {
            return {
                valid: true,
                studentClass: studentInfo,
                sessionClass: { kelas_id: null, kelas_nama: null }
            };
        }

        var sessionResolvedById = rawSessionId ? resolveKelasSiswa(rawSessionId, null, kelasList) : { kelas_id: null, kelas_nama: null };
        var sessionResolvedByName = rawSessionNama ? resolveKelasSiswa(rawSessionNama, session && session.jurusan, kelasList) : { kelas_id: null, kelas_nama: null };
        var sessionKelasId = rawSessionId || sessionResolvedByName.kelas_id || null;
        var sessionKelasNama = (rawSessionNama && !isKelasIdFormatSiswa(rawSessionNama) ? rawSessionNama : null) ||
            sessionResolvedById.kelas_nama ||
            sessionResolvedByName.kelas_nama ||
            null;
        var sessionInfo = { kelas_id: sessionKelasId, kelas_nama: sessionKelasNama };
        var sessionDisplay = sessionInfo.kelas_nama || 'sesi ini';

        // Prioritas utama: bandingkan kelas_id vs kelas_id (jangan pernah membandingkan ID dengan nama kelas).
        if (studentInfo.kelas_id && sessionInfo.kelas_id) {
            if (studentInfo.kelas_id === sessionInfo.kelas_id) {
                return { valid: true, studentClass: studentInfo, sessionClass: sessionInfo };
            }
            return {
                valid: false,
                kode: 'WRONG_CLASS',
                message: 'Anda bukan siswa kelas ' + sessionDisplay + '.',
                studentClass: studentInfo,
                sessionClass: sessionInfo
            };
        }

        // Fallback aman: bandingkan nama kelas ternormalisasi hanya jika keduanya berupa nama kelas non-ID.
        var normStudentNama = studentInfo.kelas_nama && !isKelasIdFormatSiswa(studentInfo.kelas_nama)
            ? normKelasNamaSiswa(studentInfo.kelas_nama)
            : '';
        var normSessionNama = sessionInfo.kelas_nama && !isKelasIdFormatSiswa(sessionInfo.kelas_nama)
            ? normKelasNamaSiswa(sessionInfo.kelas_nama)
            : '';

        if (normStudentNama && normSessionNama && normStudentNama === normSessionNama) {
            return { valid: true, studentClass: studentInfo, sessionClass: sessionInfo };
        }

        return {
            valid: false,
            kode: 'WRONG_CLASS',
            message: 'Anda bukan siswa kelas ' + sessionDisplay + '.',
            studentClass: studentInfo,
            sessionClass: sessionInfo
        };
    },
    async isDuplicate(sesiId, siswaId) {
        try {
            if (!window.DB || typeof window.DB.listRecordsBySiswa !== 'function') return false;
            const records = await window.DB.listRecordsBySiswa(siswaId);
            const list = Array.isArray(records) ? records : (records && Array.isArray(records.data) ? records.data : []);
            return list.some(r => r.sesi_id === sesiId);
        } catch (e) {
            return false;
        }
    },
    async addRecord(session, siswaUser, rawToken) {
        try {
            const token = (session && session.token) || rawToken;
            if (window.DB && typeof window.DB.submitPresensi === 'function') {
                const res = await window.DB.submitPresensi(token);
                if (res && res.ok === false) {
                    return { success: false, error: res.message || 'Presensi gagal' };
                }
                return { success: true, data: res };
            }
            return { success: false, error: 'Layanan database presensi tidak tersedia' };
        } catch (e) {
            return { success: false, error: e.message || 'Presensi gagal' };
        }
    },
    async getRecords(optionalSiswaId) {
        try {
            const targetId = optionalSiswaId || (typeof siswaUser !== 'undefined' && siswaUser && (siswaUser.id || siswaUser.siswa_id));
            if (!targetId) return [];
            if (!window.DB || typeof window.DB.listRecordsBySiswa !== 'function') return [];
            const records = await window.DB.listRecordsBySiswa(targetId);
            return Array.isArray(records) ? records : (records && Array.isArray(records.data) ? records.data : []);
        } catch (e) {
            console.error('Gagal memuat riwayat presensi:', e);
            return [];
        }
    }
};

// ===== ParkingTicketStore (kompatibilitas dengan window.DB) ====
const ParkingTicketStore = {
    async getActiveTicketByStudent(siswaId) {
        try {
            const tickets = await window.DB.listParkingTickets({ status: 'PARKIR' });
            return tickets.find(t => t.siswa_id === siswaId) || null;
        } catch (e) {
            console.error('Gagal memuat tiket parkir:', e);
            return null;
        }
    },
    async getTicketsByStudent(siswaId) {
        try {
            const tickets = await window.DB.listParkingTickets({ status: 'PARKIR' });
            return tickets.filter(t => t.siswa_id === siswaId);
        } catch (e) {
            console.error('Gagal memuat tiket parkir:', e);
            return [];
        }
    },
};

// ===== ActivityLog (kompatibilitas dengan window.DB) ====
const ActivityLog = {
    async log(aksi, detail, nama) {
        try {
            await window.DB.logActivity(aksi, detail);
        } catch (e) {
            console.error('Gagal mencatat log aktivitas:', e);
        }
    },
};

document.addEventListener('DOMContentLoaded', async () => {
    // Cek autentikasi & role via Supabase Auth (fallback: sesi lokal lama)
    const user = await Auth.requireAuthAsync('siswa');
    if (!user) return;
    siswaUser = user;

    // Pastikan data akademik tersedia (migrasi data lama)
    // UserStore belum terintegrasi ke dalam arsitektur saat ini.
    // Identitas sudah lengkap dari Auth.resolveSessionUser().
    // Lanjutkan tanpa migrasi data lokal.

    // Set user info
    // Set user info & identitas (Supabase bila tersedia)
    updateSiswaHeader();
    await initSiswaSupabase();
    updateSiswaHeader();

    // Set tanggal dan waktu
    updateDateTime();
    setInterval(updateDateTime, 1000);

    // Setup socket real-time (opsional; tanpa server akan no-op)
    try {
        if (typeof initSocket === 'function') {
            setupSocket();
        }
    } catch (e) {
        // Abaikan socket jika offline/tidak tersedia
    }

    // Inisialisasi sidebar navigasi
    initSidebar();

    // Scanner QR TIDAK otomatis aktif saat dashboard dibuka.
    // Kamera hanya aktif setelah siswa menekan tombol "Scan QR untuk Absen".
    setupScannerUI();

    // Load data
    loadTahunOptions();
    await initIzinSiswa();
    await loadRiwayat();
    await updateSiswaStats();
    await initInformasiSiswa();

    // Event listener filter bulan dan tahun
    const filterBulan = document.getElementById('filter-bulan');
    const filterTahun = document.getElementById('filter-tahun');
    if (filterBulan) filterBulan.addEventListener('change', loadRiwayat);
    if (filterTahun) filterTahun.addEventListener('change', loadRiwayat);

    // Muat pengaturan sekolah (nama, logo, lokasi & radius) sebelum inisialisasi peta/GPS
    await initSiswaSchoolSettings();

    // Presensi parkir: GPS nyata + geofencing (tanpa lokasi dummy)
    initParkingGps();
    const parkirLink = document.querySelector('a[href="#section-parkir"]');
    if (parkirLink) parkirLink.addEventListener('click', function () {
        if (!lastGpsFix) requestGpsOnce(false);
    });

    // Restore karcis parkir: tampilkan karcis aktif (atau terakhir keluar)
    try {
        const activeTicket = await ParkingTicketStore.getActiveTicketByStudent(siswaUser.id);
        if (activeTicket) {
            renderKarcis(activeTicket);
        } else {
            const history = await ParkingTicketStore.getTicketsByStudent(siswaUser.id);
            if (history && history.length > 0) {
                renderKarcis(history[history.length - 1]);
            }
        }
    } catch (e) {
        console.warn('Gagal memulihkan status karcis:', e);
    }
});

// ===== IDENTITAS SISWA =====
// Tampilkan identitas siswa di header dan sidebar
function updateSiswaHeader() {
    if (!siswaUser) return;
    const nameEl = document.getElementById('user-name');
    const initEl = document.getElementById('user-initial');
    const nisEl = document.getElementById('user-nis');
    const kelasEl = document.getElementById('user-kelas');
    const sbNameEl = document.getElementById('sidebar-user-name');
    const sbSubEl = document.getElementById('sidebar-user-sub');

    const nama = siswaUser.nama || siswaUser.email || 'Siswa';
    const initial = nama.charAt(0).toUpperCase();
    const nis = siswaUser.nis ? 'NIS: ' + siswaUser.nis : '';
    const kelas = formatSiswaKelasLabel(siswaUser);

    if (nameEl) nameEl.textContent = nama;
    if (initEl) initEl.textContent = initial;
    if (nisEl) nisEl.textContent = nis;
    if (kelasEl) kelasEl.textContent = kelas;
    if (sbNameEl) sbNameEl.textContent = nama;
    if (sbSubEl) sbSubEl.textContent = kelas || nis || 'Siswa MUPA';
    if (window.Layout && typeof window.Layout.initSidebarProfileAvatar === 'function') {
        window.Layout.initSidebarProfileAvatar({
            elementId: 'sidebar-avatar',
            getUser: function () { return siswaUser; }
        });
    }
}

// Lengkapi identitas siswa dari data lokal (mupa_users) bila belum ada
// (mis. ketika login via Supabase Auth, sedangkan data akademik siswa
//  ada di mupa_users / localStorage).
// 
// CATATAN: Arsitektur saat ini menggunakan Supabase Auth sebagai Single Source of Truth.
// Proses migrasi ke lokal dibatalkan karena UserStore tidak terintegrasi.
// Identitas siswa (nama, nis, kelas, jurusan) sudah lengkap dari profile Supabase.
async function initSiswaSupabase() {
    // SiswaUser sudah memiliki lengkap data dari auth.resolveSessionUser()
    // Tidak ada migrasi dari UserStore yang tidak terdefinisi.
    return false;
}

// ===== DATE TIME =====
function updateDateTime() {
    const now = new Date();
    const options = { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' };
    const dateElement = document.getElementById('current-date');
    const timeElement = document.getElementById('current-time');
    if (dateElement) {
        dateElement.textContent = now.toLocaleDateString('id-ID', options);
    }
    if (timeElement) {
        timeElement.textContent = now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    }
}

// ===== SOCKET.IO SETUP =====
function setupSocket() {
    const socket = initSocket(siswaUser);

    if (!socket) return;

    // Terima event sesi ditutup
    socket.on('sesi-ditutup', () => {
        if (window.UI && typeof window.UI.toast === 'function') {
            window.UI.toast('Sesi presensi telah ditutup oleh guru.', 'info');
        }
    });

    // Catatan: presensi QR kini diproses lokal via AttendanceStore,
    // tidak lagi melalui event server 'scan-result'.
}

// ===== QR SCANNER (di-trigger oleh tombol, bukan otomatis) =====
// Scanner hanya aktif setelah siswa menekan "Scan QR untuk Absen".
let isScannerActive = false;
let isStartingScanner = false;
let scannerStartPromise = null; // guard: stop() harus menunggu start() selesai (hindari exception transisi html5-qrcode)
let scannerStopPromise = null;  // guard: start() harus menunggu stop/clear selesai agar tidak bentrok
let isProcessingScan = false;
let scannerResizeBound = false;

function setupScannerUI() {
    const startBtn = document.getElementById('start-scan-btn');
    if (startBtn) startBtn.addEventListener('click', openScanner);
    const closeBtn = document.getElementById('close-scanner-btn');
    if (closeBtn) closeBtn.addEventListener('click', closeScanner);
    const closeMain = document.getElementById('close-scanner-main');
    if (closeMain) closeMain.addEventListener('click', closeScanner);
    const btnLagi = document.getElementById('btn-scan-lagi');
    if (btnLagi) btnLagi.addEventListener('click', openScanner);
    if (!scannerResizeBound) {
        scannerResizeBound = true;
        window.addEventListener('resize', function () {
            if (isScannerActive) syncScannerLayout();
        });
    }
}

function syncScannerLayout() {
    const qrEl = document.getElementById('qr-reader');
    if (!qrEl) return;
    const vid = qrEl.querySelector('video');
    if (!vid) {
        qrEl.style.maxWidth = '';
        return;
    }
    if (!vid.dataset.mupaLayoutBound) {
        vid.dataset.mupaLayoutBound = '1';
        vid.addEventListener('loadedmetadata', syncScannerLayout);
        vid.addEventListener('resize', syncScannerLayout);
    }
    // Pertahankan rasio alami video dan cegah tinggi video portrait melampaui modal
    vid.style.width = '100%';
    vid.style.height = 'auto';
    vid.style.display = 'block';
    const vw = vid.videoWidth || 0;
    const vh = vid.videoHeight || 0;
    if (vw > 0 && vh > 0) {
        const maxPreviewH = Math.max(260, Math.floor((window.innerHeight || 720) * 0.56));
        const frameEl = document.getElementById('qr-reader-frame');
        const availW = (frameEl && frameEl.clientWidth) ? frameEl.clientWidth : qrEl.clientWidth;
        if (availW > 0) {
            const naturalRenderedH = availW * (vh / vw);
            if (naturalRenderedH > maxPreviewH) {
                const fittedW = Math.max(220, Math.floor(maxPreviewH * (vw / vh)));
                qrEl.style.maxWidth = fittedW + 'px';
            } else {
                qrEl.style.maxWidth = '';
            }
        }
    }
}

function resetScannerLayout() {
    const qrEl = document.getElementById('qr-reader');
    if (qrEl) {
        qrEl.style.maxWidth = '';
    }
    const frameEl = document.getElementById('qr-reader-frame');
    if (frameEl) {
        frameEl.classList.remove('is-scanning');
    }
}

function openScanner() {
    // Unlock AudioContext langsung saat interaksi klik tombol mulai scan
    unlockAudioContext();
    if (!isAuthorizedSiswaProfile(siswaUser)) {
        if (window.UI && typeof window.UI.toast === 'function') {
            window.UI.toast('Hanya siswa dengan akun aktif yang dapat melakukan presensi.', 'error');
        }
        return;
    }
    if (isScannerActive || isStartingScanner) return;
    isProcessingScan = false;
    const modal = document.getElementById('scanner-modal');
    if (!modal) return;
    const scanResultCard = document.getElementById('scan-result-card');
    if (scanResultCard) scanResultCard.classList.add('hidden');
    const btnLagi = document.getElementById('btn-scan-lagi');
    if (btnLagi) btnLagi.classList.add('hidden');
    resetScannerLayout();
    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.body.style.overflow = 'hidden';
    setScannerStatus('OPENING', 'Menyiapkan kamera...');
    // Tunggu 1 frame render agar lebar #qr-reader terukur akurat sebelum html5-qrcode.start()
    if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(function () { startScanner(); });
    } else {
        startScanner();
    }
}

function closeScanner() {
    isScannerActive = false;
    isStartingScanner = false;
    isProcessingScan = false;
    stopScannerInternal();
    hideScannerModal();
}

function hideScannerModal() {
    const modal = document.getElementById('scanner-modal');
    if (modal) { modal.classList.add('hidden'); modal.classList.remove('flex'); }
    document.body.style.overflow = '';
}

function computeResponsiveQrBox(viewfinderWidth, viewfinderHeight) {
    const minEdge = Math.min(viewfinderWidth || 0, viewfinderHeight || 0);
    if (minEdge <= 0) return { width: 220, height: 220 };
    let size = Math.round(minEdge * 0.78);
    size = Math.max(150, Math.min(280, size));
    if (size > minEdge - 16) {
        size = Math.max(110, Math.floor(minEdge - 16));
    }
    return { width: size, height: size };
}

function startScanner() {
    if (typeof Html5Qrcode === 'undefined') {
        setScannerStatus('ERROR', 'Library QR Scanner gagal dimuat.');
        return;
    }
    if (isScannerActive || isStartingScanner) return;
    const isSecure = location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname);
    if (!isSecure) { setScannerStatus('ERROR', 'Kamera membutuhkan HTTPS atau localhost.'); return; }

    isStartingScanner = true;
    setScannerStatus('OPENING', 'Menyiapkan kamera...');

    const pendingStop = scannerStopPromise || Promise.resolve();
    scannerStartPromise = pendingStop.then(function () {
        const modal = document.getElementById('scanner-modal');
        if (!modal || modal.classList.contains('hidden')) {
            isStartingScanner = false;
            return;
        }
        resetScannerLayout();
        if (!html5QrCode) { html5QrCode = new Html5Qrcode("qr-reader"); }
        isScannerActive = true;
        return html5QrCode.start(
            { facingMode: "environment" },
            { fps: 10, qrbox: computeResponsiveQrBox },
            (decodedText) => {
                const now = Date.now();
                if (!scanning || isProcessingScan || now - lastScanTime < 3000) return;
                lastScanTime = now;
                handleQRDecoded(decodedText);
            },
            () => { /* abaikan error frame */ }
        ).then(() => {
            isStartingScanner = false;
            if (!isScannerActive) return;
            scanning = true;
            const frameEl = document.getElementById('qr-reader-frame');
            if (frameEl) frameEl.classList.add('is-scanning');
            const vid = document.querySelector('#qr-reader video');
            if (vid && !vid.dataset.mupaLayoutBound) {
                vid.dataset.mupaLayoutBound = '1';
                vid.addEventListener('loadedmetadata', syncScannerLayout);
                vid.addEventListener('resize', syncScannerLayout);
            }
            syncScannerLayout();
            setScannerStatus('SCANNING', 'Kamera aktif. Arahkan ke QR Code guru.');
        }).catch(err => {
            console.error('Gagal memulai scanner:', err);
            isStartingScanner = false;
            isScannerActive = false;
            resetScannerLayout();
            setScannerStatus('ERROR', 'Camera tidak dapat digunakan. Izinkan akses kamera pada browser untuk melakukan scan QR.');
        });
    });
}

function stopScannerInternal() {
    scanning = false;
    isStartingScanner = false;
    if (html5QrCode) {
        const instance = html5QrCode;
        const doStop = function () {
            const finishClear = function () {
                try { if (typeof instance.clear === 'function') instance.clear(); } catch (e) { /* abaikan */ }
                resetScannerLayout();
            };
            try {
                if (typeof instance.stop === 'function') {
                    return instance.stop().then(finishClear, finishClear);
                }
                finishClear();
            } catch (e) {
                resetScannerLayout();
            }
            return Promise.resolve();
        };
        const waitStart = (scannerStartPromise && typeof scannerStartPromise.then === 'function')
            ? scannerStartPromise.then(doStop, doStop)
            : doStop();
        const stopChain = Promise.resolve(waitStart).finally(function () {
            if (scannerStopPromise === stopChain) scannerStopPromise = null;
        });
        scannerStopPromise = stopChain;
        return stopChain;
    }
    resetScannerLayout();
    return Promise.resolve();
}

function setScannerStatus(kind, text) {
    const dot = document.getElementById('scanner-status-dot');
    const txt = document.getElementById('scanner-status-text');
    if (txt) txt.textContent = text;
    if (dot) {
        dot.className = 'w-3.5 h-3.5 rounded-full mx-auto mb-3 ' + (
            kind === 'SCANNING' ? 'bg-blue-500 animate-pulse' :
                kind === 'ERROR' ? 'bg-red-500' :
                    kind === 'OPENING' ? 'bg-amber-500 animate-pulse' : 'bg-slate-400'
        );
    }
}

// (Jalur Supabase Database untuk validasi & simpan presensi dihapus.
//  Presensi QR diproses sepenuhnya lokal via AttendanceStore.)

function classifyPresensiErrorCode(errorMessage) {
    const msg = String(errorMessage || '');
    if (/hanya siswa|role/i.test(msg)) {
        return 'FORBIDDEN_ROLE';
    }
    if (/sudah melakukan presensi|sudah tercatat|duplicate|already exists/i.test(msg)) {
        return 'DUPLICATE';
    }
    if (/kedaluwarsa|expired|waktu presensi.*habis|berakhir/i.test(msg)) {
        return 'EXPIRED';
    }
    if (/kelas|jurusan|bukan kelas/i.test(msg)) {
        return 'WRONG_CLASS';
    }
    if (/ditutup|tidak aktif|nonaktif/i.test(msg)) {
        return 'SESSION_CLOSED';
    }
    return 'PRESENSI_ERROR';
}

// ===== HANDLE QR DECODED =====
// Presensi QR diproses via AttendanceStore (validasi, duplikat, dan simpan ke Supabase).
async function handleQRDecoded(decodedText) {
    if (isProcessingScan) return;
    isProcessingScan = true;
    scanning = false; // cegah pemrosesan & suara berulang untuk satu hasil scan

    try {
        const payload = AttendanceStore.parseQRPayload(decodedText);
        if (!payload.success) {
            showScanResult({ valid: false, message: 'QR Presensi tidak valid.' }, 'INVALID_FORMAT');
            return;
        }
        const data = payload.data || {};
        if (data.type !== 'MUPA_ATTENDANCE' || !data.sessionId) {
            showScanResult({ valid: false, message: 'QR Presensi tidak valid.' }, 'INVALID_FORMAT');
            return;
        }

        // Validasi QR: tipe, sesi, status, masa aktif
        const validation = AttendanceStore.validateQR(data);
        if (!validation.valid) {
            showScanResult({ valid: false, message: validation.message }, validation.kode || 'INVALID_FORMAT');
            return;
        }

        const session = validation.session;

        // Pastikan profil aktif terbaru tetap berasal dari Auth terautentikasi (cegah sesi tab lain Guru/Admin)
        let verifiedUser = siswaUser;
        if (typeof Auth !== 'undefined' && Auth && typeof Auth.resolveSessionUser === 'function') {
            try {
                const freshUser = await Auth.resolveSessionUser();
                if (!freshUser) {
                    showScanResult({ valid: false, message: 'Sesi login Anda telah berakhir. Silakan login kembali sebagai siswa.' }, 'FORBIDDEN_ROLE');
                    return;
                }
                siswaUser = freshUser;
                verifiedUser = freshUser;
            } catch (authErr) {
                showScanResult({ valid: false, message: (authErr && authErr.message) || 'Sesi siswa tidak valid.' }, 'FORBIDDEN_ROLE');
                return;
            }
        }

        let kelasList = [];
        if (window.DB && typeof window.DB.listKelas === 'function') {
            try {
                const fetchedKelas = await window.DB.listKelas();
                if (Array.isArray(fetchedKelas)) kelasList = fetchedKelas;
            } catch (e) { /* lanjutkan dengan fallback data profil */ }
        }

        // Validasi role siswa aktif & kecocokan kelas (debug log aman tanpa token/password/secret)
        const match = AttendanceStore.validateStudentMatch(session, verifiedUser, kelasList);
        console.log('[ScanQR][Debug]', {
            siswa_uid: (verifiedUser && (verifiedUser.id || verifiedUser.uid)) || null,
            role: (verifiedUser && verifiedUser.role) || null,
            status: (verifiedUser && verifiedUser.status) || null,
            siswa_kelas_raw: (verifiedUser && (verifiedUser.raw_kelas || verifiedUser.kelas)) || null,
            siswa_kelas_nama: (match.studentClass && match.studentClass.kelas_nama) || (verifiedUser && verifiedUser.kelas_nama) || null,
            siswa_kelas_id: (match.studentClass && match.studentClass.kelas_id) || (verifiedUser && verifiedUser.kelas_id) || null,
            sesi_id: (session && (session.id || session.sessionId)) || (data && data.sessionId) || null,
            sesi_kelas_id: (match.sessionClass && match.sessionClass.kelas_id) || (session && (session.kelas_id || session.kelasId)) || null,
            sesi_kelas_nama: (match.sessionClass && match.sessionClass.kelas_nama) || (session && (session.kelas_nama || session.kelasNama)) || null,
            match_result: !!(match && match.valid),
            reason: (match && match.valid) ? 'OK' : ((match && (match.kode || match.message)) || 'REJECTED')
        });
        if (!match.valid) {
            showScanResult({ valid: false, message: match.message }, match.kode || 'WRONG_CLASS');
            return;
        }

        // Cek duplikat
        const isDup = await AttendanceStore.isDuplicate(session.id || session.sessionId, verifiedUser.id);
        if (isDup) {
            showScanResult({ valid: false, message: 'Anda sudah melakukan presensi untuk sesi ini.' }, 'DUPLICATE');
            return;
        }

        // Simpan presensi ke Supabase via window.DB
        const recordResult = await AttendanceStore.addRecord(session, verifiedUser, data.token || session.token);
        if (!recordResult.success) {
            const errCode = classifyPresensiErrorCode(recordResult.error);
            showScanResult({ valid: false, message: recordResult.error || 'Presensi gagal dicatat.' }, errCode);
            return;
        }

        if (typeof ActivityLog !== 'undefined' && siswaUser) {
            ActivityLog.log('presensi_qr', 'Presensi QR ' + ((session && (session.mataPelajaran || session.mapel_nama)) || '-'), siswaUser.nama);
        }
        showScanResult({ valid: true, message: 'Presensi Berhasil', session: session }, 'OK');
        await loadRiwayat();
        await updateSiswaStats();
    } finally {
        isProcessingScan = false;
    }
}

// ===== TAMPILKAN HASIL SCAN + BUNYI =====
function showScanResult(result, kode) {
    // Pause scanner agar tidak berbunyi berulang
    pauseScanner();
    // Tutup modal scanner (kamera sudah dihentikan) dan tampilkan hasil di card
    hideScannerModal();

    const resultCard = document.getElementById('scan-result-card');
    const resultContent = document.getElementById('scan-result-content');
    const resultInfo = document.getElementById('scan-result-info');
    const btnLagi = document.getElementById('btn-scan-lagi');
    if (!resultInfo || !resultCard) return;

    resultCard.classList.remove('hidden');

    if (result.valid) {
        const session = result.session;
        const mapelName = (session && (session.mataPelajaran || session.mapel_nama)) || '-';
        resultContent.className = 'bg-blue-50 rounded-lg p-6 animate-fade-in';
        resultInfo.innerHTML =
            '<div class="text-center mb-4">' +
            '<div class="w-16 h-16 rounded-full bg-blue-100 flex items-center justify-center mx-auto mb-3">' +
            '<svg class="w-8 h-8 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">' +
            '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"/>' +
            '</svg>' +
            '</div>' +
            '<h4 class="text-lg font-bold text-blue-800">✓ ' + result.message + '</h4>' +
            '<p class="text-sm text-blue-700">' + (mapelName !== '-' ? mapelName : '') + '</p>' +
            '</div>' +
            '<div class="bg-white rounded-lg p-4 space-y-2">' +
            '<div class="flex justify-between"><p class="text-xs text-gray-500">Nama</p><p class="text-sm font-semibold text-gray-800">' + siswaUser.nama + '</p></div>' +
            '<div class="flex justify-between"><p class="text-xs text-gray-500">NIS</p><p class="text-sm font-semibold text-gray-800 font-mono">' + (siswaUser.nis || '-') + '</p></div>' +
            '<div class="flex justify-between"><p class="text-xs text-gray-500">Kelas/Jurusan</p><p class="text-sm font-semibold text-gray-800">' + (formatSiswaKelasLabel(siswaUser) || '-') + '</p></div>' +
            '<div class="flex justify-between"><p class="text-xs text-gray-500">Mapel</p><p class="text-sm font-semibold text-gray-800">' + mapelName + '</p></div>' +
            '<div class="flex justify-between"><p class="text-xs text-gray-500">Waktu</p><p class="text-sm font-semibold text-gray-800">' + new Date().toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }) + '</p></div>' +
            '</div>';
        playSuccessSound();
        if (window.UI && typeof window.UI.toast === 'function') {
            window.UI.toast('Presensi Berhasil!', 'success');
        }
    } else {
        resultContent.className = 'bg-red-50 rounded-lg p-6 animate-fade-in';
        resultInfo.innerHTML =
            '<div class="text-center mb-4">' +
            '<div class="w-16 h-16 rounded-full bg-red-100 flex items-center justify-center mx-auto mb-3">' +
            '<svg class="w-8 h-8 text-red-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">' +
            '<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M10 14l2-2m0 0l2-2m-2 2l-2-2m2 2l2 2m7-2a9 9 0 11-18 0 9 9 0 0118 0z"/>' +
            '</svg>' +
            '</div>' +
            '<h4 class="text-lg font-bold text-red-800">✕ ' + result.message + '</h4>' +
            '</div>' +
            '<p class="text-sm text-gray-500 text-center">Silakan coba scan ulang.</p>';
        if (kode === 'DUPLICATE' || kode === 'EXPIRED') {
            playWarningSound();
        } else {
            playErrorSound();
        }
        if (window.UI && typeof window.UI.toast === 'function') {
            window.UI.toast(result.message, 'error');
        }
    }

    if (btnLagi) btnLagi.classList.remove('hidden');
}

// Pause scanner kamera
function pauseScanner() {
    isScannerActive = false;
    stopScannerInternal();
}

// Lanjutkan / buka ulang scanner
function resumeScanner() {
    openScanner();
}

// ===== SHOW SCAN INFO (dipakai flow lama; kini tidak dipakai) =====
function showScanInfo(qrData) {
    // Alur baru menggunakan showScanResult.
}

// (showScanInfo lama dihapus - alur baru memakai showScanResult)

// ===== AUDIO FEEDBACK (Web Audio API) =====
let audioContext = null;

function getOrCreateAudioContext() {
    const AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
    if (!AC) return null;
    if (!audioContext || audioContext.state === 'closed') {
        audioContext = new AC();
    }
    return audioContext;
}

// Unlock AudioContext secara sinkron saat interaksi klik user (menghindari blokir autoplay)
function unlockAudioContext() {
    try {
        const ctx = getOrCreateAudioContext();
        if (!ctx) return null;
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
            ctx.resume().catch(function () { /* abaikan bila belum diizinkan */ });
        }
        return ctx;
    } catch (e) {
        return null;
    }
}

// Pastikan AudioContext berstatus 'running' sebelum menjadwalkan nada
function withReadyAudioContext(callback) {
    try {
        const ctx = getOrCreateAudioContext();
        if (!ctx) return;

        if (ctx.state === 'running') {
            callback(ctx, ctx.currentTime);
            return;
        }

        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
            ctx.resume().then(function () {
                if (ctx && ctx.state === 'running') {
                    callback(ctx, ctx.currentTime);
                }
            }).catch(function (err) {
                console.warn('AudioContext gagal dilanjutkan:', err);
            });
        }
    } catch (error) {
        console.warn('Web Audio API tidak tersedia:', error);
    }
}

// Memainkan suara sukses (chime modern) saat presensi berhasil
function playSuccessSound() {
    withReadyAudioContext(function (_ctx, now) {
        // Nada 1: C5 (523.25 Hz) - durasi 0.15s
        playTone(523.25, now, 0.15, 0.25);
        // Nada 2: E5 (659.25 Hz) - mulai 0.12s setelah nada 1
        playTone(659.25, now + 0.12, 0.15, 0.25);
        // Nada 3: G5 (783.99 Hz) - mulai 0.24s setelah nada 1
        playTone(783.99, now + 0.24, 0.2, 0.3);
        // Nada 4: C6 (1046.50 Hz) - mulai 0.36s setelah nada 1
        playTone(1046.50, now + 0.36, 0.3, 0.35);
    });
}

// Helper untuk memainkan satu nada
function playTone(frequency, startTime, duration, volume) {
    if (!audioContext || audioContext.state === 'closed') return;
    const oscillator = audioContext.createOscillator();
    const gainNode = audioContext.createGain();

    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, startTime);

    const attackEnd = startTime + Math.min(0.02, duration * 0.25);
    const sustainEnd = Math.max(attackEnd, startTime + duration - 0.05);

    // Envelope: fade in & fade out agar terdengar halus
    gainNode.gain.setValueAtTime(0, startTime);
    gainNode.gain.linearRampToValueAtTime(volume, attackEnd);
    gainNode.gain.setValueAtTime(volume, sustainEnd);
    gainNode.gain.linearRampToValueAtTime(0, startTime + duration);

    oscillator.connect(gainNode);
    gainNode.connect(audioContext.destination);

    oscillator.start(startTime);
    oscillator.stop(startTime + duration + 0.05);
}

// Bunyi ERROR: dua nada pendek rendah (jelas berbeda dari sukses)
function playErrorSound() {
    withReadyAudioContext(function (_ctx, now) {
        // Beep 1: rendah (300 Hz), Beep 2 lebih rendah (200 Hz)
        playTone(300, now, 0.18, 0.35);
        playTone(200, now + 0.22, 0.28, 0.4);
    });
}

// Bunyi PERINGATAN (beda dari sukses & error): nada tengah berulang
function playWarningSound() {
    withReadyAudioContext(function (_ctx, now) {
        playTone(440, now, 0.15, 0.3);
        playTone(440, now + 0.2, 0.15, 0.3);
    });
}

// Bunyi NOTIFIKASI "ding" pendek untuk Informasi Sekolah baru (berbeda dari suara scan QR)
function playNotificationDingSound(onBlocked) {
    try {
        const ctx = getOrCreateAudioContext();
        if (!ctx) {
            if (typeof onBlocked === 'function') onBlocked('Browser tidak mendukung Web Audio API.');
            return false;
        }
        const scheduleDing = function () {
            if (!ctx || ctx.state !== 'running') {
                if (typeof onBlocked === 'function') onBlocked('Autoplay audio belum diaktifkan.');
                return;
            }
            const now = ctx.currentTime;
            playTone(880, now, 0.14, 0.22);
            playTone(1318.51, now + 0.1, 0.28, 0.26);
        };
        if (ctx.state === 'running') {
            scheduleDing();
            return true;
        }
        if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
            ctx.resume().then(function () {
                if (ctx && ctx.state === 'running') {
                    scheduleDing();
                } else if (typeof onBlocked === 'function') {
                    onBlocked('Browser menahan pemutaran audio otomatis.');
                }
            }).catch(function () {
                if (typeof onBlocked === 'function') onBlocked('Browser memblokir pemutaran suara.');
            });
            return false;
        }
        if (typeof onBlocked === 'function') onBlocked('AudioContext tidak aktif.');
        return false;
    } catch (e) {
        if (typeof onBlocked === 'function') onBlocked('Audio gagal dijalankan.');
        return false;
    }
}

// ===== INFORMASI SEKOLAH & NOTIFIKASI SUARA SISWA =====
const INFO_POLL_INTERVAL_MS = 30000;
let infoItems = [];
let infoReadIds = new Set();
let infoNotifiedIds = new Set();
let infoHasLoadedInitial = false;
let infoShowAll = false;
let infoSoundEnabled = true;
let infoAudioUnlockedByUser = false;
let infoSiswaKelasCache = null;
let infoPollTimer = null;
let infoUnsubscribeRealtime = null;
let isRefreshingInformasi = false;
let infoPendingDingId = null;
let infoLatestBannerId = null;

function infoPrefKey(suffix) {
    const uid = (siswaUser && siswaUser.id) ? String(siswaUser.id) : 'anon';
    return 'mupa_info_' + suffix + '_' + uid;
}

function loadInfoPreferences() {
    try {
        const savedSound = localStorage.getItem(infoPrefKey('sound'));
        infoSoundEnabled = savedSound === null ? true : savedSound === '1';
        const savedNotified = JSON.parse(localStorage.getItem(infoPrefKey('notified')) || '[]');
        if (Array.isArray(savedNotified)) {
            infoNotifiedIds = new Set(savedNotified.slice(-200).map(String));
        }
    } catch (e) {
        infoSoundEnabled = true;
    }
}

function persistInfoNotifiedIds() {
    try {
        const arr = Array.from(infoNotifiedIds).slice(-200);
        localStorage.setItem(infoPrefKey('notified'), JSON.stringify(arr));
    } catch (e) { /* abaikan kuota storage */ }
}

function persistInfoSoundEnabled(enabled) {
    infoSoundEnabled = Boolean(enabled);
    try {
        localStorage.setItem(infoPrefKey('sound'), infoSoundEnabled ? '1' : '0');
    } catch (e) { /* abaikan */ }
}

function escInfoHtml(v) {
    if (window.UI && typeof window.UI.esc === 'function') return window.UI.esc(v);
    if (v === null || v === undefined) return '';
    return String(v)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function formatInformasiDate(iso) {
    if (!iso) return '-';
    if (window.UI && typeof window.UI.formatDateTime === 'function') {
        return window.UI.formatDateTime(iso);
    }
    try {
        return new Date(iso).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' });
    } catch (e) {
        return String(iso);
    }
}

function isInformasiForActiveStudent(info, activeUser, kelasList) {
    if (!info || info.is_published === false) return false;
    if (!isAuthorizedSiswaProfile(activeUser)) return false;
    if (info.target_type === 'semua_siswa') return true;
    if (info.target_type !== 'kelas') return false;

    const rawStudentKelas = activeUser.raw_kelas != null ? activeUser.raw_kelas : activeUser.kelas;
    const studentInfo = resolveKelasSiswa(rawStudentKelas, activeUser.jurusan, kelasList);
    const sId = (activeUser.kelas_id ? String(activeUser.kelas_id).trim() : null) || studentInfo.kelas_id || null;
    const sNama = studentInfo.kelas_nama ||
        (activeUser.kelas_nama && !isKelasIdFormatSiswa(activeUser.kelas_nama) ? String(activeUser.kelas_nama).trim() : null);

    const tRaw = info.target_kelas_id || info.target_kelas_nama || '';
    const tResolved = resolveKelasSiswa(tRaw, null, kelasList);
    const tId = (info.target_kelas_id ? String(info.target_kelas_id).trim() : null) || tResolved.kelas_id || null;
    const tNama = (info.target_kelas_nama && !isKelasIdFormatSiswa(info.target_kelas_nama) ? String(info.target_kelas_nama).trim() : null) || tResolved.kelas_nama || null;

    if (sId && tId) return sId === tId;
    if (sNama && tNama && !isKelasIdFormatSiswa(sNama) && !isKelasIdFormatSiswa(tNama)) {
        return normKelasNamaSiswa(sNama) === normKelasNamaSiswa(tNama);
    }
    return false;
}

function updateInformasiAudioUI(customStatusText) {
    const activateBtn = document.getElementById('btn-aktifkan-notif-suara');
    const toggleBtn = document.getElementById('btn-toggle-suara-notif');
    const statusEl = document.getElementById('info-notif-status');
    const ctxReady = Boolean(audioContext && audioContext.state === 'running');
    const isActivated = infoAudioUnlockedByUser || ctxReady;

    if (toggleBtn) {
        toggleBtn.textContent = infoSoundEnabled ? 'Suara: Aktif' : 'Suara: Nonaktif';
        toggleBtn.className = infoSoundEnabled
            ? 'px-3 py-1.5 rounded-lg text-xs font-semibold border border-teal-300 bg-teal-50 text-teal-800 hover:bg-teal-100 transition'
            : 'px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 transition';
    }
    if (activateBtn) {
        activateBtn.textContent = isActivated ? 'Notifikasi Aktif' : 'Aktifkan Notifikasi';
        activateBtn.className = isActivated
            ? 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition'
            : 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-navy-600 hover:bg-navy-700 text-white transition';
    }
    if (statusEl) {
        if (customStatusText) {
            statusEl.textContent = customStatusText;
        } else if (!infoSoundEnabled) {
            statusEl.textContent = 'Suara dinonaktifkan. Notifikasi visual tetap muncul saat informasi baru tiba.';
        } else if (isActivated) {
            statusEl.textContent = 'Siap berbunyi ("ding") saat informasi baru tiba selama halaman Dashboard Siswa terbuka.';
        } else {
            statusEl.textContent = 'Klik "Aktifkan Notifikasi" agar izin suara dan notifikasi aktif saat halaman terbuka.';
        }
    }
}

function updateUnreadBadges() {
    const unreadCount = infoItems.filter(function (item) {
        return item && !infoReadIds.has(String(item.id));
    }).length;
    const panelBadge = document.getElementById('badge-pengumuman-unread');
    const navBadge = document.getElementById('nav-pengumuman-badge');
    [panelBadge, navBadge].forEach(function (el, idx) {
        if (!el) return;
        if (unreadCount > 0) {
            el.textContent = idx === 0 ? (unreadCount + ' Baru') : String(unreadCount);
            el.classList.remove('hidden');
        } else {
            el.classList.add('hidden');
        }
    });
}

function renderInformasiList(errorMsg) {
    const container = document.getElementById('list-pengumuman');
    const toggleBtn = document.getElementById('btn-toggle-pengumuman');
    if (!container) return;

    updateUnreadBadges();

    if (errorMsg) {
        container.innerHTML =
            '<div class="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">' +
            escInfoHtml(errorMsg) +
            '</div>';
        if (toggleBtn) toggleBtn.classList.add('hidden');
        return;
    }

    if (!infoItems.length) {
        container.innerHTML =
            '<div class="p-4 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-500 text-center">' +
            'Belum ada informasi sekolah untuk kelas Anda saat ini.' +
            '</div>';
        if (toggleBtn) toggleBtn.classList.add('hidden');
        return;
    }

    const visibleItems = infoShowAll ? infoItems : infoItems.slice(0, 3);
    if (toggleBtn) {
        if (infoItems.length > 3) {
            toggleBtn.classList.remove('hidden');
            toggleBtn.textContent = infoShowAll ? 'Tampilkan Terbaru' : ('Lihat Semua (' + infoItems.length + ')');
        } else {
            toggleBtn.classList.add('hidden');
        }
    }

    container.innerHTML = visibleItems.map(function (info) {
        const isUnread = !infoReadIds.has(String(info.id));
        const targetBadge = info.target_type === 'kelas'
            ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-teal-700 border border-teal-200">Kelas: ' + escInfoHtml(info.target_kelas_nama || '-') + '</span>'
            : '<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-sky-50 text-sky-700 border border-sky-200">Semua Siswa</span>';
        const statusBadge = isUnread
            ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800">Baru</span>'
            : '<span class="px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-500">Dibaca</span>';
        const isiStr = String(info.isi || '').trim();
        const snippet = isiStr.length > 140 ? isiStr.slice(0, 140) + '…' : isiStr;
        const cardStyle = isUnread
            ? 'bg-teal-50/40 border-teal-200 hover:bg-teal-50/80'
            : 'bg-slate-50 border-slate-200/80 hover:bg-slate-100/80';

        return '<button type="button" data-info-id="' + escInfoHtml(info.id) + '" ' +
            'class="w-full text-left p-3.5 rounded-xl border transition cursor-pointer block ' + cardStyle + '">' +
            '<div class="flex flex-wrap items-center justify-between gap-2 mb-1">' +
            '<div class="flex flex-wrap items-center gap-1.5">' + statusBadge + targetBadge + '</div>' +
            '<span class="text-[11px] text-slate-400">' + escInfoHtml(formatInformasiDate(info.published_at || info.created_at)) + '</span>' +
            '</div>' +
            '<p class="font-semibold text-slate-800 text-sm mb-1">' + escInfoHtml(info.judul) + '</p>' +
            '<p class="text-xs text-slate-600 line-clamp-2">' + escInfoHtml(snippet) + '</p>' +
            '</button>';
    }).join('');
}

function showInAppInformasiBanner(info) {
    if (!info) return;
    infoLatestBannerId = String(info.id);
    const banner = document.getElementById('info-live-banner');
    const titleEl = document.getElementById('info-live-banner-title');
    const descEl = document.getElementById('info-live-banner-desc');
    if (titleEl) titleEl.textContent = 'Informasi Baru: ' + String(info.judul || '');
    if (descEl) descEl.textContent = String(info.isi || '').trim();
    if (banner) banner.classList.remove('hidden');

    if (window.UI && typeof window.UI.toast === 'function') {
        window.UI.toast('Informasi baru: ' + String(info.judul || '') + ' (klik untuk detail)', 'info', 6500);
        const tc = document.getElementById('toast-container');
        const lastToast = tc && tc.lastElementChild;
        if (lastToast) {
            lastToast.style.cursor = 'pointer';
            lastToast.addEventListener('click', function (ev) {
                if (ev.target && ev.target.closest && ev.target.closest('button')) return;
                openInformasiDetailModal(info.id);
            });
        }
    }

    // Jika tab tidak terlihat & izin Notification browser diberikan, tampilkan notifikasi sistem opsional
    if (typeof document !== 'undefined' && document.hidden && typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        try {
            const n = new Notification('Informasi Sekolah — Absensi360', {
                body: String(info.judul || 'Ada informasi sekolah baru.'),
                icon: '/assets/icon-192.png',
                tag: 'mupa-info-' + String(info.id)
            });
            n.onclick = function () {
                try { window.focus(); } catch (e) { /* abaikan */ }
                openInformasiDetailModal(info.id);
            };
        } catch (e) { /* abaikan jika browser melarang constructor Notification tanpa SW */ }
    }
}

async function markInformasiAsReadLocalAndRemote(infoId) {
    const idStr = String(infoId || '');
    if (!idStr) return;
    if (!infoReadIds.has(idStr)) {
        infoReadIds.add(idStr);
        renderInformasiList();
    }
    if (infoLatestBannerId === idStr) {
        const banner = document.getElementById('info-live-banner');
        if (banner) banner.classList.add('hidden');
    }
    if (window.DB && typeof window.DB.markInformasiRead === 'function' && siswaUser && siswaUser.id) {
        try {
            await window.DB.markInformasiRead(idStr, siswaUser.id);
        } catch (e) {
            console.warn('[Informasi] Gagal menyimpan status dibaca ke server:', e && e.message);
        }
    }
}

function openInformasiDetailModal(infoId) {
    const info = infoItems.find(function (x) { return String(x.id) === String(infoId); });
    if (!info) return;

    const modal = document.getElementById('info-detail-modal');
    const badgesEl = document.getElementById('info-detail-badges');
    const judulEl = document.getElementById('info-detail-judul');
    const metaEl = document.getElementById('info-detail-meta');
    const isiEl = document.getElementById('info-detail-isi');
    const readStatusEl = document.getElementById('info-detail-read-status');

    if (badgesEl) {
        const targetBadge = info.target_type === 'kelas'
            ? '<span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-teal-50 text-teal-700 border border-teal-200">Kelas: ' + escInfoHtml(info.target_kelas_nama || '-') + '</span>'
            : '<span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-sky-50 text-sky-700 border border-sky-200">Semua Siswa</span>';
        badgesEl.innerHTML = targetBadge;
    }
    if (judulEl) judulEl.textContent = info.judul || '';
    if (metaEl) {
        const author = info.created_by_nama ? (' • Oleh ' + info.created_by_nama) : '';
        metaEl.textContent = 'Dipublikasikan ' + formatInformasiDate(info.published_at || info.created_at) + author;
    }
    if (isiEl) isiEl.textContent = info.isi || '';
    if (readStatusEl) readStatusEl.textContent = 'Status: Sudah dibaca';

    if (modal) modal.classList.remove('hidden');
    markInformasiAsReadLocalAndRemote(info.id);
}

function closeInformasiDetailModal() {
    const modal = document.getElementById('info-detail-modal');
    if (modal) modal.classList.add('hidden');
}

function notifyForNewInformasiBatch(newItems) {
    if (!Array.isArray(newItems) || !newItems.length) return;
    newItems.forEach(function (it) { infoNotifiedIds.add(String(it.id)); });
    persistInfoNotifiedIds();

    const newest = newItems[0];
    showInAppInformasiBanner(newest);

    if (!infoSoundEnabled) return;

    // Jika tab tidak aktif, jangan putar audio di latar belakang; tunda 1x saat tab aktif kembali
    if (typeof document !== 'undefined' && document.hidden) {
        infoPendingDingId = String(newest.id);
        return;
    }

    playNotificationDingSound(function (reason) {
        updateInformasiAudioUI(reason + ' Notifikasi visual tetap ditampilkan.');
    });
}

async function refreshInformasiSiswa(opts) {
    const isInitial = Boolean(opts && opts.isInitial);
    const silentOnOffline = Boolean(opts && opts.silentOnOffline);
    if (isRefreshingInformasi) return;
    if (!siswaUser || !window.DB || typeof window.DB.listInformasiSekolah !== 'function') return;
    if (silentOnOffline && typeof navigator !== 'undefined' && navigator.onLine === false) return;

    isRefreshingInformasi = true;
    try {
        if (!infoSiswaKelasCache && typeof window.DB.listKelas === 'function') {
            try { infoSiswaKelasCache = await window.DB.listKelas(); } catch (e) { infoSiswaKelasCache = []; }
        }
        const [rows, reads] = await Promise.all([
            window.DB.listInformasiSekolah(),
            typeof window.DB.listMyInformasiReads === 'function'
                ? window.DB.listMyInformasiReads(siswaUser.id).catch(function () { return []; })
                : Promise.resolve([])
        ]);

        const filtered = (Array.isArray(rows) ? rows : []).filter(function (row) {
            return isInformasiForActiveStudent(row, siswaUser, infoSiswaKelasCache || []);
        });
        filtered.sort(function (a, b) {
            const ta = new Date(a.published_at || a.created_at || 0).getTime();
            const tb = new Date(b.published_at || b.created_at || 0).getTime();
            return tb - ta;
        });

        infoItems = filtered;
        if (Array.isArray(reads)) {
            reads.forEach(function (r) {
                if (r && r.informasi_id) infoReadIds.add(String(r.informasi_id));
            });
        }

        if (!infoHasLoadedInitial) {
            // Muat pertama / refresh: semua informasi yang sudah ada ditandai sudah diketahui (tanpa suara)
            infoItems.forEach(function (it) { infoNotifiedIds.add(String(it.id)); });
            persistInfoNotifiedIds();
            infoHasLoadedInitial = true;
            renderInformasiList();
            return;
        }

        const trulyNew = infoItems.filter(function (it) {
            return !infoNotifiedIds.has(String(it.id));
        });
        renderInformasiList();
        if (trulyNew.length > 0) {
            notifyForNewInformasiBatch(trulyNew);
        }
    } catch (e) {
        if (isInitial) {
            renderInformasiList((e && e.message) || 'Informasi sekolah belum dapat dimuat.');
        }
    } finally {
        isRefreshingInformasi = false;
    }
}

async function handleActivateNotifikasiClick() {
    const ctx = unlockAudioContext();
    infoAudioUnlockedByUser = Boolean(ctx);
    persistInfoSoundEnabled(true);

    // Putar bunyi konfirmasi dalam gesture klik sinkron sebelum dialog izin Notification browser
    const played = playNotificationDingSound(function (reason) {
        updateInformasiAudioUI(reason + ' Notifikasi visual tetap aktif.');
    });

    if (typeof Notification !== 'undefined' && Notification.permission === 'default' && typeof Notification.requestPermission === 'function') {
        try {
            await Notification.requestPermission();
        } catch (e) { /* abaikan bila browser menolak requestPermission */ }
    }

    if (played || (ctx && ctx.state === 'running')) {
        updateInformasiAudioUI('Notifikasi suara aktif. Bunyi "ding" siap berbunyi untuk informasi baru.');
        if (window.UI && typeof window.UI.toast === 'function') {
            window.UI.toast('Notifikasi suara berhasil diaktifkan.', 'success');
        }
    } else {
        updateInformasiAudioUI();
        if (window.UI && typeof window.UI.toast === 'function') {
            window.UI.toast('Notifikasi visual aktif.', 'info');
        }
    }
}

function bindInformasiControls() {
    const activateBtn = document.getElementById('btn-aktifkan-notif-suara');
    if (activateBtn && !activateBtn.dataset.bound) {
        activateBtn.dataset.bound = '1';
        activateBtn.addEventListener('click', handleActivateNotifikasiClick);
    }

    const toggleSoundBtn = document.getElementById('btn-toggle-suara-notif');
    if (toggleSoundBtn && !toggleSoundBtn.dataset.bound) {
        toggleSoundBtn.dataset.bound = '1';
        toggleSoundBtn.addEventListener('click', function () {
            const next = !infoSoundEnabled;
            persistInfoSoundEnabled(next);
            if (next) {
                const ctx = unlockAudioContext();
                if (ctx) infoAudioUnlockedByUser = true;
            }
            updateInformasiAudioUI();
        });
    }

    const toggleListBtn = document.getElementById('btn-toggle-pengumuman');
    if (toggleListBtn && !toggleListBtn.dataset.bound) {
        toggleListBtn.dataset.bound = '1';
        toggleListBtn.addEventListener('click', function () {
            infoShowAll = !infoShowAll;
            renderInformasiList();
        });
    }

    const listEl = document.getElementById('list-pengumuman');
    if (listEl && !listEl.dataset.bound) {
        listEl.dataset.bound = '1';
        listEl.addEventListener('click', function (e) {
            const btn = e.target && e.target.closest ? e.target.closest('[data-info-id]') : null;
            if (!btn) return;
            openInformasiDetailModal(btn.getAttribute('data-info-id'));
        });
    }

    const bannerEl = document.getElementById('info-live-banner');
    if (bannerEl && !bannerEl.dataset.bound) {
        bannerEl.dataset.bound = '1';
        bannerEl.style.cursor = 'pointer';
        bannerEl.addEventListener('click', function (ev) {
            if (ev.target && ev.target.closest && ev.target.closest('#btn-info-banner-close')) return;
            if (infoLatestBannerId) openInformasiDetailModal(infoLatestBannerId);
        });
    }

    const bannerOpen = document.getElementById('btn-info-banner-open');
    if (bannerOpen && !bannerOpen.dataset.bound) {
        bannerOpen.dataset.bound = '1';
        bannerOpen.addEventListener('click', function () {
            if (infoLatestBannerId) openInformasiDetailModal(infoLatestBannerId);
        });
    }

    const bannerClose = document.getElementById('btn-info-banner-close');
    if (bannerClose && !bannerClose.dataset.bound) {
        bannerClose.dataset.bound = '1';
        bannerClose.addEventListener('click', function () {
            const banner = document.getElementById('info-live-banner');
            if (banner) banner.classList.add('hidden');
        });
    }

    const closeTop = document.getElementById('btn-close-info-detail');
    const closeFoot = document.getElementById('btn-close-info-detail-footer');
    const modal = document.getElementById('info-detail-modal');
    if (closeTop && !closeTop.dataset.bound) {
        closeTop.dataset.bound = '1';
        closeTop.addEventListener('click', closeInformasiDetailModal);
    }
    if (closeFoot && !closeFoot.dataset.bound) {
        closeFoot.dataset.bound = '1';
        closeFoot.addEventListener('click', closeInformasiDetailModal);
    }
    if (modal && !modal.dataset.bound) {
        modal.dataset.bound = '1';
        modal.addEventListener('click', function (e) {
            if (e.target === modal) closeInformasiDetailModal();
        });
    }
}

async function initInformasiSiswa() {
    loadInfoPreferences();
    bindInformasiControls();
    updateInformasiAudioUI();
    await refreshInformasiSiswa({ isInitial: true });

    if (window.DB && typeof window.DB.subscribeInformasiSekolah === 'function') {
        if (typeof infoUnsubscribeRealtime === 'function') infoUnsubscribeRealtime();
        infoUnsubscribeRealtime = window.DB.subscribeInformasiSekolah(function () {
            refreshInformasiSiswa({ silentOnOffline: true });
        });
    }

    if (infoPollTimer) clearInterval(infoPollTimer);
    infoPollTimer = setInterval(function () {
        refreshInformasiSiswa({ silentOnOffline: true });
    }, INFO_POLL_INTERVAL_MS);

    if (typeof window !== 'undefined' && !window.__mupaInfoOnlineBound) {
        window.__mupaInfoOnlineBound = true;
        window.addEventListener('online', function () {
            refreshInformasiSiswa({ silentOnOffline: true });
        });
    }

    if (typeof document !== 'undefined' && !document.__mupaInfoVisBound) {
        document.__mupaInfoVisBound = true;
        document.addEventListener('visibilitychange', function () {
            if (document.hidden) return;
            refreshInformasiSiswa({ silentOnOffline: true });
            if (infoPendingDingId && infoSoundEnabled) {
                infoPendingDingId = null;
                playNotificationDingSound(function (reason) {
                    updateInformasiAudioUI(reason + ' Notifikasi visual tetap ditampilkan.');
                });
            }
        });
    }
}

// ===== PENGAJUAN IZIN SISWA (IZIN SEKOLAH & IZIN PELAJARAN) =====
let izinSekolahList = [];
let izinPelajaranList = [];
let izinMapelCatalog = [];
let izinGuruCatalog = [];
let izinActiveFilter = 'semua';
let izinSekolahBuktiUrl = null;
let izinPelajaranBuktiUrl = null;
let isSubmittingIzinSekolah = false;
let isSubmittingIzinPelajaran = false;
let izinNotifHasInitial = false;
let izinDecidedSeen = new Set();
let izinUnsubscribeRealtime = null;

function todayYmdLocal() {
    if (window.UI && typeof window.UI.localYMD === 'function') return window.UI.localYMD();
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function getIzinStatusBadgeHtml(statusRaw) {
    const s = String(statusRaw || '').trim().toLowerCase();
    const label = (window.DB && typeof window.DB.formatIzinStatusLabel === 'function')
        ? window.DB.formatIzinStatusLabel(s)
        : (s || '-');
    const tones = {
        menunggu: 'bg-amber-100 text-amber-800 border-amber-200',
        disetujui: 'bg-emerald-100 text-emerald-700 border-emerald-200',
        ditolak: 'bg-rose-100 text-rose-700 border-rose-200',
        dibatalkan: 'bg-slate-200 text-slate-600 border-slate-300'
    };
    return '<span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ' + (tones[s] || 'bg-slate-100 text-slate-700 border-slate-200') + '">' + escInfoHtml(label) + '</span>';
}

function openIzinBuktiModal(url) {
    if (!url) return;
    const modal = document.getElementById('izin-bukti-modal');
    const img = document.getElementById('izin-bukti-modal-img');
    if (img) img.src = url;
    if (modal) modal.classList.remove('hidden');
}

function closeIzinBuktiModal() {
    const modal = document.getElementById('izin-bukti-modal');
    const img = document.getElementById('izin-bukti-modal-img');
    if (modal) modal.classList.add('hidden');
    if (img) img.src = '';
}

function updateIzinJamVisibility() {
    const jenisEl = document.getElementById('izs-jenis');
    const jamWrap = document.getElementById('izs-jam-wrap');
    const jamInput = document.getElementById('izs-jam');
    const jamLabel = document.getElementById('izs-jam-label');
    if (!jenisEl || !jamWrap || !jamInput) return;
    const val = jenisEl.value;
    if (val === 'terlambat' || val === 'pulang_awal') {
        jamWrap.classList.remove('hidden');
        jamInput.required = true;
        if (jamLabel) {
            jamLabel.textContent = val === 'terlambat'
                ? 'Jam Perkiraan Kedatangan'
                : 'Jam Perkiraan Kepulangan';
        }
    } else {
        jamWrap.classList.add('hidden');
        jamInput.required = false;
        jamInput.value = '';
    }
}

function switchIzinFormTab(tab) {
    const btnSek = document.getElementById('tab-btn-izin-sekolah');
    const btnPel = document.getElementById('tab-btn-izin-pelajaran');
    const formSek = document.getElementById('form-izin-sekolah');
    const formPel = document.getElementById('form-izin-pelajaran');
    const isPel = tab === 'pelajaran';
    if (formSek) formSek.classList.toggle('hidden', isPel);
    if (formPel) formPel.classList.toggle('hidden', !isPel);
    if (btnSek) {
        btnSek.className = isPel
            ? 'px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-800 transition'
            : 'px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-navy-800 text-white shadow-xs transition';
    }
    if (btnPel) {
        btnPel.className = isPel
            ? 'px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-teal-600 text-white shadow-xs transition'
            : 'px-3.5 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-800 transition';
    }
}

function populateIzinMapelAndGuru() {
    const mapelEl = document.getElementById('izp-mapel');
    const guruEl = document.getElementById('izp-guru');
    if (!mapelEl || !guruEl) return;

    const assignedMapelIds = new Set();
    (izinGuruCatalog || []).forEach(function (g) {
        const sids = Array.isArray(g.subject_ids) ? g.subject_ids : [];
        sids.forEach(function (id) { assignedMapelIds.add(String(id)); });
    });

    const activeMapels = (izinMapelCatalog || []).filter(function (m) {
        return m && (m.status || 'aktif') === 'aktif';
    });

    if (!activeMapels.length) {
        mapelEl.innerHTML = '<option value="">Belum ada mata pelajaran tersedia</option>';
        guruEl.innerHTML = '<option value="">— Tidak tersedia —</option>';
        return;
    }

    // Prioritaskan mapel yang memang sudah memiliki guru pengampu
    const sorted = activeMapels.slice().sort(function (a, b) {
        const aHas = assignedMapelIds.has(String(a.id)) ? 0 : 1;
        const bHas = assignedMapelIds.has(String(b.id)) ? 0 : 1;
        if (aHas !== bHas) return aHas - bHas;
        return String(a.nama || '').localeCompare(String(b.nama || ''));
    });

    mapelEl.innerHTML = '<option value="">— Pilih Mata Pelajaran —</option>' +
        sorted.map(function (m) {
            const hasGuru = assignedMapelIds.has(String(m.id));
            return '<option value="' + escInfoHtml(m.id) + '">' + escInfoHtml(m.nama) +
                (hasGuru ? '' : ' (Belum ada guru pengampu)') + '</option>';
        }).join('');

    updateIzinGuruOptionsForMapel(mapelEl.value);
}

function updateIzinGuruOptionsForMapel(mapelId) {
    const guruEl = document.getElementById('izp-guru');
    if (!guruEl) return;
    const mid = String(mapelId || '').trim();
    if (!mid) {
        guruEl.innerHTML = '<option value="">— Pilih Mata Pelajaran Terlebih Dahulu —</option>';
        return;
    }
    const matched = (izinGuruCatalog || []).filter(function (g) {
        const sids = Array.isArray(g.subject_ids) ? g.subject_ids : [];
        return sids.some(function (id) { return String(id) === mid; });
    });
    if (!matched.length) {
        guruEl.innerHTML = '<option value="">— Belum ada guru pengampu untuk mapel ini —</option>';
        return;
    }
    guruEl.innerHTML = (matched.length > 1 ? '<option value="">— Pilih Guru Pengampu —</option>' : '') +
        matched.map(function (g) {
            return '<option value="' + escInfoHtml(g.id) + '">' + escInfoHtml(g.nama) + '</option>';
        }).join('');
}

function renderIzinKeputusanNotif() {
    const box = document.getElementById('izin-notif-list');
    if (!box) return;
    const decided = [];
    (izinSekolahList || []).forEach(function (r) {
        if (r && (r.status === 'disetujui' || r.status === 'ditolak')) {
            decided.push({
                kind: 'Izin Sekolah',
                judul: (window.DB && window.DB.formatJenisIzinSekolahLabel ? window.DB.formatJenisIzinSekolahLabel(r.jenis_izin) : r.jenis_izin),
                tanggal: r.tanggal,
                status: r.status,
                catatan: r.catatan_wali,
                oleh: r.decided_by_nama || r.wali_kelas_nama || 'Wali Kelas',
                ts: new Date(r.decided_at || r.updated_at || r.created_at || 0).getTime()
            });
        }
    });
    (izinPelajaranList || []).forEach(function (r) {
        if (r && (r.status === 'disetujui' || r.status === 'ditolak')) {
            decided.push({
                kind: 'Izin Pelajaran',
                judul: (r.mapel_nama || 'Mata Pelajaran') + ' (' + (r.jam_pelajaran || '-') + ')',
                tanggal: r.tanggal,
                status: r.status,
                catatan: r.catatan_guru,
                oleh: r.decided_by_nama || r.guru_nama || 'Guru Pengampu',
                ts: new Date(r.decided_at || r.updated_at || r.created_at || 0).getTime()
            });
        }
    });
    decided.sort(function (a, b) { return b.ts - a.ts; });
    const latest = decided.slice(0, 3);
    if (!latest.length) {
        box.classList.add('hidden');
        box.innerHTML = '';
        return;
    }
    box.classList.remove('hidden');
    box.innerHTML = '<p class="text-[11px] font-bold uppercase tracking-wider text-slate-500">Keputusan Izin Terbaru</p>' +
        latest.map(function (it) {
            const tone = it.status === 'disetujui' ? 'bg-emerald-50/70 border-emerald-200' : 'bg-rose-50/70 border-rose-200';
            return '<div class="p-3 rounded-xl border text-xs ' + tone + '">' +
                '<div class="flex flex-wrap items-center justify-between gap-2 mb-1">' +
                '<span class="font-semibold text-slate-800">' + escInfoHtml(it.kind + ': ' + it.judul) + '</span>' +
                getIzinStatusBadgeHtml(it.status) +
                '</div>' +
                '<p class="text-slate-600">Tanggal ' + escInfoHtml(formatTanggal(it.tanggal)) + ' • Oleh ' + escInfoHtml(it.oleh) +
                (it.catatan ? (' • Catatan: "' + escInfoHtml(it.catatan) + '"') : '') + '</p>' +
                '</div>';
        }).join('');
}

function renderIzinRiwayat(errorMsg) {
    const container = document.getElementById('list-riwayat-izin');
    const navBadge = document.getElementById('nav-izin-badge');
    if (!container) return;

    const pendingCount = (izinSekolahList || []).filter(function (x) { return x.status === 'menunggu'; }).length +
        (izinPelajaranList || []).filter(function (x) { return x.status === 'menunggu'; }).length;
    if (navBadge) {
        if (pendingCount > 0) {
            navBadge.textContent = String(pendingCount);
            navBadge.classList.remove('hidden');
        } else {
            navBadge.classList.add('hidden');
        }
    }

    if (errorMsg) {
        container.innerHTML = '<div class="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">' + escInfoHtml(errorMsg) + '</div>';
        return;
    }

    const combined = [];
    if (izinActiveFilter === 'semua' || izinActiveFilter === 'sekolah') {
        (izinSekolahList || []).forEach(function (r) {
            combined.push({ type: 'sekolah', row: r, ts: new Date(r.created_at || r.tanggal || 0).getTime() });
        });
    }
    if (izinActiveFilter === 'semua' || izinActiveFilter === 'pelajaran') {
        (izinPelajaranList || []).forEach(function (r) {
            combined.push({ type: 'pelajaran', row: r, ts: new Date(r.created_at || r.tanggal || 0).getTime() });
        });
    }
    combined.sort(function (a, b) { return b.ts - a.ts; });

    if (!combined.length) {
        container.innerHTML = '<div class="p-4 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-500 text-center">Belum ada riwayat pengajuan izin.</div>';
        return;
    }

    container.innerHTML = combined.map(function (entry) {
        const r = entry.row;
        const isSek = entry.type === 'sekolah';
        const title = isSek
            ? ((window.DB && window.DB.formatJenisIzinSekolahLabel) ? window.DB.formatJenisIzinSekolahLabel(r.jenis_izin) : r.jenis_izin)
            : ('Izin Pelajaran: ' + (r.mapel_nama || '-'));
        const typeBadge = isSek
            ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-navy-50 text-navy-800 border border-navy-200">Izin Sekolah</span>'
            : '<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-teal-50 text-teal-800 border border-teal-200">Izin Pelajaran</span>';
        const timeInfo = isSek
            ? (r.jam_perkiraan ? (' • Perkiraan pukul ' + r.jam_perkiraan) : '')
            : (' • ' + (r.jam_pelajaran || '-'));
        const approver = isSek
            ? (r.decided_by_nama || r.wali_kelas_nama || 'Wali Kelas')
            : (r.guru_nama || 'Guru Pengampu');
        const note = isSek ? r.catatan_wali : r.catatan_guru;

        return '<div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 space-y-1.5">' +
            '<div class="flex flex-wrap items-center justify-between gap-2">' +
            '<div class="flex flex-wrap items-center gap-1.5">' + typeBadge + getIzinStatusBadgeHtml(r.status) + '</div>' +
            '<span class="text-xs text-slate-500">' + escInfoHtml(formatTanggal(r.tanggal) + timeInfo) + '</span>' +
            '</div>' +
            '<p class="text-sm font-semibold text-slate-800">' + escInfoHtml(title) + '</p>' +
            '<p class="text-xs text-slate-600">Alasan: ' + escInfoHtml(r.alasan) + '</p>' +
            '<p class="text-xs text-slate-500">Penanggung jawab: <span class="font-medium text-slate-700">' + escInfoHtml(approver) + '</span>' +
            (note ? (' • Catatan: <span class="text-slate-700 font-medium">"' + escInfoHtml(note) + '"</span>') : '') +
            '</p>' +
            ((r.bukti_url || r.status === 'menunggu')
                ? '<div class="pt-1 flex flex-wrap items-center gap-2">' +
                (r.bukti_url ? '<button type="button" data-izin-bukti="' + escInfoHtml(r.id) + '" data-izin-kind="' + entry.type + '" class="px-2.5 py-1 rounded-lg text-xs font-semibold bg-white border border-slate-300 text-slate-700 hover:bg-slate-100">Lihat Bukti</button>' : '') +
                (r.status === 'menunggu' ? '<button type="button" data-izin-cancel="' + escInfoHtml(r.id) + '" data-izin-kind="' + entry.type + '" class="px-2.5 py-1 rounded-lg text-xs font-semibold bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100">Batalkan</button>' : '') +
                '</div>'
                : '') +
            '</div>';
    }).join('');
}

async function refreshIzinSiswa(opts) {
    const silent = Boolean(opts && opts.silent);
    if (!siswaUser || !window.DB || typeof window.DB.listIzinSekolah !== 'function') return;
    try {
        const [sek, pel] = await Promise.all([
            window.DB.listIzinSekolah({ siswaId: siswaUser.id }),
            window.DB.listIzinPembelajaran({ siswaId: siswaUser.id })
        ]);
        izinSekolahList = Array.isArray(sek) ? sek : [];
        izinPelajaranList = Array.isArray(pel) ? pel : [];

        const decidedKeys = [];
        izinSekolahList.concat(izinPelajaranList).forEach(function (r) {
            if (r && (r.status === 'disetujui' || r.status === 'ditolak')) {
                decidedKeys.push(String(r.id) + ':' + String(r.status));
            }
        });

        if (!izinNotifHasInitial) {
            decidedKeys.forEach(function (k) { izinDecidedSeen.add(k); });
            izinNotifHasInitial = true;
        } else {
            const newlyDecided = decidedKeys.filter(function (k) { return !izinDecidedSeen.has(k); });
            if (newlyDecided.length > 0) {
                newlyDecided.forEach(function (k) { izinDecidedSeen.add(k); });
                if (window.UI && typeof window.UI.toast === 'function') {
                    window.UI.toast('Ada keputusan pengajuan izin terbaru untuk Anda.', 'info', 5500);
                }
                if (infoSoundEnabled && !(typeof document !== 'undefined' && document.hidden)) {
                    playNotificationDingSound();
                }
            }
        }

        renderIzinKeputusanNotif();
        renderIzinRiwayat();
    } catch (e) {
        if (!silent) {
            renderIzinRiwayat((e && e.message) || 'Fitur izin belum aktif di database.');
        }
    }
}

function bindIzinBuktiControl(prefix, onChanged) {
    const pickBtn = document.getElementById('btn-' + prefix + '-pick-bukti');
    const clearBtn = document.getElementById('btn-' + prefix + '-clear-bukti');
    const fileInput = document.getElementById(prefix + '-bukti-input');
    const previewImg = document.getElementById(prefix + '-bukti-preview');
    const labelEl = document.getElementById(prefix + '-bukti-label');

    function reset() {
        onChanged(null);
        if (fileInput) fileInput.value = '';
        if (previewImg) { previewImg.src = ''; previewImg.classList.add('hidden'); }
        if (clearBtn) clearBtn.classList.add('hidden');
        if (labelEl) labelEl.textContent = 'Opsional • Maks. 3 MB';
    }

    if (pickBtn && fileInput && !pickBtn.dataset.bound) {
        pickBtn.dataset.bound = '1';
        pickBtn.addEventListener('click', function () { fileInput.click(); });
    }
    if (clearBtn && !clearBtn.dataset.bound) {
        clearBtn.dataset.bound = '1';
        clearBtn.addEventListener('click', reset);
    }
    if (fileInput && !fileInput.dataset.bound) {
        fileInput.dataset.bound = '1';
        fileInput.addEventListener('change', async function () {
            const file = fileInput.files && fileInput.files[0];
            if (!file) return;
            if (labelEl) labelEl.textContent = 'Memproses ' + file.name + '…';
            try {
                if (!window.Layout || typeof window.Layout.processIzinBuktiFile !== 'function') {
                    throw new Error('Pemroses gambar tidak tersedia.');
                }
                const out = await window.Layout.processIzinBuktiFile(file);
                onChanged(out.dataUrl);
                if (previewImg) { previewImg.src = out.dataUrl; previewImg.classList.remove('hidden'); }
                if (clearBtn) clearBtn.classList.remove('hidden');
                if (labelEl) labelEl.textContent = file.name + ' siap dilampirkan';
            } catch (err) {
                reset();
                if (window.UI && typeof window.UI.toast === 'function') {
                    window.UI.toast((err && err.message) || 'Bukti gambar tidak valid.', 'error');
                }
            }
        });
    }
    return reset;
}

async function initIzinSiswa() {
    const today = todayYmdLocal();
    const izsTgl = document.getElementById('izs-tanggal');
    const izpTgl = document.getElementById('izp-tanggal');
    if (izsTgl && !izsTgl.value) izsTgl.value = today;
    if (izpTgl && !izpTgl.value) izpTgl.value = today;

    updateIzinJamVisibility();

    const tabSek = document.getElementById('tab-btn-izin-sekolah');
    const tabPel = document.getElementById('tab-btn-izin-pelajaran');
    if (tabSek && !tabSek.dataset.bound) {
        tabSek.dataset.bound = '1';
        tabSek.addEventListener('click', function () { switchIzinFormTab('sekolah'); });
    }
    if (tabPel && !tabPel.dataset.bound) {
        tabPel.dataset.bound = '1';
        tabPel.addEventListener('click', function () { switchIzinFormTab('pelajaran'); });
    }

    const jenisEl = document.getElementById('izs-jenis');
    if (jenisEl && !jenisEl.dataset.bound) {
        jenisEl.dataset.bound = '1';
        jenisEl.addEventListener('change', updateIzinJamVisibility);
    }

    const mapelEl = document.getElementById('izp-mapel');
    if (mapelEl && !mapelEl.dataset.bound) {
        mapelEl.dataset.bound = '1';
        mapelEl.addEventListener('change', function () { updateIzinGuruOptionsForMapel(this.value); });
    }

    const resetIzsBukti = bindIzinBuktiControl('izs', function (val) { izinSekolahBuktiUrl = val; });
    const resetIzpBukti = bindIzinBuktiControl('izp', function (val) { izinPelajaranBuktiUrl = val; });

    const formSek = document.getElementById('form-izin-sekolah');
    if (formSek && !formSek.dataset.bound) {
        formSek.dataset.bound = '1';
        formSek.addEventListener('submit', async function (e) {
            e.preventDefault();
            if (isSubmittingIzinSekolah) return;
            const jenis = (document.getElementById('izs-jenis') && document.getElementById('izs-jenis').value) || 'tidak_masuk';
            const tanggal = (document.getElementById('izs-tanggal') && document.getElementById('izs-tanggal').value) || '';
            const jam = (document.getElementById('izs-jam') && document.getElementById('izs-jam').value) || '';
            const alasanEl = document.getElementById('izs-alasan');
            const alasan = (alasanEl && alasanEl.value || '').trim();
            if (!tanggal) { window.UI.toast('Tanggal izin wajib diisi.', 'warning'); return; }
            if ((jenis === 'terlambat' || jenis === 'pulang_awal') && !jam) {
                window.UI.toast('Jam perkiraan kedatangan/kepulangan wajib diisi.', 'warning');
                return;
            }
            if (alasan.length < 3) { window.UI.toast('Alasan izin minimal 3 karakter.', 'warning'); return; }

            const btn = document.getElementById('btn-kirim-izin-sekolah');
            isSubmittingIzinSekolah = true;
            if (btn) btn.disabled = true;
            try {
                await window.DB.ajukanIzinSekolah({
                    jenis_izin: jenis,
                    tanggal: tanggal,
                    jam_perkiraan: (jenis === 'terlambat' || jenis === 'pulang_awal') ? jam : null,
                    alasan: alasan,
                    bukti_url: izinSekolahBuktiUrl
                });
                if (alasanEl) alasanEl.value = '';
                resetIzsBukti();
                window.UI.toast('Pengajuan izin sekolah berhasil dikirim ke Wali Kelas.', 'success');
                await refreshIzinSiswa({ silent: true });
            } catch (err) {
                window.UI.toast((err && err.message) || 'Gagal mengirim izin sekolah.', 'error');
            } finally {
                isSubmittingIzinSekolah = false;
                if (btn) btn.disabled = false;
            }
        });
    }

    const formPel = document.getElementById('form-izin-pelajaran');
    if (formPel && !formPel.dataset.bound) {
        formPel.dataset.bound = '1';
        formPel.addEventListener('submit', async function (e) {
            e.preventDefault();
            if (isSubmittingIzinPelajaran) return;
            const mapelId = (document.getElementById('izp-mapel') && document.getElementById('izp-mapel').value) || '';
            const guruId = (document.getElementById('izp-guru') && document.getElementById('izp-guru').value) || '';
            const tanggal = (document.getElementById('izp-tanggal') && document.getElementById('izp-tanggal').value) || '';
            const jamEl = document.getElementById('izp-jam');
            const jam = (jamEl && jamEl.value || '').trim();
            const alasanEl = document.getElementById('izp-alasan');
            const alasan = (alasanEl && alasanEl.value || '').trim();
            if (!mapelId) { window.UI.toast('Mata pelajaran wajib dipilih.', 'warning'); return; }
            if (!guruId) { window.UI.toast('Guru pengampu wajib dipilih.', 'warning'); return; }
            if (!tanggal) { window.UI.toast('Tanggal wajib diisi.', 'warning'); return; }
            if (!jam) { window.UI.toast('Jam pelajaran wajib diisi.', 'warning'); return; }
            if (alasan.length < 3) { window.UI.toast('Alasan izin minimal 3 karakter.', 'warning'); return; }

            const btn = document.getElementById('btn-kirim-izin-pelajaran');
            isSubmittingIzinPelajaran = true;
            if (btn) btn.disabled = true;
            try {
                await window.DB.ajukanIzinPembelajaran({
                    mapel_id: mapelId,
                    guru_id: guruId,
                    tanggal: tanggal,
                    jam_pelajaran: jam,
                    alasan: alasan,
                    bukti_url: izinPelajaranBuktiUrl
                });
                if (jamEl) jamEl.value = '';
                if (alasanEl) alasanEl.value = '';
                resetIzpBukti();
                window.UI.toast('Pengajuan izin pelajaran dikirim ke Guru Pengampu.', 'success');
                await refreshIzinSiswa({ silent: true });
            } catch (err) {
                window.UI.toast((err && err.message) || 'Gagal mengirim izin pelajaran.', 'error');
            } finally {
                isSubmittingIzinPelajaran = false;
                if (btn) btn.disabled = false;
            }
        });
    }

    const filterWrap = document.getElementById('izin-riwayat-filters');
    if (filterWrap && !filterWrap.dataset.bound) {
        filterWrap.dataset.bound = '1';
        filterWrap.addEventListener('click', function (e) {
            const b = e.target && e.target.closest ? e.target.closest('[data-izin-filter]') : null;
            if (!b) return;
            izinActiveFilter = b.getAttribute('data-izin-filter') || 'semua';
            filterWrap.querySelectorAll('[data-izin-filter]').forEach(function (x) {
                const active = x.getAttribute('data-izin-filter') === izinActiveFilter;
                x.className = active
                    ? 'px-2.5 py-1 rounded-lg text-xs font-semibold bg-navy-700 text-white'
                    : 'px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 text-slate-600 hover:bg-slate-200';
            });
            renderIzinRiwayat();
        });
    }

    const riwEl = document.getElementById('list-riwayat-izin');
    if (riwEl && !riwEl.dataset.bound) {
        riwEl.dataset.bound = '1';
        riwEl.addEventListener('click', async function (e) {
            const bBukti = e.target && e.target.closest ? e.target.closest('[data-izin-bukti]') : null;
            if (bBukti) {
                const id = bBukti.getAttribute('data-izin-bukti');
                const kind = bBukti.getAttribute('data-izin-kind');
                const pool = kind === 'sekolah' ? izinSekolahList : izinPelajaranList;
                const found = pool.find(function (x) { return String(x.id) === String(id); });
                if (found && found.bukti_url) openIzinBuktiModal(found.bukti_url);
                return;
            }
            const bCancel = e.target && e.target.closest ? e.target.closest('[data-izin-cancel]') : null;
            if (bCancel) {
                const id = bCancel.getAttribute('data-izin-cancel');
                const kind = bCancel.getAttribute('data-izin-kind');
                if (!confirm('Batalkan pengajuan izin ini?')) return;
                bCancel.disabled = true;
                try {
                    if (kind === 'sekolah') await window.DB.batalkanIzinSekolah(id);
                    else await window.DB.batalkanIzinPembelajaran(id);
                    window.UI.toast('Pengajuan izin dibatalkan.', 'success');
                    await refreshIzinSiswa({ silent: true });
                } catch (err) {
                    window.UI.toast((err && err.message) || 'Gagal membatalkan pengajuan.', 'error');
                    bCancel.disabled = false;
                }
            }
        });
    }

    const closeBuktiBtn = document.getElementById('btn-close-izin-bukti');
    const buktiModal = document.getElementById('izin-bukti-modal');
    if (closeBuktiBtn && !closeBuktiBtn.dataset.bound) {
        closeBuktiBtn.dataset.bound = '1';
        closeBuktiBtn.addEventListener('click', closeIzinBuktiModal);
    }
    if (buktiModal && !buktiModal.dataset.bound) {
        buktiModal.dataset.bound = '1';
        buktiModal.addEventListener('click', function (e) {
            if (e.target === buktiModal) closeIzinBuktiModal();
        });
    }

    if (window.DB) {
        try {
            const [mList, gList] = await Promise.all([
                typeof window.DB.listMapel === 'function' ? window.DB.listMapel() : Promise.resolve([]),
                typeof window.DB.listGuruMapelForIzin === 'function' ? window.DB.listGuruMapelForIzin().catch(function () { return []; }) : Promise.resolve([])
            ]);
            izinMapelCatalog = Array.isArray(mList) ? mList : [];
            izinGuruCatalog = Array.isArray(gList) ? gList : [];
            populateIzinMapelAndGuru();
        } catch (e) {
            populateIzinMapelAndGuru();
        }
    }

    await refreshIzinSiswa();

    if (window.DB && typeof window.DB.subscribeIzin === 'function') {
        if (typeof izinUnsubscribeRealtime === 'function') izinUnsubscribeRealtime();
        izinUnsubscribeRealtime = window.DB.subscribeIzin(async function () {
            await refreshIzinSiswa({ silent: true });
            await loadRiwayat();
            await updateSiswaStats();
        });
    }
}

function getDeduplicatedApprovedFullDayIzin(attendanceRecords) {
    const seenDates = new Set();
    const seenNoDateIds = new Set();
    (Array.isArray(attendanceRecords) ? attendanceRecords : []).forEach(function (r) {
        if (!r || String(r.status || '').trim().toLowerCase() !== 'izin') return;
        const tgl = r.tanggal ? String(r.tanggal).slice(0, 10) : '';
        if (tgl) seenDates.add(tgl);
    });
    const out = [];
    (izinSekolahList || []).forEach(function (iz) {
        if (!iz || iz.status !== 'disetujui' || iz.jenis_izin !== 'tidak_masuk') return;
        const tgl = iz.tanggal ? String(iz.tanggal).slice(0, 10) : '';
        if (tgl) {
            if (seenDates.has(tgl)) return;
            seenDates.add(tgl);
        } else if (iz.id) {
            const key = String(iz.id);
            if (seenNoDateIds.has(key)) return;
            seenNoDateIds.add(key);
        }
        out.push(iz);
    });
    return out;
}

// ===== RIAWAYAT =====
async function loadRiwayat() {
    const bulanEl = document.getElementById('filter-bulan');
    const tahunEl = document.getElementById('filter-tahun');
    const bulan = bulanEl ? bulanEl.value : '';   // '1'..'12'
    const tahun = tahunEl ? tahunEl.value : '';

    const tbody = document.getElementById('riwayat-body');
    const mobile = document.getElementById('riwayat-mobile');
    if (tbody) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center text-slate-400 py-6">Memuat riwayat presensi…</td></tr>';
    }
    if (mobile) {
        mobile.innerHTML = '<div class="text-center py-6 text-slate-400 text-sm">Memuat riwayat presensi…</div>';
    }

    try {
        const raw = await AttendanceStore.getRecords();
        const records = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.data) ? raw.data : []);
        const dedupIzin = getDeduplicatedApprovedFullDayIzin(records);

        // Normalisasi data presensi QR + izin sekolah 1 hari penuh yang disetujui (tanpa mengubah attendance_records)
        const normalized = records.map(r => ({
            id: r.id,
            studentId: r.siswa_id || r.studentId || (siswaUser && siswaUser.id),
            mataPelajaran: r.mapel_nama || r.mataPelajaran || '-',
            jurusan: r.jurusan || (siswaUser && siswaUser.jurusan) || '-',
            guruNama: r.guru_nama || r.guruNama || '-',
            status: r.status || 'Hadir',
            tanggal: r.tanggal,
            jam: r.jam,
            isIzinSekolah: false,
            waktuScan: r.waktu_scan || r.waktuScan || (r.tanggal && r.jam ? (r.tanggal + 'T' + r.jam) : r.tanggal || new Date().toISOString())
        }));

        dedupIzin.forEach(function (iz) {
            normalized.push({
                id: iz.id,
                studentId: iz.siswa_id,
                mataPelajaran: 'Izin Sekolah (Satu Hari Penuh)',
                jurusan: iz.jurusan || (siswaUser && siswaUser.jurusan) || '-',
                guruNama: 'Wali Kelas: ' + (iz.decided_by_nama || iz.wali_kelas_nama || '-'),
                status: 'izin',
                tanggal: iz.tanggal,
                jam: null,
                isIzinSekolah: true,
                waktuScan: null
            });
        });

        normalized.sort(function (a, b) {
            const ta = new Date(a.waktuScan || (a.tanggal ? (String(a.tanggal).slice(0, 10) + 'T07:00:00') : 0)).getTime();
            const tb = new Date(b.waktuScan || (b.tanggal ? (String(b.tanggal).slice(0, 10) + 'T07:00:00') : 0)).getTime();
            return tb - ta;
        });

        renderRiwayat(normalized, bulan, tahun);
    } catch (err) {
        console.error('Gagal memuat riwayat:', err);
        if (tbody) {
            tbody.innerHTML = '<tr><td colspan="7" class="text-center text-rose-500 py-6 font-medium">Gagal memuat riwayat presensi. Silakan muat ulang halaman.</td></tr>';
        }
        if (mobile) {
            mobile.innerHTML = '<div class="text-center py-6 text-rose-500 text-sm font-medium">Gagal memuat riwayat presensi.</div>';
        }
    }
}

// Helper format tanggal (delegasi ke window.UI bila ada)
function formatTanggal(ymd) {
    if (window.UI && typeof window.UI.formatTanggal === 'function') {
        return window.UI.formatTanggal(ymd);
    }
    if (!ymd) return '-';
    const parts = String(ymd).split('-');
    if (parts.length < 3) return ymd;
    const bulan = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    return parseInt(parts[2], 10) + ' ' + (bulan[parseInt(parts[1], 10) - 1] || '') + ' ' + parts[0];
}

// Helper badge status (delegasi ke window.UI bila ada)
function getStatusBadge(status) {
    if (window.UI && typeof window.UI.statusBadge === 'function') {
        return window.UI.statusBadge(status);
    }
    const s = String(status || '').toLowerCase();
    const map = {
        hadir: 'bg-emerald-100 text-emerald-700',
        terlambat: 'bg-amber-100 text-amber-700',
        izin: 'bg-sky-100 text-sky-700',
        sakit: 'bg-yellow-100 text-yellow-700',
        alpa: 'bg-rose-100 text-rose-700'
    };
    const cls = map[s] || 'bg-slate-100 text-slate-700';
    const label = s ? (s.charAt(0).toUpperCase() + s.slice(1)) : '-';
    return '<span class="px-2 py-0.5 rounded-full text-xs font-semibold ' + cls + '">' + label + '</span>';
}

// Render riwayat tabel + mobile (stat-total/stat-mapel/stat-bulan dikelola tunggal di updateSiswaStats).
function renderRiwayat(semua, bulan, tahun) {
    let data = semua;
    if (bulan || tahun) {
        data = data.filter(r => {
            const rawDate = r.waktuScan || (r.tanggal ? (String(r.tanggal).slice(0, 10) + 'T00:00:00') : '');
            const d = new Date(rawDate);
            if (isNaN(d)) return false;
            const mOk = !bulan || (d.getMonth() + 1) === parseInt(bulan, 10);
            const yOk = !tahun || d.getFullYear() === parseInt(tahun, 10);
            return mOk && yOk;
        });
    }

    // Update tabel (desktop) + card list (mobile)
    const tbody = document.getElementById('riwayat-body');
    const mobile = document.getElementById('riwayat-mobile');
    if (!tbody) return;
    if (data.length === 0) {
        tbody.innerHTML = '<tr><td colspan="7" class="text-center py-4 text-gray-500">Belum ada riwayat kehadiran</td></tr>';
        if (mobile) mobile.innerHTML =
            '<div class="text-center py-8">' +
            '<div class="w-12 h-12 mx-auto rounded-full bg-[#EAF1F7] flex items-center justify-center mb-3">' +
            '<svg class="w-6 h-6 text-navy-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/></svg></div>' +
            '<p class="text-sm font-medium text-slate-600">Belum ada riwayat presensi</p>' +
            '<p class="text-xs text-slate-400 mt-1">Riwayat akan muncul setelah kamu melakukan presensi.</p></div>';
        return;
    }

    const renderOne = (item, index) => {
        const rawDate = item.waktuScan || (item.tanggal ? (String(item.tanggal).slice(0, 10) + 'T00:00:00') : '');
        const d = new Date(rawDate);
        const tgl = item.tanggal
            ? String(item.tanggal).slice(0, 10)
            : (isNaN(d) ? '-' :
                d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'));
        const jam = (item.isIzinSekolah || item.jam === null)
            ? '-'
            : (isNaN(d) ? '-' : d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }));
        return { tgl: tgl, jam: jam, mapel: item.mataPelajaran, jurusan: (item.jurusan || '-'), guru: (item.guruNama || '-'), status: item.status || 'Hadir' };
    };

    tbody.innerHTML = data.map((item, index) => {
        const r = renderOne(item, index);
        return '<tr class="table-row border-b border-navy-100">' +
            '<td class="py-3 px-4 text-gray-800">' + (index + 1) + '</td>' +
            '<td class="py-3 px-4 text-gray-800">' + formatTanggal(r.tgl) + '</td>' +
            '<td class="py-3 px-4 text-gray-800">' + r.mapel + '</td>' +
            '<td class="py-3 px-4 text-gray-800">' + r.jurusan + '</td>' +
            '<td class="py-3 px-4 text-gray-800">' + r.guru + '</td>' +
            '<td class="py-3 px-4 text-center text-gray-800">' + r.jam + '</td>' +
            '<td class="py-3 px-4 text-center">' + getStatusBadge(r.status) + '</td>' +
            '</tr>';
    }).join('');

    // Card list untuk mobile
    if (mobile) {
        mobile.innerHTML = data.map((item, index) => {
            const r = renderOne(item, index);
            return '<div class="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-4">' +
                '<div class="flex items-start justify-between gap-3">' +
                '<div class="min-w-0">' +
                '<p class="font-semibold text-slate-800 text-sm truncate">' + r.mapel + '</p>' +
                '<p class="text-xs text-slate-500 mt-0.5">' + formatTanggal(r.tgl) + ' • ' + r.jam + '</p>' +
                '<p class="text-xs text-slate-400 mt-0.5">' + r.guru + ' • ' + r.jurusan + '</p>' +
                '</div>' +
                '<div class="shrink-0">' + getStatusBadge(r.status) + '</div>' +
                '</div></div>';
        }).join('');
    }
}

// ===== TAHUN OPTIONS =====
function loadTahunOptions() {
    const currentYear = new Date().getFullYear();
    const select = document.getElementById('filter-tahun');

    let options = '<option value="">Semua Tahun</option>';
    for (let year = currentYear; year >= currentYear - 5; year--) {
        options += `<option value="${year}">${year}</option>`;
    }
    select.innerHTML = options;
}

// ===== PRESENSI PARKIR (GPS NYATA + GEOFENCING) =====
// - Lokasi siswa DIDAPAT lewat navigator.geolocation (permission browser).
// - TIDAK ada lokasi dummy / hardcode lokasi siswa.
// - Koordinat & radius sekolah dari SchoolSettings (mupa_settings),
//   nilainya berasal dari nilai lama project dan dapat dikoreksi Admin
//   lewat halaman Pengaturan.
const PARKING_KEY = parking_absensi_KEY();
function parking_absensi_KEY() { return 'parking_absensi'; }

// Google Maps JavaScript API (browser key - BUKAN secret/service key).
const GOOGLE_MAPS_API_KEY = (window.MUPA && window.MUPA.googleMapsApiKey) || 'AIzaSyCdg116ltvhrNOIVSItzptWjwDgfLnP7Tk';
let siswaSchoolSettings = null;

function applySiswaSchoolSettings(settings) {
    if (!settings || typeof settings !== 'object') return;
    siswaSchoolSettings = settings;
    const school = getSchoolLocation();
    const radEl = document.getElementById('parking-radius-info');
    if (radEl) radEl.textContent = school.radiusM + ' meter';
    const link = document.getElementById('parking-gmaps-link');
    if (link) link.href = 'https://www.google.com/maps/search/?api=1&query=' + school.lat + ',' + school.lng;

    if (lastGpsFix && isFinite(lastGpsFix.lat) && isFinite(lastGpsFix.lng)) {
        lastGpsFix.dist = haversineMeters(lastGpsFix.lat, lastGpsFix.lng, school.lat, school.lng);
        updateParkingUi(lastGpsFix, school);
    } else if (gmap) {
        syncSchoolMarkerAndCircle(school);
        gmap.setCenter({ lat: school.lat, lng: school.lng });
    }
}

async function initSiswaSchoolSettings() {
    if (window.Layout && typeof window.Layout.syncSchoolBrandingFromDb === 'function') {
        try {
            const loaded = await window.Layout.syncSchoolBrandingFromDb(function (updated) {
                applySiswaSchoolSettings(updated);
            });
            if (loaded) applySiswaSchoolSettings(loaded);
            return loaded;
        } catch (e) { /* gunakan cache / default */ }
    }
    if (window.DB && typeof window.DB.getSettings === 'function') {
        try {
            const loaded = await window.DB.getSettings();
            if (loaded) applySiswaSchoolSettings(loaded);
            return loaded;
        } catch (e) { /* gunakan cache / default */ }
    }
    return null;
}

// Callback kegagalan autentikasi Google Maps (HTTP Referrer / quota / disabled API)
function handleSiswaGmapsFailure(reason) {
    console.warn('[Google Maps] Gagal autentikasi/memuat peta:', reason || 'AUTH_FAILED');
    gmap = null;
    gmapSchoolMarker = null;
    gmapUserMarker = null;
    gmapUserInfoWindow = null;
    gmapCircle = null;
    gmapInfoWindow = null;
    gmapInitPromise = null;
    gmapLoadPromise = null;
    const note = document.getElementById('parking-gmaps-note');
    if (note) {
        note.textContent = reason === 'AUTH_FAILED'
            ? 'Google Maps gagal dimuat (periksa HTTP Referrer, Maps JavaScript API, atau Billing di Google Cloud Console). Visualisasi radius lokal digunakan.'
            : 'Google Maps tidak dapat dimuat sementara. Visualisasi radius lokal digunakan.';
    }
    renderParkingFallback(lastGpsFix, getSchoolLocation());
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('mupa:gmaps-auth-failure', function () {
        handleSiswaGmapsFailure('AUTH_FAILED');
    });
}

// Titik resmi sekolah (sumber kebenaran: public.settings DB -> cache -> window.MUPA.school)
const SCHOOL_ADDRESS_TEXT = 'Jl. Pakem-Turi KM 0,5<br>Pakem Binangun, Sleman, DIY';

// State peta Google (dimuat sekali - tanpa duplicate script/callback)
let gmap = null;
let gmapSchoolMarker = null;
let gmapUserMarker = null;
let gmapUserInfoWindow = null;
let gmapCircle = null;
let gmapInfoWindow = null;
let gmapLoadPromise = null;
let gmapInitPromise = null;

// Format jarak: <1000 m → meter, >=1000 m → km
function formatDistance(m) {
    if (!isFinite(m)) return '-';
    return m < 1000 ? Math.round(m) + ' meter' : (m / 1000).toFixed(1).replace('.', ',') + ' km';
}

// Loader Google Maps JS API (delegasi ke Layout.loadGoogleMapsApi agar konsisten & aman)
function loadGoogleMapsApi() {
    if (window.Layout && typeof window.Layout.loadGoogleMapsApi === 'function') {
        return window.Layout.loadGoogleMapsApi();
    }
    if (!GOOGLE_MAPS_API_KEY) return Promise.reject(new Error('NO_KEY'));
    if (window.__mupaGmapsAuthFailed) return Promise.reject(new Error('AUTH_FAILED'));
    if (window.google && window.google.maps && typeof window.google.maps.Map === 'function') {
        return Promise.resolve(window.google.maps);
    }
    if (gmapLoadPromise) return gmapLoadPromise;
    gmapLoadPromise = new Promise(function (resolve, reject) {
        var settled = false;
        var timer = setTimeout(function () {
            if (settled) return;
            settled = true;
            gmapLoadPromise = null;
            reject(new Error('TIMEOUT'));
        }, 12000);
        window.__mupaGmapsReady = async function () {
            try {
                if (window.google && window.google.maps && typeof window.google.maps.Map !== 'function' && typeof window.google.maps.importLibrary === 'function') {
                    await window.google.maps.importLibrary('maps');
                }
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                resolve(window.google.maps);
            } catch (e) {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                gmapLoadPromise = null;
                reject(e);
            }
        };
        var s = document.createElement('script');
        s.id = 'mupa-google-maps-sdk';
        s.src = 'https://maps.googleapis.com/maps/api/js?key=' + encodeURIComponent(GOOGLE_MAPS_API_KEY) + '&callback=__mupaGmapsReady&loading=async';
        s.async = true;
        s.defer = true;
        s.onerror = function () {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            gmapLoadPromise = null;
            reject(new Error('LOAD_FAIL'));
        };
        document.head.appendChild(s);
    });
    return gmapLoadPromise;
}

let gpsWatchId = null;
let lastGpsFix = null; // { lat, lng, accuracy, dist }

function getSchoolLocation() {
    const cached = (window.DB && typeof window.DB.getCachedSettings === 'function') ? window.DB.getCachedSettings() : null;
    const s = siswaSchoolSettings || cached || {};
    const defaultSchool = (window.MUPA && window.MUPA.school) || {};
    const lat = (s && s.school_lat != null && isFinite(Number(s.school_lat))) ? Number(s.school_lat)
        : ((s && s.schoolLat != null && isFinite(Number(s.schoolLat))) ? Number(s.schoolLat)
            : (defaultSchool && isFinite(Number(defaultSchool.lat)) ? Number(defaultSchool.lat) : -7.663035));
    const lng = (s && s.school_lng != null && isFinite(Number(s.school_lng))) ? Number(s.school_lng)
        : ((s && s.schoolLng != null && isFinite(Number(s.schoolLng))) ? Number(s.schoolLng)
            : (defaultSchool && isFinite(Number(defaultSchool.lng)) ? Number(defaultSchool.lng) : 110.4143683));
    const radiusM = (s && Number(s.parking_radius_m) >= 10) ? Number(s.parking_radius_m)
        : ((s && Number(s.parkingRadiusM) >= 10) ? Number(s.parkingRadiusM)
            : ((defaultSchool && Number(defaultSchool.radiusM) >= 10) ? Number(defaultSchool.radiusM) : 100));
    return {
        name: (s && (s.nama_sekolah || s.schoolName)) || (window.MUPA && window.MUPA.schoolName) || 'SMKS Muhammadiyah Pakem',
        lat: lat,
        lng: lng,
        radiusM: radiusM
    };
}

// Jarak haversine (meter)
function haversineMeters(lat1, lng1, lat2, lng2) {
    const R = 6371000;
    const toRad = function (deg) { return (deg * Math.PI) / 180; };
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
        Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function setParkingStatus(kind, text) {
    const dot = document.getElementById('parking-status-dot');
    const txt = document.getElementById('parking-status-text');
    if (txt) txt.textContent = text;
    if (dot) {
        dot.className = 'w-3 h-3 rounded-full ' + (kind === 'inside' ? 'bg-blue-500' : (kind === 'outside' || kind === 'error') ? 'bg-red-500' : 'bg-amber-500 animate-pulse');
        dot.className = 'w-3.5 h-3.5 rounded-full mx-auto mb-2 transition-colors ' +
            (kind === 'inside' ? 'bg-emerald-500' :
                kind === 'outside' ? 'bg-amber-500' :
                    kind === 'error' ? 'bg-rose-500' :
                        'bg-sky-500 animate-pulse');
    }
}

function setParkingButtonEnabled(enabled) {
    const btn = document.getElementById('btn-parking-absen');
    if (!btn) return;
    if (enabled) {
        btn.disabled = false;
        btn.classList.remove('opacity-50', 'cursor-not-allowed');
    } else {
        btn.disabled = true;
        btn.classList.add('opacity-50', 'cursor-not-allowed');
    }
}

function syncSchoolMarkerAndCircle(school) {
    if (!gmap || !school) return;
    var pos = { lat: school.lat, lng: school.lng };
    if (gmapSchoolMarker) {
        gmapSchoolMarker.setPosition(pos);
        gmapSchoolMarker.setTitle(school.name);
    }
    if (gmapCircle) {
        gmapCircle.setCenter(pos);
        gmapCircle.setRadius(school.radiusM);
    }
    if (gmapInfoWindow) {
        var safeName = (window.UI && typeof window.UI.esc === 'function') ? window.UI.esc(school.name) : String(school.name || '');
        gmapInfoWindow.setContent(
            '<div style="font-family:sans-serif;max-width:240px;padding:4px">' +
            '<p style="margin:0;font-weight:bold;color:#1E293B">' + safeName + '</p>' +
            '<p style="margin:4px 0 0;font-size:12px;color:#64748B">' + SCHOOL_ADDRESS_TEXT + '</p>' +
            '<p style="margin:4px 0 0;font-size:11px;font-weight:600;color:#0D9488">Radius presensi: ' + school.radiusM + ' meter</p></div>'
        );
    }
}

// Render peta: Google Maps JavaScript API bila API key tersedia
// (marker sekolah + marker siswa + circle geofence); jika tidak:
// visualisasi radius terhitung dari GPS nyata (bukan data dummy).
function renderParkingMap(fix, school) {
    const mapEl = document.getElementById('parking-map');
    if (!mapEl) return;
    if (GOOGLE_MAPS_API_KEY && !window.__mupaGmapsAuthFailed) {
        initGoogleMap(school).then(function (ok) {
            if (!ok) return;
            syncSchoolMarkerAndCircle(school);
            updateGoogleMapMarkers(fix, school);
            const note = document.getElementById('parking-gmaps-note');
            if (note) note.textContent = '';
        }).catch(function (err) {
            handleSiswaGmapsFailure(err && err.message ? err.message : 'LOAD_FAIL');
        });
        return;
    }
    if (!GOOGLE_MAPS_API_KEY) {
        const note = document.getElementById('parking-gmaps-note');
        if (note) note.textContent = 'Google Maps belum dikonfigurasi. Visualisasi radius lokal digunakan.';
        renderParkingFallback(fix, school);
        return;
    }
    handleSiswaGmapsFailure('AUTH_FAILED');
}

// Init peta Google sekali (marker sekolah + InfoWindow alamat + circle geofence)
function initGoogleMap(school) {
    if (gmap) {
        syncSchoolMarkerAndCircle(school);
        return Promise.resolve(true);
    }
    if (gmapInitPromise) return gmapInitPromise;

    gmapInitPromise = loadGoogleMapsApi().then(function () {
        if (gmap) return true;
        var mapEl = document.getElementById('parking-map');
        if (!mapEl) return false;
        if (!window.google || !window.google.maps || typeof window.google.maps.Map !== 'function') {
            throw new Error('MAP_CLASS_MISSING');
        }
        mapEl.className = 'w-full h-[280px] sm:h-[320px] min-h-[280px] rounded-xl border border-teal-300 overflow-hidden bg-slate-100';
        mapEl.innerHTML = '';
        gmap = new google.maps.Map(mapEl, {
            center: { lat: school.lat, lng: school.lng },
            zoom: 17,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: true
        });
        var safeName = (window.UI && typeof window.UI.esc === 'function') ? window.UI.esc(school.name) : String(school.name || '');
        gmapInfoWindow = new google.maps.InfoWindow({
            content: '<div style="font-family:sans-serif;max-width:240px;padding:4px">' +
                '<p style="margin:0;font-weight:bold;color:#1E293B">' + safeName + '</p>' +
                '<p style="margin:4px 0 0;font-size:12px;color:#64748B">' + SCHOOL_ADDRESS_TEXT + '</p>' +
                '<p style="margin:4px 0 0;font-size:11px;font-weight:600;color:#0D9488">Radius presensi: ' + school.radiusM + ' meter</p></div>'
        });
        gmapSchoolMarker = new google.maps.Marker({
            position: { lat: school.lat, lng: school.lng },
            map: gmap,
            title: school.name,
            zIndex: 100
        });
        gmapSchoolMarker.addListener('click', function () {
            gmapInfoWindow.open({ anchor: gmapSchoolMarker, map: gmap });
        });
        gmapCircle = new google.maps.Circle({
            map: gmap,
            center: { lat: school.lat, lng: school.lng },
            radius: school.radiusM,
            strokeColor: '#0D9488',
            strokeOpacity: 0.85,
            strokeWeight: 2,
            fillColor: '#0D9488',
            fillOpacity: 0.15,
            zIndex: 10
        });
        return true;
    }).catch(function (err) {
        gmapInitPromise = null;
        throw err;
    });

    return gmapInitPromise;
}

// Pastikan viewport Google Maps menampilkan titik sekolah dan posisi siswa
function fitMapBounds(school, userPos, dist) {
    if (!gmap) return;
    if (!userPos || !isFinite(dist) || dist <= 60) {
        gmap.setCenter({ lat: school.lat, lng: school.lng });
        return;
    }
    var bounds = new google.maps.LatLngBounds();
    bounds.extend({ lat: school.lat, lng: school.lng });
    bounds.extend(userPos);
    gmap.fitBounds(bounds, 45);

    google.maps.event.addListenerOnce(gmap, 'bounds_changed', function () {
        if (gmap.getZoom() > 17) {
            gmap.setZoom(17);
        }
    });
}

// Marker siswa - dibuat sekali lalu di-update posisinya
function updateGoogleMapMarkers(fix, school) {
    if (!gmap) return;
    if (!fix || !isFinite(fix.lat) || !isFinite(fix.lng)) {
        if (gmapUserMarker) {
            gmapUserMarker.setMap(null);
            gmapUserMarker = null;
        }
        return;
    }
    var pos = { lat: fix.lat, lng: fix.lng };
    var inside = isFinite(fix.dist) && fix.dist <= school.radiusM;
    var markerColor = inside ? '#10B981' : '#F59E0B';

    if (!gmapUserMarker) {
        gmapUserMarker = new google.maps.Marker({
            position: pos,
            map: gmap,
            title: 'Lokasi Anda (Siswa)',
            zIndex: 9999,
            icon: {
                path: google.maps.SymbolPath.CIRCLE,
                scale: 10,
                fillColor: markerColor,
                fillOpacity: 1,
                strokeColor: '#FFFFFF',
                strokeWeight: 3
            }
        });
        gmapUserInfoWindow = new google.maps.InfoWindow();
        gmapUserMarker.addListener('click', function () {
            var content = '<div style="font-family:sans-serif;padding:4px">' +
                '<p style="margin:0;font-weight:bold;color:#1E293B">Lokasi Anda (Siswa)</p>' +
                '<p style="margin:4px 0 0;font-size:12px;color:#64748B">Jarak ke sekolah: ' + formatDistance(fix.dist) + '</p>' +
                '<p style="margin:2px 0 0;font-size:11px;color:#94A3B8">Akurasi GPS: ±' + Math.round(fix.accuracy || 0) + ' m</p>' +
                '<p style="margin:4px 0 0;font-size:11px;font-weight:600;color:' + (inside ? '#10B981' : '#DC2626') + '">' +
                (inside ? '✓ Berada di dalam radius parkir' : '✗ Di luar radius parkir (100m)') + '</p></div>';
            gmapUserInfoWindow.setContent(content);
            gmapUserInfoWindow.open({ anchor: gmapUserMarker, map: gmap });
        });
    } else {
        gmapUserMarker.setPosition(pos);
        gmapUserMarker.setIcon({
            path: google.maps.SymbolPath.CIRCLE,
            scale: 10,
            fillColor: markerColor,
            fillOpacity: 1,
            strokeColor: '#FFFFFF',
            strokeWeight: 3
        });
        if (!gmapUserMarker.getMap()) {
            gmapUserMarker.setMap(gmap);
        }
    }

    fitMapBounds(school, pos, fix.dist);
}

// Fallback visual (dipakai saat API key kosong / peta gagal dimuat)
function renderParkingFallback(fix, school) {
    const mapEl = document.getElementById('parking-map');
    if (!mapEl) return;
    if (!fix) {
        mapEl.innerHTML = '<div class="flex items-center justify-center h-full"><p class="text-slate-400">Menunggu lokasi GPS Anda...</p></div>';
        return;
    }
    const maxM = Math.max(school.radiusM * 2.2, fix.dist * 1.4, 10);
    const cx = 50, cy = 46;
    const radiusPct = (school.radiusM / maxM) * 44;
    const userPct = Math.min(46, (fix.dist / maxM) * 46);
    const dLat = fix.lat - school.lat;
    const dLng = fix.lng - school.lng;
    const angle = Math.atan2(dLng, dLat);
    const ux = cx + Math.sin(angle) * userPct;
    const uy = cy - Math.cos(angle) * userPct;
    const inside = fix.dist <= school.radiusM;
    mapEl.innerHTML =
        '<div class="relative w-full h-full min-h-[240px]">' +
        '<div class="absolute rounded-full bg-blue-100/60 border-2 border-blue-300" style="left:' + (cx - radiusPct) + '%;top:' + (cy - radiusPct) + '%;width:' + (radiusPct * 2) + '%;height:' + (radiusPct * 2) + '%"></div>' +
        '<div class="absolute -translate-x-1/2 -translate-y-1/2 text-center" style="left:' + cx + '%;top:' + cy + '%">' +
        '<div class="w-4 h-4 rounded-full bg-navy-700 border-2 border-white shadow mx-auto"></div>' +
        '<p class="text-[10px] font-semibold text-navy-700 mt-1 whitespace-nowrap">' + school.name + '</p></div>' +
        '<div class="absolute -translate-x-1/2 -translate-y-1/2 text-center" style="left:' + ux + '%;top:' + uy + '%">' +
        '<div class="w-4 h-4 rounded-full ' + (inside ? 'bg-indigo-500' : 'bg-red-400') + ' border-2 border-white shadow mx-auto animate-pulse"></div>' +
        '<p class="text-[10px] font-semibold ' + (inside ? 'text-indigo-600' : 'text-red-500') + ' mt-1 whitespace-nowrap">Lokasi Anda</p></div>' +
        '<div class="absolute bottom-2 left-3 text-[10px] text-slate-400">Skala visual: ' + Math.round(maxM) + ' m (dihitung dari GPS nyata)</div></div>';
}

function updateParkingUi(fix, school) {
    const set = function (id, v) { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('gps-acc', fix && fix.accuracy ? '±' + Math.round(fix.accuracy) + ' meter' : '-');
    set('gps-dist', fix && isFinite(fix.dist) ? formatDistance(fix.dist) : '-');
    set('parking-radius-info', school.radiusM + ' meter');
    // Link Google Maps menuju titik resmi sekolah (tanpa menampilkan angka koordinat di layar)
    const link = document.getElementById('parking-gmaps-link');
    if (link) link.href = 'https://www.google.com/maps/search/?api=1&query=' + school.lat + ',' + school.lng;
    const inside = fix && isFinite(fix.dist) && fix.dist <= school.radiusM;
    if (fix && fix.accuracy && fix.accuracy > 100) {
        // Akurasi buruk: jangan anggap siswa di sekolah — minta coba lagi
        setParkingStatus('wait', 'Akurasi GPS rendah (±' + Math.round(fix.accuracy) + ' m). Silakan pindah ke area terbuka dan coba lagi.');
        setParkingButtonEnabled(false);
    } else if (inside) {
        setParkingStatus('inside', 'Anda berada di area sekolah (' + formatDistance(fix.dist) + ' dari sekolah)');
        setParkingButtonEnabled(true);
    } else if (fix && isFinite(fix.dist)) {
        setParkingStatus('outside', 'Anda berada di luar area sekolah (' + formatDistance(fix.dist) + ')');
        setParkingButtonEnabled(false);
    }
    renderParkingMap(fix, school);
}

function handleGpsPosition(pos, silent) {
    const school = getSchoolLocation();
    const fix = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        dist: (isFinite(school.lat) && isFinite(school.lng)) ? haversineMeters(pos.coords.latitude, pos.coords.longitude, school.lat, school.lng) : null
    };
    lastGpsFix = fix;
    updateParkingUi(fix, school);
    if (!silent && window.UI && typeof window.UI.toast === 'function') {
        window.UI.toast('Lokasi GPS berhasil diperbarui!', 'success');
    }
}

function handleGpsError(err) {
    setParkingButtonEnabled(false);
    if (!lastGpsFix) {
        renderParkingMap(null, getSchoolLocation());
    }
    if (err && err.code === err.PERMISSION_DENIED) {
        setParkingStatus('error', 'Izin lokasi ditolak. Silakan izinkan akses lokasi (GPS) pada pengaturan browser Anda, lalu klik "Perbarui Lokasi".');
        if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('Izin lokasi ditolak oleh browser.', 'error');
    } else if (err && err.code === err.POSITION_UNAVAILABLE) {
        setParkingStatus('error', 'Sinyal GPS / lokasi tidak tersedia. Pastikan fitur lokasi perangkat Anda aktif lalu coba lagi.');
        if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('Sinyal GPS tidak tersedia.', 'error');
    } else if (err && err.code === err.TIMEOUT) {
        setParkingStatus('error', 'Waktu permintaan lokasi habis (timeout). Silakan periksa koneksi atau klik "Perbarui Lokasi" untuk mencoba lagi.');
        if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('Waktu permintaan GPS habis (timeout).', 'warning');
    } else {
        setParkingStatus('error', 'Gagal membaca lokasi (' + (err && err.message ? err.message : 'Error tidak diketahui') + '). Silakan coba lagi.');
        if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('Gagal membaca lokasi GPS.', 'error');
    }
}

function initParkingGps() {
    const refreshBtn = document.getElementById('btn-gps-refresh');
    if (refreshBtn && !refreshBtn.__bound) {
        refreshBtn.__bound = true;
        refreshBtn.addEventListener('click', function () {
            requestGpsOnce(false);
        });
    }
    const absenBtn = document.getElementById('btn-parking-absen');
    if (absenBtn && !absenBtn.__bound) {
        absenBtn.__bound = true;
        absenBtn.addEventListener('click', function () {
            absensiParking();
        });
    }

    const school = getSchoolLocation();
    const radInfo = document.getElementById('parking-radius-info');
    if (radInfo) radInfo.textContent = school.radiusM + ' meter';
    const link = document.getElementById('parking-gmaps-link');
    if (link) link.href = 'https://www.google.com/maps/search/?api=1&query=' + school.lat + ',' + school.lng;
    if (!isFinite(school.lat) || !isFinite(school.lng)) {
        setParkingStatus('error', 'Koordinat sekolah belum dikonfigurasi. Hubungi Admin (Pengaturan).');
        setParkingButtonEnabled(false);
        return;
    }
    if (!('geolocation' in navigator)) {
        setParkingStatus('error', 'Browser Anda tidak mendukung GPS (geolocation).');
        setParkingButtonEnabled(false);
    } else {
        setParkingStatus('wait', 'Menunggu lokasi GPS. Klik "Perbarui Lokasi" untuk mengambil lokasi Anda.');
    }
    // Init peta + marker sekolah
    renderParkingMap(null, school);

    // Cek status izin lokasi (Permissions API jika didukung browser)
    // Jika izin sudah granted sebelumnya, ambil lokasi langsung secara otomatis
    if (navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'geolocation' }).then(function (result) {
            if (result.state === 'granted') {
                requestGpsOnce(true);
            } else if (result.state === 'prompt') {
                setParkingStatus('wait', 'Izin lokasi belum aktif. Klik "Perbarui Lokasi" untuk mengaktifkan GPS.');
            } else if (result.state === 'denied') {
                setParkingStatus('error', 'Izin lokasi ditolak di browser. Aktifkan izin lokasi untuk presensi parkir.');
            }
            result.onchange = function () {
                if (result.state === 'granted') requestGpsOnce(true);
            };
        }).catch(function () {
            // Permissions API tidak didukung di beberapa browser lama, aman diabaikan
        });
    }
}

// Ambil GPS (mendukung fallback dari satelit akurasi tinggi ke network/wifi)
function requestGpsOnce(silent) {
    if (!('geolocation' in navigator)) {
        setParkingStatus('error', 'Browser Anda tidak mendukung GPS (geolocation).');
        setParkingButtonEnabled(false);
        return;
    }
    const btn = document.getElementById('btn-gps-refresh');
    const label = document.getElementById('btn-gps-refresh-label');
    const orig = label ? label.textContent : 'Perbarui Lokasi';
    if (btn) btn.disabled = true;
    if (label) label.textContent = 'Mencari lokasi...';
    setParkingStatus('wait', 'Sedang mencari koordinat GPS Anda...');

    navigator.geolocation.getCurrentPosition(
        function (pos) {
            if (btn) btn.disabled = false;
            if (label) label.textContent = orig;
            handleGpsPosition(pos, silent);
        },
        function (err) {
            // Jika akurasi satelit timeout atau unavailable (misal laptop/PC/dalam gedung),
            // coba otomatis fallback ke akurasi standar (network/Wi-Fi positioning)
            if (err && (err.code === err.TIMEOUT || err.code === err.POSITION_UNAVAILABLE)) {
                console.warn('[GPS] High accuracy timeout/unavailable. Mencoba fallback ke network/WiFi geolocation...');
                if (label) label.textContent = 'Mencari via jaringan...';
                navigator.geolocation.getCurrentPosition(
                    function (pos) {
                        if (btn) btn.disabled = false;
                        if (label) label.textContent = orig;
                        handleGpsPosition(pos, silent);
                    },
                    function (fallbackErr) {
                        if (btn) btn.disabled = false;
                        if (label) label.textContent = orig;
                        handleGpsError(fallbackErr);
                    },
                    { enableHighAccuracy: false, timeout: 10000, maximumAge: 30000 }
                );
                return;
            }
            if (btn) btn.disabled = false;
            if (label) label.textContent = orig;
            handleGpsError(err);
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 5000 }
    );
}

function refreshGpsLocation() { requestGpsOnce(); }

function absensiParking() {
    unlockAudioContext();
    const result = document.getElementById('parking-result');
    const msg = document.getElementById('parking-result-msg');
    const detail = document.getElementById('parking-result-detail');
    if (!result || !msg || !detail) return;
    const school = getSchoolLocation();
    if (!lastGpsFix) {
        playWarningSound();
        if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('Menunggu lokasi Anda...', 'warning');
        return;
    }
    // Guard akurasi GPS: jangan proses absensi bila akurasi terlalu buruk
    if (lastGpsFix.accuracy && lastGpsFix.accuracy > 100) {
        result.classList.remove('hidden');
        result.className = 'mt-4 p-4 bg-amber-50 border border-amber-100 rounded-lg';
        msg.textContent = 'Akurasi GPS terlalu rendah!';
        msg.className = 'font-semibold text-amber-800';
        detail.textContent = 'Akurasi ±' + Math.round(lastGpsFix.accuracy) + ' m. Pindah ke area terbuka lalu klik "Perbarui Lokasi".';
        playWarningSound();
        if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('Akurasi GPS rendah. Pindah ke area terbuka dan coba lagi.', 'warning');
        return;
    }
    const inRadius = isFinite(lastGpsFix.dist) && lastGpsFix.dist <= school.radiusM;
    result.classList.remove('hidden');
    if (!inRadius) {
        result.className = 'mt-4 p-4 bg-red-50 border border-red-100 rounded-lg';
        msg.textContent = 'Di luar area presensi!';
        msg.className = 'font-semibold text-red-800';
        detail.textContent = 'Anda berada ' + Math.round(lastGpsFix.dist) + ' m dari sekolah. Dekati area sekolah lalu coba lagi.';
        playParkirErrorSound();
        if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('Lokasi Anda berada di luar area sekolah.', 'error');
        return;
    }
    const timestamp = new Date().toISOString();
    const record = {
        userId: siswaUser ? siswaUser.id : '-',
        nama: siswaUser ? siswaUser.nama : '-',
        lat: lastGpsFix.lat,
        lng: lastGpsFix.lng,
        jarakM: Math.round(lastGpsFix.dist),
        status: 'Hadir',
        timestamp: timestamp
    };
    try {
        const list = JSON.parse(localStorage.getItem(PARKING_KEY) || '[]');
        list.push(record);
        localStorage.setItem(PARKING_KEY, JSON.stringify(list));
    } catch (e) { /* riwayat lokal gagal simpan: jangan blokir presensi */ }
    if (typeof ActivityLog !== 'undefined' && siswaUser) {
        ActivityLog.log('presensi_parkir', 'Presensi parkir dicatat (' + Math.round(lastGpsFix.dist) + ' m)', siswaUser.nama);
    }
    result.className = 'mt-4 p-4 bg-blue-50 border border-blue-100 rounded-lg';
    msg.textContent = 'Presensi parkir berhasil dicatat!';
    msg.className = 'font-semibold text-blue-800';
    detail.textContent = 'Anda berada dalam radius (' + Math.round(lastGpsFix.dist) + ' m). Jam: ' + new Date().toLocaleTimeString('id-ID');
    setParkingStatus('inside', 'Tercatat! Anda berada dalam radius parkir (' + Math.round(lastGpsFix.dist) + ' m).');
    playEntrySound();
    if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('Presensi parkir berhasil dicatat.', 'success');
}

function cekRiwayatParking() {
    let list = [];
    try { list = JSON.parse(localStorage.getItem(PARKING_KEY) || '[]'); } catch (e) { list = []; }
    if (list.length === 0) {
        if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('Belum ada riwayat absensi parkir.', 'warning');
        return;
    }
    const last = list[list.length - 1];
    if (window.UI && typeof window.UI.toast === 'function') {
        window.UI.toast('Riwayat terakhir: ' + last.status + ' - ' + new Date(last.timestamp).toLocaleString('id-ID'), 'info');
    }
}

// ============================================================
// KARCIS PARKIR DIGITAL (MASUK / KELUAR KENDARAAN)
// Data via ParkingTicketStore (mupa_parking_tickets).
// Audio dipicu dari event klik (bukan autoplay) dan selalu
// dibungkus try/catch agar kegagalan audio tidak mengganggu
// proses parkir.
// ============================================================

// Bunyi KENDARAAN MASUK: beep pendek 1x (tinggi)
function playEntrySound() {
    withReadyAudioContext(function (_ctx, now) {
        playTone(880, now, 0.15, 0.35); // satu beep pendek tinggi
    });
}

// Bunyi KENDARAAN KELUAR BERHASIL: beep-beep-beep (3x pendek, pola gate parkir)
function playExitSuccessSound() {
    withReadyAudioContext(function (_ctx, now) {
        playTone(1000, now, 0.12, 0.4);
        playTone(1000, now + 0.20, 0.12, 0.4);
        playTone(1400, now + 0.40, 0.20, 0.45);
    });
}

// Bunyi ERROR parkir: beep rendah cepat 3x (pola berbeda dari sukses & QR)
function playParkirErrorSound() {
    withReadyAudioContext(function (_ctx, now) {
        playTone(220, now, 0.10, 0.4);
        playTone(220, now + 0.15, 0.10, 0.4);
        playTone(180, now + 0.30, 0.18, 0.45);
    });
}

// Render kartu karcis digital
function renderKarcis(ticket) {
    const card = document.getElementById('karcis-card');
    if (!card) return;
    card.classList.remove('hidden');

    const isOut = ticket.status === 'SUDAH KELUAR';
    const badge = isOut
        ? '<span class="px-3 py-1 rounded-full text-xs font-bold bg-gray-200 text-gray-700">⚪ SUDAH KELUAR</span>'
        : '<span class="px-3 py-1 rounded-full text-xs font-bold bg-blue-100 text-blue-800">SEDANG PARKIR</span>';

    const tampil = function (d) {
        if (!d) return '-';
        const dt = new Date(d);
        return isNaN(dt.getTime()) ? '-' : dt.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
    };

    card.innerHTML =
        '<div class="bg-white border-2 ' +
        (isOut ? 'border-gray-300' : 'border-navy-400') +
        ' rounded-xl p-5 animate-fade-in">' +
        '<div class="flex items-center justify-between mb-4">' +
        '<div>' +
        '<p class="text-xs uppercase tracking-widest text-gray-400">Karcis Parkir Digital</p>' +
        '<p class="text-lg font-bold text-gray-800">MUPA PARKING</p>' +
        '</div>' +
        badge +
        '</div>' +
        '<div class="space-y-2 text-sm">' +
        '<div class="flex justify-between border-b border-gray-100 pb-1">' +
        '<span class="text-gray-500">Ticket ID</span>' +
        '<span class="font-mono font-bold text-gray-800">' + ticket.id + '</span>' +
        '</div>' +
        '<div class="flex justify-between border-b border-gray-100 pb-1">' +
        '<span class="text-gray-500">Plat Nomor</span>' +
        '<span class="font-bold text-gray-800">' + ticket.plat + '</span>' +
        '</div>' +
        '<div class="flex justify-between border-b border-gray-100 pb-1">' +
        '<span class="text-gray-500">Pemilik</span>' +
        '<span class="font-semibold text-gray-800">' + ticket.studentNama + '</span>' +
        '</div>' +
        '<div class="flex justify-between border-b border-gray-100 pb-1">' +
        '<span class="text-gray-500">Waktu Masuk</span>' +
        '<span class="font-semibold text-gray-800">' + tampil(ticket.waktuMasuk) + '</span>' +
        '</div>' +
        (ticket.waktuKeluar
            ? '<div class="flex justify-between border-b border-gray-100 pb-1">' +
            '<span class="text-gray-500">Waktu Keluar</span>' +
            '<span class="font-semibold text-gray-800">' + tampil(ticket.waktuKeluar) + '</span>' +
            '</div>' : '') +
        '<div class="flex justify-between border-b border-gray-100 pb-1">' +
        '<span class="text-gray-500">Durasi</span>' +
        '<span class="font-semibold text-gray-800">' +
        ParkingTicketStore.getDurasiText(ticket.waktuMasuk, ticket.waktuKeluar) +
        '</span>' +
        '</div>' +
        '<div class="flex justify-between">' +
        '<span class="text-gray-500">Status</span>' +
        '<span class="font-semibold text-gray-800">' + ticket.status + '</span>' +
        '</div>' +
        '</div>' +
        '</div>';
}

// KENDARAAN MASUK
function parkirMasuk() {
    const platInput = document.getElementById('parkir-plat');
    const plat = platInput ? platInput.value.trim() : '';

    if (!plat) {
        playParkirErrorSound();
        if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('Plat nomor wajib diisi.', 'warning');
        return;
    }

    const result = ParkingTicketStore.createTicket({
        studentId: siswaUser.id,
        nama: siswaUser.nama,
        nis: siswaUser.nis || '-',
        plat: plat
    });

    if (!result.success) {
        // Kendaraan sudah terdaftar parkir / plat tidak valid
        playParkirErrorSound();
        if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('❌ ' + result.error, 'error');
        return;
    }

    if (platInput) platInput.value = '';
    ActivityLog.log('parkir_masuk', 'Karcis ' + result.ticket.id + ' (' + result.ticket.plat + ')', siswaUser.nama);
    renderKarcis(result.ticket);
    playEntrySound(); // audio hanya feedback; kegagalan tidak mempengaruhi proses
    if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('✅ Kendaraan masuk. Karcis dibuat: ' + result.ticket.id, 'success');
}

// KENDARAAN KELUAR
function karcisKeluar() {
    const active = ParkingTicketStore.getActiveTicketByStudent(siswaUser.id);

    // Tidak ada kendaraan yang sedang parkir
    if (!active) {
        playParkirErrorSound();
        if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('❌ Tidak ada kendaraan yang sedang parkir.', 'error');
        return;
    }

    const result = ParkingTicketStore.processExit(active.id, siswaUser.id);

    if (!result.success) {
        // Jangan ubah status / catat waktu keluar / hapus ticket
        playParkirErrorSound();
        if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('❌ ' + result.error, 'error');
        return;
    }

    // Berhasil: karcis diperbarui ke SUDAH KELUAR + durasi tercatat
    ActivityLog.log('parkir_keluar', 'Kendaraan keluar, karcis ' + result.ticket.id, siswaUser.nama);
    renderKarcis(result.ticket);
    playExitSuccessSound();
    if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('✅ Kendaraan berhasil keluar.', 'success');
}



// ===== STATUS & STATISTIK SISWA (data database / lokal aktual) =====
async function updateSiswaStats() {
    if (!siswaUser || typeof AttendanceStore === 'undefined') return;
    try {
        const raw = await AttendanceStore.getRecords();
        const semua = Array.isArray(raw) ? raw : (raw && Array.isArray(raw.data) ? raw.data : []);
        const norm = function (s) { return String(s || 'hadir').toLowerCase(); };
        const approvedFullDayIzin = getDeduplicatedApprovedFullDayIzin(semua).length;
        const hadir = semua.filter(function (r) { return norm(r.status) === 'hadir'; }).length;
        const izin = semua.filter(function (r) { return norm(r.status) === 'izin'; }).length + approvedFullDayIzin;
        const sakit = semua.filter(function (r) { return norm(r.status) === 'sakit'; }).length;
        const alpa = semua.filter(function (r) { const s = norm(r.status); return s === 'alpa' || s === 'tidak hadir'; }).length;
        const terlambat = semua.filter(function (r) { return norm(r.status) === 'terlambat'; }).length;
        const set = function (id, v) { const el = document.getElementById(id); if (el) el.textContent = v; };

        set('stat-total', hadir || semua.length);
        set('sw-total-izin', izin);
        set('sw-total-sakit', sakit);
        set('sw-total-alpa', alpa);

        // Mapel unik
        const mapelSet = new Set(semua.map(p => p.mapel_nama || p.mataPelajaran).filter(Boolean));
        set('stat-mapel', mapelSet.size);

        // Kehadiran bulan berjalan
        const now = new Date();
        const bulanIni = now.getMonth() + 1;
        const tahunIni = now.getFullYear();
        const bulanCount = semua.filter(p => {
            const d = new Date(p.waktu_scan || p.waktuScan || p.tanggal);
            return !isNaN(d) && (d.getMonth() + 1) === bulanIni && d.getFullYear() === tahunIni;
        }).length;
        set('stat-bulan', bulanCount);

        // Ringkasan Kehadiran (progress bar - data asli, tanpa dummy)
        const totalSemua = hadir + izin + sakit + alpa + terlambat;
        const counts = { 'sw-count-hadir': hadir, 'sw-count-terlambat': terlambat, 'sw-count-izin': izin, 'sw-count-sakit': sakit, 'sw-count-alpa': alpa };
        Object.keys(counts).forEach(function (id) { set(id, counts[id]); });
        const pct = function (n) { return totalSemua ? Math.round((n / totalSemua) * 100) + '%' : '0%'; };
        const bars = { 'sw-bar-hadir': pct(hadir), 'sw-bar-terlambat': pct(terlambat), 'sw-bar-izin': pct(izin), 'sw-bar-sakit': pct(sakit), 'sw-bar-alpa': pct(alpa) };
        Object.keys(bars).forEach(function (id) { const el = document.getElementById(id); if (el) el.style.width = bars[id]; });
        const emptyEl = document.getElementById('sw-ringkasan-empty');
        const bodyEl = document.getElementById('sw-ringkasan-body');
        if (emptyEl && bodyEl) {
            if (totalSemua === 0) { emptyEl.classList.remove('hidden'); bodyEl.classList.add('hidden'); }
            else { emptyEl.classList.add('hidden'); bodyEl.classList.remove('hidden'); }
        }
        const today = new Date();
        const tkey = function (d) { return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
        const hariIni = semua.some(function (r) {
            const d = new Date(r.waktu_scan || r.waktuScan || r.tanggal);
            return !isNaN(d) && tkey(d) === tkey(today);
        });
        set('sw-hari-ini', hariIni ? 'Sudah' : 'Belum');
        const dot = document.getElementById('sw-presensi-dot');
        const txt = document.getElementById('sw-presensi-status-text');
        if (dot) dot.className = 'w-2 h-2 rounded-full ' + (hariIni ? 'bg-emerald-500' : 'bg-amber-500');
        if (txt) txt.textContent = hariIni ? 'Presensi hari ini sudah tercatat. Terima kasih!' : 'Anda belum melakukan presensi hari ini.';
    } catch (e) {
        console.error('Gagal memperbarui status siswa:', e);
    }
}

// ===== EXPORT RIWAYAT SISWA (CSV, kompatibel Excel) =====
function exportRiwayatSiswa() {
    const tbody = document.getElementById('riwayat-body');
    if (!tbody) return;
    const rows = tbody.querySelectorAll('tr');
    if (rows.length === 0 || rows[0].querySelectorAll('td').length <= 1) {
        if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('Belum ada riwayat untuk diexport.', 'warning');
        return;
    }
    const heads = Array.prototype.map.call(document.querySelectorAll('#section-riwayat thead th'), function (th) { return th.textContent.trim(); });
    const out = [heads];
    rows.forEach(function (tr) {
        out.push(Array.prototype.map.call(tr.querySelectorAll('td'), function (td) { return td.textContent.trim(); }));
    });
    const csv = out.map(function (r) { return r.map(function (v) { return '"' + String(v).replace(/'"'/g, '""') + '"'; }).join(';'); }).join('\r\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'riwayat-presensi-siswa-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
}

// ===== SIDEBAR NAVIGATION & INTERACTION =====
function initSidebar() {
    const sb = document.getElementById('sidebar-siswa');
    const ov = document.getElementById('sidebar-overlay');
    const tg = document.getElementById('sidebar-toggle');
    const navItems = document.querySelectorAll('.nav-item');

    function open() {
        if (sb) sb.classList.remove('-translate-x-full');
        if (ov) ov.classList.remove('hidden');
    }
    function close() {
        if (sb) sb.classList.add('-translate-x-full');
        if (ov) ov.classList.add('hidden');
    }

    if (tg) tg.addEventListener('click', open);
    if (ov) ov.addEventListener('click', close);

    navItems.forEach(item => {
        item.addEventListener('click', function () {
            if (window.innerWidth < 1024) return;
            navItems.forEach(n => {
                n.classList.remove('bg-white/15', 'text-white', 'shadow-sm');
                n.classList.add('text-navy-100');
            });
            this.classList.add('bg-white/15', 'text-white', 'shadow-sm');
            this.classList.remove('text-navy-100');
        });
    });

    function applySiswaMobileView(viewKey) {
        const viewMap = {
            'beranda': 'siswa-ringkasan-cards',
            'area-presensi': 'area-presensi',
            'section-riwayat': 'section-riwayat',
            'section-pengajuan-izin': 'section-pengajuan-izin',
            'section-parkir': 'section-parkir',
            'panel-pengumuman': 'panel-pengumuman'
        };
        const targetId = viewMap[viewKey] || 'siswa-ringkasan-cards';
        Object.keys(viewMap).forEach(k => {
            const el = document.getElementById(viewMap[k]);
            if (el) el.classList.toggle('mupa-mobile-view-hidden', viewMap[k] !== targetId);
        });

        if (targetId === 'section-parkir') {
            setTimeout(() => {
                try {
                    if (gmap && window.google && window.google.maps && window.google.maps.event) {
                        window.google.maps.event.trigger(gmap, 'resize');
                        if (typeof syncSchoolMarkerAndCircle === 'function' && typeof getSchoolLocation === 'function') {
                            syncSchoolMarkerAndCircle(getSchoolLocation());
                        }
                    }
                } catch (e) { /* abaikan */ }
            }, 60);
        }
    }

    if (window.Layout && typeof window.Layout.initBottomNav === 'function') {
        window.Layout.initBottomNav({
            sidebarNavSelector: '#sidebar-siswa nav',
            sidebarSelector: '#sidebar-siswa',
            overlaySelector: '#sidebar-overlay',
            scrollContainerSelector: 'body[data-page="siswa"] .min-h-0.overflow-y-auto',
            defaultKey: 'beranda',
            activeClasses: ['bg-white/15', 'text-white', 'shadow-sm'],
            inactiveClasses: ['text-navy-100'],
            onApplyView: applySiswaMobileView
        });
    }

    const sbLogout = document.getElementById('sidebar-logout-btn');
    if (sbLogout) {
        sbLogout.addEventListener('click', async function () {
            const konfirmasi = confirm('Yakin ingin logout dari absensi?');
            if (!konfirmasi) return;
            try {
                await Auth.logout();
                window.location.href = '/';
            } catch (e) {
                console.error('Gagal logout:', e);
                if (window.UI && typeof window.UI.toast === 'function') window.UI.toast('Gagal logout. Silakan coba lagi.', 'error');
            }
        });
    }
}
