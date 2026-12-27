-- =============================================================================
-- 004_visibility_delete_and_injuries.sql
-- Adds:
--   1. Public / Private league visibility + public lobby discovery
--   2. delete_league (commissioner) and leave_league (member in lobby) RPCs
--   3. rider_statuses table for real-time injury / illness / DNS tracking wire
-- =============================================================================

alter table public.leagues
  add column if not exists visibility text not null default 'private'
  check (visibility in ('private', 'public'));

create index if not exists leagues_public_lobby_idx
  on public.leagues (visibility, status)
  where visibility = 'public' and status = 'lobby';

-- Allow authenticated users to discover public leagues while in lobby
drop policy if exists "leagues_select_member" on public.leagues;
create policy "leagues_select_member"
  on public.leagues
  for select
  to authenticated
  using (
    commissioner_id = (select auth.uid())
    or (select private.is_league_member(id))
    or (visibility = 'public' and status = 'lobby')
  );

-- Allow viewing teams of public lobby leagues (for team count / preview)
drop policy if exists "league_teams_select_member" on public.league_teams;
create policy "league_teams_select_member"
  on public.league_teams
  for select
  to authenticated
  using (
    (select private.is_league_member(league_id))
    or exists (
      select 1 from public.leagues l
      where l.id = league_teams.league_id
        and l.visibility = 'public'
        and l.status = 'lobby'
    )
  );

-- Rider injury / availability feed table
create table if not exists public.rider_statuses (
  id bigint generated always as identity primary key,
  rider_id bigint not null references public.riders (id) on delete cascade,
  status text not null check (status in ('active', 'injured', 'sick', 'dns')),
  headline text not null,
  expected_return text,
  source_name text,
  source_url text,
  reported_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (rider_id)
);

create index if not exists rider_statuses_reported_idx
  on public.rider_statuses (reported_at desc);

grant select on public.rider_statuses to anon, authenticated;
alter table public.rider_statuses enable row level security;

drop policy if exists "rider_statuses_public_read" on public.rider_statuses;
create policy "rider_statuses_public_read"
  on public.rider_statuses
  for select
  to anon, authenticated
  using (true);

-- Updated create_league RPC with visibility parameter
create or replace function public.create_league(
  p_name text,
  p_team_name text,
  p_season_year smallint default 2027,
  p_roster_size smallint default 30,
  p_pool_scope text default 'wt_only',
  p_pick_timer_seconds integer default null,
  p_visibility text default 'private'
)
returns public.leagues
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_code text;
  v_league public.leagues;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;
  if p_pool_scope not in ('wt_only', 'wt_and_prt') then
    raise exception 'Invalid pool_scope';
  end if;
  if p_visibility not in ('private', 'public') then
    raise exception 'Invalid visibility';
  end if;

  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.leagues (
    name, season_year, invite_code, commissioner_id,
    roster_size, pool_scope, pick_timer_seconds, visibility
  )
  values (
    trim(p_name), p_season_year, v_code, v_uid,
    p_roster_size, p_pool_scope, p_pick_timer_seconds, p_visibility
  )
  returning * into v_league;

  insert into public.league_teams (league_id, user_id, team_name, draft_slot)
  values (v_league.id, v_uid, trim(p_team_name), 1);

  return v_league;
end;
$$;

-- Join a public lobby league directly by league_id
create or replace function public.join_public_league(
  p_league_id uuid,
  p_team_name text
)
returns public.leagues
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_league public.leagues;
  v_next_slot smallint;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_league
  from public.leagues
  where id = p_league_id
  for update;

  if not found then
    raise exception 'League not found';
  end if;
  if v_league.visibility <> 'public' then
    raise exception 'This league is private and requires an invite code';
  end if;
  if v_league.status <> 'lobby' then
    raise exception 'This league has already started drafting';
  end if;

  if exists (
    select 1 from public.league_teams
    where league_id = v_league.id and user_id = v_uid
  ) then
    return v_league;
  end if;

  select coalesce(max(draft_slot), 0) + 1
  into v_next_slot
  from public.league_teams
  where league_id = v_league.id;

  if v_next_slot > 16 then
    raise exception 'League is full (maximum 16 teams)';
  end if;

  insert into public.league_teams (league_id, user_id, team_name, draft_slot)
  values (v_league.id, v_uid, trim(p_team_name), v_next_slot);

  return v_league;
end;
$$;

-- Commissioner deletes a league (cascades teams, picks, queues)
create or replace function public.delete_league(p_league_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_league public.leagues;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_league from public.leagues where id = p_league_id for update;
  if not found then
    raise exception 'League not found';
  end if;
  if v_league.commissioner_id <> v_uid then
    raise exception 'Only the commissioner can delete this league';
  end if;

  delete from public.leagues where id = p_league_id;
end;
$$;

-- Non-commissioner leaves a league while still in lobby
create or replace function public.leave_league(p_league_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_league public.leagues;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_league from public.leagues where id = p_league_id for update;
  if not found then
    raise exception 'League not found';
  end if;
  if v_league.status <> 'lobby' then
    raise exception 'Cannot leave a league after the draft has started';
  end if;
  if v_league.commissioner_id = v_uid then
    raise exception 'Commissioner must delete the league instead of leaving';
  end if;

  delete from public.league_teams
  where league_id = p_league_id and user_id = v_uid;

  -- Compact remaining draft slots cleanly
  update public.league_teams set draft_slot = draft_slot + 100 where league_id = p_league_id;
  with renumbered as (
    select id, row_number() over (order by draft_slot) as new_slot
    from public.league_teams
    where league_id = p_league_id
  )
  update public.league_teams lt
  set draft_slot = r.new_slot
  from renumbered r
  where lt.id = r.id;
end;
$$;

revoke all on function public.create_league(text, text, smallint, smallint, text, integer, text) from public, anon;
revoke all on function public.join_public_league(uuid, text) from public, anon;
revoke all on function public.delete_league(uuid) from public, anon;
revoke all on function public.leave_league(uuid) from public, anon;

grant execute on function public.create_league(text, text, smallint, smallint, text, integer, text) to authenticated;
grant execute on function public.join_public_league(uuid, text) to authenticated;
grant execute on function public.delete_league(uuid) to authenticated;
grant execute on function public.leave_league(uuid) to authenticated;
