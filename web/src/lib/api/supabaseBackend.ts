import type { SupabaseClient } from '@supabase/supabase-js';
import {
  RiderTypeSchema,
  SpecialtyScoresSchema,
  UciBreakdownSchema,
  type CreateLeagueInput,
  type DraftPick,
  type League,
  type LeagueSnapshot,
  type LeagueStatus,
  type LeagueTeam,
  type LeagueVisibility,
  type OnlineMember,
  type Rider,
  type RiderInjuryStatus,
  type UpdateLeagueSettingsInput,
  type UserProfile,
} from '../../types/domain';
import { loadStaticRiderCatalog } from './catalog';
import type { PelotonBackend } from './types';

function mapLeagueRow(row: Record<string, unknown>): League {
  const rawStatus = String(row.status ?? 'lobby');
  const status: LeagueStatus =
    rawStatus === 'drafting' || rawStatus === 'active' || rawStatus === 'completed'
      ? rawStatus
      : 'lobby';

  const visibility: LeagueVisibility =
    String(row.visibility ?? 'private') === 'public' ? 'public' : 'private';

  return {
    id: String(row.id),
    name: String(row.name),
    seasonYear: Number(row.season_year ?? 2027),
    inviteCode: String(row.invite_code),
    commissionerId: String(row.commissioner_id),
    rosterSize: Number(row.roster_size ?? 30),
    poolScope: 'wt_only',
    visibility,
    status,
    currentPickNumber: Number(row.current_pick_number ?? 1),
    pickTimerSeconds:
      row.pick_timer_seconds === null || row.pick_timer_seconds === undefined
        ? null
        : Number(row.pick_timer_seconds),
    turnStartedAt: row.turn_started_at ? String(row.turn_started_at) : null,
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

function mapPickRow(row: Record<string, unknown>): DraftPick {
  return {
    id: Number(row.id),
    leagueId: String(row.league_id),
    teamId: String(row.team_id),
    riderId: Number(row.rider_id),
    pickNumber: Number(row.pick_number),
    roundNumber: Number(row.round_number),
    pickedAt: String(row.picked_at ?? new Date().toISOString()),
  };
}

export class SupabaseBackend implements PelotonBackend {
  readonly mode = 'supabase' as const;
  private readonly client: SupabaseClient;
  private ridersCache: Rider[] | null = null;

  constructor(client: SupabaseClient) {
    this.client = client;
  }

  async getCurrentUser(): Promise<UserProfile | null> {
    const {
      data: { user },
      error,
    } = await this.client.auth.getUser();
    if (error || !user) return null;

    const { data: profile } = await this.client
      .from('profiles')
      .select('id, display_name, avatar_url')
      .eq('id', user.id)
      .maybeSingle();

    return {
      id: user.id,
      email: user.email ?? '',
      displayName:
        (profile?.display_name as string | undefined) ??
        (user.email ? user.email.split('@')[0] ?? 'Manager' : 'Manager'),
      avatarUrl: (profile?.avatar_url as string | null | undefined) ?? null,
    };
  }

  onAuthStateChange(cb: (user: UserProfile | null) => void): () => void {
    const {
      data: { subscription },
    } = this.client.auth.onAuthStateChange(() => {
      void this.getCurrentUser().then(cb);
    });
    return () => subscription.unsubscribe();
  }

  async signInWithPassword(email: string, password: string): Promise<UserProfile> {
    const { error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    const user = await this.getCurrentUser();
    if (!user) throw new Error('Unable to load user profile after sign in');
    return user;
  }

  async signUpWithPassword(
    email: string,
    password: string,
    displayName: string,
  ): Promise<UserProfile> {
    const { data, error } = await this.client.auth.signUp({
      email,
      password,
      options: {
        data: { display_name: displayName.trim() },
        emailRedirectTo: window.location.origin + window.location.pathname,
      },
    });
    if (error) throw new Error(error.message);
    if (!data.session) {
      throw new Error('CONFIRM_EMAIL:Check your inbox to confirm your email address, then sign in.');
    }
    const user = await this.getCurrentUser();
    if (!user) {
      throw new Error('CONFIRM_EMAIL:Check your inbox to confirm your email address, then sign in.');
    }
    return user;
  }

  async signInWithMagicLink(email: string): Promise<void> {
    const { error } = await this.client.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin + window.location.pathname },
    });
    if (error) throw new Error(error.message);
  }

  async signOut(): Promise<void> {
    const { error } = await this.client.auth.signOut();
    if (error) throw new Error(error.message);
  }

  async getRidersCatalog(): Promise<Rider[]> {
    if (this.ridersCache) return this.ridersCache;

    // Load bundled static UCI DataRide catalog (portraits, 2026 official results, UCI links)
    const staticRiders = await loadStaticRiderCatalog().catch(() => [] as Rider[]);
    const staticBySlug = new Map(staticRiders.map((r) => [r.pcsSlug, r]));

    const { data: riderRows, error } = await this.client
      .from('riders')
      .select(
        'id, pcs_slug, uci_id, uci_object_id, uci_profile_url, full_name, nationality, team_name, team_code, team_division, birthdate, weight_kg, height_cm, photo_url, rider_type, specialty_scores, uci_points_current_season, uci_points_prev_season, uci_rank',
      )
      .eq('active', true)
      .eq('team_division', 'WT')
      .order('uci_points_prev_season', { ascending: false });

    // If Supabase tables aren't seeded yet, gracefully fall back to the bundled static catalog
    if (error || !riderRows || riderRows.length === 0) {
      this.ridersCache = staticRiders;
      return this.ridersCache;
    }

    const [{ data: resultRows }, { data: upcomingRows }, { data: historyRows }] =
      await Promise.all([
        this.client
          .from('rider_results')
          .select(
            'rider_id, season, race_date, race_name, race_class, stage_label, position, uci_points, external_key',
          )
          .order('race_date', { ascending: false }),
        this.client
          .from('rider_upcoming_races')
          .select('rider_id, race_date, race_name, race_class, confirmed')
          .order('race_date', { ascending: true }),
        this.client
          .from('rider_points_history')
          .select('rider_id, snapshot_date, cumulative_uci_points')
          .order('snapshot_date', { ascending: true }),
      ]);

    const resultsByRider = new Map<number, Rider['results']>();
    for (const r of resultRows ?? []) {
      const rid = Number(r.rider_id);
      const list = resultsByRider.get(rid) ?? [];
      list.push({
        season: Number(r.season),
        raceDate: String(r.race_date),
        raceName: String(r.race_name),
        raceClass: String(r.race_class),
        stageLabel: String(r.stage_label),
        position: String(r.position),
        uciPoints: Number(r.uci_points),
        externalKey: String(r.external_key),
      });
      resultsByRider.set(rid, list);
    }

    const upcomingByRider = new Map<number, Rider['upcomingRaces']>();
    for (const u of upcomingRows ?? []) {
      const rid = Number(u.rider_id);
      const list = upcomingByRider.get(rid) ?? [];
      list.push({
        raceDate: String(u.race_date),
        raceName: String(u.race_name),
        raceClass: String(u.race_class),
        confirmed: Boolean(u.confirmed),
      });
      upcomingByRider.set(rid, list);
    }

    const historyByRider = new Map<number, Rider['pointsHistory']>();
    for (const h of historyRows ?? []) {
      const rid = Number(h.rider_id);
      const list = historyByRider.get(rid) ?? [];
      list.push({
        date: String(h.snapshot_date),
        points: Number(h.cumulative_uci_points),
      });
      historyByRider.set(rid, list);
    }

    this.ridersCache = riderRows.map((row) => {
      const id = Number(row.id);
      const slug = String(row.pcs_slug);
      const fallback = staticBySlug.get(slug);
      const parsedType = RiderTypeSchema.safeParse(row.rider_type);
      const parsedSpec = SpecialtyScoresSchema.safeParse(row.specialty_scores);
      const parsedBreakdown = UciBreakdownSchema.safeParse(row.specialty_scores);
      const dbResults = resultsByRider.get(id);
      const dbUpcoming = upcomingByRider.get(id);
      const dbHistory = historyByRider.get(id);

      return {
        id,
        pcsSlug: slug,
        uciId: row.uci_id ? String(row.uci_id) : fallback?.uciId,
        uciObjectId: row.uci_object_id !== null ? Number(row.uci_object_id) : fallback?.uciObjectId,
        uciProfileUrl: row.uci_profile_url ? String(row.uci_profile_url) : fallback?.uciProfileUrl,
        fullName: String(row.full_name),
        nationality: String(row.nationality).slice(0, 2).toUpperCase(),
        teamName: String(row.team_name),
        teamCode: String(row.team_code),
        teamDivision: 'WT',
        birthdate: row.birthdate ? String(row.birthdate) : (fallback?.birthdate ?? null),
        weightKg: row.weight_kg !== null ? Number(row.weight_kg) : (fallback?.weightKg ?? null),
        heightCm: row.height_cm !== null ? Number(row.height_cm) : (fallback?.heightCm ?? null),
        photoUrl: row.photo_url ? String(row.photo_url) : (fallback?.photoUrl ?? null),
        riderType: parsedType.success ? parsedType.data : (fallback?.riderType ?? 'All-Rounder'),
        uciBreakdown: parsedBreakdown.success ? parsedBreakdown.data : fallback?.uciBreakdown,
        specialtyScores: parsedSpec.success
          ? parsedSpec.data
          : { oneDay: 0, gc: 0, tt: 0, sprint: 0, climber: 0 },
        uciPointsCurrentSeason: Number(row.uci_points_current_season ?? 0),
        uciPointsPrevSeason: Number(row.uci_points_prev_season ?? 0),
        uciRank: row.uci_rank !== null ? Number(row.uci_rank) : (fallback?.uciRank ?? null),
        results: dbResults && dbResults.length > 0 ? dbResults : (fallback?.results ?? []),
        upcomingRaces:
          dbUpcoming && dbUpcoming.length > 0 ? dbUpcoming : (fallback?.upcomingRaces ?? []),
        pointsHistory:
          dbHistory && dbHistory.length > 0 ? dbHistory : (fallback?.pointsHistory ?? []),
      };
    });

    return this.ridersCache;
  }

  async getRiderInjuryStatuses(): Promise<RiderInjuryStatus[]> {
    const { data, error } = await this.client
      .from('rider_statuses')
      .select('rider_id, status, headline, expected_return, source_name, source_url, reported_at')
      .neq('status', 'active')
      .order('reported_at', { ascending: false });

    if (error || !data) return [];
    return data.map((row) => {
      const s = String(row.status);
      const status: RiderInjuryStatus['status'] =
        s === 'injured' || s === 'sick' || s === 'dns' ? s : 'active';
      return {
        riderId: Number(row.rider_id),
        status,
        headline: String(row.headline),
        expectedReturn: row.expected_return ? String(row.expected_return) : null,
        sourceName: row.source_name ? String(row.source_name) : null,
        sourceUrl: row.source_url ? String(row.source_url) : null,
        reportedAt: String(row.reported_at),
      };
    });
  }

  async listMyLeagues(): Promise<LeagueSnapshot[]> {
    const user = await this.getCurrentUser();
    if (!user) return [];
    const { data: myTeamRows, error: teamErr } = await this.client
      .from('league_teams')
      .select('league_id')
      .eq('user_id', user.id);
    if (teamErr) throw new Error(teamErr.message);

    const ids = Array.from(new Set((myTeamRows ?? []).map((r) => String(r.league_id))));
    if (ids.length === 0) return [];

    const snapshots = await Promise.all(ids.map((id) => this.getLeagueSnapshot(id)));
    return snapshots.sort((a, b) => b.league.createdAt.localeCompare(a.league.createdAt));
  }

  async listPublicLobbyLeagues(): Promise<LeagueSnapshot[]> {
    const { data: leagueRows, error } = await this.client
      .from('leagues')
      .select('id')
      .eq('visibility', 'public')
      .eq('status', 'lobby')
      .order('created_at', { ascending: false });
    if (error || !leagueRows) return [];
    return Promise.all(leagueRows.map((r) => this.getLeagueSnapshot(String(r.id))));
  }

  async getLeagueSnapshot(leagueId: string): Promise<LeagueSnapshot> {
    const user = await this.getCurrentUser();

    const [{ data: leagueRow, error: leagueErr }, { data: teamRows, error: teamErr }, { data: pickRows, error: pickErr }] =
      await Promise.all([
        this.client.from('leagues').select('*').eq('id', leagueId).single(),
        this.client
          .from('league_teams')
          .select('id, league_id, user_id, team_name, draft_slot, profiles(display_name)')
          .eq('league_id', leagueId)
          .order('draft_slot', { ascending: true }),
        this.client
          .from('draft_picks')
          .select('*')
          .eq('league_id', leagueId)
          .order('pick_number', { ascending: true }),
      ]);

    if (leagueErr || !leagueRow) throw new Error(leagueErr?.message ?? 'League not found');
    if (teamErr) throw new Error(teamErr.message);
    if (pickErr) throw new Error(pickErr.message);

    const teams: LeagueTeam[] = (teamRows ?? []).map((t) => {
      const prof = t.profiles as { display_name?: string } | null;
      return {
        id: String(t.id),
        leagueId: String(t.league_id),
        userId: String(t.user_id),
        managerName: prof?.display_name ?? 'Manager',
        teamName: String(t.team_name),
        draftSlot: Number(t.draft_slot),
      };
    });

    const myTeam = user ? teams.find((t) => t.userId === user.id) : undefined;
    let myQueueRiderIds: number[] = [];
    if (myTeam) {
      const { data: qRows } = await this.client
        .from('draft_queue')
        .select('rider_id')
        .eq('team_id', myTeam.id)
        .order('rank', { ascending: true });
      myQueueRiderIds = (qRows ?? []).map((q) => Number(q.rider_id));
    }

    return {
      league: mapLeagueRow(leagueRow as Record<string, unknown>),
      teams,
      picks: (pickRows ?? []).map((p) => mapPickRow(p as Record<string, unknown>)),
      myQueueRiderIds,
    };
  }

  async createLeague(input: CreateLeagueInput): Promise<League> {
    const { data, error } = await this.client.rpc('create_league', {
      p_name: input.name,
      p_team_name: input.teamName,
      p_season_year: input.seasonYear,
      p_roster_size: input.rosterSize,
      p_pool_scope: 'wt_only',
      p_pick_timer_seconds: input.pickTimerSeconds,
      p_visibility: input.visibility,
    });
    if (error || !data) throw new Error(error?.message ?? 'Failed to create league');
    return mapLeagueRow(data as Record<string, unknown>);
  }

  async joinLeagueByCode(inviteCode: string, teamName: string): Promise<League> {
    const { data, error } = await this.client.rpc('join_league_by_code', {
      p_invite_code: inviteCode,
      p_team_name: teamName,
    });
    if (error || !data) throw new Error(error?.message ?? 'Unable to join league');
    return mapLeagueRow(data as Record<string, unknown>);
  }

  async joinPublicLeague(leagueId: string, teamName: string): Promise<League> {
    const { data, error } = await this.client.rpc('join_public_league', {
      p_league_id: leagueId,
      p_team_name: teamName,
    });
    if (error || !data) throw new Error(error?.message ?? 'Unable to join public league');
    return mapLeagueRow(data as Record<string, unknown>);
  }

  async updateLeagueSettings(
    leagueId: string,
    input: UpdateLeagueSettingsInput,
  ): Promise<League> {
    const { data, error } = await this.client.rpc('update_league_settings', {
      p_league_id: leagueId,
      p_name: input.name ?? null,
      p_visibility: input.visibility ?? null,
      p_pick_timer_seconds:
        input.pickTimerSeconds === undefined ? null : input.pickTimerSeconds,
      p_clear_pick_timer: input.pickTimerSeconds === null,
      p_roster_size: input.rosterSize ?? null,
    });
    if (error || !data) throw new Error(error?.message ?? 'Unable to update league settings');
    return mapLeagueRow(data as Record<string, unknown>);
  }

  async deleteLeague(leagueId: string): Promise<void> {
    const { error } = await this.client.rpc('delete_league', {
      p_league_id: leagueId,
    });
    if (error) throw new Error(error.message);
  }

  async leaveLeague(leagueId: string): Promise<void> {
    const { error } = await this.client.rpc('leave_league', {
      p_league_id: leagueId,
    });
    if (error) throw new Error(error.message);
  }

  async renameMyTeam(teamId: string, newName: string): Promise<void> {
    const { error } = await this.client
      .from('league_teams')
      .update({ team_name: newName.trim() })
      .eq('id', teamId);
    if (error) throw new Error(error.message);
  }

  async randomizeDraftOrder(leagueId: string): Promise<void> {
    const { error } = await this.client.rpc('randomize_draft_order', {
      p_league_id: leagueId,
    });
    if (error) throw new Error(error.message);
  }

  async startDraft(leagueId: string): Promise<League> {
    const { data, error } = await this.client.rpc('start_draft', {
      p_league_id: leagueId,
    });
    if (error || !data) throw new Error(error?.message ?? 'Could not start draft');
    return mapLeagueRow(data as Record<string, unknown>);
  }

  async submitDraftPick(leagueId: string, riderId: number): Promise<DraftPick> {
    const { data, error } = await this.client.rpc('submit_draft_pick', {
      p_league_id: leagueId,
      p_rider_id: riderId,
    });
    if (error || !data) throw new Error(error?.message ?? 'Pick failed');
    return mapPickRow(data as Record<string, unknown>);
  }

  async undoLastPick(leagueId: string): Promise<void> {
    const { error } = await this.client.rpc('undo_last_pick', {
      p_league_id: leagueId,
    });
    if (error) throw new Error(error.message);
  }

  async setDraftQueue(teamId: string, riderIds: number[]): Promise<void> {
    const { error: delErr } = await this.client
      .from('draft_queue')
      .delete()
      .eq('team_id', teamId);
    if (delErr) throw new Error(delErr.message);

    if (riderIds.length === 0) return;
    const rows = riderIds.map((riderId, idx) => ({
      team_id: teamId,
      rider_id: riderId,
      rank: idx + 1,
    }));
    const { error: insErr } = await this.client.from('draft_queue').insert(rows);
    if (insErr) throw new Error(insErr.message);
  }

  subscribeToLeague(leagueId: string, onUpdate: () => void): () => void {
    const channel = this.client
      .channel(`league:${leagueId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'leagues', filter: `id=eq.${leagueId}` },
        onUpdate,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'league_teams', filter: `league_id=eq.${leagueId}` },
        onUpdate,
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'draft_picks', filter: `league_id=eq.${leagueId}` },
        onUpdate,
      )
      .subscribe();

    return () => {
      void this.client.removeChannel(channel);
    };
  }

  subscribeToPresence(
    leagueId: string,
    user: UserProfile,
    onPresenceChange: (members: OnlineMember[]) => void,
  ): () => void {
    const channel = this.client.channel(`presence:league:${leagueId}`, {
      config: { presence: { key: user.id } },
    });

    const emitState = () => {
      const state = channel.presenceState<{ displayName?: string; onlineAt?: string }>();
      const list: OnlineMember[] = [];
      for (const [userId, entries] of Object.entries(state)) {
        const latest = entries[0];
        list.push({
          userId,
          displayName: latest?.displayName ?? 'Manager',
          lastSeenAt: latest?.onlineAt ?? new Date().toISOString(),
        });
      }
      onPresenceChange(list);
    };

    channel
      .on('presence', { event: 'sync' }, emitState)
      .on('presence', { event: 'join' }, emitState)
      .on('presence', { event: 'leave' }, emitState)
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          void channel.track({
            displayName: user.displayName,
            onlineAt: new Date().toISOString(),
          });
        }
      });

    return () => {
      void this.client.removeChannel(channel);
    };
  }
}
