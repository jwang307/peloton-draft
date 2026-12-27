import type {
  CreateLeagueInput,
  DraftPick,
  League,
  LeagueSnapshot,
  LeagueTeam,
  OnlineMember,
  Rider,
  RiderInjuryStatus,
  UpdateLeagueSettingsInput,
  UserProfile,
} from '../../types/domain';
import { getSnakeTurn } from '../snakeDraft';
import { loadStaticRiderCatalog } from './catalog';
import type { PelotonBackend } from './types';

interface DemoAccount extends UserProfile {
  passwordHash: string;
}

interface DemoStoreState {
  version: number;
  currentUserId: string | null;
  accounts: DemoAccount[];
  leagues: League[];
  teams: LeagueTeam[];
  picks: DraftPick[];
  queues: Record<string, number[]>;
  nextPickId: number;
}

const STORAGE_KEY = 'peloton-draft:demo-store:v3';
const CHANNEL_NAME = 'peloton-draft:demo-sync';
const PRESENCE_CHANNEL_NAME = 'peloton-draft:demo-presence';

function randomId(prefix: string): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

function randomInviteCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

function buildInitialDemoState(): DemoStoreState {
  const u1: DemoAccount = {
    id: 'demo_user_1',
    email: 'patrick@pelotondraft.local',
    displayName: 'Patrick',
    avatarUrl: null,
    passwordHash: 'demo1234',
  };
  const u2: DemoAccount = {
    id: 'demo_user_2',
    email: 'benji@pelotondraft.local',
    displayName: 'Benji',
    avatarUrl: null,
    passwordHash: 'demo1234',
  };
  const u3: DemoAccount = {
    id: 'demo_user_3',
    email: 'claire@pelotondraft.local',
    displayName: 'Claire',
    avatarUrl: null,
    passwordHash: 'demo1234',
  };
  const u4: DemoAccount = {
    id: 'demo_user_4',
    email: 'marco@pelotondraft.local',
    displayName: 'Marco',
    avatarUrl: null,
    passwordHash: 'demo1234',
  };

  // Pre-seeded 2027 Active League (30-rider squads, 4 teams = 120 picks) so standings & charts work immediately
  const activeLeagueId = 'league_lrcp_2027';
  const activeLeague: League = {
    id: activeLeagueId,
    name: '2027 WorldTour League',
    seasonYear: 2027,
    inviteCode: 'LRCP2027',
    commissionerId: u1.id,
    rosterSize: 30,
    poolScope: 'wt_only',
    visibility: 'private',
    status: 'active',
    currentPickNumber: 121,
    pickTimerSeconds: 90,
    turnStartedAt: null,
    createdAt: '2026-12-20T10:00:00.000Z',
  };

  const activeTeams: LeagueTeam[] = [
    { id: 'team_lrcp_1', leagueId: activeLeagueId, userId: u1.id, managerName: 'Patrick', teamName: 'Lanterne Rouge CC', draftSlot: 1 },
    { id: 'team_lrcp_2', leagueId: activeLeagueId, userId: u2.id, managerName: 'Benji', teamName: 'Flandrien Cobbles', draftSlot: 2 },
    { id: 'team_lrcp_3', leagueId: activeLeagueId, userId: u3.id, managerName: 'Claire', teamName: 'Hors Catégorie', draftSlot: 3 },
    { id: 'team_lrcp_4', leagueId: activeLeagueId, userId: u4.id, managerName: 'Marco', teamName: 'Echelon Squadra', draftSlot: 4 },
  ];

  // Construct 120 snake picks across rider IDs 1..120 (slightly varied order for realistic competition)
  const activePicks: DraftPick[] = [];
  let pickId = 1;
  const riderOrder = Array.from({ length: 120 }, (_, idx) => idx + 1);
  // Subtle realistic swaps in rounds 1-6 so teams have varied archetypes
  const swapPairs: [number, number][] = [
    [2, 3],
    [5, 6],
    [9, 11],
    [14, 16],
    [21, 23],
  ];
  for (const [a, b] of swapPairs) {
    const tmp = riderOrder[a]!;
    riderOrder[a] = riderOrder[b]!;
    riderOrder[b] = tmp;
  }

  for (let p = 1; p <= 120; p += 1) {
    const turn = getSnakeTurn(p, activeTeams, 30);
    if (!turn?.team) continue;
    activePicks.push({
      id: pickId++,
      leagueId: activeLeagueId,
      teamId: turn.team.id,
      riderId: riderOrder[p - 1]!,
      pickNumber: p,
      roundNumber: turn.roundNumber,
      pickedAt: new Date(Date.UTC(2026, 11, 20, 18, 0, p * 15)).toISOString(),
    });
  }

  // Also seed a live Drafting League (4 picks in) so you can jump straight into a live snake draft!
  const draftLeagueId = 'league_spring_draft';
  const draftLeague: League = {
    id: draftLeagueId,
    name: '2027 Snake Draft',
    seasonYear: 2027,
    inviteCode: 'TOUR2027',
    commissionerId: u1.id,
    rosterSize: 30,
    poolScope: 'wt_only',
    visibility: 'private',
    status: 'drafting',
    currentPickNumber: 5,
    pickTimerSeconds: 90,
    turnStartedAt: new Date().toISOString(),
    createdAt: '2026-12-24T12:00:00.000Z',
  };

  const draftTeams: LeagueTeam[] = [
    { id: 'team_draft_1', leagueId: draftLeagueId, userId: u1.id, managerName: 'Patrick', teamName: 'Velo Club Patrick', draftSlot: 1 },
    { id: 'team_draft_2', leagueId: draftLeagueId, userId: u2.id, managerName: 'Benji', teamName: 'Koppenberg Racing', draftSlot: 2 },
    { id: 'team_draft_3', leagueId: draftLeagueId, userId: u3.id, managerName: 'Claire', teamName: 'Col du Tourmalet', draftSlot: 3 },
  ];

  // 4 initial picks already made (Round 1: slot 1, 2, 3; Round 2 pick 4: slot 3; now pick 5 is slot 2)
  const starterRiders = [1, 2, 3, 4];
  const draftPicks: DraftPick[] = starterRiders.map((riderId, idx) => {
    const p = idx + 1;
    const turn = getSnakeTurn(p, draftTeams, 30)!;
    return {
      id: pickId++,
      leagueId: draftLeagueId,
      teamId: turn.team!.id,
      riderId,
      pickNumber: p,
      roundNumber: turn.roundNumber,
      pickedAt: new Date(Date.now() - (5 - p) * 60_000).toISOString(),
    };
  });

  return {
    version: 1,
    currentUserId: null,
    accounts: [u1, u2, u3, u4],
    leagues: [draftLeague, activeLeague],
    teams: [...draftTeams, ...activeTeams],
    picks: [...draftPicks, ...activePicks],
    queues: {
      team_draft_1: [5, 8, 12, 19],
    },
    nextPickId: pickId,
  };
}

export class LocalDemoBackend implements PelotonBackend {
  readonly mode = 'demo' as const;
  private authListeners = new Set<(user: UserProfile | null) => void>();
  private leagueListeners = new Map<string, Set<() => void>>();
  private channel: BroadcastChannel | null = null;

  constructor() {
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(CHANNEL_NAME);
      this.channel.onmessage = (event: MessageEvent<{ leagueId?: string }>) => {
        const leagueId = event.data?.leagueId;
        if (leagueId) {
          this.notifyLeagueLocal(leagueId);
        }
      };
    }
  }

  private readState(): DemoStoreState {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DemoStoreState;
        if (parsed && parsed.version === 1) return parsed;
      }
    } catch {
      // Ignore corrupted localStorage and rebuild seed
    }
    const seeded = buildInitialDemoState();
    this.writeState(seeded);
    return seeded;
  }

  private writeState(state: DemoStoreState, changedLeagueId?: string): void {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    if (changedLeagueId) {
      this.notifyLeagueLocal(changedLeagueId);
      this.channel?.postMessage({ leagueId: changedLeagueId });
    }
  }

  private notifyAuth(user: UserProfile | null): void {
    for (const cb of this.authListeners) cb(user);
  }

  private notifyLeagueLocal(leagueId: string): void {
    const set = this.leagueListeners.get(leagueId);
    if (!set) return;
    for (const cb of set) cb();
  }

  private toPublicUser(acc: DemoAccount): UserProfile {
    return {
      id: acc.id,
      email: acc.email,
      displayName: acc.displayName,
      avatarUrl: acc.avatarUrl,
    };
  }

  async getCurrentUser(): Promise<UserProfile | null> {
    const state = this.readState();
    if (!state.currentUserId) return null;
    const acc = state.accounts.find((a) => a.id === state.currentUserId);
    return acc ? this.toPublicUser(acc) : null;
  }

  onAuthStateChange(cb: (user: UserProfile | null) => void): () => void {
    this.authListeners.add(cb);
    return () => {
      this.authListeners.delete(cb);
    };
  }

  async signInWithPassword(email: string, password: string): Promise<UserProfile> {
    const state = this.readState();
    const normalized = email.trim().toLowerCase();
    const acc = state.accounts.find((a) => a.email.toLowerCase() === normalized);
    if (!acc) {
      throw new Error('No demo account found with that email. Try patrick@pelotondraft.local or create one.');
    }
    if (acc.passwordHash !== password) {
      throw new Error('Incorrect password (demo accounts use "demo1234").');
    }
    state.currentUserId = acc.id;
    this.writeState(state);
    const pub = this.toPublicUser(acc);
    this.notifyAuth(pub);
    return pub;
  }

  async signUpWithPassword(
    email: string,
    password: string,
    displayName: string,
  ): Promise<UserProfile> {
    const state = this.readState();
    const normalized = email.trim().toLowerCase();
    if (state.accounts.some((a) => a.email.toLowerCase() === normalized)) {
      throw new Error('An account with that email already exists. Please sign in.');
    }
    const created: DemoAccount = {
      id: randomId('user'),
      email: normalized,
      displayName: displayName.trim() || normalized.split('@')[0] || 'Manager',
      avatarUrl: null,
      passwordHash: password,
    };
    state.accounts.push(created);
    state.currentUserId = created.id;
    this.writeState(state);
    const pub = this.toPublicUser(created);
    this.notifyAuth(pub);
    return pub;
  }

  async signInWithMagicLink(email: string): Promise<void> {
    const state = this.readState();
    const normalized = email.trim().toLowerCase();
    let acc = state.accounts.find((a) => a.email.toLowerCase() === normalized);
    if (!acc) {
      acc = {
        id: randomId('user'),
        email: normalized,
        displayName: normalized.split('@')[0] || 'Manager',
        avatarUrl: null,
        passwordHash: 'magic',
      };
      state.accounts.push(acc);
    }
    state.currentUserId = acc.id;
    this.writeState(state);
    this.notifyAuth(this.toPublicUser(acc));
  }

  async signOut(): Promise<void> {
    const state = this.readState();
    state.currentUserId = null;
    this.writeState(state);
    this.notifyAuth(null);
  }

  async getRidersCatalog(): Promise<Rider[]> {
    return loadStaticRiderCatalog();
  }

  async getRiderInjuryStatuses(): Promise<RiderInjuryStatus[]> {
    // Returns empty honestly until real 2027 injury reports are synced into Supabase
    return [];
  }

  private requireUser(state: DemoStoreState): DemoAccount {
    const acc = state.accounts.find((a) => a.id === state.currentUserId);
    if (!acc) throw new Error('Please sign in first.');
    return acc;
  }

  async listMyLeagues(): Promise<LeagueSnapshot[]> {
    const state = this.readState();
    const user = this.requireUser(state);
    const myLeagueIds = new Set(
      state.teams.filter((t) => t.userId === user.id).map((t) => t.leagueId),
    );
    const matching = state.leagues.filter(
      (l) => l.commissionerId === user.id || myLeagueIds.has(l.id),
    );
    return matching.map((l) => this.buildSnapshot(state, l, user.id));
  }

  async listPublicLobbyLeagues(): Promise<LeagueSnapshot[]> {
    const state = this.readState();
    const user = this.requireUser(state);
    return state.leagues
      .filter((l) => l.visibility === 'public' && l.status === 'lobby')
      .map((l) => this.buildSnapshot(state, l, user.id));
  }

  async getLeagueSnapshot(leagueId: string): Promise<LeagueSnapshot> {
    const state = this.readState();
    const user = this.requireUser(state);
    const league = state.leagues.find((l) => l.id === leagueId);
    if (!league) throw new Error('League not found.');
    return this.buildSnapshot(state, league, user.id);
  }

  private buildSnapshot(state: DemoStoreState, league: League, userId: string): LeagueSnapshot {
    const teams = state.teams
      .filter((t) => t.leagueId === league.id)
      .sort((a, b) => a.draftSlot - b.draftSlot);
    const picks = state.picks
      .filter((p) => p.leagueId === league.id)
      .sort((a, b) => a.pickNumber - b.pickNumber);
    const myTeam = teams.find((t) => t.userId === userId);
    return {
      league,
      teams,
      picks,
      myQueueRiderIds: myTeam ? [...(state.queues[myTeam.id] ?? [])] : [],
    };
  }

  async createLeague(input: CreateLeagueInput): Promise<League> {
    const state = this.readState();
    const user = this.requireUser(state);

    const league: League = {
      id: randomId('league'),
      name: input.name.trim(),
      seasonYear: input.seasonYear,
      inviteCode: randomInviteCode(),
      commissionerId: user.id,
      rosterSize: Math.min(30, Math.max(5, input.rosterSize)),
      poolScope: 'wt_only',
      visibility: input.visibility,
      status: 'lobby',
      currentPickNumber: 1,
      pickTimerSeconds: input.pickTimerSeconds,
      turnStartedAt: null,
      createdAt: new Date().toISOString(),
    };
    const team: LeagueTeam = {
      id: randomId('team'),
      leagueId: league.id,
      userId: user.id,
      managerName: user.displayName,
      teamName: input.teamName.trim(),
      draftSlot: 1,
    };

    state.leagues.unshift(league);
    state.teams.push(team);
    this.writeState(state, league.id);
    return league;
  }

  async joinLeagueByCode(inviteCode: string, teamName: string): Promise<League> {
    const state = this.readState();
    const user = this.requireUser(state);
    const normalized = inviteCode.trim().toUpperCase();
    const league = state.leagues.find((l) => l.inviteCode.toUpperCase() === normalized);
    if (!league) throw new Error('No league found with that invite code.');
    if (league.status !== 'lobby') {
      throw new Error('This league has already started drafting.');
    }
    const existing = state.teams.find(
      (t) => t.leagueId === league.id && t.userId === user.id,
    );
    if (existing) return league;

    const leagueTeams = state.teams.filter((t) => t.leagueId === league.id);
    const nextSlot = leagueTeams.reduce((max, t) => Math.max(max, t.draftSlot), 0) + 1;
    state.teams.push({
      id: randomId('team'),
      leagueId: league.id,
      userId: user.id,
      managerName: user.displayName,
      teamName: teamName.trim(),
      draftSlot: nextSlot,
    });
    this.writeState(state, league.id);
    return league;
  }

  async joinPublicLeague(leagueId: string, teamName: string): Promise<League> {
    const state = this.readState();
    const league = state.leagues.find((l) => l.id === leagueId);
    if (!league) throw new Error('League not found.');
    if (league.visibility !== 'public') {
      throw new Error('This league is private and requires an invite code.');
    }
    return this.joinLeagueByCode(league.inviteCode, teamName);
  }

  async updateLeagueSettings(
    leagueId: string,
    input: UpdateLeagueSettingsInput,
  ): Promise<League> {
    const state = this.readState();
    const user = this.requireUser(state);
    const idx = state.leagues.findIndex((l) => l.id === leagueId);
    if (idx === -1) throw new Error('League not found.');
    const prev = state.leagues[idx]!;
    if (prev.commissionerId !== user.id) {
      throw new Error('Only the commissioner can change league settings.');
    }
    if (input.rosterSize !== undefined && input.rosterSize !== prev.rosterSize) {
      if (prev.status !== 'lobby') {
        throw new Error('Roster size can only be changed before the draft starts.');
      }
    }

    const updated: League = {
      ...prev,
      name: input.name && input.name.trim() ? input.name.trim() : prev.name,
      visibility: input.visibility ?? prev.visibility,
      pickTimerSeconds:
        input.pickTimerSeconds === undefined ? prev.pickTimerSeconds : input.pickTimerSeconds,
      rosterSize:
        input.rosterSize !== undefined
          ? Math.min(30, Math.max(5, input.rosterSize))
          : prev.rosterSize,
    };
    state.leagues[idx] = updated;
    this.writeState(state, leagueId);
    return updated;
  }

  async deleteLeague(leagueId: string): Promise<void> {
    const state = this.readState();
    const user = this.requireUser(state);
    const league = state.leagues.find((l) => l.id === leagueId);
    if (!league) throw new Error('League not found.');
    if (league.commissionerId !== user.id) {
      throw new Error('Only the commissioner can delete this league.');
    }
    const teamIds = new Set(state.teams.filter((t) => t.leagueId === leagueId).map((t) => t.id));
    state.leagues = state.leagues.filter((l) => l.id !== leagueId);
    state.teams = state.teams.filter((t) => t.leagueId !== leagueId);
    state.picks = state.picks.filter((p) => p.leagueId !== leagueId);
    for (const tid of teamIds) delete state.queues[tid];
    this.writeState(state, leagueId);
  }

  async leaveLeague(leagueId: string): Promise<void> {
    const state = this.readState();
    const user = this.requireUser(state);
    const league = state.leagues.find((l) => l.id === leagueId);
    if (!league) throw new Error('League not found.');
    if (league.status !== 'lobby') {
      throw new Error('Cannot leave a league after the draft has started.');
    }
    if (league.commissionerId === user.id) {
      throw new Error('Commissioner must delete the league instead of leaving.');
    }
    state.teams = state.teams.filter((t) => !(t.leagueId === leagueId && t.userId === user.id));
    // Re-number slots cleanly
    let slot = 1;
    state.teams = state.teams.map((t) =>
      t.leagueId === leagueId ? { ...t, draftSlot: slot++ } : t,
    );
    this.writeState(state, leagueId);
  }

  async renameMyTeam(teamId: string, newName: string): Promise<void> {
    const state = this.readState();
    const user = this.requireUser(state);
    const idx = state.teams.findIndex((t) => t.id === teamId && t.userId === user.id);
    if (idx === -1) throw new Error('Team not found.');
    const prev = state.teams[idx]!;
    state.teams[idx] = { ...prev, teamName: newName.trim() };
    this.writeState(state, prev.leagueId);
  }

  async randomizeDraftOrder(leagueId: string): Promise<void> {
    const state = this.readState();
    const user = this.requireUser(state);
    const league = state.leagues.find((l) => l.id === leagueId);
    if (!league) throw new Error('League not found.');
    if (league.commissionerId !== user.id) {
      throw new Error('Only the commissioner can randomize draft order.');
    }
    if (league.status !== 'lobby') {
      throw new Error('Draft order can only be changed in the lobby.');
    }

    const leagueTeams = state.teams.filter((t) => t.leagueId === leagueId);
    const shuffled = [...leagueTeams];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const tmp = shuffled[i]!;
      shuffled[i] = shuffled[j]!;
      shuffled[j] = tmp;
    }

    const slotById = new Map(shuffled.map((t, idx) => [t.id, idx + 1]));
    state.teams = state.teams.map((t) =>
      slotById.has(t.id) ? { ...t, draftSlot: slotById.get(t.id)! } : t,
    );
    this.writeState(state, leagueId);
  }

  async startDraft(leagueId: string): Promise<League> {
    const state = this.readState();
    const user = this.requireUser(state);
    const idx = state.leagues.findIndex((l) => l.id === leagueId);
    if (idx === -1) throw new Error('League not found.');
    const league = state.leagues[idx]!;
    if (league.commissionerId !== user.id) {
      throw new Error('Only the commissioner can start the draft.');
    }
    const teamCount = state.teams.filter((t) => t.leagueId === leagueId).length;
    if (teamCount < 2) {
      throw new Error('At least 2 teams are required to start a snake draft.');
    }

    const updated: League = {
      ...league,
      status: 'drafting',
      currentPickNumber: 1,
      turnStartedAt: new Date().toISOString(),
    };
    state.leagues[idx] = updated;
    this.writeState(state, leagueId);
    return updated;
  }

  async submitDraftPick(leagueId: string, riderId: number): Promise<DraftPick> {
    const state = this.readState();
    const user = this.requireUser(state);
    const idx = state.leagues.findIndex((l) => l.id === leagueId);
    if (idx === -1) throw new Error('League not found.');
    const league = state.leagues[idx]!;
    if (league.status !== 'drafting') throw new Error('Draft is not active.');

    const teams = state.teams
      .filter((t) => t.leagueId === leagueId)
      .sort((a, b) => a.draftSlot - b.draftSlot);
    const turn = getSnakeTurn(league.currentPickNumber, teams, league.rosterSize);
    if (!turn?.team) throw new Error('Draft is already complete.');

    if (turn.team.userId !== user.id && league.commissionerId !== user.id) {
      throw new Error(`It is currently ${turn.team.teamName}'s turn to pick.`);
    }

    const alreadyTaken = state.picks.some(
      (p) => p.leagueId === leagueId && p.riderId === riderId,
    );
    if (alreadyTaken) throw new Error('That rider has already been drafted in this league.');

    const pick: DraftPick = {
      id: state.nextPickId++,
      leagueId,
      teamId: turn.team.id,
      riderId,
      pickNumber: league.currentPickNumber,
      roundNumber: turn.roundNumber,
      pickedAt: new Date().toISOString(),
    };
    state.picks.push(pick);

    // Remove drafted rider from all queues in this league
    for (const t of teams) {
      if (state.queues[t.id]) {
        state.queues[t.id] = state.queues[t.id]!.filter((id) => id !== riderId);
      }
    }

    const totalPicks = teams.length * league.rosterSize;
    const nextPick = league.currentPickNumber + 1;
    state.leagues[idx] = {
      ...league,
      currentPickNumber: nextPick,
      status: nextPick > totalPicks ? 'active' : 'drafting',
      turnStartedAt: nextPick > totalPicks ? null : new Date().toISOString(),
    };

    this.writeState(state, leagueId);
    return pick;
  }

  async undoLastPick(leagueId: string): Promise<void> {
    const state = this.readState();
    const user = this.requireUser(state);
    const idx = state.leagues.findIndex((l) => l.id === leagueId);
    if (idx === -1) throw new Error('League not found.');
    const league = state.leagues[idx]!;
    if (league.commissionerId !== user.id) {
      throw new Error('Only the commissioner can undo picks.');
    }

    const leaguePicks = state.picks
      .filter((p) => p.leagueId === leagueId)
      .sort((a, b) => b.pickNumber - a.pickNumber);
    const last = leaguePicks[0];
    if (!last) throw new Error('No picks to undo.');

    state.picks = state.picks.filter((p) => p.id !== last.id);
    state.leagues[idx] = {
      ...league,
      status: 'drafting',
      currentPickNumber: last.pickNumber,
      turnStartedAt: new Date().toISOString(),
    };
    this.writeState(state, leagueId);
  }

  async setDraftQueue(teamId: string, riderIds: number[]): Promise<void> {
    const state = this.readState();
    this.requireUser(state);
    state.queues[teamId] = [...riderIds];
    const team = state.teams.find((t) => t.id === teamId);
    this.writeState(state, team?.leagueId);
  }

  subscribeToLeague(leagueId: string, onUpdate: () => void): () => void {
    const set = this.leagueListeners.get(leagueId) ?? new Set<() => void>();
    set.add(onUpdate);
    this.leagueListeners.set(leagueId, set);
    return () => {
      set.delete(onUpdate);
    };
  }

  subscribeToPresence(
    leagueId: string,
    user: UserProfile,
    onPresenceChange: (members: OnlineMember[]) => void,
  ): () => void {
    const activeMap = new Map<string, OnlineMember>();
    const putSelf = () => {
      activeMap.set(user.id, {
        userId: user.id,
        displayName: user.displayName,
        lastSeenAt: new Date().toISOString(),
      });
    };
    const emit = () => {
      const cutoff = Date.now() - 12_000;
      for (const [uid, m] of activeMap.entries()) {
        if (uid !== user.id && new Date(m.lastSeenAt).getTime() < cutoff) {
          activeMap.delete(uid);
        }
      }
      putSelf();
      onPresenceChange(Array.from(activeMap.values()));
    };

    emit();
    if (typeof BroadcastChannel === 'undefined') {
      return () => {};
    }

    const ch = new BroadcastChannel(PRESENCE_CHANNEL_NAME);
    const ping = () => {
      ch.postMessage({
        type: 'heartbeat',
        leagueId,
        userId: user.id,
        displayName: user.displayName,
        ts: new Date().toISOString(),
      });
    };

    ch.onmessage = (ev: MessageEvent<{ type?: string; leagueId?: string; userId?: string; displayName?: string; ts?: string }>) => {
      const msg = ev.data;
      if (!msg || msg.leagueId !== leagueId || !msg.userId) return;
      if (msg.type === 'leave') {
        activeMap.delete(msg.userId);
        emit();
      } else if (msg.type === 'heartbeat') {
        activeMap.set(msg.userId, {
          userId: msg.userId,
          displayName: msg.displayName ?? 'Manager',
          lastSeenAt: msg.ts ?? new Date().toISOString(),
        });
        emit();
      }
    };

    ping();
    const interval = window.setInterval(() => {
      ping();
      emit();
    }, 4000);

    return () => {
      window.clearInterval(interval);
      ch.postMessage({ type: 'leave', leagueId, userId: user.id });
      ch.close();
    };
  }

  async addDemoManagerToLeague(
    leagueId: string,
    managerName: string,
    teamName: string,
  ): Promise<void> {
    const state = this.readState();
    this.requireUser(state);
    const league = state.leagues.find((l) => l.id === leagueId);
    if (!league || league.status !== 'lobby') {
      throw new Error('Can only add managers while the league is in the lobby.');
    }
    const existingTeams = state.teams.filter((t) => t.leagueId === leagueId);
    const nextSlot = existingTeams.reduce((m, t) => Math.max(m, t.draftSlot), 0) + 1;

    const fakeUserId = randomId('demo_mgr');
    state.teams.push({
      id: randomId('team'),
      leagueId,
      userId: fakeUserId,
      managerName: managerName.trim(),
      teamName: teamName.trim(),
      draftSlot: nextSlot,
    });
    this.writeState(state, leagueId);
  }

  async autoDraftNextPickDemo(leagueId: string): Promise<DraftPick | null> {
    const catalog = await this.getRidersCatalog();
    const state = this.readState();
    const league = state.leagues.find((l) => l.id === leagueId);
    if (!league || league.status !== 'drafting') return null;

    const taken = new Set(
      state.picks.filter((p) => p.leagueId === leagueId).map((p) => p.riderId),
    );
    const bestAvailable = catalog.find((r) => !taken.has(r.id));
    if (!bestAvailable) return null;
    return this.submitDraftPick(leagueId, bestAvailable.id);
  }
}
