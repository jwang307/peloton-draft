-- =============================================================================
-- 003_draft_rpc.sql
-- Atomic league management & snake-draft PostgreSQL RPCs
-- Security rules:
--   - Explicit (select auth.uid()) checks in every RPC
--   - SET search_path = '' to prevent search-path hijacking
--   - Row-level locking (FOR UPDATE) on leagues to eliminate double-pick races
--   - REVOKE EXECUTE from PUBLIC & anon; GRANT EXECUTE only to authenticated
-- =============================================================================

-- Pure helper: compute 1-indexed draft slot for a given pick number & team count
create or replace function private.snake_draft_slot(pick_num integer, team_count integer)
returns integer
language plpgsql
immutable
set search_path = ''
as $$
declare
  round_num integer;
  offset_in_round integer;
begin
  if pick_num < 1 or team_count < 1 then
    raise exception 'Invalid snake draft parameters';
  end if;
  round_num := ((pick_num - 1) / team_count) + 1;
  offset_in_round := (pick_num - 1) % team_count;
  if (round_num % 2) = 1 then
    return offset_in_round + 1;
  else
    return team_count - offset_in_round;
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. create_league: atomically creates league + commissioner's team (slot 1)
-- -----------------------------------------------------------------------------
create or replace function public.create_league(
  p_name text,
  p_team_name text,
  p_season_year smallint default 2027,
  p_roster_size smallint default 30,
  p_pool_scope text default 'wt_only',
  p_pick_timer_seconds integer default null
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

  -- Generate readable 8-char uppercase invite code
  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.leagues (
    name, season_year, invite_code, commissioner_id,
    roster_size, pool_scope, pick_timer_seconds
  )
  values (
    trim(p_name), p_season_year, v_code, v_uid,
    p_roster_size, p_pool_scope, p_pick_timer_seconds
  )
  returning * into v_league;

  insert into public.league_teams (league_id, user_id, team_name, draft_slot)
  values (v_league.id, v_uid, trim(p_team_name), 1);

  return v_league;
end;
$$;

-- -----------------------------------------------------------------------------
-- 2. join_league_by_code: join a league in 'lobby' state using its invite code
-- -----------------------------------------------------------------------------
create or replace function public.join_league_by_code(
  p_invite_code text,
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
  where upper(invite_code) = upper(trim(p_invite_code))
  for update;

  if not found then
    raise exception 'No league found with that invite code';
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

-- -----------------------------------------------------------------------------
-- 3. randomize_draft_order: commissioner shuffles draft slots in lobby
-- -----------------------------------------------------------------------------
create or replace function public.randomize_draft_order(p_league_id uuid)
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
    raise exception 'Only the commissioner can randomize draft order';
  end if;
  if v_league.status <> 'lobby' then
    raise exception 'Draft order can only be changed in the lobby';
  end if;

  -- Shift slots temporarily to avoid unique constraint collisions during swap
  update public.league_teams
  set draft_slot = draft_slot + 100
  where league_id = p_league_id;

  with shuffled as (
    select id, row_number() over (order by random()) as new_slot
    from public.league_teams
    where league_id = p_league_id
  )
  update public.league_teams lt
  set draft_slot = s.new_slot
  from shuffled s
  where lt.id = s.id;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. start_draft: commissioner moves league from 'lobby' -> 'drafting'
-- -----------------------------------------------------------------------------
create or replace function public.start_draft(p_league_id uuid)
returns public.leagues
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_league public.leagues;
  v_team_count integer;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_league from public.leagues where id = p_league_id for update;
  if not found then
    raise exception 'League not found';
  end if;
  if v_league.commissioner_id <> v_uid then
    raise exception 'Only the commissioner can start the draft';
  end if;
  if v_league.status <> 'lobby' then
    raise exception 'League is not in lobby state';
  end if;

  select count(*) into v_team_count
  from public.league_teams
  where league_id = p_league_id;

  if v_team_count < 2 then
    raise exception 'At least 2 teams are required to start a snake draft';
  end if;

  update public.leagues
  set status = 'drafting',
      current_pick_number = 1,
      turn_started_at = now(),
      updated_at = now()
  where id = p_league_id
  returning * into v_league;

  return v_league;
end;
$$;

-- -----------------------------------------------------------------------------
-- 5. submit_draft_pick: atomic snake-draft turn validation & pick insertion
-- -----------------------------------------------------------------------------
create or replace function public.submit_draft_pick(
  p_league_id uuid,
  p_rider_id bigint
)
returns public.draft_picks
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_league public.leagues;
  v_team_count integer;
  v_total_picks integer;
  v_active_slot integer;
  v_active_team public.league_teams;
  v_rider public.riders;
  v_round smallint;
  v_pick public.draft_picks;
  v_next_pick integer;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  -- Lock the league row to serialize concurrent pick attempts
  select * into v_league
  from public.leagues
  where id = p_league_id
  for update;

  if not found then
    raise exception 'League not found';
  end if;
  if v_league.status <> 'drafting' then
    raise exception 'Draft is not currently active';
  end if;

  select count(*) into v_team_count
  from public.league_teams
  where league_id = p_league_id;

  v_total_picks := v_team_count * v_league.roster_size;
  if v_league.current_pick_number > v_total_picks then
    raise exception 'Draft is already complete';
  end if;

  v_active_slot := private.snake_draft_slot(v_league.current_pick_number, v_team_count);
  v_round := (((v_league.current_pick_number - 1) / v_team_count) + 1)::smallint;

  select * into v_active_team
  from public.league_teams
  where league_id = p_league_id
    and draft_slot = v_active_slot;

  if not found then
    raise exception 'Active draft team not found for slot %', v_active_slot;
  end if;

  -- Allow the on-the-clock manager OR the commissioner (proxy pick)
  if v_active_team.user_id <> v_uid and v_league.commissioner_id <> v_uid then
    raise exception 'It is currently %''s turn to pick', v_active_team.team_name;
  end if;

  -- Validate rider eligibility against league pool scope
  select * into v_rider from public.riders where id = p_rider_id and active = true;
  if not found then
    raise exception 'Rider not found or inactive';
  end if;
  if v_league.pool_scope = 'wt_only' and v_rider.team_division <> 'WT' then
    raise exception 'Only UCI WorldTour riders are eligible in this league';
  end if;

  -- Insert pick (unique constraint prevents duplicate rider in same league)
  insert into public.draft_picks (
    league_id, team_id, rider_id, pick_number, round_number, picked_by
  )
  values (
    p_league_id, v_active_team.id, p_rider_id,
    v_league.current_pick_number, v_round, v_uid
  )
  returning * into v_pick;

  -- Clean this rider out of every team's draft queue in this league
  delete from public.draft_queue dq
  using public.league_teams lt
  where dq.team_id = lt.id
    and lt.league_id = p_league_id
    and dq.rider_id = p_rider_id;

  -- Advance pick pointer or finalize draft
  v_next_pick := v_league.current_pick_number + 1;
  if v_next_pick > v_total_picks then
    update public.leagues
    set status = 'active',
        current_pick_number = v_next_pick,
        turn_started_at = null,
        updated_at = now()
    where id = p_league_id;
  else
    update public.leagues
    set current_pick_number = v_next_pick,
        turn_started_at = now(),
        updated_at = now()
    where id = p_league_id;
  end if;

  return v_pick;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. undo_last_pick: commissioner can undo the most recent pick during draft
-- -----------------------------------------------------------------------------
create or replace function public.undo_last_pick(p_league_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_league public.leagues;
  v_last_pick integer;
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select * into v_league from public.leagues where id = p_league_id for update;
  if not found then
    raise exception 'League not found';
  end if;
  if v_league.commissioner_id <> v_uid then
    raise exception 'Only the commissioner can undo picks';
  end if;
  if v_league.status not in ('drafting', 'active') then
    raise exception 'Cannot undo pick in current league state';
  end if;

  select max(pick_number) into v_last_pick
  from public.draft_picks
  where league_id = p_league_id;

  if v_last_pick is null then
    raise exception 'No picks to undo';
  end if;

  delete from public.draft_picks
  where league_id = p_league_id and pick_number = v_last_pick;

  update public.leagues
  set status = 'drafting',
      current_pick_number = v_last_pick,
      turn_started_at = now(),
      updated_at = now()
  where id = p_league_id;
end;
$$;

-- Lock down execute permissions: only authenticated users may invoke RPCs
revoke all on function public.create_league(text, text, smallint, smallint, text, integer) from public, anon;
revoke all on function public.join_league_by_code(text, text) from public, anon;
revoke all on function public.randomize_draft_order(uuid) from public, anon;
revoke all on function public.start_draft(uuid) from public, anon;
revoke all on function public.submit_draft_pick(uuid, bigint) from public, anon;
revoke all on function public.undo_last_pick(uuid) from public, anon;

grant execute on function public.create_league(text, text, smallint, smallint, text, integer) to authenticated;
grant execute on function public.join_league_by_code(text, text) to authenticated;
grant execute on function public.randomize_draft_order(uuid) to authenticated;
grant execute on function public.start_draft(uuid) to authenticated;
grant execute on function public.submit_draft_pick(uuid, bigint) to authenticated;
grant execute on function public.undo_last_pick(uuid) to authenticated;
