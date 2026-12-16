// Supabase Edge Function: admin-users
// ------------------------------------------------------------
// Membuat / menghapus akun autentikasi (auth.users) dengan AMAN.
// service_role key TIDAK pernah ada di frontend — hanya di sini (secret).
//
// PENTING: fungsi ini MEMVERIFIKASI pemanggil adalah admin aktif (via tabel
// profiles) sebelum melakukan apa pun. Role tidak dipercaya dari body.
// Akun admin DILINDUNGI secara permanen: tidak dapat dibuat maupun dihapus via API ini.
//
// Deploy:
//   supabase functions deploy admin-users
// Secret (otomatis tersedia di Edge Function, JANGAN di-set manual):
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY

import { createClient } from 'jsr:@supabase/supabase-js@2';

// Daftar ID Admin Utama yang dilindungi secara absolut
const PROTECTED_ADMIN_IDS = [
  'a1620c77-7f9d-4c11-87f5-dc73028a7818',
  'dae72987-2e7b-46b6-a861-950dedcd1daa',
];

// Helper CORS dinamis: mencocokkan Origin pemanggil (localhost, staging, prod)
function getCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('Origin') || '*';
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

function json(
  body: Record<string, unknown>,
  status: number = 200,
  corsHeaders: Record<string, string> = {}
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json',
    },
  });
}

function generateInternalSecretPassword(byteLen = 24): string {
  const bytes = new Uint8Array(byteLen);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  // 1) Tangani preflight OPTIONS SEGERA sebelum JWT / otentikasi / body parsing
  if (req.method === 'OPTIONS') {
    return new Response('ok', {
      status: 200,
      headers: corsHeaders,
    });
  }

  // 2) Validasi metode HTTP
  if (req.method !== 'POST') {
    return json({ ok: false, message: 'Method tidak diizinkan.' }, 405, corsHeaders);
  }

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
  const ANON = Deno.env.get('SUPABASE_ANON_KEY');
  const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!SUPABASE_URL || !ANON || !SERVICE) {
    return json({ ok: false, message: 'Konfigurasi server tidak lengkap.' }, 500, corsHeaders);
  }

  // 3) Verifikasi pemanggil dari JWT (Authorization header)
  const authHeader = req.headers.get('Authorization') || '';
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  const callerClient = createClient(SUPABASE_URL, ANON, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await (token ? callerClient.auth.getUser(token) : callerClient.auth.getUser());
  if (userErr || !userData?.user) {
    return json({ ok: false, message: 'Tidak terautentikasi: ' + ((userErr && userErr.message) || 'Sesi tidak valid.') }, 401, corsHeaders);
  }

  // 4) Pastikan pemanggil ADMIN AKTIF (dari tabel profiles, bukan dari body)
  const admin = createClient(SUPABASE_URL, SERVICE, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data: callerProfile } = await admin
    .from('profiles')
    .select('role, status')
    .eq('id', userData.user.id)
    .maybeSingle();

  if (!callerProfile || callerProfile.role !== 'admin' || callerProfile.status !== 'aktif') {
    return json({ ok: false, message: 'Akses ditolak: hanya admin aktif yang diizinkan.' }, 403, corsHeaders);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, message: 'Body JSON tidak valid.' }, 400, corsHeaders);
  }
  const action = body.action;

  try {
    if (action === 'create') {
      const rawPassword = body.password != null ? String(body.password) : '';
      const nama = String(body.nama || '').trim();

      // AUDIT KEAMANAN: Role 'admin' TIDAK DAPAT dibuat melalui API ini
      if (body.role === 'admin') {
        return json({ ok: false, message: 'Pembuatan akun admin tidak diizinkan melalui API ini.' }, 403, corsHeaders);
      }
      const role: 'guru' | 'siswa' | null = (body.role === 'guru' || body.role === 'siswa') ? body.role : null;
      if (!role) {
        return json({ ok: false, message: 'Role wajib dipilih (guru atau siswa).' }, 400, corsHeaders);
      }
      if (!nama) {
        return json({ ok: false, message: 'Nama lengkap wajib diisi.' }, 400, corsHeaders);
      }
      if (rawPassword && rawPassword.length < 6) {
        return json({ ok: false, message: 'Password minimal 6 karakter.' }, 400, corsHeaders);
      }
      // Password internal dibuat acak secara kriptografis di server (tidak pernah dikirim/ditampilkan ke browser)
      const internalPassword = rawPassword || generateInternalSecretPassword(24);

      const rawId = body.nis != null && String(body.nis).trim() !== ''
        ? body.nis
        : (body.nip != null && String(body.nip).trim() !== '' ? body.nip : body.username);
      const nis = rawId != null ? String(rawId).trim() : '';
      if (!nis) {
        return json({ ok: false, message: (role === 'guru' ? 'NIP' : 'NIS') + ' wajib diisi.' }, 400, corsHeaders);
      }

      const cleanId = nis.toLowerCase().replace(/[^a-z0-9._-]/g, '');
      if (!cleanId) {
        return json({ ok: false, message: (role === 'guru' ? 'NIP' : 'NIS') + ' harus mengandung huruf atau angka yang valid.' }, 400, corsHeaders);
      }
      const rawEmail = String(body.email || '').trim().toLowerCase();
      const emailDomain = (Deno.env.get('MUPA_EMAIL_DOMAIN') || 'mupa.local').trim().toLowerCase();
      const email = rawEmail && rawEmail.includes('@') ? rawEmail : `${cleanId}@${emailDomain}`;

      // Validasi data spesifik per role untuk menjamin konsistensi
      if (role === 'siswa') {
        const kelas = String(body.kelas || '').trim();
        const jurusan = String(body.jurusan || '').trim();
        if (!kelas || !jurusan) {
          return json({ ok: false, message: 'Kelas dan jurusan wajib dipilih untuk siswa.' }, 400, corsHeaders);
        }
      }

      if (role === 'guru') {
        const subjectIds = Array.isArray(body.subjectIds)
          ? body.subjectIds
          : (Array.isArray(body.subject_ids) ? body.subject_ids : []);
        if (subjectIds.length === 0) {
          return json({ ok: false, message: 'Minimal satu mata pelajaran wajib dipilih untuk guru.' }, 400, corsHeaders);
        }
      }

      // Validasi keunikan NIS/NIP di profiles sebelum membuat auth user (mencegah orphan auth user)
      const { data: existingNis } = await admin
        .from('profiles')
        .select('id')
        .eq('nis', nis)
        .maybeSingle();

      if (existingNis) {
        return json({ ok: false, message: (role === 'guru' ? 'NIP' : 'NIS') + ' sudah terdaftar pada pengguna lain.' }, 400, corsHeaders);
      }

      // Buat auth user (email confirmed agar langsung dapat digunakan)
      const { data: created, error: createErr } = await admin.auth.admin.createUser({
        email,
        password: internalPassword,
        email_confirm: true,
        user_metadata: { nama, role, nis },
      });
      if (createErr) {
        const msg = /already registered|already exists/i.test(createErr.message || '')
          ? 'Email/identitas tersebut sudah terdaftar.'
          : createErr.message;
        return json({ ok: false, message: msg }, 400, corsHeaders);
      }

      const uid = created.user.id;

      // Lengkapi profil secara atomik via upsert
      const patch: Record<string, unknown> = {
        id: uid,
        nama,
        role,
        nis,
        status: ['aktif', 'nonaktif'].includes(String(body.status)) ? String(body.status) : 'aktif',
      };
      if (role === 'siswa') {
        patch.kelas = String(body.kelas).trim();
        patch.jurusan = String(body.jurusan).trim();
      }
      if (role === 'guru') {
        patch.subject_ids = Array.isArray(body.subjectIds)
          ? body.subjectIds
          : (Array.isArray(body.subject_ids) ? body.subject_ids : []);
      }

      const { error: profErr } = await admin.from('profiles').upsert(patch);
      if (profErr) {
        // Rollback otomatis: hanya hapus auth user yang baru saja dibuat oleh request ini
        if (uid && !PROTECTED_ADMIN_IDS.includes(uid)) {
          await admin.auth.admin.deleteUser(uid);
        }
        const errMsg = /unique|duplicate/i.test(profErr.message || '')
          ? 'NIS/NIP sudah digunakan.'
          : profErr.message;
        return json({ ok: false, message: 'Gagal menyimpan profil: ' + errMsg }, 400, corsHeaders);
      }

      return json({ ok: true, userId: uid }, 200, corsHeaders);
    }

    if (action === 'delete') {
      const userId = String(body.userId || '').trim();
      if (!userId) return json({ ok: false, message: 'userId wajib diisi.' }, 400, corsHeaders);

      // AUDIT KEAMANAN: Tidak dapat menghapus akun sendiri
      if (userId === userData.user.id) {
        return json({ ok: false, message: 'Tidak dapat menghapus akun sendiri.' }, 400, corsHeaders);
      }

      // AUDIT KEAMANAN: Proteksi akun admin utama yang ditentukan
      if (PROTECTED_ADMIN_IDS.includes(userId)) {
        return json({ ok: false, message: 'Akun admin utama dilindungi dan tidak dapat dihapus.' }, 403, corsHeaders);
      }

      // AUDIT KEAMANAN: Verifikasi role target dari profiles (role admin tidak bisa dihapus lewat API ini)
      const { data: targetProfile } = await admin
        .from('profiles')
        .select('role')
        .eq('id', userId)
        .maybeSingle();

      if (targetProfile) {
        if (targetProfile.role === 'admin') {
          return json({ ok: false, message: 'Akun dengan role admin tidak dapat dihapus melalui API ini.' }, 403, corsHeaders);
        }
      } else {
        // Fallback jika baris profil tidak ditemukan: periksa role di auth.users
        const { data: authTarget, error: authTargetErr } = await admin.auth.admin.getUserById(userId);
        if (authTargetErr || !authTarget?.user) {
          return json({ ok: false, message: 'Pengguna tidak ditemukan.' }, 404, corsHeaders);
        }
        if (authTarget?.user?.user_metadata?.role === 'admin' || authTarget?.user?.app_metadata?.role === 'admin') {
          return json({ ok: false, message: 'Akun dengan role admin tidak dapat dihapus melalui API ini.' }, 403, corsHeaders);
        }
      }

      const { error: delErr } = await admin.auth.admin.deleteUser(userId);
      if (delErr) return json({ ok: false, message: delErr.message }, 400, corsHeaders);
      return json({ ok: true }, 200, corsHeaders);
    }

    return json({ ok: false, message: 'action tidak dikenal.' }, 400, corsHeaders);
  } catch (e) {
    const err = e as Error;
    return json({ ok: false, message: (err && err.message) || 'Terjadi kesalahan server.' }, 500, corsHeaders);
  }
});
