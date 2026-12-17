// Dec 10, 2026 Franco's "League Play" (events HKVFAR and 74G2KT) also counts for six Stone Creek players.
// The API adds this itself once server/credit.ts is deployed. Until then the app adds it here, and it steps aside
// as soon as the API does: /stats sends dec10Credited: true, and /stats/player already lists the Dec 10 games.
// Franco's and every other club are never touched. Delete this file's use in store.ts to turn it off.

export interface CreditMatch { id: string; code: string; ev_name: string; date: string; an: string[]; bn: string[]; sa: number; sb: number; golden?: boolean }
export interface CreditTrophy { code: string; ev_name: string; date: string; w: number; diff: number; place: 'gold' | 'silver' }
interface Row { k: string; games: number; wins: number; losses: number; pf: number; pa: number; diff: number; events: number; trophies?: number; silver?: number; pickles?: number }

const CLUB = 'stone creek';
const EV = 'League Play', D = '2026-12-10T12:00';
/** Stone Creek spelling for names stored differently in Franco's games. */
const RENAME: Record<string, string> = { 'reid micahels': 'Reid Michaelis', 'george landrum': 'George N Landrum' };
/** Stone Creek players credited, by stats key. */
export const DEC10_PLAYERS = ['jeff stempel', 'ray hebert', 'mark malkemus', 'owen stempel', 'reid michaelis', 'george n landrum'];
export const DEC10_CODES = ['HKVFAR', '74G2KT'];

const m = (id: string, an: string[], bn: string[], sa: number, sb: number): CreditMatch =>
  ({ id, code: id.split(':')[0], ev_name: EV, date: D, an: an.map(n => RENAME[n.toLowerCase()] || n), bn, sa, sb, golden: false });
/** The scored Dec 10 games, exactly as the API stores them (names shown in their Stone Creek spelling). */
export const DEC10_MATCHES: CreditMatch[] = [
  m('74G2KT:r1:1', ['Jeff Stempel', 'Ray Hebert'], ['Ryan (FC)', 'Tony (FC)'], 15, 4),
  m('HKVFAR:r1:1', ['Mark Malkemus', 'Owen Stempel'], ['James (FC)', 'Marcio (FC)'], 15, 7),
  m('HKVFAR:r2:1', ['Mark Malkemus', 'Owen Stempel'], ['Ryan (FC)', 'Tony (FC)'], 15, 4),
  m('HKVFAR:r3:1', ['Mark Malkemus', 'Owen Stempel'], ['Harold', 'James (FC)'], 8, 15),
  m('HKVFAR:r4:1', ['Jeff Stempel', 'Ray Hebert'], ['Harold', 'James (FC)'], 15, 13),
  m('HKVFAR:r5:1', ['Jeff Stempel', 'Ray Hebert'], ['Marcio (FC)', 'Tony (FC)'], 15, 1),
  m('HKVFAR:r6:1', ['Reid Micahels', 'George Landrum'], ['Marcio (FC)', 'Tony (FC)'], 15, 4),
  m('HKVFAR:r7:1', ['Reid Micahels', 'George Landrum'], ['Harold', 'Jared'], 15, 10),
  m('HKVFAR:r8:1', ['Reid Micahels', 'George Landrum'], ['Marcio (FC)', 'James (FC)'], 15, 8),
];
const t = (code: string, place: 'gold' | 'silver', w: number, diff: number): CreditTrophy => ({ code, ev_name: EV, date: D, w, diff, place });
/** Dec 10 awards, as stored for Franco's. */
export const DEC10_TROPHIES: Record<string, CreditTrophy[]> = {
  'jeff stempel': [t('74G2KT', 'gold', 1, 11), t('HKVFAR', 'silver', 2, 16)],
  'ray hebert': [t('74G2KT', 'gold', 1, 11), t('HKVFAR', 'silver', 2, 16)],
  'reid michaelis': [t('HKVFAR', 'gold', 3, 23)],
  'george n landrum': [t('HKVFAR', 'gold', 3, 23)],
};

const key = (s: string) => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
const isSC = (club: string) => key(club || 'Stone Creek') === CLUB;
const matchesOf = (k: string) => DEC10_MATCHES.filter(x => [...x.an, ...x.bn].some(n => key(n) === k));
const newest = (a: { date: string; id?: string; code?: string }, b: { date: string; id?: string; code?: string }) =>
  (b.date || '').localeCompare(a.date || '') || (b.id || b.code || '').localeCompare(a.id || a.code || '');

/** Overall stats rows with the Dec 10 credit added. Unchanged when the API already sent it, or for any other club. */
export function creditBoard<T extends Row>(rows: T[], club: string, apiCredited = false): T[] {
  if (apiCredited || !isSC(club) || !Array.isArray(rows)) return rows;
  return rows.map(r => {
    const k = key(r.k); if (!DEC10_PLAYERS.includes(k)) return r;
    const ms = matchesOf(k); const tr = DEC10_TROPHIES[k] || [];
    const out = { ...r };
    for (const x of ms) {
      const onA = x.an.some(n => key(n) === k); const pf = onA ? x.sa : x.sb, pa = onA ? x.sb : x.sa;
      out.games += 1; out.wins += pf > pa ? 1 : 0; out.losses += pf < pa ? 1 : 0; out.pf += pf; out.pa += pa; out.diff += pf - pa;
      if (pf === 0 && pa > 0) out.pickles = (out.pickles || 0) + 1;
    }
    out.events += new Set(ms.map(x => x.code)).size;
    out.trophies = (out.trophies || 0) + tr.filter(x => x.place === 'gold').length;
    out.silver = (out.silver || 0) + tr.filter(x => x.place === 'silver').length;
    return out;
  });
}

/** A Stone Creek player's match history with the Dec 10 games added, newest first. A Dec 10 event already in the list is not added again. */
export function creditMatches<T extends CreditMatch>(rows: T[], name: string, club: string): T[] {
  const k = key(name); if (!isSC(club) || !DEC10_PLAYERS.includes(k) || !Array.isArray(rows)) return rows;
  const have = new Set(rows.map(x => x.code));
  const add = matchesOf(k).filter(x => !have.has(x.code)).map(x => ({ ...x, an: [...x.an], bn: [...x.bn] }) as unknown as T);
  return add.length ? [...rows, ...add].sort(newest) : rows;
}

/** A Stone Creek player's trophy case with the Dec 10 awards added. An award from an event already listed is not added again. */
export function creditTrophies<T extends { code: string; date: string; place?: 'gold' | 'silver' }>(rows: T[], name: string, club: string): T[] {
  const k = key(name); if (!isSC(club) || !DEC10_TROPHIES[k] || !Array.isArray(rows)) return rows;
  const have = new Set(rows.map(x => x.code));
  const add = DEC10_TROPHIES[k].filter(x => !have.has(x.code)).map(x => ({ ...x }) as unknown as T);
  return add.length ? [...rows, ...add].sort(newest) : rows;
}
