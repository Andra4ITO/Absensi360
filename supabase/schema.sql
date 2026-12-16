-- ============================================================
-- Sistem Presensi Digital MUPA — Skema Database Supabase (Postgres)
-- Sekolah: SMKS Muhammadiyah Pakem
-- ------------------------------------------------------------
-- CARA PAKAI: Supabase Dashboard -> SQL Editor -> New query,
-- tempel SELURUH isi file ini -> Run. Jalankan SEKALI.
--
-- Arsip historis (referensi saja): Firebase project dataabsen-aa6db.
-- Keputusan aktif: Supabase Auth + Postgres + RLS.
--
-- KEAMANAN:
--   - service_role key TIDAK dipakai di frontend (hanya Edge Function).
--   - Pembuatan/hapus akun auth HANYA lewat Edge Function (admin terverifikasi).
--   - Submit presensi lewat RPC submit_presensi (SECURITY DEFINER) yang
--     memvalidasi token, status sesi, kedaluwarsa, kelas, cegah duplikat.
--   - Anti Privilege Escalation: role 'admin' tidak dapat diperoleh dari
--     raw_user_meta_data, trigger, ataupun update langsung oleh pengguna.
-- ============================================================

create extension if not exists "pgcrypto";

-- ============================================================
-- 1) ENUM & HELPER
-- ============================================================
do $$ begin
  create type user_role as enum ('admin','guru','siswa');
exception when duplicate_object then null; end $$;

do $$ begin
  create type user_status as enum ('aktif','nonaktif');
exception when duplicate_object then null; end $$;

create or replace function public.current_uid()
returns uuid language sql stable as $$ select auth.uid(); $$;

create or replace function public.current_role()
returns text language sql stable security definer set search_path = public as $$
  select role::text from public.profiles where id = auth.uid();
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce(
    (current_user = 'postgres')
    or (current_setting('request.jwt.claim.role', true) = 'service_role')
    or (auth.role() = 'service_role')
    or ((select role from public.profiles where id = auth.uid()) = 'admin'),
    false
  );
$$;

create or replace function public.is_guru()
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select role from public.profiles where id = auth.uid()) = 'guru', false);
$$;

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

grant execute on function public.current_uid() to authenticated;
grant execute on function public.current_role() to authenticated;
grant execute on function public.is_admin() to authenticated;
grant execute on function public.is_guru() to authenticated;

-- ============================================================
-- 2) PROFILES (identitas + role). 1 baris per auth.users.
--    id = auth.users.id (uid). role & status = sumber otoritas.
-- ============================================================
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role user_role not null default 'siswa',
  nama text not null,
  nis text unique,                -- NIS siswa / NIP guru (teks, unik)
  kelas text,                     -- kelas siswa (mis. "X RPL 1")
  jurusan text,
  subject_ids text[] default '{}',-- mapel yang diampu guru
  status user_status not null default 'aktif',
  photo_url text,                 -- foto profil (URL Storage / data URL fallback)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists idx_profiles_role on public.profiles(role);
create index if not exists idx_profiles_nis on public.profiles(nis);

drop trigger if exists trg_profiles_touch on public.profiles;
create trigger trg_profiles_touch before update on public.profiles
for each row execute function public.touch_updated_at();

-- TRIGGER KEAMANAN: Cegah eskalasi hak akses (role, status, nis tidak dapat diubah non-admin)
create or replace function public.protect_profile_fields()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then
    new.role := old.role;
    new.status := old.status;
    new.nis := old.nis;
  end if;
  return new;
end $$;

drop trigger if exists trg_protect_profile_fields on public.profiles;
create trigger trg_protect_profile_fields before update on public.profiles
for each row execute function public.protect_profile_fields();

-- Saat user auth baru dibuat (Edge Function, service role), buat profil default.
-- ATURAN KETAT: Role 'admin' TIDAK PERNAH diizinkan dibuat dari raw_user_meta_data!
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role public.user_role := 'siswa';
begin
  if (new.raw_user_meta_data->>'role') = 'guru' then
    v_role := 'guru';
  else
    v_role := 'siswa';
  end if;

  insert into public.profiles (id, role, nama, nis)
  values (
    new.id,
    v_role,
    coalesce(new.raw_user_meta_data->>'nama', split_part(new.email,'@',1)),
    nullif(new.raw_user_meta_data->>'nis','')
  )
  on conflict (id) do nothing;
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- ============================================================
-- 3) KELAS, JURUSAN, MATA PELAJARAN
-- ============================================================
create table if not exists public.kelas (
  id text primary key,
  nama text not null,
  tingkat text,
  jurusan text,
  rombel int,
  created_at timestamptz not null default now()
);

create table if not exists public.jurusan (
  kode text primary key,
  nama text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.mapel (
  id text primary key,
  kode text,
  nama text not null,
  jurusan text,
  created_at timestamptz not null default now()
);

-- ============================================================
-- 4) SESI PRESENSI (QR). Dibuat guru. Token unik + kedaluwarsa.
-- ============================================================
create table if not exists public.attendance_sessions (
  id text primary key,
  token text not null unique,
  guru_id uuid not null references public.profiles(id) on delete cascade,
  guru_nama text,
  mapel_id text references public.mapel(id) on delete set null,
  mapel_nama text,
  kelas_id text references public.kelas(id) on delete set null,
  kelas_nama text,
  jurusan text,
  tanggal date not null,
  durasi_menit int not null default 10,
  status text not null default 'aktif' check (status in ('aktif','ditutup','expired')),
  dibuka_pada timestamptz not null default now(),
  expires_at timestamptz not null,
  ditutup_pada timestamptz,
  jumlah_hadir int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists idx_sesi_token on public.attendance_sessions(token);
create index if not exists idx_sesi_guru on public.attendance_sessions(guru_id);
create index if not exists idx_sesi_tanggal on public.attendance_sessions(tanggal);
create index if not exists idx_sesi_status on public.attendance_sessions(status);

-- ============================================================
-- 5) RECORD PRESENSI. Relasi ke sesi & siswa. Cegah duplikat.
-- ============================================================
create table if not exists public.attendance_records (
  id text primary key,
  sesi_id text not null references public.attendance_sessions(id) on delete cascade,
  siswa_id uuid not null references public.profiles(id) on delete cascade,
  siswa_nama text,
  siswa_nis text,
  kelas_id text,
  kelas_nama text,
  jurusan text,
  mapel_id text,
  mapel_nama text,
  status text not null default 'hadir' check (status in ('hadir','izin','sakit','alpa','terlambat')),
  method text not null default 'qr',
  tanggal date not null,
  jam time,
  waktu_scan timestamptz not null default now(),
  catatan text,
  created_at timestamptz not null default now(),
  unique (sesi_id, siswa_id)
);
create index if not exists idx_rec_sesi on public.attendance_records(sesi_id);
create index if not exists idx_rec_siswa on public.attendance_records(siswa_id);
create index if not exists idx_rec_tanggal on public.attendance_records(tanggal);
create index if not exists idx_rec_kelas on public.attendance_records(kelas_id);

-- ============================================================
-- 6) TIKET PARKIR DIGITAL
-- ============================================================
create table if not exists public.parking_tickets (
  id text primary key,
  nomor_tiket text not null unique,
  siswa_id uuid references public.profiles(id) on delete set null,
  siswa_nama text,
  nis text,
  plat_nomor text,
  waktu_masuk timestamptz not null default now(),
  waktu_keluar timestamptz,
  status text not null default 'PARKIR' check (status in ('PARKIR','SUDAH KELUAR')),
  catatan text,
  created_at timestamptz not null default now()
);
create index if not exists idx_parkir_siswa on public.parking_tickets(siswa_id);
create index if not exists idx_parkir_status on public.parking_tickets(status);

-- ============================================================
-- 7) PENGATURAN SEKOLAH (satu baris)
-- ============================================================
create table if not exists public.settings (
  id text primary key default 'school',
  nama_sekolah text,
  school_lat double precision,
  school_lng double precision,
  parking_radius_m int default 100,
  jam_masuk time default '07:00',
  qr_duration_default int default 10,
  updated_at timestamptz not null default now()
);
insert into public.settings (id, nama_sekolah, school_lat, school_lng, parking_radius_m, jam_masuk, qr_duration_default)
values ('school','SMKS Muhammadiyah Pakem', -7.663035, 110.4143683, 100, '07:00', 10)
on conflict (id) do nothing;

-- ============================================================
-- 8) LOG AKTIVITAS
-- ============================================================
create table if not exists public.activity_log (
  id text primary key,
  actor_id uuid,
  actor_nama text,
  aksi text not null,
  detail text,
  created_at timestamptz not null default now()
);
create index if not exists idx_log_created on public.activity_log(created_at desc);

-- ============================================================
-- 9) ROW LEVEL SECURITY (RLS)
--   Otoritas role dari public.profiles (bukan input browser).
--   - profiles: baca diri sendiri; admin kelola semua.
--   - kelas/jurusan/mapel/settings: semua auth BACA; admin TULIS.
--   - sesi: guru kelola miliknya; siswa baca sesi kelasnya; admin semua.
--   - record: siswa baca miliknya; guru baca record sesi miliknya; admin semua.
--            TULIS record HANYA via RPC submit_presensi.
--   - parkir: siswa kelola miliknya; admin semua.
--   - activity_log: admin baca; TULIS via RPC log_activity.
-- ============================================================
alter table public.profiles enable row level security;
alter table public.kelas enable row level security;
alter table public.jurusan enable row level security;
alter table public.mapel enable row level security;
alter table public.attendance_sessions enable row level security;
alter table public.attendance_records enable row level security;
alter table public.parking_tickets enable row level security;
alter table public.settings enable row level security;
alter table public.activity_log enable row level security;

-- ---------- profiles ----------
drop policy if exists p_profiles_select on public.profiles;
create policy p_profiles_select on public.profiles for select
  using ( id = auth.uid() or public.is_admin() );

drop policy if exists p_profiles_update_self on public.profiles;
create policy p_profiles_update_self on public.profiles for update
  using ( id = auth.uid() ) 
  with check ( 
    id = auth.uid() 
    and role = (select p.role from public.profiles p where p.id = auth.uid())
    and status = (select p.status from public.profiles p where p.id = auth.uid())
  );

drop policy if exists p_profiles_admin_all on public.profiles;
create policy p_profiles_admin_all on public.profiles for all
  using ( public.is_admin() ) with check ( public.is_admin() );

-- ---------- kelas / jurusan / mapel ----------
drop policy if exists p_kelas_read on public.kelas;
create policy p_kelas_read on public.kelas for select using ( auth.uid() is not null );
drop policy if exists p_kelas_write on public.kelas;
create policy p_kelas_write on public.kelas for all using ( public.is_admin() ) with check ( public.is_admin() );

drop policy if exists p_jurusan_read on public.jurusan;
create policy p_jurusan_read on public.jurusan for select using ( auth.uid() is not null );
drop policy if exists p_jurusan_write on public.jurusan;
create policy p_jurusan_write on public.jurusan for all using ( public.is_admin() ) with check ( public.is_admin() );

drop policy if exists p_mapel_read on public.mapel;
create policy p_mapel_read on public.mapel for select using ( auth.uid() is not null );
drop policy if exists p_mapel_write on public.mapel;
create policy p_mapel_write on public.mapel for all using ( public.is_admin() ) with check ( public.is_admin() );

-- ---------- settings ----------
drop policy if exists p_settings_read on public.settings;
create policy p_settings_read on public.settings for select using ( auth.uid() is not null );
drop policy if exists p_settings_write on public.settings;
create policy p_settings_write on public.settings for all using ( public.is_admin() ) with check ( public.is_admin() );

-- ---------- attendance_sessions ----------
drop policy if exists p_sesi_guru on public.attendance_sessions;
create policy p_sesi_guru on public.attendance_sessions for all
  using ( guru_id = auth.uid() or public.is_admin() )
  with check ( guru_id = auth.uid() or public.is_admin() );
drop policy if exists p_sesi_siswa_read on public.attendance_sessions;
create policy p_sesi_siswa_read on public.attendance_sessions for select
  using (
    public.current_role() = 'siswa'
    and exists (
      select 1 from public.profiles pr
      where pr.id = auth.uid() and pr.kelas = attendance_sessions.kelas_nama
    )
  );

-- ---------- attendance_records ----------
-- TANPA policy insert/update/delete untuk user biasa (hanya via RPC).
drop policy if exists p_rec_read on public.attendance_records;
create policy p_rec_read on public.attendance_records for select
  using (
    siswa_id = auth.uid()
    or public.is_admin()
    or exists ( select 1 from public.attendance_sessions s
                where s.id = attendance_records.sesi_id and s.guru_id = auth.uid() )
  );

-- ---------- parking_tickets ----------
drop policy if exists p_parkir_self on public.parking_tickets;
create policy p_parkir_self on public.parking_tickets for all
  using ( siswa_id = auth.uid() or public.is_admin() )
  with check ( siswa_id = auth.uid() or public.is_admin() );

-- ---------- activity_log ----------
drop policy if exists p_log_read on public.activity_log;
create policy p_log_read on public.activity_log for select using ( public.is_admin() );

-- ============================================================
-- 10) RPC SECURITY DEFINER — penulisan aman yang divalidasi di DB.
-- ============================================================

-- Submit presensi via token QR. Validasi menyeluruh di sisi database:
--   siswa auth & profil sendiri; token ada; sesi 'aktif'; belum expired;
--   kelas siswa == kelas sesi; cegah duplikat (unique sesi_id, siswa_id).
create or replace function public.submit_presensi(p_token text)
returns json language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_sesi public.attendance_sessions%rowtype;
  v_rec_id text;
  v_tanggal date;
  v_jam time;
begin
  if v_uid is null then
    return json_build_object('ok', false, 'message', 'Anda belum login.');
  end if;
  select * into v_profile from public.profiles where id = v_uid;
  if not found then
    return json_build_object('ok', false, 'message', 'Profil tidak ditemukan.');
  end if;
  if v_profile.role <> 'siswa' then
    return json_build_object('ok', false, 'message', 'Hanya siswa yang dapat melakukan presensi.');
  end if;
  if v_profile.status <> 'aktif' then
    return json_build_object('ok', false, 'message', 'Akun Anda tidak aktif.');
  end if;

  select * into v_sesi from public.attendance_sessions where token = p_token;
  if not found then
    return json_build_object('ok', false, 'message', 'QR tidak dikenali.');
  end if;
  if v_sesi.status <> 'aktif' then
    return json_build_object('ok', false, 'message', 'Sesi presensi tidak aktif (' || v_sesi.status || ').');
  end if;
  if now() > v_sesi.expires_at then
    update public.attendance_sessions set status = 'expired' where id = v_sesi.id and status = 'aktif';
    return json_build_object('ok', false, 'message', 'QR sudah kedaluwarsa.');
  end if;

  if v_sesi.kelas_nama is not null and v_profile.kelas is not null
     and upper(trim(v_profile.kelas)) <> upper(trim(v_sesi.kelas_nama)) then
    return json_build_object('ok', false, 'message', 'Anda bukan siswa kelas ' || v_sesi.kelas_nama || '.');
  end if;

  if exists (select 1 from public.attendance_records
             where sesi_id = v_sesi.id and siswa_id = v_uid) then
    return json_build_object('ok', false, 'duplicated', true,
      'message', 'Anda sudah melakukan presensi untuk sesi ini.');
  end if;

  v_tanggal := (now() at time zone 'Asia/Jakarta')::date;
  v_jam := (now() at time zone 'Asia/Jakarta')::time;
  v_rec_id := 'ATT-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text), 1, 4);

  insert into public.attendance_records
    (id, sesi_id, siswa_id, siswa_nama, siswa_nis, kelas_id, kelas_nama, jurusan,
     mapel_id, mapel_nama, status, method, tanggal, jam, waktu_scan)
  values
    (v_rec_id, v_sesi.id, v_uid, v_profile.nama, v_profile.nis, v_sesi.kelas_id, v_sesi.kelas_nama,
     coalesce(v_profile.jurusan, v_sesi.jurusan), v_sesi.mapel_id, v_sesi.mapel_nama,
     'hadir', 'qr', v_tanggal, v_jam, now());

  update public.attendance_sessions set jumlah_hadir = jumlah_hadir + 1 where id = v_sesi.id;

  return json_build_object('ok', true, 'status', 'hadir',
    'message', 'Presensi berhasil tercatat.',
    'record', json_build_object('id', v_rec_id, 'tanggal', v_tanggal, 'jam', v_jam));
end $$;

-- Catat log aktivitas.
create or replace function public.log_activity(p_aksi text, p_detail text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_nama text;
begin
  if v_uid is null then return; end if;
  select nama into v_nama from public.profiles where id = v_uid;
  insert into public.activity_log (id, actor_id, actor_nama, aksi, detail)
  values ('LOG-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || substr(md5(random()::text),1,4),
          v_uid, coalesce(v_nama,'-'), p_aksi, p_detail);
end $$;

-- Daftar siswa yang sudah absen pada sebuah sesi (dashboard guru/admin).
create or replace function public.get_session_attendees(p_sesi_id text)
returns setof public.attendance_records language plpgsql security definer set search_path = public as $$
declare
  v_sesi public.attendance_sessions%rowtype;
begin
  select * into v_sesi from public.attendance_sessions where id = p_sesi_id;
  if not found then return; end if;
  if v_sesi.guru_id <> auth.uid() and not public.is_admin() then
    raise exception 'Akses ditolak';
  end if;
  return query
    select * from public.attendance_records
    where sesi_id = p_sesi_id
    order by waktu_scan asc;
end $$;

-- ============================================================
-- SELESAI. Langkah manual setelah Run:
--   1) Buat 1 admin pertama via Edge Function / Dashboard Auth, lalu
--      insert profil admin (role='admin') — lihat README.
--   2) Deploy Edge Function:  supabase functions deploy admin-users
-- ============================================================
