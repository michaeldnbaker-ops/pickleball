import { describe, it, expect } from 'vitest';
import FIX from './fixtures/stats-dec-17-2026';
import { creditBoard, creditMatches, creditTrophies, DEC10_MATCHES } from './credit';
import { rankBoard } from './engine';

// Live API responses, Dec 17, 2026 (after the Newman -> Craig Newman merge, before any Dec 10 credit).
type Row = { k: string; name: string; games: number; wins: number; losses: number; pf: number; pa: number; diff: number; events: number; trophies: number; silver: number; pickles: number };
type M = { id: string; code: string; ev_name: string; date: string; an: string[]; bn: string[]; sa: number; sb: number };
type T = { code: string; ev_name: string; date: string; w: number; diff: number; place: 'gold' | 'silver' };
const F = FIX as unknown as { boards: Record<string, Row[]>; players: Record<string, { matches: M[]; trophies: T[] }> };
const SC = 'Stone Creek';
const six = ['jeff stempel', 'ray hebert', 'mark malkemus', 'owen stempel', 'reid michaelis', 'george n landrum'];
const pick = (r?: Row) => r && [r.games, r.wins, r.losses, r.pf, r.pa, r.diff, r.events, r.trophies, r.silver, r.pickles];
const byK = (rows: Row[]) => new Map(rows.map(r => [r.k, r]));
// games, wins, losses, pf, pa, diff, events, gold, silver, pickles
const AFTER: Record<string, number[]> = {
  'jeff stempel': [217, 144, 73, 2162, 1655, 507, 44, 15, 14, 2],
  'ray hebert': [9, 7, 2, 107, 61, 46, 3, 1, 2, 0],
  'mark malkemus': [190, 74, 116, 1539, 1774, -235, 37, 3, 3, 2],
  'owen stempel': [46, 33, 13, 467, 289, 178, 9, 3, 2, 0],
  'reid michaelis': [33, 24, 9, 394, 260, 134, 9, 1, 5, 0],
  'george n landrum': [32, 24, 8, 328, 239, 89, 6, 3, 1, 0],
};
const BEFORE: Record<string, number[]> = {
  'jeff stempel': [214, 141, 73, 2117, 1637, 480, 42, 14, 13, 2],
  'ray hebert': [6, 4, 2, 62, 43, 19, 1, 0, 1, 0],
  'mark malkemus': [187, 72, 115, 1501, 1748, -247, 36, 3, 3, 2],
  'owen stempel': [43, 31, 12, 429, 263, 166, 8, 3, 2, 0],
  'reid michaelis': [30, 21, 9, 349, 238, 111, 8, 0, 5, 0],
  'george n landrum': [29, 21, 8, 283, 217, 66, 5, 2, 1, 0],
};

describe('Dec 10 Franco\'s credit, overall stats', () => {
  it('starts from the live Dec 17 numbers', () => {
    const b = byK(F.boards[SC]); expect(b.size).toBe(31);
    for (const k of six) expect(pick(b.get(k))).toEqual(BEFORE[k]);
  });
  it('gives the six Stone Creek players their verified totals', () => {
    const a = byK(creditBoard(F.boards[SC], SC));
    for (const k of six) expect(pick(a.get(k))).toEqual(AFTER[k]);
  });
  it('leaves the other 25 Stone Creek players, and every other club, exactly as the API sent them', () => {
    const b = byK(F.boards[SC]), a = byK(creditBoard(F.boards[SC], SC));
    expect(a.size).toBe(31);
    const others = [...b.keys()].filter(k => !six.includes(k)); expect(others.length).toBe(25);
    for (const k of others) expect(a.get(k)).toBe(b.get(k));
    for (const club of ['Francos', 'Beau Chene', 'Crossgates', 'francos']) { const rows = F.boards[club] || F.boards.Francos; expect(creditBoard(rows, club)).toBe(rows); }
    expect(F.boards.Francos.length).toBe(18);
  });
  it('does not mutate the API rows and adds no new players', () => {
    const copy = JSON.stringify(F.boards[SC]); creditBoard(F.boards[SC], SC);
    expect(JSON.stringify(F.boards[SC])).toBe(copy);
    expect(creditBoard(F.boards[SC], SC).map(r => r.k).sort()).toEqual(F.boards[SC].map(r => r.k).sort());
  });
  it('steps aside when the API already sends the credit', () => {
    const rows = F.boards[SC];
    expect(creditBoard(rows, SC, true)).toBe(rows);
    const once = creditBoard(rows, SC);
    expect(pick(byK(creditBoard(once, SC, true)).get('jeff stempel'))).toEqual(AFTER['jeff stempel']);
  });
  it('re-ranks the leaderboard with the new totals', () => {
    const ranked = rankBoard(creditBoard(F.boards[SC], SC)) as Row[];
    const again = rankBoard([...ranked].reverse()) as Row[];
    expect(ranked.map(r => r.k)).toEqual(again.map(r => r.k));
    const i = ranked.findIndex(r => r.k === 'ray hebert'), j = ranked.findIndex(r => r.k === 'george n landrum');
    expect(i).toBeLessThan(j); // 77.8% now ranks above 75.0%
  });
});

describe('Dec 10 Franco\'s credit, player pages', () => {
  it('adds each player\'s three Dec 10 games, newest first, and only once', () => {
    for (const k of six) {
      const before = F.players[k].matches; const after = creditMatches(before, k, SC);
      expect(after.length).toBe(before.length + 3);
      expect(new Set(after.map(m => m.id)).size).toBe(after.length);
      const dates = after.map(m => m.date); expect(dates).toEqual([...dates].sort().reverse());
      // Totals from the history view match the board.
      let w = 0, l = 0, pf = 0, pa = 0;
      for (const m of after) { const onA = m.an.some(n => n.toLowerCase() === k); const f = onA ? m.sa : m.sb, g = onA ? m.sb : m.sa; w += f > g ? 1 : 0; l += f < g ? 1 : 0; pf += f; pa += g; }
      expect([after.length, w, l, pf, pa]).toEqual(AFTER[k].slice(0, 5));
    }
  });
  it('shows Reid and George under their Stone Creek spelling', () => {
    const r = creditMatches(F.players['reid michaelis'].matches, 'Reid Michaelis', SC).filter(m => m.code === 'HKVFAR');
    expect(r.map(m => m.id).sort()).toEqual(['HKVFAR:r6:1', 'HKVFAR:r7:1', 'HKVFAR:r8:1']);
    expect(r.every(m => m.an.includes('Reid Michaelis') && m.an.includes('George N Landrum'))).toBe(true);
  });
  it('adds the Dec 10 awards to the trophy case', () => {
    const tr = (k: string) => creditTrophies(F.players[k].trophies, k, SC);
    expect(tr('jeff stempel').length).toBe(29);
    expect(tr('jeff stempel').filter(t => t.date.startsWith('2026-12-10')).map(t => t.code + ':' + t.place).sort()).toEqual(['74G2KT:gold', 'HKVFAR:silver']);
    expect(tr('ray hebert').map(t => t.code + ':' + t.place).sort()).toEqual(['74G2KT:gold', 'HKVFAR:silver', ...F.players['ray hebert'].trophies.map(t => t.code + ':' + t.place)].sort());
    expect(tr('reid michaelis').filter(t => t.code === 'HKVFAR').map(t => t.place)).toEqual(['gold']);
    expect(tr('george n landrum').filter(t => t.code === 'HKVFAR').map(t => t.place)).toEqual(['gold']);
    expect(tr('mark malkemus')).toBe(F.players['mark malkemus'].trophies);
    for (const k of six) { const n = tr(k); expect(n.filter(t => t.place !== 'silver').length).toBe(AFTER[k][7]); expect(n.filter(t => t.place === 'silver').length).toBe(AFTER[k][8]); }
  });
  it('does not add a Dec 10 event the API already lists', () => {
    const k = 'jeff stempel'; const api = [...F.players[k].matches, ...DEC10_MATCHES.filter(m => m.an.includes('Jeff Stempel'))];
    expect(creditMatches(api, k, SC)).toBe(api);
    const partial = [...F.players[k].matches, DEC10_MATCHES.find(m => m.id === '74G2KT:r1:1')!];
    expect(creditMatches(partial, k, SC).length).toBe(F.players[k].matches.length + 3);
    const trApi = creditTrophies(F.players[k].trophies, k, SC);
    expect(creditTrophies(trApi, k, SC)).toBe(trApi);
  });
  it('leaves other players, other clubs and Franco\'s pages alone', () => {
    expect(creditMatches(F.players['andrew joyce'].matches, 'andrew joyce', SC)).toBe(F.players['andrew joyce'].matches);
    expect(creditTrophies(F.players['andrew joyce'].trophies, 'andrew joyce', SC)).toBe(F.players['andrew joyce'].trophies);
    const fc: M[] = []; expect(creditMatches(fc, 'jeff stempel', 'Francos')).toBe(fc);
    expect(creditMatches(fc, 'reid micahels', SC)).toBe(fc);
    expect(creditMatches(fc, 'harold', SC)).toBe(fc);
  });
});
