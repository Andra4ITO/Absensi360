-- ============================================================
-- Opsional / Disarankan: Tabel & RPC Atomik Rate Limiting untuk Edge Function identity-login
-- Catatan: JANGAN jalankan di produksi tanpa persetujuan.
-- ============================================================
create table if not exists public.identity_login_attempts (
  attempt_key text primary key,
  failed_count int not null default 0,
  first_failed_at timestamptz not null default now(),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.identity_login_attempts enable row level security;
-- Tanpa policy untuk anon/authenticated: hanya service_role di Edge Function yang dapat membaca/menulis.

-- Pencatatan kegagalan atomik berbasis INSERT ... ON CONFLICT DO UPDATE
-- untuk mencegah race condition pada request paralel.
create or replace function public.record_identity_login_failure(
  p_key text,
  p_max_attempts int default 5,
  p_window_ms bigint default 900000,
  p_lockout_ms bigint default 900000
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_window interval := (p_window_ms::text || ' milliseconds')::interval;
  v_lockout interval := (p_lockout_ms::text || ' milliseconds')::interval;
begin
  insert into public.identity_login_attempts (
    attempt_key, failed_count, first_failed_at, locked_until, updated_at
  )
  values (
    p_key,
    1,
    v_now,
    case when 1 >= p_max_attempts then v_now + v_lockout else null end,
    v_now
  )
  on conflict (attempt_key) do update set
    failed_count = case
      when (v_now - public.identity_login_attempts.first_failed_at) > v_window then 1
      else public.identity_login_attempts.failed_count + 1
    end,
    first_failed_at = case
      when (v_now - public.identity_login_attempts.first_failed_at) > v_window then v_now
      else public.identity_login_attempts.first_failed_at
    end,
    locked_until = case
      when (
        case
          when (v_now - public.identity_login_attempts.first_failed_at) > v_window then 1
          else public.identity_login_attempts.failed_count + 1
        end
      ) >= p_max_attempts then v_now + v_lockout
      else public.identity_login_attempts.locked_until
    end,
    updated_at = v_now;
end $$;

revoke all on function public.record_identity_login_failure(text, int, bigint, bigint) from public, anon, authenticated;
grant execute on function public.record_identity_login_failure(text, int, bigint, bigint) to service_role;
