-- =============================================================================
-- 005_update_league_settings.sql
-- Allows league commissioner to update league name, visibility, draft timer,
-- and (while in lobby) roster size at any time.
-- =============================================================================

create or replace function public.update_league_settings(
  p_league_id uuid,
  p_name text default null,
  p_visibility text default null,
  p_pick_timer_seconds integer default null,
  p_clear_pick_timer boolean default false,
  p_roster_size smallint default null
)
returns public.leagues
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
    raise exception 'Only the commissioner can change league settings';
  end if;

  if p_visibility is not null and p_visibility not in ('private', 'public') then
    raise exception 'Invalid visibility';
  end if;

  if p_roster_size is not null and p_roster_size <> v_league.roster_size then
    if v_league.status <> 'lobby' then
      raise exception 'Roster size can only be changed before the draft starts';
    end if;
    if p_roster_size < 5 or p_roster_size > 30 then
      raise exception 'Roster size must be between 5 and 30';
    end if;
  end if;

  update public.leagues
  set name = coalesce(nullif(trim(p_name), ''), name),
      visibility = coalesce(p_visibility, visibility),
      pick_timer_seconds = case
        when p_clear_pick_timer then null
        when p_pick_timer_seconds is not null then p_pick_timer_seconds
        else pick_timer_seconds
      end,
      roster_size = coalesce(p_roster_size, roster_size),
      updated_at = now()
  where id = p_league_id
  returning * into v_league;

  return v_league;
end;
$$;

revoke all on function public.update_league_settings(uuid, text, text, integer, boolean, smallint) from public, anon;
grant execute on function public.update_league_settings(uuid, text, text, integer, boolean, smallint) to authenticated;
