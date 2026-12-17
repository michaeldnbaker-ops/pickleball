import { describe, it, expect, beforeEach, vi } from 'vitest';
vi.mock('pg', () => ({ Pool: class { on() {} query() { return Promise.resolve({ rows: [] }); } } }));
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { statRows, trophyAwards } from './index';
import { CLUB_CREDIT, CREDIT_PER, CREDIT_TROPHIES, CREDIT_PLAYER_MATCHES, CREDIT_PLAYER_TROPHIES } from './credit';

// Real event data from the live API, snapshotted Dec 17, 2026 after the Newman -> Craig Newman merge.
const SNAP = new URL('./fixtures/dec-17-2026/', import.meta.url);
type Row = Record<string, unknown>;
let pg: PGlite;
const q = async (sql: string, params?: unknown[]) => (await pg.query(sql, params as never[])).rows as Row[];

async function load() {
  for (const f of readdirSync(SNAP)) {
    const e = JSON.parse(readFileSync(new URL(f, SNAP), 'utf8'));
    const code = f.replace('.json', '');
    if (e.noStats) continue;
    const rows = statRows(code, e);
    for (const r of rows) await q('insert into stat_matches(id,code,ev_name,date,hidden,ak,bk,an,bn,sa,sb,excl,ca,cb,golden) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) on conflict (id) do nothing', r);
    for (const w of trophyAwards(e, rows) as { k: string; name: string; w: number; diff: number; club?: string; place: string }[])
      await q('insert into trophies(code,k,name,ev_name,date,hidden,w,diff,club,place) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing', [code, w.k, w.name, e.name || '', e.date || '', !!e.hidden, w.w, w.diff, w.club || null, w.place]);
  }
}

const PER = `select k, n, code, date, pf, pa, id, coalesce(m.golden,false) as golden from stat_matches m cross join lateral (
  select lower(x) k, x n, m.sa pf, m.sb pa, lower(coalesce(m.ca,'Stone Creek')) c from unnest(m.an) x union all select lower(x), x, m.sb, m.sa, lower(coalesce(m.cb,m.ca,'Stone Creek')) from unnest(m.bn) x) s
  where (m.hidden = false or $1) and not (s.k = any(m.excl)) and s.c = $2`;
const tail = `count(*)::int games, sum((pf>pa)::int)::int wins, sum((pf<pa)::int)::int losses,
  sum(pf)::int pf, sum(pa)::int pa, sum(pf-pa)::int diff, count(distinct code)::int events,`;
const OLD = `with p as (${PER}) select k, (array_agg(n order by date desc))[1] as name, ${tail}
  (select count(*)::int from trophies t where t.k = p.k and (t.hidden = false or $1) and lower(coalesce(t.club,'Stone Creek')) = $2 and coalesce(t.place,'gold') = 'gold') trophies,
  (select count(*)::int from trophies t where t.k = p.k and (t.hidden = false or $1) and lower(coalesce(t.club,'Stone Creek')) = $2 and t.place = 'silver') silver,
  sum((pf = 0 and pa > 0)::int)::int pickles from p group by k order by wins desc, diff desc, games desc`;
const NEW = `with p as (${PER} union all ${CREDIT_PER}), ct as (${CREDIT_TROPHIES}) select k, (array_agg(n order by date desc))[1] as name, ${tail}
  (select count(*)::int from trophies t where t.k = p.k and (t.hidden = false or $1) and lower(coalesce(t.club,'Stone Creek')) = $2 and coalesce(t.place,'gold') = 'gold') + coalesce((select sum(n) from ct where ct.k = p.k and ct.place = 'gold'), 0)::int trophies,
  (select count(*)::int from trophies t where t.k = p.k and (t.hidden = false or $1) and lower(coalesce(t.club,'Stone Creek')) = $2 and t.place = 'silver') + coalesce((select sum(n) from ct where ct.k = p.k and ct.place = 'silver'), 0)::int silver,
  sum((pf = 0 and pa > 0)::int)::int pickles from p group by k order by wins desc, diff desc, games desc`;
const PNEW = `select id, code from stat_matches where ($2 or hidden=false) and not ($1 = any(excl))
  and (($1 = any(ak) and lower(coalesce(ca,'Stone Creek')) = $3) or ($1 = any(bk) and lower(coalesce(cb,ca,'Stone Creek')) = $3))
  union all select id, code from (${CREDIT_PLAYER_MATCHES}) x order by id`;
const TNEW = `select code, place from (select code, ev_name, date, w, diff, coalesce(place,'gold') as place from trophies where k=$1 and (hidden=false or $2) and lower(coalesce(club,'Stone Creek')) = $3
  union all ${CREDIT_PLAYER_TROPHIES}) y order by code, place`;

const board = async (sql: string, club: string) => new Map((await q(sql, [false, club])).map(r => [String(r.k), r]));
const pick = (r: Row | undefined) => r && [r.games, r.wins, r.losses, r.pf, r.pa, r.diff, r.events, r.trophies, r.silver, r.pickles].map(Number);

beforeEach(async () => {
  pg = new PGlite();
  await pg.exec(`create table stat_matches(id text primary key, code text not null, ev_name text, date text, hidden boolean not null default false, ak text[] not null, bk text[] not null, an text[] not null, bn text[] not null, sa int not null, sb int not null, excl text[] not null default '{}', ca text, cb text, golden boolean not null default false);
    create table trophies(code text not null, k text not null, name text not null, ev_name text, date text, hidden boolean not null default false, w int not null, diff int not null, club text, place text not null default 'gold', primary key(code, k));`);
  await load();
});

describe('cross-club credit: Dec 10 Franco\'s League Play -> Stone Creek', () => {
  it('credits only the six listed Stone Creek players, in the listed events', () => {
    expect([...new Set(CLUB_CREDIT.map((c: { code: string }) => c.code))].sort()).toEqual(['74G2KT', 'HKVFAR']);
    expect([...new Set(CLUB_CREDIT.map((c: { to: string }) => c.to))].sort()).toEqual(['george n landrum', 'jeff stempel', 'mark malkemus', 'owen stempel', 'ray hebert', 'reid michaelis']);
    expect(CLUB_CREDIT.every((c: { club: string }) => c.club === 'stone creek')).toBe(true);
  });

  it('gives the six players their Dec 10 games and awards in Stone Creek', async () => {
    const sc = await board(NEW, 'stone creek');
    // games, wins, losses, pf, pa, diff, events, gold, silver, pickles
    expect(pick(sc.get('jeff stempel'))).toEqual([217, 144, 73, 2162, 1655, 507, 44, 15, 14, 2]);
    expect(pick(sc.get('ray hebert'))).toEqual([9, 7, 2, 107, 61, 46, 3, 1, 2, 0]);
    expect(pick(sc.get('mark malkemus'))).toEqual([190, 74, 116, 1539, 1774, -235, 37, 3, 3, 2]);
    expect(pick(sc.get('owen stempel'))).toEqual([46, 33, 13, 467, 289, 178, 9, 3, 2, 0]);
    expect(pick(sc.get('reid michaelis'))).toEqual([33, 24, 9, 394, 260, 134, 9, 1, 5, 0]);
    expect(pick(sc.get('george n landrum'))).toEqual([32, 24, 8, 328, 239, 89, 6, 3, 1, 0]);
    expect(sc.get('reid michaelis')!.name).toBe('Reid Michaelis');
    expect(sc.get('george n landrum')!.name).toBe('George N Landrum');
  });

  it('starts from the live Dec 17 totals', async () => {
    const sc = await board(OLD, 'stone creek');
    expect(pick(sc.get('jeff stempel'))).toEqual([214, 141, 73, 2117, 1637, 480, 42, 14, 13, 2]);
    expect(pick(sc.get('craig newman'))!.slice(0, 3)).toEqual([54, 25, 29]);
    expect(sc.size).toBe(31);
  });

  it('leaves every other Stone Creek player, and Franco\'s, Beau Chene and Crossgates, unchanged', async () => {
    const six = new Set(['jeff stempel', 'ray hebert', 'mark malkemus', 'owen stempel', 'reid michaelis', 'george n landrum']);
    const before = await board(OLD, 'stone creek'), after = await board(NEW, 'stone creek');
    expect(after.size).toBe(before.size);
    for (const [k, r] of before) if (!six.has(k)) expect(after.get(k)).toEqual(r);
    for (const k of ['reid micahels', 'george landrum', 'harold', 'scott', 'jared', 'ryan', 'tony', 'garrett', 'bryan (fc)', 'ryan (fc)', 'james (fc)', 'marcio (fc)', 'tony (fc)', 'kevan (fc)']) expect(after.has(k)).toBe(false);
    for (const club of ['francos', 'beau chene', 'crossgates']) expect([...(await board(NEW, club))]).toEqual([...(await board(OLD, club))]);
    expect((await board(NEW, 'francos')).size).toBe(18);
  });

  it('does not double-count when queried or rebuilt repeatedly', async () => {
    const once = [...(await board(NEW, 'stone creek'))];
    expect([...(await board(NEW, 'stone creek'))]).toEqual(once);
    await load(); await load();
    expect([...(await board(NEW, 'stone creek'))]).toEqual(once);
  });

  it('adds the Dec 10 matches and awards to the six players\' Stone Creek match lists once', async () => {
    const ids = async (k: string) => (await q(PNEW, [k, false, 'stone creek'])).map(r => String(r.id));
    const jeff = await ids('jeff stempel');
    expect(jeff.length).toBe(217); expect(new Set(jeff).size).toBe(217);
    expect(jeff.filter(i => i.startsWith('HKVFAR') || i.startsWith('74G2KT')).sort()).toEqual(['74G2KT:r1:1', 'HKVFAR:r4:1', 'HKVFAR:r5:1']);
    const reid = await ids('reid michaelis');
    expect(reid.length).toBe(33);
    expect(reid.filter(i => i.startsWith('HKVFAR')).sort()).toEqual(['HKVFAR:r6:1', 'HKVFAR:r7:1', 'HKVFAR:r8:1']);
    expect(await q(TNEW, ['george n landrum', false, 'stone creek'])).toContainEqual({ code: 'HKVFAR', place: 'gold' });
    expect(await q(TNEW, ['ray hebert', false, 'stone creek'])).toContainEqual({ code: '74G2KT', place: 'gold' });
    expect((await ids('harold')).length).toBe(0);
    expect((await q(PNEW, ['jeff stempel', false, 'francos'])).length).toBe(3);
  });

  it('shows credited names in their Stone Creek spelling on the player page', async () => {
    const rows = await q(`select * from (${CREDIT_PLAYER_MATCHES}) x order by id`, ['reid michaelis', false, 'stone creek']);
    expect(rows.map(r => r.id)).toEqual(['HKVFAR:r6:1', 'HKVFAR:r7:1', 'HKVFAR:r8:1']);
    for (const r of rows) { expect(r.an).toEqual(['Reid Michaelis', 'George N Landrum']); expect((r.bn as string[]).some(n => n.includes('Micahels') || n === 'George Landrum')).toBe(false); }
    const jeff = await q(`select * from (${CREDIT_PLAYER_MATCHES}) x where id = '74G2KT:r1:1'`, ['jeff stempel', false, 'stone creek']);
    expect(jeff[0].an).toEqual(['Jeff Stempel', 'Ray Hebert']); expect(jeff[0].bn).toEqual(['Ryan (FC)', 'Tony (FC)']);
  });
});
