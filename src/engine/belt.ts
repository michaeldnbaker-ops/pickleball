/** Lineal champion belt: one player, passed by whole tracked games.
 * A game is one event. 1st place is the gold crown (most wins, then point differential; playoffs and guests do not count).
 * The belt moves only when the current holder plays in a tracked game, and then only to that game's 1st place.
 * If the holder is in the gold tie, they keep it. A shared gold that does not include the holder is broken the way standings already break ties: more games played, then name.
 * "Just set up rounds (don't track)" games are ignored. */

export interface BeltRow {
  id: string;
  code: string;
  date: string;
  an: string[];
  bn: string[];
  sa: number;
  sb: number;
  excl?: string[];
  /** False for "Just set up rounds (don't track)". Those rows never move the belt. */
  tracked?: boolean;
}

export interface BeltHolder {
  k: string;
  name: string;
  since: string;
}

/** Tuesday 11.24.26 "Tuesday 11.24.26" (ZJGHWY). Jeffrey Boyne — initials JB, no nickname on file — is the sole gold (6 wins, +38).
 * The most recent tracked game is Saturday 11.28.26 (SQ457W); its gold is Clay Koenig, and Boyne did not play it, so it does not take the belt.
 * Friday 11.27.26 did not include him either. The belt is replayed forward from this seed, so a later score edit recomputes the holder. */
export const BELT_SEED_ID = 'ZJGHWY';
/** Intercontinental belt. Seeded on Wed 12/9/2026 5 PM ("Hump day 12.9.26"), then passed with the same lineal rule as the heavyweight belt: the gold finisher of that game takes it, and it moves only when that holder plays a later tracked game. */
export const IC_BELT_SEED_ID = 'VUPY22';

const keyOf = (n: string) => (n || '').trim().replace(/\s+/g, ' ').toLowerCase();

export function initialsOf(name: string): string {
  const bits = keyOf(name).replace(/\s*\([a-z0-9]{1,6}\)\s*$/i, '').split(' ').filter(Boolean);
  if (bits.length < 2) return '';
  return (bits[0][0] + bits[bits.length - 1][0]).toUpperCase();
}

/** A stored nickname of JB, or a first and last name whose initials are J and B. */
export function isJB(name: string, nick?: string | null, aliases: string[] = []): boolean {
  const labels = [name, nick || '', ...aliases].map(keyOf).filter(Boolean);
  if (labels.some(k => k === 'jb' || k === 'j.b.' || k === 'j.b' || k === 'j b')) return true;
  return initialsOf(name) === 'JB';
}

interface Place { k: string; name: string; w: number; diff: number; gp: number }

const clean = (n: string) => n.trim().replace(/\s+/g, ' ');

/** Gold crown for one game. Same rule as trophies: regular rounds, most wins then point differential. Guests and "?" are out. Ties on both share gold. */
export function goldPlaces(rows: BeltRow[]): Place[] {
  const t = new Map<string, Place>();
  for (const r of rows) {
    if (r.tracked === false) continue;
    const tag = (r.id.split(':')[1] || '');
    if (tag.startsWith('p')) continue;
    if (r.sa == null || r.sb == null || r.sa === r.sb) continue;
    const excl = new Set((r.excl || []).map(keyOf));
    for (const [ns, d] of [[r.an, r.sa - r.sb], [r.bn, r.sb - r.sa]] as [string[], number][]) {
      for (const n of ns) {
        const k = keyOf(n);
        if (!k || k === '?' || k === 'guest' || excl.has(k)) continue;
        const e = t.get(k) || { k, name: clean(n), w: 0, diff: 0, gp: 0 };
        e.gp++; e.w += d > 0 ? 1 : 0; e.diff += d; e.name = clean(n);
        t.set(k, e);
      }
    }
  }
  const all = [...t.values()].sort((a, b) => b.w - a.w || b.diff - a.diff || b.gp - a.gp || a.name.localeCompare(b.name));
  if (!all.length) return [];
  const top = all[0];
  return all.filter(e => e.w === top.w && e.diff === top.diff);
}

function played(rows: BeltRow[]): Set<string> {
  const s = new Set<string>();
  for (const r of rows) {
    if (r.tracked === false) continue;
    const excl = new Set((r.excl || []).map(keyOf));
    for (const n of [...(r.an || []), ...(r.bn || [])]) {
      const k = keyOf(n);
      if (!k || k === '?' || k === 'guest' || excl.has(k)) continue;
      s.add(k);
    }
  }
  return s;
}

interface Game { code: string; date: string; rows: BeltRow[] }

function gamesOf(rows: BeltRow[]): Game[] {
  const m = new Map<string, BeltRow[]>();
  for (const r of rows) {
    if (r.tracked === false) continue;
    const list = m.get(r.code) || [];
    list.push(r);
    m.set(r.code, list);
  }
  return [...m.entries()].map(([code, rs]) => ({ code, date: rs.map(r => r.date || '').sort()[0] || '', rows: rs }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.code.localeCompare(b.code));
}

/** Who takes 1st. The holder keeps it when they are in the gold tie. Otherwise one gold winner, or the standings tiebreak when gold is shared. */
function takeGold(rows: BeltRow[], holder: string | null): Place | null {
  const gold = goldPlaces(rows);
  if (!gold.length) return null;
  if (holder && gold.some(p => p.k === holder)) return gold.find(p => p.k === holder) || null;
  if (gold.length === 1) return gold[0];
  return [...gold].sort((a, b) => b.gp - a.gp || a.name.localeCompare(b.name))[0];
}

/** Holder after the seed game and every later tracked game, in date order. */
export function linealBelt(rows: BeltRow[], seedId = BELT_SEED_ID): BeltHolder | null {
  const games = gamesOf(rows);
  const i = games.findIndex(g => g.code === seedId);
  if (i < 0) return null;
  const seed = takeGold(games[i].rows, null);
  if (!seed) return null;
  let holder: BeltHolder = { k: seed.k, name: seed.name, since: games[i].date };
  for (const g of games.slice(i + 1)) {
    if (!played(g.rows).has(holder.k)) continue;
    const next = takeGold(g.rows, holder.k);
    if (!next || next.k === holder.k) continue;
    holder = { k: next.k, name: next.name, since: g.date };
  }
  return holder;
}
