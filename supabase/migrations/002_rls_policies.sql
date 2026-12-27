-- =============================================================================
-- 002_rls_policies.sql
-- Row-Level Security (RLS) policies following Supabase security best practices:
--   - RLS enabled on every public table
--   - Explicit TO authenticated / TO anon clauses (no deprecated auth.role())
--   - (select auth.uid()) subquery caching for high RLS performance
--   - Private schema membership helper to avoid infinite RLS recursion
-- =============================================================================

-- Helper in private schema (not exposed by PostgREST Data API)
create or replace function private.is_league_member(target_league_id uuid)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.league_teams lt
    where lt.league_id = target_league_id
      and lt.user_id = (select auth.uid())
  );
$$;

grant usage on schema private to authenticated;
revoke all on function private.is_league_member(uuid) from public, anon;
grant execute on function private.is_league_member(uuid) to authenticated;

-- Explicit table grants for Data API exposure (all guarded by RLS below)
grant select on public.riders, public.rider_results, public.rider_upcoming_races, public.rider_points_history
  to anon, authenticated;
grant select, insert, update on public.profiles to authenticated;
grant select on public.leagues, public.league_teams, public.draft_picks to authenticated;
grant update (team_name) on public.league_teams to authenticated;
grant select, insert, update, delete on public.draft_queue to authenticated;

-- -----------------------------------------------------------------------------
-- Enable RLS on every table in public
-- -----------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.riders enable row level security;
alter table public.rider_results enable row level security;
alter table public.rider_upcoming_races enable row level security;
alter table public.rider_points_history enable row level security;
alter table public.leagues enable row level security;
alter table public.league_teams enable row level security;
alter table public.draft_picks enable row level security;
alter table public.draft_queue enable row level security;

-- -----------------------------------------------------------------------------
-- Profiles: authenticated users can view profiles of league-mates & themselves;
-- users can only edit their own profile.
-- -----------------------------------------------------------------------------
drop policy if exists "profiles_select_self_or_leaguemate" on public.profiles;
create policy "profiles_select_self_or_leaguemate"
  on public.profiles
  for select
  to authenticated
  using (
    id = (select auth.uid())
    or exists (
      select 1
      from public.league_teams lt_other
      where lt_other.user_id = profiles.id
        and (select private.is_league_member(lt_other.league_id))
    )
  );

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own"
  on public.profiles
  for insert
  to authenticated
  with check (id = (select auth.uid()));

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
  on public.profiles
  for update
  to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- -----------------------------------------------------------------------------
-- Cycling catalog & stats: publicly readable, writes only via service_role
-- -----------------------------------------------------------------------------
drop policy if exists "riders_public_read" on public.riders;
create policy "riders_public_read"
  on public.riders
  for select
  to anon, authenticated
  using (true);

drop policy if exists "rider_results_public_read" on public.rider_results;
create policy "rider_results_public_read"
  on public.rider_results
  for select
  to anon, authenticated
  using (true);

drop policy if exists "rider_upcoming_public_read" on public.rider_upcoming_races;
create policy "rider_upcoming_public_read"
  on public.rider_upcoming_races
  for select
  to anon, authenticated
  using (true);

drop policy if exists "rider_points_history_public_read" on public.rider_points_history;
create policy "rider_points_history_public_read"
  on public.rider_points_history
  for select
  to anon, authenticated
  using (true);

-- -----------------------------------------------------------------------------
-- Leagues, League Teams, Draft Picks: visible only to league members.
-- Mutations happen via vetted RPCs in 003_draft_rpc.sql (except team rename).
-- -----------------------------------------------------------------------------
drop policy if exists "leagues_select_member" on public.leagues;
create policy "leagues_select_member"
  on public.leagues
  for select
  to authenticated
  using (
    commissioner_id = (select auth.uid())
    or (select private.is_league_member(id))
  );

drop policy if exists "league_teams_select_member" on public.league_teams;
create policy "league_teams_select_member"
  on public.league_teams
  for select
  to authenticated
  using ((select private.is_league_member(league_id)));

drop policy if exists "league_teams_update_own_name" on public.league_teams;
create policy "league_teams_update_own_name"
  on public.league_teams
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists "draft_picks_select_member" on public.draft_picks;
create policy "draft_picks_select_member"
  on public.draft_picks
  for select
  to authenticated
  using ((select private.is_league_member(league_id)));

-- -----------------------------------------------------------------------------
-- Draft Queue: strictly private to the owning manager
-- -----------------------------------------------------------------------------
drop policy if exists "draft_queue_owner_select" on public.draft_queue;
create policy "draft_queue_owner_select"
  on public.draft_queue
  for select
  to authenticated
  using (
    exists (
      select 1 from public.league_teams lt
      where lt.id = draft_queue.team_id
        and lt.user_id = (select auth.uid())
    )
  );

drop policy if exists "draft_queue_owner_insert" on public.draft_queue;
create policy "draft_queue_owner_insert"
  on public.draft_queue
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.league_teams lt
      where lt.id = draft_queue.team_id
        and lt.user_id = (select auth.uid())
    )
  );

drop policy if exists "draft_queue_owner_update" on public.draft_queue;
create policy "draft_queue_owner_update"
  on public.draft_queue
  for update
  to authenticated
  using (
    exists (
      select 1 from public.league_teams lt
      where lt.id = draft_queue.team_id
        and lt.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.league_teams lt
      where lt.id = draft_queue.team_id
        and lt.user_id = (select auth.uid())
    )
  );

drop policy if exists "draft_queue_owner_delete" on public.draft_queue;
create policy "draft_queue_owner_delete"
  on public.draft_queue
  for delete
  to authenticated
  using (
    exists (
      select 1 from public.league_teams lt
      where lt.id = draft_queue.team_id
        and lt.user_id = (select auth.uid())
    )
  );
