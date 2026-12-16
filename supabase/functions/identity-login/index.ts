// Supabase Edge Function: identity-login
// ------------------------------------------------------------
// Autentikasi passwordless khusus Siswa & Guru berdasarkan:
//   - role: 'siswa' | 'guru' (Admin DITOLAK)
//   - nama: Nama Lengkap (pencocokan persis setelah normalisasi spasi & huruf besar/kecil)
//   - nis : NIS (siswa) atau NIP (guru)
//
// Keamanan:
//   - SUPABASE_SERVICE_ROLE_KEY hanya dipakai di sisi server.
//   - Rate limiting server-side (tabel identity_login_attempts bila tersedia + memori isolate).
//   - Tidak membocorkan apakah NIS/NIP terdaftar atau tidak.
//   - Menerbitkan sesi Supabase Auth resmi via generateLink('magiclink') + verifyOtp('magiclink')
//     di dalam server tanpa mengirim hashed_token/action_link ke klien dan tanpa mengubah
//     password/email/UID akun lama.
//
// Deploy (setelah persetujuan produksi):
//   supabase functions deploy identity-login --no-verify-jwt

import { createClient } from 'jsr:@supabase/supabase-js@2';

const PROTECTED_ADMIN_IDS = [
  'a1620c77-7f9d-4c11-87f5-dc73028a7818',
  'dae72987-2e7b-46b6-a861-950dedcd1daa',
];

const IDENTITY_MAX_ATTEMPTS = 5;
const IP_MAX_ATTEMPTS = 20;
const WINDOW_MS = 15 * 60 * 1000;
const LOCKOUT_MS = 15 * 60 * 1000;

interface RateEntry {
  failedCount: number;
  firstFailedAt: number;
  lockedUntil: number;
}

const memoryLimiter = new Map<string, RateEntry>();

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

// Normalisasi nama hanya untuk spasi berlebih (awal/akhir/tengah) & huruf besar/kecil.
function normalizeName(v: unknown): string {
  return String(v == null ? '' : v)
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function normalizeIdentifier(v: unknown): string {
  return String(v == null ? '' : v).trim();
}

async function sha256Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function getClientIp(req: Request): string {
  // Prioritaskan header proxy tepercaya yang ditimpa edge gateway sebelum x-forwarded-for
  const trusted =
    req.headers.get('cf-connecting-ip') ||
    req.headers.get('x-real-ip');
  if (trusted && trusted.trim()) return trusted.trim();
  const fwd = req.headers.get('x-forwarded-for') || '';
  if (fwd) return fwd.split(',')[0].trim();
  return 'unknown';
}

function checkMemoryLimit(key: string, maxAttempts: number, now: number): { blocked: boolean; retryAfterSec: number } {
  const entry = memoryLimiter.get(key);
  if (!entry) return { blocked: false, retryAfterSec: 0 };
  if (entry.lockedUntil > now) {
    return { blocked: true, retryAfterSec: Math.max(1, Math.ceil((entry.lockedUntil - now) / 1000)) };
  }
  if (now - entry.firstFailedAt > WINDOW_MS) {
    memoryLimiter.delete(key);
    return { blocked: false, retryAfterSec: 0 };
  }
  if (entry.failedCount >= maxAttempts) {
    entry.lockedUntil = now + LOCKOUT_MS;
    memoryLimiter.set(key, entry);
    return { blocked: true, retryAfterSec: Math.ceil(LOCKOUT_MS / 1000) };
  }
  return { blocked: false, retryAfterSec: 0 };
}

function recordMemoryFailure(key: string, maxAttempts: number, now: number) {
  const existing = memoryLimiter.get(key);
  if (!existing || now - existing.firstFailedAt > WINDOW_MS) {
    memoryLimiter.set(key, { failedCount: 1, firstFailedAt: now, lockedUntil: 0 });
    return;
  }
  const nextCount = existing.failedCount + 1;
  const lockedUntil = nextCount >= maxAttempts ? now + LOCKOUT_MS : existing.lockedUntil;
  memoryLimiter.set(key, {
    failedCount: nextCount,
    firstFailedAt: existing.firstFailedAt,
    lockedUntil,
  });
}

async function checkDbLimit(
  // deno-lint-ignore no-explicit-any
  admin: any,
  key: string,
  maxAttempts: number,
  now: number
): Promise<{ supported: boolean; blocked: boolean; retryAfterSec: number }> {
  try {
    const { data, error } = await admin
      .from('identity_login_attempts')
      .select('failed_count, first_failed_at, locked_until')
      .eq('attempt_key', key)
      .maybeSingle();

    if (error) {
      // Jika tabel opsional belum ada, gunakan in-memory limiter tanpa gagal
      return { supported: false, blocked: false, retryAfterSec: 0 };
    }
    if (!data) return { supported: true, blocked: false, retryAfterSec: 0 };

    const lockedMs = data.locked_until ? new Date(data.locked_until).getTime() : 0;
    if (lockedMs > now) {
      return {
        supported: true,
        blocked: true,
        retryAfterSec: Math.max(1, Math.ceil((lockedMs - now) / 1000)),
      };
    }

    const firstMs = data.first_failed_at ? new Date(data.first_failed_at).getTime() : 0;
    if (firstMs && now - firstMs <= WINDOW_MS && Number(data.failed_count || 0) >= maxAttempts && !lockedMs) {
      return {
        supported: true,
        blocked: true,
        retryAfterSec: Math.ceil(LOCKOUT_MS / 1000),
      };
    }

    return { supported: true, blocked: false, retryAfterSec: 0 };
  } catch {
    return { supported: false, blocked: false, retryAfterSec: 0 };
  }
}

async function recordDbFailure(
  // deno-lint-ignore no-explicit-any
  admin: any,
  key: string,
  maxAttempts: number,
  now: number
) {
  try {
    // Gunakan RPC atomik bila tersedia agar bebas race condition pada request paralel
    if (typeof admin.rpc === 'function') {
      const rpcRes = await admin.rpc('record_identity_login_failure', {
        p_key: key,
        p_max_attempts: maxAttempts,
        p_window_ms: WINDOW_MS,
        p_lockout_ms: LOCKOUT_MS,
      });
      if (!rpcRes.error) return;
    }

    const { data, error } = await admin
      .from('identity_login_attempts')
      .select('failed_count, first_failed_at')
      .eq('attempt_key', key)
      .maybeSingle();
    if (error) return;

    const firstMs = data && data.first_failed_at ? new Date(data.first_failed_at).getTime() : 0;
    const isExpiredWindow = !data || !firstMs || now - firstMs > WINDOW_MS;
    const nextCount = isExpiredWindow ? 1 : Number(data.failed_count || 0) + 1;
    const firstIso = isExpiredWindow ? new Date(now).toISOString() : data.first_failed_at;
    const lockedUntil = nextCount >= maxAttempts ? new Date(now + LOCKOUT_MS).toISOString() : null;

    await admin.from('identity_login_attempts').upsert({
      attempt_key: key,
      failed_count: nextCount,
      first_failed_at: firstIso,
      locked_until: lockedUntil,
      updated_at: new Date(now).toISOString(),
    });
  } catch {
    /* abaikan bila tabel opsional belum dibuat */
  }
}

async function clearFailure(
  // deno-lint-ignore no-explicit-any
  admin: any,
  key: string
) {
  memoryLimiter.delete(key);
  try {
    await admin.from('identity_login_attempts').delete().eq('attempt_key', key);
  } catch {
    /* abaikan */
  }
}

Deno.serve(async (req: Request) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: corsHeaders });
  }

  if (req.method !== 'POST') {
    return json({ ok: false, message: 'Method tidak diizinkan.' }, 405, corsHeaders);
  }

  const SUPABASE_URL = Deno.env.get('SUPABASE_URL');
  const ANON = Deno.env.get('SUPABASE_ANON_KEY');
  const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!SUPABASE_URL || !ANON || !SERVICE) {
    return json({ ok: false, message: 'Konfigurasi server tidak lengkap.' }, 500, corsHeaders);
  }

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ ok: false, message: 'Body JSON tidak valid.' }, 400, corsHeaders);
  }

  const rawRole = String(body.role || '').trim().toLowerCase();
  if (rawRole === 'admin') {
    return json(
      { ok: false, message: 'Login Admin wajib menggunakan username dan password.' },
      403,
      corsHeaders
    );
  }
  if (rawRole !== 'siswa' && rawRole !== 'guru') {
    return json({ ok: false, message: 'Role login tidak valid. Pilih Siswa atau Guru.' }, 400, corsHeaders);
  }
  const expectedRole: 'siswa' | 'guru' = rawRole;

  const namaInput = normalizeName(body.nama);
  const nisInput = normalizeIdentifier(body.nis);
  const idLabel = expectedRole === 'guru' ? 'NIP' : 'NIS';

  if (!namaInput) {
    return json({ ok: false, message: 'Nama lengkap wajib diisi.' }, 400, corsHeaders);
  }
  if (!nisInput) {
    return json({ ok: false, message: idLabel + ' wajib diisi.' }, 400, corsHeaders);
  }

  const admin = createClient(SUPABASE_URL, SERVICE, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const anonClient = createClient(SUPABASE_URL, ANON, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  const now = Date.now();
  const ipHash = await sha256Hex(getClientIp(req));
  const idHash = await sha256Hex(expectedRole + ':' + nisInput.toLowerCase());
  const ipKey = 'ip:' + ipHash;
  const idKey = 'id:' + idHash;

  // 1) Cek rate limit server-side (in-memory + DB opsional)
  const memIp = checkMemoryLimit(ipKey, IP_MAX_ATTEMPTS, now);
  const memId = checkMemoryLimit(idKey, IDENTITY_MAX_ATTEMPTS, now);
  const dbIp = await checkDbLimit(admin, ipKey, IP_MAX_ATTEMPTS, now);
  const dbId = await checkDbLimit(admin, idKey, IDENTITY_MAX_ATTEMPTS, now);

  const retrySec = Math.max(
    memIp.blocked ? memIp.retryAfterSec : 0,
    memId.blocked ? memId.retryAfterSec : 0,
    dbIp.blocked ? dbIp.retryAfterSec : 0,
    dbId.blocked ? dbId.retryAfterSec : 0
  );
  if (retrySec > 0) {
    const retryMin = Math.max(1, Math.ceil(retrySec / 60));
    return json(
      {
        ok: false,
        message: 'Terlalu banyak percobaan login gagal. Coba lagi dalam ' + retryMin + ' menit.',
      },
      429,
      corsHeaders
    );
  }

  const genericMismatchMsg = 'Nama lengkap atau ' + idLabel + ' tidak sesuai.';

  async function failWithRateLimit(msg: string, status: number) {
    recordMemoryFailure(ipKey, IP_MAX_ATTEMPTS, now);
    recordMemoryFailure(idKey, IDENTITY_MAX_ATTEMPTS, now);
    await Promise.all([
      recordDbFailure(admin, ipKey, IP_MAX_ATTEMPTS, now),
      recordDbFailure(admin, idKey, IDENTITY_MAX_ATTEMPTS, now),
    ]);
    return json({ ok: false, message: msg }, status, corsHeaders);
  }

  try {
    // 2) Cari profil berdasar NIS/NIP (exact match pada nis, tanpa pencarian nama sebagian)
    const { data: profile, error: profErr } = await admin
      .from('profiles')
      .select('id, role, status, nama, nis')
      .eq('nis', nisInput)
      .maybeSingle();

    if (profErr) {
      return json({ ok: false, message: 'Gagal memverifikasi data pengguna.' }, 500, corsHeaders);
    }

    // 3) Validasi keberadaan profil, larangan Admin, kecocokan role, dan kecocokan nama persis
    if (
      !profile ||
      profile.role === 'admin' ||
      PROTECTED_ADMIN_IDS.includes(profile.id) ||
      profile.role !== expectedRole ||
      normalizeName(profile.nama) !== namaInput
    ) {
      return await failWithRateLimit(genericMismatchMsg, 401);
    }

    // 4) Periksa status akun aktif
    if (profile.status !== 'aktif') {
      return await failWithRateLimit('Akun Anda tidak aktif. Hubungi Admin/Kesiswaan.', 403);
    }

    // 5) Ambil email akun auth asli tanpa mengubah email/password/UID lama
    const { data: authUserData, error: authUserErr } = await admin.auth.admin.getUserById(profile.id);
    const email = authUserData?.user?.email;
    if (authUserErr || !email) {
      return json({ ok: false, message: 'Akun autentikasi pengguna tidak valid. Hubungi Admin.' }, 500, corsHeaders);
    }

    // 6) Terbitkan magiclink di server lalu tukar langsung dengan verifyOtp -> sesi resmi Supabase
    const { data: linkData, error: linkErr } = await admin.auth.admin.generateLink({
      type: 'magiclink',
      email,
    });
    const hashedToken = linkData?.properties?.hashed_token;
    if (linkErr || !hashedToken) {
      return json({ ok: false, message: 'Gagal membuat sesi autentikasi.' }, 500, corsHeaders);
    }

    const { data: otpData, error: otpErr } = await anonClient.auth.verifyOtp({
      token_hash: hashedToken,
      type: 'magiclink',
    });
    const sessionUserId = otpData?.user?.id || otpData?.session?.user?.id;
    if (
      otpErr ||
      !otpData?.session?.access_token ||
      !otpData?.session?.refresh_token ||
      !sessionUserId ||
      sessionUserId !== profile.id
    ) {
      return json({ ok: false, message: 'Gagal mengaktifkan sesi login yang valid.' }, 500, corsHeaders);
    }

    // Reset pencatatan kegagalan identitas setelah berhasil login
    await clearFailure(admin, idKey);

    return json(
      {
        ok: true,
        session: {
          access_token: otpData.session.access_token,
          refresh_token: otpData.session.refresh_token,
          expires_in: otpData.session.expires_in,
          token_type: otpData.session.token_type,
        },
        user: {
          id: profile.id,
          role: profile.role,
          nama: profile.nama,
          nis: profile.nis,
        },
      },
      200,
      corsHeaders
    );
  } catch (err) {
    const e = err as Error;
    console.error('[identity-login] Error internal:', (e && e.message) || 'Unknown error');
    return json({ ok: false, message: 'Terjadi kesalahan server saat login.' }, 500, corsHeaders);
  }
});
