import type {
  CreateLeagueInput,
  DraftPick,
  League,
  LeagueSnapshot,
  Rider,
  UserProfile,
} from '../../types/domain';

export interface PelotonBackend {
  readonly mode: 'supabase' | 'demo';

  // Auth
  getCurrentUser(): Promise<UserProfile | null>;
  onAuthStateChange(cb: (user: UserProfile | null) => void): () => void;
  signInWithPassword(email: string, password: string): Promise<UserProfile>;
  signUpWithPassword(email: string, password: string, displayName: string): Promise<UserProfile>;
  signInWithMagicLink(email: string): Promise<void>;
  signOut(): Promise<void>;

  // Riders catalog (strictly UCI WorldTour)
  getRidersCatalog(): Promise<Rider[]>;

  // Leagues
  listMyLeagues(): Promise<LeagueSnapshot[]>;
  getLeagueSnapshot(leagueId: string): Promise<LeagueSnapshot>;
  createLeague(input: CreateLeagueInput): Promise<League>;
  joinLeagueByCode(inviteCode: string, teamName: string): Promise<League>;
  renameMyTeam(teamId: string, newName: string): Promise<void>;
  randomizeDraftOrder(leagueId: string): Promise<void>;
  startDraft(leagueId: string): Promise<League>;

  // Snake draft actions
  submitDraftPick(leagueId: string, riderId: number): Promise<DraftPick>;
  undoLastPick(leagueId: string): Promise<void>;
  setDraftQueue(teamId: string, riderIds: number[]): Promise<void>;

  // Live subscription
  subscribeToLeague(leagueId: string, onUpdate: () => void): () => void;

  // Demo-only helpers (optional)
  addDemoManagerToLeague?(leagueId: string, managerName: string, teamName: string): Promise<void>;
  autoDraftNextPickDemo?(leagueId: string): Promise<DraftPick | null>;
}
