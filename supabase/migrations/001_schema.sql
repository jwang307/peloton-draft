-- =============================================================================
-- 001_schema.sql
-- Peloton Draft: Core relational schema for Fantasy Road Cycling
-- Follows Supabase & Postgres best practices:
--   - bigint generated always as identity / uuid PKs
--   - text, timestamptz, numeric types
--   - explicit FK indexes & composite query indexes
--   - strict uniqueness constraints for draft integrity
-- =============================================================================

create schema if not exists private;

-- -----------------------------------------------------------------------------
-- 1. User Profiles (linked to auth.users)
-- -----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(trim(display_name)) between 1 and 60),
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Trigger to auto-create a profile when a new user signs up via Supabase Auth
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  default_name text;
begin
  default_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''),
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'Directeur Sportif'
  );

  insert into public.profiles (id, display_name, avatar_url)
  values (
    new.id,
    left(default_name, 60),
    nullif(trim(new.raw_user_meta_data ->> 'avatar_url'), '')
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- -----------------------------------------------------------------------------
-- 2. Cycling Reference Catalog & Live Statistics
-- -----------------------------------------------------------------------------
create table if not exists public.riders (
  id bigint generated always as identity primary key,
  pcs_slug text not null unique,
  firstcycling_id integer unique,
  uci_id text unique,
  full_name text not null,
  nationality text not null check (char_length(nationality) = 2),
  team_name text not null,
  team_code text not null check (char_length(team_code) between 2 and 5),
  team_division text not null default 'WT' check (team_division in ('WT', 'PRT')),
  birthdate date,
  weight_kg numeric(4, 1),
  height_cm smallint,
  photo_url text,
  rider_type text not null default 'All-Rounder' check (
    rider_type in ('GC', 'Climber', 'Sprinter', 'Classics', 'Time Trialist', 'Puncheur', 'All-Rounder')
  ),
  specialty_scores jsonb not null default '{"oneDay":0,"gc":0,"tt":0,"sprint":0,"climber":0}'::jsonb,
  uci_points_current_season integer not null default 0 check (uci_points_current_season >= 0),
  uci_points_prev_season integer not null default 0 check (uci_points_prev_season >= 0),
  uci_rank integer,
  active boolean not null default true,
  updated_at timestamptz not null default now()
);

create index if not exists riders_division_points_idx
  on public.riders (team_division, uci_points_prev_season desc);
create index if not exists riders_current_points_idx
  on public.riders (uci_points_current_season desc);
create index if not exists riders_team_code_idx
  on public.riders (team_code);
create index if not exists riders_type_idx
  on public.riders (rider_type);

create table if not exists public.rider_results (
  id bigint generated always as identity primary key,
  rider_id bigint not null references public.riders (id) on delete cascade,
  season smallint not null,
  race_date date not null,
  race_name text not null,
  race_class text not null,
  stage_label text not null default 'One-day',
  position text not null,
  uci_points integer not null default 0 check (uci_points >= 0),
  external_key text not null,
  created_at timestamptz not null default now(),
  unique (rider_id, external_key)
);

create index if not exists rider_results_rider_season_date_idx
  on public.rider_results (rider_id, season desc, race_date desc);

create table if not exists public.rider_upcoming_races (
  id bigint generated always as identity primary key,
  rider_id bigint not null references public.riders (id) on delete cascade,
  race_date date not null,
  race_name text not null,
  race_class text not null,
  confirmed boolean not null default false,
  updated_at timestamptz not null default now(),
  unique (rider_id, race_date, race_name)
);

create index if not exists rider_upcoming_rider_date_idx
  on public.rider_upcoming_races (rider_id, race_date asc);

create table if not exists public.rider_points_history (
  rider_id bigint not null references public.riders (id) on delete cascade,
  season smallint not null,
  snapshot_date date not null,
  cumulative_uci_points integer not null default 0 check (cumulative_uci_points >= 0),
  primary key (rider_id, season, snapshot_date)
);

create index if not exists rider_points_history_season_date_idx
  on public.rider_points_history (season, snapshot_date);

-- -----------------------------------------------------------------------------
-- 3. Fantasy Leagues, Teams, Snake Draft Picks, and Private Watchlist Queue
-- -----------------------------------------------------------------------------
create table if not exists public.leagues (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 2 and 80),
  season_year smallint not null default 2027 check (season_year between 2024 and 2035),
  invite_code text not null unique check (char_length(invite_code) between 6 and 12),
  commissioner_id uuid not null references public.profiles (id) on delete restrict,
  roster_size smallint not null default 30 check (roster_size between 5 and 30),
  pool_scope text not null default 'wt_only' check (pool_scope in ('wt_only', 'wt_and_prt')),
  status text not null default 'lobby' check (status in ('lobby', 'drafting', 'active', 'completed')),
  current_pick_number integer not null default 1 check (current_pick_number >= 1),
  pick_timer_seconds integer check (pick_timer_seconds is null or pick_timer_seconds between 15 and 86400),
  turn_started_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists leagues_commissioner_idx on public.leagues (commissioner_id);
create index if not exists leagues_status_idx on public.leagues (status);

create table if not exists public.league_teams (
  id uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  team_name text not null check (char_length(trim(team_name)) between 2 and 60),
  draft_slot smallint not null check (draft_slot >= 1),
  created_at timestamptz not null default now(),
  unique (league_id, user_id),
  unique (league_id, draft_slot)
);

create index if not exists league_teams_league_id_idx on public.league_teams (league_id);
create index if not exists league_teams_user_id_idx on public.league_teams (user_id);

create table if not exists public.draft_picks (
  id bigint generated always as identity primary key,
  league_id uuid not null references public.leagues (id) on delete cascade,
  team_id uuid not null references public.league_teams (id) on delete cascade,
  rider_id bigint not null references public.riders (id) on delete restrict,
  pick_number integer not null check (pick_number >= 1),
  round_number smallint not null check (round_number >= 1),
  picked_by uuid references public.profiles (id) on delete set null,
  picked_at timestamptz not null default now(),
  unique (league_id, rider_id),
  unique (league_id, pick_number)
);

create index if not exists draft_picks_league_pick_idx on public.draft_picks (league_id, pick_number);
create index if not exists draft_picks_team_id_idx on public.draft_picks (team_id);
create index if not exists draft_picks_rider_id_idx on public.draft_picks (rider_id);

create table if not exists public.draft_queue (
  team_id uuid not null references public.league_teams (id) on delete cascade,
  rider_id bigint not null references public.riders (id) on delete cascade,
  rank integer not null check (rank >= 1),
  created_at timestamptz not null default now(),
  primary key (team_id, rider_id)
);

create index if not exists draft_queue_team_rank_idx on public.draft_queue (team_id, rank);

-- Enable Realtime publication for live draft sync
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.leagues;
    alter publication supabase_realtime add table public.league_teams;
    alter publication supabase_realtime add table public.draft_picks;
  end if;
exception
  when duplicate_object then null;
end $$;
