import { describe, expect, it } from 'vitest';
import {
  getPickNumberForBoardCell,
  getSnakeDraftSlot,
  getSnakeTurn,
  getUpcomingSnakeTurns,
} from './snakeDraft';
import type { LeagueTeam } from '../types/domain';

const sampleTeams: LeagueTeam[] = [
  { id: 't1', leagueId: 'l1', userId: 'u1', managerName: 'Patrick', teamName: 'Broglic FC', draftSlot: 1 },
  { id: 't2', leagueId: 'l1', userId: 'u2', managerName: 'Benji', teamName: 'Flandrien CC', draftSlot: 2 },
  { id: 't3', leagueId: 'l1', userId: 'u3', managerName: 'Claire', teamName: 'Col du Galibier', draftSlot: 3 },
  { id: 't4', leagueId: 'l1', userId: 'u4', managerName: 'Marco', teamName: 'Gruppetto Racing', draftSlot: 4 },
];

describe('snakeDraft', () => {
  it('snakes forward on odd rounds and reverses on even rounds', () => {
    const slots = Array.from({ length: 12 }, (_, i) => getSnakeDraftSlot(i + 1, 4));
    expect(slots).toEqual([1, 2, 3, 4, 4, 3, 2, 1, 1, 2, 3, 4]);
  });

  it('handles 2-team head-to-head LRCP format across 30 rounds (60 picks)', () => {
    const firstSix = Array.from({ length: 6 }, (_, i) => getSnakeDraftSlot(i + 1, 2));
    expect(firstSix).toEqual([1, 2, 2, 1, 1, 2]);
    // Final pick (60) is round 30 (even), so slot 1 picks last
    expect(getSnakeDraftSlot(60, 2)).toBe(1);
  });

  it('maps board cells back to overall pick numbers symmetrically', () => {
    for (let round = 1; round <= 30; round += 1) {
      for (let slot = 1; slot <= 4; slot += 1) {
        const pick = getPickNumberForBoardCell(round, slot, 4);
        expect(getSnakeDraftSlot(pick, 4)).toBe(slot);
      }
    }
  });

  it('returns null once draft exceeds teamCount * rosterSize', () => {
    expect(getSnakeTurn(121, sampleTeams, 30)).toBeNull();
    const last = getSnakeTurn(120, sampleTeams, 30);
    expect(last?.roundNumber).toBe(30);
    expect(last?.direction).toBe('reverse');
    expect(last?.team?.id).toBe('t1');
  });

  it('returns upcoming turns capped at end of draft', () => {
    const turns = getUpcomingSnakeTurns(118, sampleTeams, 30, 10);
    expect(turns.map((t) => t.pickNumber)).toEqual([118, 119, 120]);
  });
});
