import { isGoldenId } from './engine';

export type Season = '2026' | '2027';
export const SEASONS: readonly Season[] = ['2027', '2026'];

const SC_KEY = 'stone creek';
const CUTOVER_2027 = '2027-01-01';

export const isStoneCreek = (club?: string) => (club || 'Stone Creek').trim().replace(/\s+/g, ' ').toLowerCase() === SC_KEY;

/** Current calendar year in America/Chicago (Central Time). */
export function chicagoYear(now: Date | number = Date.now()): number {
  const d = typeof now === 'number' ? new Date(now) : now;
  const y = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric' }).format(d);
  return Number(y);
}

/** Default Stone Creek season: 2026 through Dec 31, 2026 CT, switching to 2027 at 00:00 CT on Jan 1, 2027. */
export function defaultSeason(now: Date | number = Date.now()): Season {
  return chicagoYear(now) >= 2027 ? '2027' : '2026';
}

/** Whether an ISO-like event/match date string ('YYYY-MM-DD...') belongs to the given season. */
export function dateInSeason(date: string | undefined | null, season: Season): boolean {
  const d = (date || '').trim();
  if (season === '2027') return d >= CUTOVER_2027;
  return !d || d < CUTOVER_2027;
}

export function filterBySeason<T extends { date?: string }>(rows: T[], season: Season): T[] {
  if (!Array.isArray(rows)) return [];
  return rows.filter(r => dateInSeason(r.date, season));
}

export interface SeasonSub { slot: string; from: number; name: string | null }
export interface SeasonMatch { court: number; a: string[]; b: string[]; sa?: number; sb?: number; golden?: boolean }
export interface SeasonRound { n: number; matches: SeasonMatch[]; playoff?: boolean }
export interface SeasonEv {
  clubName?: string;
  club?: { home?: string; away?: string };
  awayClub?: string;
  casual?: boolean;
  noStats?: boolean;
  finished?: boolean;
  format?: string;
  name?: string;
  date?: string;
  players?: { id: string; name: string; guest?: boolean }[];
  rounds?: SeasonRound[];
  plan?: SeasonRound[];
  subs?: SeasonSub[];
}

export interface SeasonStat {
  k: string;
  name: string;
  nick?: string | null;
  games: number;
  wins: number;
  losses: number;
  pf: number;
  pa: number;
  diff: number;
  events: number;
  trophies: number;
  silver: number;
  pickles: number;
  golden: number;
}

/** Eric's full name in Stone Creek stats. Other clubs keep their own players. */
export function stoneCreekStatsName(name: string, club = 'Stone Creek'): string {
  if (!isStoneCreek(club)) return name;
  const k = (name || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return k === 'eric' || k === 'eric deroche' ? 'Eric Deroche' : name;
}

/** Combine two spellings' entries without counting the same match or award twice. */
export function combineUnique<T>(first: T[], second: T[], id: (x: T) => string): T[] {
  const seen = new Set<string>();
  return [...first, ...second].filter(x => { const k = id(x); if (seen.has(k)) return false; seen.add(k); return true; });
}

const ck = (s?: string) => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();

function subName(subs: SeasonSub[] | undefined, slot: string, n: number): string | null {
  let cur: SeasonSub | undefined;
  for (const x of subs || []) {
    if (x.slot === slot && x.from <= n && (!cur || x.from >= cur.from)) cur = x;
  }
  return cur ? (cur.name?.trim() || null) : null;
}

/**
 * Compute overall stats + trophies + pickles directly from finished event payloads for a club.
 * Mirrors server/index.ts statRows() + trophyWinners() so 2027 Stone Creek stats start at zero
 * and count only 2027+ finished games without requiring a backend redeploy.
 */
export function computeSeasonBoard(events: { code: string; ev: SeasonEv }[], club = 'Stone Creek'): SeasonStat[] {
  const wantClub = ck(club || 'Stone Creek');
  const map = new Map<string, SeasonStat & { evSet: Set<string>; latestDate: string }>();

  const ensure = (k: string, name: string, date: string) => {
    let row = map.get(k);
    if (!row) {
      row = { k, name, nick: null, games: 0, wins: 0, losses: 0, pf: 0, pa: 0, diff: 0, events: 0, trophies: 0, silver: 0, pickles: 0, golden: 0, evSet: new Set(), latestDate: date };
      map.set(k, row);
    } else if (date >= row.latestDate) {
      row.name = name;
      row.latestDate = date;
    }
    return row;
  };

  for (const { code, ev } of events) {
    if (!ev || !ev.finished || ev.noStats) continue;
    const date = ev.date || '';
    const nameById = new Map((ev.players || []).map(p => [p.id, (p.name || '').trim()]));
    const guestNames = new Set((ev.players || []).filter(p => p.guest).map(p => (p.name || '').trim().toLowerCase()));
    const ca = (ev.format === 'club' && ev.club?.home?.trim()) || ev.clubName?.trim() || 'Stone Creek';
    const cb = (ev.format === 'club' && ev.club?.away?.trim()) || ev.awayClub?.trim() || ca;
    const caKey = ck(ca), cbKey = ck(cb);

    const regular = new Map<string, { name: string; w: number; diff: number; clubKey: string }>();
    let po = 0;

    for (const r of [...(ev.rounds || []), ...(ev.plan || [])]) {
      const tag = r.playoff ? 'p' + (++po) : 'r' + r.n;
      const rn = r.playoff ? 10000 + r.n : r.n;
      for (const m of r.matches || []) {
        if (m.sa == null || m.sb == null || m.sa === m.sb) continue;
        const who = (id: string) => subName(ev.subs, id, rn) ?? (nameById.get(id) || '?');
        const an = m.a.map(who);
        const bn = m.b.map(who);
        const excl = new Set([...an, ...bn].filter(x => /^guest$/i.test(x.trim()) || guestNames.has(x.trim().toLowerCase())).map(x => x.trim().toLowerCase()));
        const id = `${code}:${tag}:${m.court}`;
        const goldPickle = isGoldenId(id, m.golden);

        const sides: [string[], number, number, string][] = [
          [an, m.sa, m.sb, caKey],
          [bn, m.sb, m.sa, cbKey],
        ];
        for (const [ns, pf, pa, cKey] of sides) {
          const counted = new Set<string>();
          for (const rawName of ns) {
            const original = rawName.trim();
            const originalKey = original.toLowerCase();
            if (!originalKey || originalKey === '?' || excl.has(originalKey)) continue;
            const normalized = wantClub === SC_KEY && cKey === SC_KEY && dateInSeason(date, '2027');
            const n = normalized ? stoneCreekStatsName(original) : original;
            const k = n.toLowerCase();
            if (normalized && k === 'eric deroche') {
              if (counted.has(k)) continue;
              counted.add(k);
            }
            if (!r.playoff) {
              const t = regular.get(k) || { name: n, w: 0, diff: 0, clubKey: cKey };
              t.w += pf > pa ? 1 : 0;
              t.diff += pf - pa;
              regular.set(k, t);
            }
            if (cKey !== wantClub) continue;
            const row = ensure(k, n, date);
            row.games += 1;
            row.wins += pf > pa ? 1 : 0;
            row.losses += pf < pa ? 1 : 0;
            row.pf += pf;
            row.pa += pa;
            row.diff += pf - pa;
            row.evSet.add(code);
            if (pf === 0 && pa > 0) {
              row.pickles += 1;
              if (goldPickle) row.golden += 1;
            }
          }
        }
      }
    }

    if (!ev.casual && regular.size > 0) {
      const all = [...regular.entries()].sort(([, a], [, b]) => b.w - a.w || b.diff - a.diff);
      const same = (a: { w: number; diff: number }, b: { w: number; diff: number }) => a.w === b.w && a.diff === b.diff;
      const gold = all[0][1];
      for (const [k, e] of all) {
        if (same(e, gold) && e.clubKey === wantClub) {
          const row = map.get(k);
          if (row) row.trophies += 1;
        }
      }
      const rest = all.filter(([, e]) => !same(e, gold));
      if (rest.length) {
        const silver = rest[0][1];
        for (const [k, e] of rest) {
          if (same(e, silver) && e.clubKey === wantClub) {
            const row = map.get(k);
            if (row) row.silver += 1;
          }
        }
      }
    }
  }

  return [...map.values()].map(({ evSet, latestDate: _d, ...rest }) => ({ ...rest, events: evSet.size }));
}
