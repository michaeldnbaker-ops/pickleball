import { describe, it, expect, vi } from 'vitest';
vi.mock('pg', () => ({ Pool: class { on() {} query() { return Promise.resolve({ rows: [] }); } } }));
import { setGoldenPickle, statRows } from './index';

const ev = {
  name: 'Monday 12.14.26', date: '2026-12-14T17:00', courts: 3, courtSet: [1, 2, 4],
  players: [
    { id: 'jm', name: 'Jack Melton' }, { id: 'ik', name: 'Ian Krentel' },
    { id: 'js', name: 'Jeff Stempel' }, { id: 'aj', name: 'Andrew Joyce' },
    { id: 'pr', name: 'Paul Roy' }, { id: 'ja', name: 'Jeremy Aliff' },
  ],
  rounds: [{ n: 1, matches: [
    { court: 1, a: ['pr', 'ja'], b: ['x', 'y'], sa: 9, sb: 11 },
    { court: 2, a: ['jm', 'ik'], b: ['js', 'aj'], sa: 0, sb: 11 },
  ] }],
};

describe('golden pickle', () => {
  it('court B of round 1 is the 0–11, and the stat row keeps that flag', () => {
    const r = setGoldenPickle('354E6R', ev, { round: 1, court: 'B' });
    expect('error' in r).toBe(false);
    if ('error' in r) return;
    expect(r).toMatchObject({
      id: '354E6R:r1:2', letter: 'B', court: 2, round: 1, playoff: false,
      sa: 0, sb: 11, an: ['Jack Melton', 'Ian Krentel'], bn: ['Jeff Stempel', 'Andrew Joyce'],
      was: false, golden: true,
    });
    expect(r.ev.rounds?.[0].matches[1].golden).toBe(true);
    expect(r.ev.rounds?.[0].matches[0].golden).toBeUndefined();
    expect(ev.rounds[0].matches[1]).not.toHaveProperty('golden');
    const rows = statRows('354E6R', r.ev);
    const row = rows.find(x => x[0] === '354E6R:r1:2')!;
    expect(row[9]).toBe(0); expect(row[10]).toBe(11); expect(row[14]).toBe(true);
    expect(rows.find(x => x[0] === '354E6R:r1:1')?.[14]).toBe(false);
    const again = setGoldenPickle('354E6R', r.ev, { round: 1, court: 2 });
    expect('error' in again).toBe(false);
    if ('error' in again) return;
    expect(again.was).toBe(true); expect(again.golden).toBe(true);
  });
  it('refuses a scored game that is not a shutout, and can clear the flag', () => {
    expect(setGoldenPickle('354E6R', ev, { round: 1, court: 'A' })).toEqual({ error: 'that game is not a pickle' });
    expect(setGoldenPickle('354E6R', ev, { round: 1, court: 'D' })).toEqual({ error: 'no such court' });
    expect(setGoldenPickle('354E6R', ev, { round: 9, court: 'B' })).toEqual({ error: 'no such round' });
    const on = setGoldenPickle('354E6R', ev, { round: 1, court: 'B' });
    if ('error' in on) throw new Error(on.error);
    const off = setGoldenPickle('354E6R', on.ev, { round: 1, court: 'B', golden: false });
    if ('error' in off) throw new Error(off.error);
    expect(off.golden).toBe(false); expect(off.was).toBe(true);
    expect(off.ev.rounds?.[0].matches[1].golden).toBeUndefined();
    expect(statRows('354E6R', off.ev).find(x => x[0] === '354E6R:r1:2')?.[14]).toBe(false);
  });
});
