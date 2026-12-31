import { describe, expect, it } from 'vitest';
import { STONE_CREEK_2026_BOARD } from './archive2026';
import { combineUnique, computeSeasonBoard, stoneCreekStatsName, type SeasonEv } from './season';
import live from './fixtures/eric-deroche-2026.json';

describe('Eric Deroche stats', () => {
  it('keeps exactly one row in 2026 with the live renamed numbers', () => {
    expect(STONE_CREEK_2026_BOARD.filter(p => /^eric/i.test(p.name) || /deroche/i.test(p.name))).toEqual([live]);
  });

  it('shows the full name for new 2027 Stone Creek games, including substitutes and added past games', () => {
    const players = [{ id: 'a', name: 'Eric Deroche' }, { id: 'b', name: 'Michael Baker' }, { id: 'c', name: 'Jeff Stempel' }, { id: 'd', name: 'Owen Stempel' }];
    const first: SeasonEv = { finished: true, date: '2027-01-01T08:00', players, rounds: [{ n: 1, matches: [{ court: 1, a: ['a', 'b'], b: ['c', 'd'], sa: 11, sb: 5 }] }] };
    const sub: SeasonEv = { ...first, date: '2027-01-02T08:00', subs: [{ slot: 'a', from: 1, name: ' ERIC ' }] };
    const past: SeasonEv = { ...first, date: '2027-01-03T08:00', players: players.map(p => p.id === 'a' ? { ...p, name: 'Eric' } : p) };
    const board = computeSeasonBoard([{ code: 'A', ev: first }, { code: 'B', ev: sub }, { code: 'C', ev: past }], 'Stone Creek');
    expect(board.some(p => p.k === 'eric')).toBe(false);
    expect(board.find(p => p.k === 'eric deroche')).toMatchObject({ name: 'Eric Deroche', games: 3, wins: 3, events: 3 });
  });

  it('does not rename another club’s Eric or count a repeated match twice', () => {
    expect(stoneCreekStatsName('Eric', 'Stone Creek')).toBe('Eric Deroche');
    expect(stoneCreekStatsName('Eric', 'Francos')).toBe('Eric');
    const ev: SeasonEv = { finished: true, date: '2027-01-01T08:00', clubName: 'Francos', players: [{ id: 'a', name: 'Eric' }, { id: 'b', name: 'Other' }], rounds: [{ n: 1, matches: [{ court: 1, a: ['a'], b: ['b'], sa: 11, sb: 5 }] }] };
    expect(computeSeasonBoard([{ code: 'A', ev }], 'Francos').find(p => p.k === 'eric')?.name).toBe('Eric');
    expect(combineUnique([{ id: '1' }], [{ id: '1' }, { id: '2' }], x => x.id)).toEqual([{ id: '1' }, { id: '2' }]);
  });
});
