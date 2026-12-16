// ============================================================
// Supabase Edge Function: auth-bridge
// ------------------------------------------------------------
// Menerbitkan Firebase Custom Token (RS256) untuk sesi login Supabase Auth.
// Berjalan di Deno runtime pada server Supabase (terisolasi dan aman).
//
// Keamanan:
//   - Menerima POST saja (mendukung OPTIONS untuk preflight CORS).
//   - Mengabaikan UID/role dari body request klien; selalu memverifikasi
//     Authorization Bearer token via callerClient.auth.getUser().
//   - Mengambil role dan status terverifikasi dari public.profiles via service_role.
//   - Menolak pengguna yang tidak berstatus 'aktif' atau di luar whitelist role.
//   - Private Key dibaca dari Secret FIREBASE_SERVICE_ACCOUNT (Deno.env).
//   - Tidak mencetak private key, token, atau informasi sensitif ke log stdout.
// ============================================================

import { createClient } from 'jsr:@supabase/supabase-js@2';
import * as jose from 'npm:jose@5.9.6';

// Domain aplikasi yang diizinkan untuk komunikasi CORS
const ALLOWED_ORIGIN_PATTERNS = [
  'https://ab360new.web.app',
  'https://ab360new.firebaseapp.com',
  'http://localhost:5000',
  'http://localhost:3000',
  'http://127.0.0.1:5000',
  'http://127.0.0.1:3000',
  'http://localhost:8080',
  'http://127.0.0.1:8080'
];

function getCorsHeaders(req: Request) {
  const origin = req.headers.get('Origin') || '';
  const isAllowed = ALLOWED_ORIGIN_PATTERNS.some((allowed) => {
    return origin === allowed || (origin.startsWith('http://localhost:') || origin.startsWith('http://127.0.0.1:'));
  });

  return {
    'Access-Control-Allow-Origin': isAllowed ? origin : ALLOWED_ORIGIN_PATTERNS[0],
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin'
  };
}

function jsonResponse(body: Record<string, unknown>, status = 200, corsHeaders: Record<string, string>) {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: {
      ...corsHeaders,
      'Content-Type': 'application/json'
    }
  });
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  // 1. Tangani preflight CORS OPTIONS
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  // 2. Hanya izinkan metode POST
  if (req.method !== 'POST') {
    return jsonResponse({ ok: false, message: 'Metode request tidak diizinkan. Hanya POST yang didukung.' }, 405, corsHeaders);
  }

  // 3. Verifikasi ketersediaan Environment Variables Supabase
  const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
  const SUPABASE_ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY');
  const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');

  if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
    console.error('[auth-bridge] Environment variable Supabase server tidak lengkap.');
    return jsonResponse({ ok: false, message: 'Konfigurasi server otentikasi belum lengkap.' }, 500, corsHeaders);
  }

  // 4. Validasi Header Authorization Bearer
  const authHeader = req.headers.get('Authorization') || '';
  if (!authHeader.startsWith('Bearer ')) {
    return jsonResponse({ ok: false, message: 'Header Authorization Bearer token wajib disertakan.' }, 401, corsHeaders);
  }

  try {
    // 5. Verifikasi identitas pengguna melalui Supabase Auth
    const callerClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } }
    });

    const { data: userData, error: userErr } = await callerClient.auth.getUser();
    if (userErr || !userData?.user) {
      return jsonResponse({ ok: false, message: 'Sesi login Supabase tidak valid atau telah kedaluwarsa.' }, 401, corsHeaders);
    }

    const callerUser = userData.user;

    // 6. Ambil data profil otoritatif dari tabel public.profiles via service_role client
    const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
    const { data: profile, error: profErr } = await adminClient
      .from('profiles')
      .select('id, nama, role, status, nis, kelas, jurusan')
      .eq('id', callerUser.id)
      .maybeSingle();

    if (profErr || !profile) {
      return jsonResponse({ ok: false, message: 'Profil pengguna tidak ditemukan pada sistem presensi.' }, 404, corsHeaders);
    }

    // 7. Validasi status akun (wajib 'aktif')
    if (profile.status !== 'aktif') {
      return jsonResponse({ ok: false, message: 'Akun Anda dinonaktifkan. Hubungi Admin/Kesiswaan.' }, 403, corsHeaders);
    }

    // 8. Validasi whitelist peran (role)
    const validRoles = ['admin', 'guru', 'siswa'];
    if (!profile.role || !validRoles.includes(profile.role)) {
      return jsonResponse({ ok: false, message: 'Role pengguna tidak valid atau tidak memiliki izin akses.' }, 403, corsHeaders);
    }

    // 9. Ambil dan validasi kredensial Firebase Service Account dari Secret
    const rawSecret = Deno.env.get('FIREBASE_SERVICE_ACCOUNT');
    if (!rawSecret) {
      console.error('[auth-bridge] Secret FIREBASE_SERVICE_ACCOUNT belum dikonfigurasi di Supabase Functions Secrets.');
      return jsonResponse({ ok: false, message: 'Kredensial jembatan Firebase belum dikonfigurasi di server.' }, 500, corsHeaders);
    }

    let serviceAccount: { client_email?: string; private_key?: string; project_id?: string };
    try {
      serviceAccount = JSON.parse(rawSecret);
    } catch (_err) {
      console.error('[auth-bridge] Gagal melakukan JSON parsing pada FIREBASE_SERVICE_ACCOUNT.');
      return jsonResponse({ ok: false, message: 'Format kredensial server tidak valid.' }, 500, corsHeaders);
    }

    if (!serviceAccount.client_email || !serviceAccount.private_key) {
      console.error('[auth-bridge] Bidang client_email atau private_key hilang dari Service Account.');
      return jsonResponse({ ok: false, message: 'Kredensial server tidak lengkap.' }, 500, corsHeaders);
    }

    // 10. Validasi kepemilikan project Firebase (wajib 'ab360new')
    if (serviceAccount.project_id !== 'ab360new') {
      console.error('[auth-bridge] Project ID Service Account tidak cocok. Diharapkan: ab360new, Didapat:', serviceAccount.project_id);
      return jsonResponse({ ok: false, message: 'Proyek Firebase tidak cocok dengan konfigurasi sistem.' }, 500, corsHeaders);
    }

    // 11. Normalisasi format Private Key PEM (menangani escaped newline \n)
    const pemKey = serviceAccount.private_key.includes('\\n')
      ? serviceAccount.private_key.replace(/\\n/g, '\n')
      : serviceAccount.private_key;

    // 12. Impor Private Key menggunakan jose PKCS#8
    const privateKey = await jose.importPKCS8(pemKey, 'RS256');

    // 13. Tanda tangani Firebase Custom Token sesuai standar resmi Google Identity Toolkit
    const now = Math.floor(Date.now() / 1000);
    const customToken = await new jose.SignJWT({
      uid: callerUser.id,
      claims: {
        role: profile.role,
        status: profile.status,
        nama: profile.nama || '',
        nis: profile.nis || null,
        kelas: profile.kelas || null,
        jurusan: profile.jurusan || null
      }
    })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(serviceAccount.client_email)
      .setSubject(serviceAccount.client_email)
      .setAudience('https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit')
      .setIssuedAt(now)
      .setExpirationTime(now + 3600) // Berlaku 1 jam
      .sign(privateKey);

    // 14. Berikan respons sukses dengan Custom Token dan metadata profil yang terverifikasi
    return jsonResponse(
      {
        ok: true,
        firebase_token: customToken,
        user: {
          uid: callerUser.id,
          email: callerUser.email,
          role: profile.role,
          status: profile.status,
          nama: profile.nama,
          kelas: profile.kelas || null,
          jurusan: profile.jurusan || null
        }
      },
      200,
      corsHeaders
    );
  } catch (err) {
    // Jangan mencetak kredensial atau stack trace internal ke log publik
    console.error('[auth-bridge] Terjadi kesalahan tak terduga:', (err as Error)?.message || 'Unknown error');
    return jsonResponse({ ok: false, message: 'Terjadi kesalahan internal saat menerbitkan token otentikasi.' }, 500, corsHeaders);
  }
});

