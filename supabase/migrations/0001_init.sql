-- SkinClin AI: initial schema.
-- Run once in the Supabase dashboard → SQL Editor. Safe to re-run.
--
-- Privacy model: only analysis RESULTS are stored in the cloud. Skin photos stay
-- on the device that took them. Chat history stays on the device too.

-- ─────────────────────────────── profiles ───────────────────────────────
create table if not exists public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  name              text        not null default '',
  role              text        not null default 'patient' check (role in ('patient', 'clinician')),
  licence           text,
  licence_verified  boolean     not null default false,  -- set manually/by admin tooling; clients cannot change it
  created_at        timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "profiles: read own" on public.profiles;
create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));

drop policy if exists "profiles: update own" on public.profiles;
create policy "profiles: update own" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Clients may rename themselves, nothing else (role/licence changes need an admin).
revoke update on public.profiles from authenticated, anon;
grant update (name) on public.profiles to authenticated;

-- Create the profile automatically when someone signs up.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, name, role, licence)
  values (
    new.id,
    coalesce(left(new.raw_user_meta_data ->> 'name', 120), ''),
    case when new.raw_user_meta_data ->> 'role' = 'clinician' then 'clinician' else 'patient' end,
    nullif(left(new.raw_user_meta_data ->> 'licence', 60), '')
  );
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ──────────────────────────────── scans ─────────────────────────────────
create table if not exists public.scans (
  user_id      uuid        not null references auth.users (id) on delete cascade,
  id           text        not null,                      -- generated on the device
  body_area    text        not null,
  created_at   timestamptz not null,
  predictions  jsonb       not null,                      -- [{label, confidence}]
  features     jsonb       not null,                      -- [{feature, weight}]
  cam          jsonb       not null,                      -- Grad-CAM grid, row-major
  cam_size     smallint    not null,
  risk         text        not null check (risk in ('low', 'moderate', 'high')),
  quality      text        not null,
  model        text        not null,
  inference_ms integer     not null default 0,
  primary key (user_id, id)
);

create index if not exists scans_user_created_idx on public.scans (user_id, created_at desc);

alter table public.scans enable row level security;

drop policy if exists "scans: read own" on public.scans;
create policy "scans: read own" on public.scans
  for select to authenticated using (user_id = (select auth.uid()));

drop policy if exists "scans: insert own" on public.scans;
create policy "scans: insert own" on public.scans
  for insert to authenticated with check (user_id = (select auth.uid()));

drop policy if exists "scans: update own" on public.scans;
create policy "scans: update own" on public.scans
  for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists "scans: delete own" on public.scans;
create policy "scans: delete own" on public.scans
  for delete to authenticated using (user_id = (select auth.uid()));

-- ─────────────────────────── account deletion ───────────────────────────
-- Required by the Apple App Store and Google Play: users must be able to delete
-- their account in-app. Cascades to profiles and scans.
create or replace function public.delete_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'not authenticated';
  end if;
  delete from auth.users where id = (select auth.uid());
end;
$$;

revoke all on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;

-- ─────────────────────────── explicit API grants ───────────────────────────
-- Row-level security above decides WHICH rows; these grants let signed-in users reach the tables
-- at all (newer Supabase projects do not always grant them automatically).
grant usage on schema public to authenticated;
grant select on public.profiles to authenticated;
grant select, insert, update, delete on public.scans to authenticated;

-- Not-signed-in visitors (anon) get no access to these tables at all.
revoke all on public.profiles, public.scans from anon;
