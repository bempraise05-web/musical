-- Solfa ⇄ Staff: database setup for Supabase
-- Paste all of this into Supabase > SQL Editor > New query, then press Run.
-- It is safe to run again: it only creates what is missing.
--
-- Tables
--   profiles  one row per person, created automatically when they sign up
--   songs     each person's saved songs (their library)
--   activity  each person's history: saved, opened, copied, downloaded, deleted, scanned
--
-- Row Level Security is switched on for every table, so a signed-in person can only
-- ever see and change their own rows.

-- ---------- Profiles ----------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text check (char_length(full_name) <= 120),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Profiles: read own" on public.profiles;
create policy "Profiles: read own" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "Profiles: update own" on public.profiles;
create policy "Profiles: update own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- Create a profile whenever someone signs up (email or Google)
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(new.email, '@', 1)
    )
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- ---------- Songs ----------
create table if not exists public.songs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default 'Untitled' check (char_length(title) between 1 and 200),
  format text not null default 'solfa' check (format in ('solfa', 'letters', 'numbers', 'abc')),
  content text not null check (char_length(content) <= 200000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists songs_user_updated on public.songs (user_id, updated_at desc);

alter table public.songs enable row level security;

drop policy if exists "Songs: read own" on public.songs;
create policy "Songs: read own" on public.songs
  for select using (auth.uid() = user_id);

drop policy if exists "Songs: add own" on public.songs;
create policy "Songs: add own" on public.songs
  for insert with check (auth.uid() = user_id);

drop policy if exists "Songs: change own" on public.songs;
create policy "Songs: change own" on public.songs
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Songs: delete own" on public.songs;
create policy "Songs: delete own" on public.songs
  for delete using (auth.uid() = user_id);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists songs_touch on public.songs;
create trigger songs_touch
  before update on public.songs
  for each row execute procedure public.touch_updated_at();

-- ---------- Activity (history) ----------
create table if not exists public.activity (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  action text not null check (action in ('saved', 'opened', 'copied', 'downloaded', 'deleted', 'scanned')),
  detail jsonb,
  created_at timestamptz not null default now()
);

create index if not exists activity_user_created on public.activity (user_id, created_at desc);

alter table public.activity enable row level security;

drop policy if exists "Activity: read own" on public.activity;
create policy "Activity: read own" on public.activity
  for select using (auth.uid() = user_id);

drop policy if exists "Activity: add own" on public.activity;
create policy "Activity: add own" on public.activity
  for insert with check (auth.uid() = user_id);

-- ---------- Studio projects (Bem's Studio) ----------
create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null default 'Untitled song' check (char_length(name) between 1 and 200),
  data jsonb not null check (pg_column_size(data) <= 2000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists projects_user_updated on public.projects (user_id, updated_at desc);

alter table public.projects enable row level security;

drop policy if exists "Projects: read own" on public.projects;
create policy "Projects: read own" on public.projects
  for select using (auth.uid() = user_id);

drop policy if exists "Projects: add own" on public.projects;
create policy "Projects: add own" on public.projects
  for insert with check (auth.uid() = user_id);

drop policy if exists "Projects: change own" on public.projects;
create policy "Projects: change own" on public.projects
  for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Projects: delete own" on public.projects;
create policy "Projects: delete own" on public.projects
  for delete using (auth.uid() = user_id);

drop trigger if exists projects_touch on public.projects;
create trigger projects_touch
  before update on public.projects
  for each row execute procedure public.touch_updated_at();
