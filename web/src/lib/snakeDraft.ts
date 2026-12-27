import type { LeagueTeam } from '../types/domain';

export interface SnakeTurn {
  readonly pickNumber: number;
  readonly roundNumber: number;
  readonly pickInRound: number;
  readonly draftSlot: number;
  readonly direction: 'forward' | 'reverse';
  readonly team: LeagueTeam | null;
}

/**
 * Computes the 1-indexed draft slot for any overall pick number in a snake draft.
 * Round 1: 1 -> N (forward)
 * Round 2: N -> 1 (reverse)
 * Round 3: 1 -> N (forward), etc.
 */
export function getSnakeDraftSlot(pickNumber: number, teamCount: number): number {
  if (pickNumber < 1 || teamCount < 1) {
    throw new RangeError('pickNumber and teamCount must be positive integers');
  }
  const roundNumber = Math.floor((pickNumber - 1) / teamCount) + 1;
  const offsetInRound = (pickNumber - 1) % teamCount;
  return roundNumber % 2 === 1 ? offsetInRound + 1 : teamCount - offsetInRound;
}

export function getSnakeTurn(
  pickNumber: number,
  teams: readonly LeagueTeam[],
  rosterSize: number,
): SnakeTurn | null {
  const teamCount = teams.length;
  if (teamCount === 0 || pickNumber < 1 || pickNumber > teamCount * rosterSize) {
    return null;
  }
  const roundNumber = Math.floor((pickNumber - 1) / teamCount) + 1;
  const pickInRound = ((pickNumber - 1) % teamCount) + 1;
  const direction: 'forward' | 'reverse' = roundNumber % 2 === 1 ? 'forward' : 'reverse';
  const draftSlot = getSnakeDraftSlot(pickNumber, teamCount);
  const team = teams.find((t) => t.draftSlot === draftSlot) ?? null;

  return {
    pickNumber,
    roundNumber,
    pickInRound,
    draftSlot,
    direction,
    team,
  };
}

/**
 * Generates the full upcoming sequence of snake picks starting at `fromPickNumber`.
 */
export function getUpcomingSnakeTurns(
  fromPickNumber: number,
  teams: readonly LeagueTeam[],
  rosterSize: number,
  limit = 12,
): SnakeTurn[] {
  const totalPicks = teams.length * rosterSize;
  const out: SnakeTurn[] = [];
  for (let p = fromPickNumber; p <= totalPicks && out.length < limit; p += 1) {
    const turn = getSnakeTurn(p, teams, rosterSize);
    if (turn) out.push(turn);
  }
  return out;
}

/**
 * Returns the overall pick number for a given (roundNumber, draftSlot) cell on the draft board.
 */
export function getPickNumberForBoardCell(
  roundNumber: number,
  draftSlot: number,
  teamCount: number,
): number {
  const base = (roundNumber - 1) * teamCount;
  return roundNumber % 2 === 1 ? base + draftSlot : base + (teamCount - draftSlot + 1);
}
