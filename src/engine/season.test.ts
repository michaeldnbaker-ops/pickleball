import { describe, expect, it } from 'vitest';
import { chicagoYear, computeSeasonBoard, dateInSeason, defaultSeason, filterBySeason, isStoneCreek, type SeasonEv } from './season';
import { STONE_CREEK_2026_BELTS, STONE_CREEK_2026_BOARD } from './archive2026';
import { creditBoard, creditMatches, creditTrophies } from './credit';

describe('America/Chicago season date logic', () => {
  it('defaults to 2026 through Dec 31, 2026 11:59:59 PM CT and switches to 2027 at Jan 1, 2027 12:00:00 AM CT', () => {
    const dec31Midday = new Date('2026-12-31T19:00:00Z'); // 1:00 PM CT
    const dec31LastSec = new Date('2027-01-01T05:59:59Z'); // 11:59:59 PM CT (UTC is already 2027!)
    const jan1Midnight = new Date('2027-01-01T06:00:00Z'); // 12:00:00 AM CT
    const jan1Morning = new Date('2027-01-01T14:00:00Z'); // 8:00 AM CT

    expect(chicagoYear(dec31Midday)).toBe(2026);
    expect(defaultSeason(dec31Midday)).toBe('2026');
    expect(chicagoYear(dec31LastSec)).toBe(2026);
    expect(defaultSeason(dec31LastSec)).toBe('2026');

    expect(chicagoYear(jan1Midnight)).toBe(2027);
    expect(defaultSeason(jan1Midnight)).toBe('2027');
    expect(chicagoYear(jan1Morning)).toBe(2027);
    expect(defaultSeason(jan1Morning)).toBe('2027');
  });

  it('partitions dates strictly at 2027-01-01', () => {
    expect(dateInSeason('2026-12-31T10:30', '2026')).toBe(true);
    expect(dateInSeason('2026-12-31T10:30', '2027')).toBe(false);
    expect(dateInSeason('2027-01-01T08:00', '2027')).toBe(true);
    expect(dateInSeason('2027-01-01T08:00', '2026')).toBe(false);
    expect(dateInSeason('', '2026')).toBe(true);
    expect(dateInSeason('', '2027')).toBe(false);
  });

  it('recognizes Stone Creek case-insensitively and leaves other clubs alone', () => {
    expect(isStoneCreek('Stone Creek')).toBe(true);
    expect(isStoneCreek('stone creek')).toBe(true);
    expect(isStoneCreek(undefined)).toBe(true);
    expect(isStoneCreek('Francos')).toBe(false);
    expect(isStoneCreek('Beau Chene')).toBe(false);
  });
});

describe('2027 fresh Stone Creek board computation', () => {
  it('starts at zero when there are no finished 2027 events', () => {
    expect(computeSeasonBoard([], 'Stone Creek')).toEqual([]);
    const unfinished: SeasonEv = {
      date: '2027-01-01T08:00',
      clubName: 'Stone Creek',
      finished: false,
      players: [{ id: 'a', name: 'Jeff Stempel' }, { id: 'b', name: 'Michael Baker' }],
      rounds: [],
    };
    expect(computeSeasonBoard([{ code: '4ZYN4C', ev: unfinished }], 'Stone Creek')).toEqual([]);
  });

  it('counts finished Jan 1, 2027 games, trophies, pickles, subs, and excludes guests', () => {
    const ev: SeasonEv = {
      date: '2027-01-01T08:00',
      clubName: 'Stone Creek',
      finished: true,
      players: [
        { id: 'p1', name: 'Jeff Stempel' },
        { id: 'p2', name: 'Michael Baker' },
        { id: 'p3', name: 'George N Landrum' },
        { id: 'p4', name: 'Guest', guest: true },
      ],
      subs: [{ slot: 'p3', from: 1, name: 'Craig Newman' }],
      rounds: [
        { n: 1, matches: [{ court: 1, a: ['p1', 'p2'], b: ['p3', 'p4'], sa: 11, sb: 0 }] },
      ],
    };
    const board = computeSeasonBoard([{ code: '4ZYN4C', ev }], 'Stone Creek');
    expect(board.map(r => r.k).sort()).toEqual(['craig newman', 'jeff stempel', 'michael baker']);
    const jeff = board.find(r => r.k === 'jeff stempel')!;
    expect(jeff).toMatchObject({ games: 1, wins: 1, losses: 0, pf: 11, pa: 0, diff: 11, events: 1, trophies: 1, silver: 0, pickles: 0 });
    const craig = board.find(r => r.k === 'craig newman')!;
    expect(craig).toMatchObject({ games: 1, wins: 0, losses: 1, pf: 0, pa: 11, diff: -11, events: 1, trophies: 0, silver: 1, pickles: 1 });
  });

  it('never leaks Dec 10, 2026 credit into 2027 filtered results', () => {
    const m2026 = creditMatches([], 'Jeff Stempel', 'Stone Creek');
    expect(m2026.length).toBe(3);
    expect(filterBySeason(m2026, '2027')).toEqual([]);
    expect(filterBySeason(m2026, '2026').length).toBe(3);

    const t2026 = creditTrophies([], 'Jeff Stempel', 'Stone Creek');
    expect(t2026.length).toBe(2);
    expect(filterBySeason(t2026, '2027')).toEqual([]);
    expect(filterBySeason(t2026, '2026').length).toBe(2);

    expect(creditBoard([], 'Stone Creek', false)).toEqual([]);
  });
});

describe('Frozen 2026 Stone Creek archive', () => {
  it('preserves Craig Newman final merged 2026 line with no duplicate alias rows', () => {
    expect(STONE_CREEK_2026_BOARD.length).toBe(37);
    const craig = STONE_CREEK_2026_BOARD.find(r => r.k === 'craig newman')!;
    expect(craig).toMatchObject({
      name: 'Craig Newman',
      games: 86,
      wins: 38,
      losses: 48,
      pf: 742,
      pa: 779,
      diff: -37,
      events: 17,
      trophies: 0,
      silver: 2,
      pickles: 2,
    });
    const bad = STONE_CREEK_2026_BOARD.filter(r =>
      ['craig', 'totsy', 't o t s y', 'newman', 'craig e.', 'jeremiah johnson (totsy)', 'joey freshwater (totsy)', 'barry wood (totsy)'].includes(r.k)
    );
    expect(bad).toEqual([]);
  });

  it('preserves 2026 year-end belts', () => {
    expect(STONE_CREEK_2026_BELTS.holder?.k).toBe('kyle chittenden');
    expect(STONE_CREEK_2026_BELTS.ic?.k).toBe('kyle chittenden');
  });
});
