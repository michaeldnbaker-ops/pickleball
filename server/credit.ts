// Cross-club stat credit (read-only). A few Stone Creek players played Franco's "League Play" on Dec 10, 2026
// (events HKVFAR and 74G2KT, stored under club "Francos"). Their games and awards in those events also count
// in Stone Creek overall stats, under their Stone Creek spelling. Nothing stored is changed: the credit is
// applied only when /stats and /stats/player are read, so Franco's stats stay exactly as they are, stats
// rebuilds cannot undo or double it, and removing this list (or setting CREDIT_ON = false) reverses it.
export const CREDIT_ON = true;

/** club = the club that gets the credit; code = the source event; from = name as stored there; to = name in `club`. */
export const CLUB_CREDIT: { club: string; code: string; from: string; to: string }[] = [
  { club: 'stone creek', code: 'HKVFAR', from: 'jeff stempel', to: 'jeff stempel' },
  { club: 'stone creek', code: '74G2KT', from: 'jeff stempel', to: 'jeff stempel' },
  { club: 'stone creek', code: 'HKVFAR', from: 'ray hebert', to: 'ray hebert' },
  { club: 'stone creek', code: '74G2KT', from: 'ray hebert', to: 'ray hebert' },
  { club: 'stone creek', code: 'HKVFAR', from: 'mark malkemus', to: 'mark malkemus' },
  { club: 'stone creek', code: 'HKVFAR', from: 'owen stempel', to: 'owen stempel' },
  { club: 'stone creek', code: 'HKVFAR', from: 'reid micahels', to: 'reid michaelis' },
  { club: 'stone creek', code: 'HKVFAR', from: 'george landrum', to: 'george n landrum' },
];

const titleCase = (s: string) => s.replace(/(^|\s)\S/g, ch => ch.toUpperCase());
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;
const values = () => CLUB_CREDIT.map(c => `(${q(c.club.toLowerCase())}, ${q(c.code)}, ${q(c.from.toLowerCase())}, ${q(c.to.toLowerCase())}, ${q(titleCase(c.to))})`).join(', ');
/** SQL table of credit rows: (club, code, src, dst, dst_name). Empty when credit is off, so every query below adds nothing. */
export const CREDIT = CREDIT_ON && CLUB_CREDIT.length
  ? `(values ${values()})`
  : `(select null::text club, null::text code, null::text src, null::text dst, null::text dst_name where false)`;

const sideA = `lower(coalesce(m.ca,'Stone Creek'))`;
const sideB = `lower(coalesce(m.cb, m.ca, 'Stone Creek'))`;

/** Per-player game rows credited to club $2 from other clubs' events. Same columns as PER in index.ts.
 *  A game already counted for $2 on that player's side is skipped, so nothing is counted twice. */
export const CREDIT_PER = `select cc.dst k, cc.dst_name n, m.code, m.date,
    case when cc.src = any(m.ak) then m.sa else m.sb end pf, case when cc.src = any(m.ak) then m.sb else m.sa end pa,
    m.id, coalesce(m.golden,false) as golden
  from stat_matches m join ${CREDIT} cc(club, code, src, dst, dst_name) on cc.code = m.code
  where (m.hidden = false or $1) and cc.club = $2 and not (cc.src = any(m.excl))
    and ((cc.src = any(m.ak) and ${sideA} <> $2) or (cc.src = any(m.bk) and ${sideB} <> $2))
    and not (cc.src = any(m.ak) and cc.src = any(m.bk))`;

/** Credited awards for the leaderboard: one row per (target player, place). Awards already stored for $2 are skipped. */
export const CREDIT_TROPHIES = `select cc.dst k, coalesce(t.place,'gold') place, count(*)::int n
  from trophies t join ${CREDIT} cc(club, code, src, dst, dst_name) on cc.code = t.code and cc.src = t.k
  where (t.hidden = false or $1) and cc.club = $2 and lower(coalesce(t.club,'Stone Creek')) <> $2
  group by 1, 2`;

/** Matches of player $1 credited to club $3 (for /stats/player). */
/** Credited names are shown in their club spelling, so the history view finds the player on the right side. */
const shown = (col: string) => `array(select coalesce((select c2.dst_name from ${CREDIT} c2(club, code, src, dst, dst_name) where c2.club = cc.club and c2.code = m.code and c2.src = lower(u.x) limit 1), u.x) from unnest(m.${col}) with ordinality u(x, i) order by u.i)`;
export const CREDIT_PLAYER_MATCHES = `select m.id, m.code, m.ev_name, m.date, ${shown('an')} an, ${shown('bn')} bn, m.sa, m.sb, coalesce(m.golden,false) as golden
  from stat_matches m join ${CREDIT} cc(club, code, src, dst, dst_name) on cc.code = m.code
  where ($2 or m.hidden = false) and cc.club = $3 and cc.dst = $1 and not (cc.src = any(m.excl))
    and ((cc.src = any(m.ak) and ${sideA} <> $3) or (cc.src = any(m.bk) and ${sideB} <> $3))
    and not (cc.src = any(m.ak) and cc.src = any(m.bk))`;

/** Awards of player $1 credited to club $3 (for /stats/player). */
export const CREDIT_PLAYER_TROPHIES = `select t.code, t.ev_name, t.date, t.w, t.diff, coalesce(t.place,'gold') as place
  from trophies t join ${CREDIT} cc(club, code, src, dst, dst_name) on cc.code = t.code and cc.src = t.k
  where (t.hidden = false or $2) and cc.club = $3 and cc.dst = $1 and lower(coalesce(t.club,'Stone Creek')) <> $3`;
