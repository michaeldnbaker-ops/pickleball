import { describe, it, expect } from 'vitest';
import { goldPlaces, IC_BELT_SEED_ID, initialsOf, isJB, linealBelt, type BeltRow } from './belt';

const row = (code: string, date: string, an: string[], bn: string[], sa: number, sb: number, n = 1, extra: Partial<BeltRow> = {}): BeltRow =>
  ({ id: `${code}:r${n}:1`, code, date, an, bn, sa, sb, ...extra });

/** Ann is the clear 1st: she wins twice, Bob wins once, the others do not. */
const seed = (): BeltRow[] => [
  row('S', '2026-01-01T10:00', ['Ann', 'Amy'], ['Bob', 'Bea'], 11, 4, 1),
  row('S', '2026-01-01T10:00', ['Ann', 'Bea'], ['Amy', 'Bob'], 11, 6, 2),
  row('S', '2026-01-01T10:00', ['Bob', 'Amy'], ['Bea', 'Cat'], 11, 8, 3),
];

describe('champion belt', () => {
  it('finds JB by initials or by a JB nickname', () => {
    expect(initialsOf('Jeffrey Boyne')).toBe('JB');
    expect(isJB('Jeffrey Boyne')).toBe(true);
    expect(isJB('Jeff Stempel')).toBe(false);
    expect(isJB('Clay Koenig', 'JB')).toBe(true);
    expect(isJB('Andrew Joyce', null, ['jb'])).toBe(true);
  });

  it('a holder who finishes 1st keeps the belt, and the since date stays', () => {
    const rows = [...seed(),
      row('N', '2026-01-08T10:00', ['Ann', 'Cat'], ['Bob', 'Dan'], 11, 3, 1),
      row('N', '2026-01-08T10:00', ['Ann', 'Dan'], ['Cat', 'Bob'], 11, 7, 2),
    ];
    const h = linealBelt(rows, 'S');
    expect(h).toEqual({ k: 'ann', name: 'Ann', since: '2026-01-01T10:00' });
    expect(goldPlaces(rows.filter(r => r.code === 'S')).map(p => p.name)).toEqual(['Ann']);
  });

  it('a holder who plays and does not finish 1st passes the belt to that player', () => {
    const rows = [...seed(),
      row('N', '2026-01-08T10:00', ['Bob', 'Cat'], ['Ann', 'Dan'], 11, 2, 1),
      row('N', '2026-01-08T10:00', ['Bob', 'Dan'], ['Cat', 'Ann'], 11, 4, 2),
    ];
    expect(linealBelt(rows, 'S')).toEqual({ k: 'bob', name: 'Bob', since: '2026-01-08T10:00' });
  });

  it('a tracked game without the holder changes nothing', () => {
    const rows = [...seed(),
      row('N', '2026-01-08T10:00', ['Cat', 'Dan'], ['Eve', 'Fay'], 11, 0, 1),
      row('N', '2026-01-08T10:00', ['Cat', 'Fay'], ['Dan', 'Eve'], 11, 1, 2),
    ];
    expect(linealBelt(rows, 'S')).toEqual({ k: 'ann', name: 'Ann', since: '2026-01-01T10:00' });
  });

  it('an untracked game is ignored even when the holder plays and loses it', () => {
    const rows = [...seed(),
      row('N', '2026-01-08T10:00', ['Bob', 'Cat'], ['Ann', 'Dan'], 11, 0, 1, { tracked: false }),
      row('N', '2026-01-08T10:00', ['Bob', 'Dan'], ['Cat', 'Ann'], 11, 0, 2, { tracked: false }),
    ];
    expect(linealBelt(rows, 'S')).toEqual({ k: 'ann', name: 'Ann', since: '2026-01-01T10:00' });
  });

  it('a score edit recomputes who holds the belt', () => {
    const next = [
      row('N', '2026-01-08T10:00', ['Bob', 'Cat'], ['Ann', 'Dan'], 11, 2, 1),
      row('N', '2026-01-08T10:00', ['Bob', 'Dan'], ['Cat', 'Ann'], 11, 4, 2),
    ];
    expect(linealBelt([...seed(), ...next], 'S')?.name).toBe('Bob');
    const edited = next.map(r => ({ ...r, sa: r.sb, sb: r.sa }));
    expect(linealBelt([...seed(), ...edited], 'S')).toEqual({ k: 'ann', name: 'Ann', since: '2026-01-01T10:00' });
  });

  it('walks games by date, keeps the holder on a gold tie, and ignores playoffs', () => {
    const tie = [row('T', '2026-02-01T10:00', ['Ann', 'Bob'], ['Cat', 'Dan'], 11, 5)];
    expect(goldPlaces(tie).map(p => p.name).sort()).toEqual(['Ann', 'Bob']);
    expect(linealBelt([...seed(), ...tie], 'S')).toEqual({ k: 'ann', name: 'Ann', since: '2026-01-01T10:00' });

    const regular = [
      row('P', '2026-02-01T10:00', ['Bob', 'Cat'], ['Ann', 'Dan'], 11, 0, 1),
      row('P', '2026-02-01T10:00', ['Bob', 'Dan'], ['Ann', 'Cat'], 11, 0, 2),
    ];
    const playoff = { ...row('P', '2026-02-01T10:00', ['Ann', 'Eve'], ['Bob', 'Fay'], 11, 0, 1), id: 'P:p1:1' };
    // Bob won the rounds that count for gold. Ann winning the playoff does not give the belt back.
    expect(linealBelt([...seed(), playoff, ...regular], 'S')?.name).toBe('Bob');
    const later = [row('L', '2026-03-01T10:00', ['Cat', 'Dan'], ['Eve', 'Fay'], 11, 0)];
    expect(linealBelt([...later, ...seed(), ...regular], 'S')?.name).toBe('Bob');
  });

  it('JB stays holder when later games do not include him', () => {
    // Tuesday: Jeffrey Boyne is the sole gold. Friday and Saturday are won by other players, and he does not play them.
    const tuesday = [
      row('ZJGHWY', '2026-11-24T16:30', ['Jeffrey Boyne', 'Mark'], ['Jeff Stempel', 'Michael Baker'], 11, 6, 1),
      row('ZJGHWY', '2026-11-24T16:30', ['Jeffrey Boyne', 'Jeff Stempel'], ['Mark', 'Michael Baker'], 11, 4, 2),
    ];
    const friday = [row('A8FL7C', '2026-11-27T16:00', ['Andrew Joyce', 'Steve'], ['Ian', 'Michael Baker'], 11, 5, 1)];
    const saturday = [row('SQ457W', '2026-11-28T13:00', ['Clay Koenig', 'Andrew Joyce'], ['Todd', 'Jeff Stempel'], 11, 6, 1)];
    expect(goldPlaces(tuesday).map(p => p.name)).toEqual(['Jeffrey Boyne']);
    expect(linealBelt([...saturday, ...friday, ...tuesday])).toEqual({ k: 'jeffrey boyne', name: 'Jeffrey Boyne', since: '2026-11-24T16:30' });
  });

  it('the intercontinental belt is its own line, seeded on its game and passed the same way', () => {
    const tonight = [
      row(IC_BELT_SEED_ID, '2026-12-09T17:00', ['Ann', 'Amy'], ['Bob', 'Bea'], 11, 2, 1),
      row(IC_BELT_SEED_ID, '2026-12-09T17:00', ['Ann', 'Bea'], ['Amy', 'Bob'], 11, 4, 2),
    ];
    expect(linealBelt(tonight, IC_BELT_SEED_ID)?.name).toBe('Ann');
    expect(linealBelt([], IC_BELT_SEED_ID)).toBeNull();
    const passed = [...tonight,
      row('NEXT', '2026-12-16T17:00', ['Bob', 'Cat'], ['Ann', 'Dan'], 11, 0, 1),
      row('NEXT', '2026-12-16T17:00', ['Bob', 'Dan'], ['Ann', 'Cat'], 11, 0, 2),
    ];
    expect(linealBelt(passed, IC_BELT_SEED_ID)?.name).toBe('Bob');
    const quiet = [...tonight, row('OTHER', '2026-12-16T17:00', ['Cat', 'Dan'], ['Eve', 'Fay'], 11, 0, 1)];
    expect(linealBelt(quiet, IC_BELT_SEED_ID)).toEqual({ k: 'ann', name: 'Ann', since: '2026-12-09T17:00' });
    const untracked = [...tonight, row('OFF', '2026-12-16T17:00', ['Bob', 'Cat'], ['Ann', 'Dan'], 11, 0, 1, { tracked: false })];
    expect(linealBelt(untracked, IC_BELT_SEED_ID)?.name).toBe('Ann');
    expect(linealBelt([...seed(), ...tonight], 'S')?.name).toBe('Ann');
  });
});
