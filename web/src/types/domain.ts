import { z } from 'zod';

export const RIDER_TYPES = [
  'GC',
  'Climber',
  'Sprinter',
  'Classics',
  'Time Trialist',
  'Puncheur',
  'All-Rounder',
] as const;

export const RiderTypeSchema = z.enum(RIDER_TYPES);
export type RiderType = z.infer<typeof RiderTypeSchema>;

export const UciBreakdownSchema = z.object({
  stageRaces: z.number().int().nonnegative(),
  oneDayRaces: z.number().int().nonnegative(),
  grandTours: z.number().int().nonnegative(),
  worldTourOneDay: z.number().int().nonnegative(),
  championshipsAndTt: z.number().int().nonnegative(),
  proSeriesAndOther: z.number().int().nonnegative(),
});
export type UciBreakdown = z.infer<typeof UciBreakdownSchema>;

export const SpecialtyScoresSchema = z.object({
  oneDay: z.number().int().min(0).max(100),
  gc: z.number().int().min(0).max(100),
  tt: z.number().int().min(0).max(100),
  sprint: z.number().int().min(0).max(100),
  climber: z.number().int().min(0).max(100),
});
export type SpecialtyScores = z.infer<typeof SpecialtyScoresSchema>;

export const RaceResultSchema = z.object({
  season: z.number().int(),
  raceDate: z.string(),
  raceName: z.string(),
  raceClass: z.string(),
  stageLabel: z.string(),
  position: z.string(),
  uciPoints: z.number().int().nonnegative(),
  externalKey: z.string(),
});
export type RaceResult = z.infer<typeof RaceResultSchema>;

export const UpcomingRaceSchema = z.object({
  raceDate: z.string(),
  raceName: z.string(),
  raceClass: z.string(),
  confirmed: z.boolean(),
});
export type UpcomingRace = z.infer<typeof UpcomingRaceSchema>;

export const PointsSnapshotSchema = z.object({
  date: z.string(),
  points: z.number().int().nonnegative(),
});
export type PointsSnapshot = z.infer<typeof PointsSnapshotSchema>;

export const RiderSchema = z.object({
  id: z.number().int().positive(),
  pcsSlug: z.string(),
  uciId: z.string().optional(),
  uciObjectId: z.number().int().optional(),
  uciProfileUrl: z.string().optional(),
  fullName: z.string(),
  nationality: z.string().length(2),
  teamName: z.string(),
  teamCode: z.string(),
  teamDivision: z.literal('WT'),
  birthdate: z.string().nullable(),
  weightKg: z.number().nullable(),
  heightCm: z.number().int().nullable(),
  photoUrl: z.string().nullable(),
  riderType: RiderTypeSchema,
  uciBreakdown: UciBreakdownSchema.optional(),
  specialtyScores: SpecialtyScoresSchema,
  uciPointsCurrentSeason: z.number().int().nonnegative(),
  uciPointsPrevSeason: z.number().int().nonnegative(),
  uciRank: z.number().int().positive().nullable(),
  results: z.array(RaceResultSchema),
  upcomingRaces: z.array(UpcomingRaceSchema),
  pointsHistory: z.array(PointsSnapshotSchema),
});
export type Rider = z.infer<typeof RiderSchema>;

export const DataSourceInfoSchema = z.object({
  rankings: z.string(),
  prevSeasonRankingDate: z.string().nullable(),
  currentRankingDate: z.string().nullable(),
  biometricsAndPhotos: z.string(),
  note: z.string(),
});
export type DataSourceInfo = z.infer<typeof DataSourceInfoSchema>;

export const RiderCatalogSchema = z.object({
  generatedAt: z.string(),
  season: z.number().int(),
  dataSource: DataSourceInfoSchema.optional(),
  worldTeams: z.record(z.string(), z.string()),
  riders: z.array(RiderSchema),
});
export type RiderCatalog = z.infer<typeof RiderCatalogSchema>;

export type LeagueStatus = 'lobby' | 'drafting' | 'active' | 'completed';
export type LeagueVisibility = 'private' | 'public';

export interface OnlineMember {
  readonly userId: string;
  readonly displayName: string;
  readonly lastSeenAt: string;
}

export interface RiderInjuryStatus {
  readonly riderId: number;
  readonly status: 'active' | 'injured' | 'sick' | 'dns';
  readonly headline: string;
  readonly expectedReturn: string | null;
  readonly sourceName: string | null;
  readonly sourceUrl: string | null;
  readonly reportedAt: string;
}

export interface UserProfile {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
  readonly avatarUrl: string | null;
}

export interface League {
  readonly id: string;
  readonly name: string;
  readonly seasonYear: number;
  readonly inviteCode: string;
  readonly commissionerId: string;
  readonly rosterSize: number;
  readonly poolScope: 'wt_only';
  readonly visibility: LeagueVisibility;
  readonly status: LeagueStatus;
  readonly currentPickNumber: number;
  readonly pickTimerSeconds: number | null;
  readonly turnStartedAt: string | null;
  readonly createdAt: string;
}

export interface LeagueTeam {
  readonly id: string;
  readonly leagueId: string;
  readonly userId: string;
  readonly managerName: string;
  readonly teamName: string;
  readonly draftSlot: number;
}

export interface DraftPick {
  readonly id: number;
  readonly leagueId: string;
  readonly teamId: string;
  readonly riderId: number;
  readonly pickNumber: number;
  readonly roundNumber: number;
  readonly pickedAt: string;
}

export interface LeagueSnapshot {
  readonly league: League;
  readonly teams: LeagueTeam[];
  readonly picks: DraftPick[];
  readonly myQueueRiderIds: number[];
}

export interface UpdateLeagueSettingsInput {
  readonly name?: string;
  readonly visibility?: LeagueVisibility;
  readonly pickTimerSeconds?: number | null;
  readonly rosterSize?: number;
}

export interface CreateLeagueInput {
  readonly name: string;
  readonly teamName: string;
  readonly seasonYear: number;
  readonly rosterSize: number;
  readonly pickTimerSeconds: number | null;
  readonly visibility: LeagueVisibility;
}
