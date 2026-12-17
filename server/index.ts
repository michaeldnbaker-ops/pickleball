import { Pool } from 'pg';
import { closeEvent, liveUntil } from './close';
import { capOf, overCap, validCourtSet, capChange } from './cap';
import { buildPast } from './past';
import { shouldNotify, noteFor, endpointOk, vapidPublic, notifySubs } from './push';
import { rosterWrite } from './roster';
import { listDupes, mergePlayers } from './merge';
import { PEOPLE_SQL, resolve as resolvePerson, link as linkPerson, rename as renamePerson, setAlias, afterMerge, canonNewPlayers, peopleIn, setNick, cleanNick } from './people';
import { courtList, courtName, isScoreAppend } from '../src/engine/engine';
import { BELT_SEED_ID, IC_BELT_SEED_ID, linealBelt } from '../src/engine/belt';
import { CREDIT_ON, CREDIT_PER, CREDIT_TROPHIES, CREDIT_PLAYER_MATCHES, CREDIT_PLAYER_TROPHIES } from './credit';
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
pool.on('error', () => {});
const H = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,PUT,POST,DELETE,OPTIONS', 'access-control-allow-headers': 'content-type, x-admin', 'content-type': 'application/json' };
const j = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: H });

let ready: Promise<unknown> | null = null;
const ensureStats = () => ready ??= pool.query(`create table if not exists stat_matches(
  id text primary key, code text not null, ev_name text, date text, hidden boolean not null default false,
  ak text[] not null, bk text[] not null, an text[] not null, bn text[] not null, sa int not null, sb int not null, updated_at timestamptz not null default now());
  create index if not exists stat_matches_code on stat_matches(code);
  alter table stat_matches add column if not exists excl text[] not null default '{}';
  create table if not exists trophies(code text not null, k text not null, name text not null, ev_name text, date text, hidden boolean not null default false, w int not null, diff int not null, primary key(code, k));
  create table if not exists player_icons(k text primary key, icon text, photo text, owner text not null, v int not null default 1, hidden boolean not null default false, updated_at timestamptz not null default now());
  create table if not exists app_admin(hash text primary key);
  alter table stat_matches add column if not exists ca text; alter table stat_matches add column if not exists cb text;
  alter table stat_matches add column if not exists golden boolean not null default false;
  alter table trophies add column if not exists club text;
  alter table trophies add column if not exists place text not null default 'gold';
  create table if not exists clubs(k text primary key, name text not null, hidden boolean not null default false, created_at timestamptz not null default now());
  create table if not exists push_subs(endpoint text primary key, p256dh text not null, auth text not null, test boolean not null default false, created_at timestamptz not null default now());
  create table if not exists push_vapid(id int primary key, public_key text not null, private_key text not null);
  create table if not exists push_inbox(id text primary key, body bytea not null, headers text not null, created_at timestamptz not null default now());
  alter table push_subs add column if not exists last_status int;
  alter table push_subs add column if not exists last_at timestamptz;
  ${PEOPLE_SQL}`).catch(e => { ready = null; throw e; });

interface M { court: number; a: string[]; b: string[]; sa?: number; sb?: number; golden?: boolean }
interface R { n: number; matches: M[]; playoff?: boolean }
interface X { slot: string; from: number; name: string | null }
interface Ev { clubName?: string; club?: { home?: string; away?: string }; trophy?: boolean; casual?: boolean; noStats?: boolean; finished?: boolean; addedLater?: boolean; totalRounds?: number; active?: string[]; startedAt?: number; startedBy?: string; host?: string; date?: unknown; courts?: unknown; format?: unknown; seeding?: unknown; balanceDupr?: unknown; teams?: string[][]; name?: string; date?: string; hidden?: boolean; maxPlayers?: number; courtSet?: unknown; players?: { id: string; name: string }[]; rounds?: R[]; plan?: R[]; subs?: X[] }
/** Idempotent: one row per (event, round, court); edits update, cleared/voided scores are removed. */
/** Scored games for stats, trophies, and pickles. A past-game import is one round per match; playoffs are tagged so they stay out of trophies. */
export function statRows(code: string, ev: Ev): unknown[][] {
  const name = new Map((ev.players || []).map(p => [p.id, (p.name || '').trim()]));
  const guestNames = new Set((ev.players || []).filter((p: { guest?: boolean }) => p.guest).map(p => (p.name || '').trim().toLowerCase()));
  const rows: unknown[][] = []; let po = 0;
  const ca = clubOf(ev), cb = ev.format === 'club' && ev.club?.away?.trim() ? ev.club.away.trim() : (ev as { awayClub?: string }).awayClub?.trim() || ca;
  for (const r of [...(ev.rounds || []), ...(ev.plan || [])]) {
    const tag = r.playoff ? 'p' + (++po) : 'r' + r.n;
    for (const m of r.matches || []) {
      if (m.sa == null || m.sb == null || m.sa === m.sb) continue;
      const rn = r.playoff ? 10000 + r.n : r.n; const who = (id: string) => subName(ev.subs, id, rn) ?? (name.get(id) || '?');
      const an = m.a.map(who), bn = m.b.map(who);
      const excl = [...an, ...bn].filter(x => /^guest$/i.test(x.trim()) || guestNames.has(x.trim().toLowerCase())).map(x => x.toLowerCase());
      rows.push([`${code}:${tag}:${m.court}`, code, ev.name || '', ev.date || '', !!ev.hidden, an.map(x => x.toLowerCase()), bn.map(x => x.toLowerCase()), an, bn, m.sa, m.sb, excl, ca, cb, !!m.golden]);
    }
  }
  return rows;
}
async function syncStats(code: string, ev: Ev, replaceAwards = false) {
  await ensureStats();
  if (ev.noStats) { await pool.query('delete from stat_matches where code=$1', [code]); await pool.query('delete from trophies where code=$1', [code]); return; }
  const rows = statRows(code, ev);
  const ids = rows.map(r => r[0] as string);
  await syncTrophies(code, ev, rows, replaceAwards);
  await pool.query('delete from stat_matches where code=$1 and not (id = any($2::text[]))', [code, ids]);
  for (const r of rows) await pool.query(`insert into stat_matches(id,code,ev_name,date,hidden,ak,bk,an,bn,sa,sb,excl,ca,cb,golden) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
    on conflict(id) do update set ev_name=excluded.ev_name, date=excluded.date, hidden=excluded.hidden, ak=excluded.ak, bk=excluded.bk, an=excluded.an, bn=excluded.bn, sa=excluded.sa, sb=excluded.sb, excl=excluded.excl, ca=excluded.ca, cb=excluded.cb, golden=excluded.golden, updated_at=now()`, r);
}
/** Trophy match: regular rounds, most wins then point diff. Everyone tied on both shares the place. Gold is 1st; silver is the next distinct place (none if everyone is tied for 1st). Guests excluded. */
export function trophyWinners(rows: unknown[][]) {
  const t = new Map<string, { name: string; w: number; diff: number; club?: string }>();
  for (const r of rows) { if (String(r[0]).split(':')[1].startsWith('p')) continue; const [an, bn, sa, sb, excl] = [r[7] as string[], r[8] as string[], r[9] as number, r[10] as number, r[11] as string[]];
    for (const [ns, d] of [[an, sa - sb], [bn, sb - sa]] as [string[], number][]) for (const n of ns) { const k = n.trim().toLowerCase(); if (excl.includes(k) || k === '?') continue;
      const e = t.get(k) || { name: n.trim(), w: 0, diff: 0, club: (ns === an ? r[12] : r[13]) as string | undefined }; e.w += d > 0 ? 1 : 0; e.diff += d; t.set(k, e); } }
  const all = [...t.entries()].sort(([, a], [, b]) => b.w - a.w || b.diff - a.diff); if (!all.length) return [];
  const same = (e: { w: number; diff: number }, b: { w: number; diff: number }) => e.w === b.w && e.diff === b.diff;
  const gold = all[0][1]; const rest = all.filter(([, e]) => !same(e, gold));
  const out = all.filter(([, e]) => same(e, gold)).map(([k, e]) => ({ k, ...e, place: 'gold' as const }));
  if (rest.length) { const s = rest[0][1]; for (const [k, e] of rest) if (same(e, s)) out.push({ k, ...e, place: 'silver' as const }); }
  return out;
}
/** Gold and silver are written for every finished game that is tracking stats. */
export function trophyAwards(ev: { trophy?: boolean; casual?: boolean; finished?: boolean; noStats?: boolean }, rows: unknown[][]) {
  if (ev.noStats || ev.casual || !ev.finished) return [];
  return trophyWinners(rows);
}
/** Gold rows already stored are left as they are. Missing gold is added. Silver is whoever is 2nd and does not already have gold. */
export function mergeAwards<T extends { k: string; place: 'gold' | 'silver' }>(existingGold: string[], awards: T[]): T[] {
  const have = new Set(existingGold);
  return awards.filter(a => !have.has(a.k));
}
async function syncTrophies(code: string, ev: Ev, rows: unknown[][], replaceAwards = false) {
  if (ev.noStats || ev.casual || !ev.finished) { await pool.query('delete from trophies where code=$1', [code]); return; }
  if (replaceAwards) await pool.query('delete from trophies where code=$1', [code]);
  const gold = replaceAwards ? [] : (await pool.query("select k from trophies where code=$1 and coalesce(place,'gold') <> 'silver'", [code])).rows.map(r => r.k as string);
  // 2nd place can move if a past game's scores are edited. Gold rows are not deleted or updated.
  await pool.query("delete from trophies where code=$1 and place = 'silver'", [code]);
  for (const w of mergeAwards(gold, trophyWinners(rows))) await pool.query('insert into trophies(code,k,name,ev_name,date,hidden,w,diff,club,place) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict do nothing', [code, w.k, w.name, ev.name || '', ev.date || '', !!ev.hidden, w.w, w.diff, w.club || clubOf(ev), w.place]);
}
const sha = async (x: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(x)))).map(b => b.toString(16).padStart(2, '0')).join('');
async function isAdmin(req: Request) { const k = req.headers.get('x-admin'); if (!k || k.length < 16) return false; const { rows } = await pool.query('select 1 from app_admin where hash=$1', [await sha(k)]); return rows.length > 0; }
export const ICONS = ['paddle', 'ball', 'star', 'fire', 'bolt', 'eagle', 'tiger', 'fox', 'bear', 'turtle', 'cactus', 'wave', 'clover', 'crown', 'rocket', 'target'];
/** Photo: a client-resized JPEG data URL, at most ~90 KB. */
export const validPhoto = (p: unknown) => typeof p === 'string' && p.length <= 120000 && /^data:image\/jpeg;base64,[A-Za-z0-9+/=]+$/.test(p);
export const SC = 'Stone Creek';
export const clubOf = (ev: Ev) => (ev.format === 'club' && ev.club?.home?.trim()) || ev.clubName?.trim() || SC;
const ck = (n: string) => (n || '').trim().replace(/\s+/g, ' ').toLowerCase();
async function addClub(name: string | undefined, hidden: boolean) { const n = (name || '').trim().replace(/\s+/g, ' '); if (!n || n.length > 40 || ck(n) === ck(SC)) return;
  await pool.query('insert into clubs(k,name,hidden) values($1,$2,$3) on conflict(k) do update set hidden = clubs.hidden and excluded.hidden', [ck(n), n, hidden]); }
function subName(subs: X[] | undefined, slot: string, n: number): string | null {
  let cur: X | undefined; for (const x of subs || []) if (x.slot === slot && x.from <= n && (!cur || x.from >= cur.from)) cur = x;
  return cur ? (cur.name?.trim() || null) : null;
}
/** Subs: up to 200 entries, each a player in the game, a round ≥ 1, and a name (≤ 40 chars) or null (original back in). */
function validSubs(xs: unknown, ids: Set<string>) {
  return xs === undefined || (Array.isArray(xs) && xs.length <= 200 && xs.every(x => x && typeof x === 'object' && ids.has((x as X).slot) && Number.isInteger((x as X).from) && (x as X).from >= 1
    && ((x as X).name === null || (typeof (x as X).name === 'string' && ((x as X).name as string).length <= 40))));
}
const nn = (s: string) => (s || '').trim().replace(/\s+/g, ' ').toLowerCase();
function dupCount(ev: Ev) { const act = new Set(ev.active || []); const ps = (ev.players || []).filter(p => act.has(p.id)); return ps.length - new Set(ps.map(p => nn(p.name))).size; }
const PER = `select k, n, code, date, pf, pa, id, coalesce(m.golden,false) as golden from stat_matches m cross join lateral (
  select lower(x) k, x n, m.sa pf, m.sb pa, lower(coalesce(m.ca,'Stone Creek')) c from unnest(m.an) x union all select lower(x), x, m.sb, m.sa, lower(coalesce(m.cb,m.ca,'Stone Creek')) from unnest(m.bn) x) s
  where (m.hidden = false or $1) and not (s.k = any(m.excl)) and s.c = $2`;

/** 'YYYY-MM-DDTHH:MM' wall-clock time in America/Chicago (games store their date that way). */
function ctLocal(ms: number) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}
/** Auto-cleanup: a game that never started is deleted the day after its scheduled date (Central time). Runs on list/read requests. */
async function purgeStale() {
  const today = ctLocal(Date.now()).slice(0, 10);
  await pool.query(`delete from events where jsonb_array_length(coalesce(data->'rounds','[]'::jsonb))=0 and coalesce(data->>'date','') ~ '^\\d{4}-\\d{2}-\\d{2}' and substr(data->>'date',1,10) < $1`, [today]).catch(() => {});
  // Auto-close: a started game still open 24 hours after its scheduled start is completed, exactly like End early. A game from last evening stays open past midnight. Small batches keep requests fast.
  try {
    const { rows } = await pool.query(`select code, data, version from events where jsonb_array_length(coalesce(data->'rounds','[]'::jsonb))>0 and coalesce((data->>'finished')::boolean,false)=false
      and coalesce(data->>'date','') ~ '^\\d{4}-\\d{2}-\\d{2}' and data->>'date' < $1 order by data->>'date' limit 25`, [liveUntil()]);
    for (const r of rows) {
      const ev = closeEvent(r.data as Ev);
      const u = await pool.query("update events set data=$2, version=version+1, updated_at=now() where code=$1 and version=$3 and coalesce((data->>'finished')::boolean,false)=false", [r.code, JSON.stringify(ev), r.version]);
      if (u.rowCount) await syncStats(r.code, ev).catch(() => {});
    }
  } catch { /* retried on the next request */ }
}
/** Mark one shutout golden (or clear it). Court is the letter on the board ("B") or the match's court slot. Does not change the score. */
export function setGoldenPickle(code: string, ev: Ev, spec: { round: number; court: number | string; golden?: boolean; playoff?: boolean }): { error: string } | { ev: Ev; id: string; round: number; court: number; letter: string; playoff: boolean; sa: number; sb: number; an: string[]; bn: string[]; was: boolean; golden: boolean } {
  const courts = Number(ev.courts);
  const list = courtList({ courts: Number.isFinite(courts) ? courts : 0, courtSet: Array.isArray(ev.courtSet) ? ev.courtSet as number[] : undefined });
  let slot = 0; let letter = '';
  if (typeof spec.court === 'string' && /^[A-Za-z]$/.test(spec.court.trim())) {
    letter = spec.court.trim().toUpperCase();
    const idx = list.findIndex(n => courtName(n) === letter);
    if (idx < 0) return { error: 'that court is not in this game' };
    slot = idx + 1;
  } else {
    slot = Number(spec.court);
    if (!Number.isInteger(slot) || slot < 1 || slot > list.length) return { error: 'bad court' };
    letter = courtName(list[slot - 1] ?? slot);
  }
  const wantPo = !!spec.playoff;
  if (!(ev.rounds || []).some(r => r.n === spec.round && !!r.playoff === wantPo)) return { error: 'no such round' };
  const copy: Ev = JSON.parse(JSON.stringify(ev));
  let po = 0; let found: M | undefined; let tag = '';
  for (const r of copy.rounds || []) {
    const t = r.playoff ? 'p' + (++po) : 'r' + r.n;
    if (r.n === spec.round && !!r.playoff === wantPo) { found = (r.matches || []).find(m => m.court === slot); tag = t; break; }
  }
  if (!found || !tag) return { error: 'no such court' };
  const sa = found.sa, sb = found.sb;
  if (sa == null || sb == null || !((sa === 0 && sb > 0) || (sb === 0 && sa > 0))) return { error: 'that game is not a pickle' };
  const was = !!found.golden; const golden = spec.golden !== false;
  if (golden) found.golden = true; else delete found.golden;
  const rn = wantPo ? 10000 + spec.round : spec.round;
  const name = new Map((copy.players || []).map(p => [p.id, (p.name || '').trim()]));
  const who = (id: string) => subName(copy.subs, id, rn) ?? (name.get(id) || '?');
  return { ev: copy, id: `${code}:${tag}:${found.court}`, round: spec.round, court: slot, letter, playoff: wantPo, sa, sb, an: found.a.map(who), bn: found.b.map(who), was, golden };
}
export default {
  async fetch(req: Request) {
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: H });
    const url = new URL(req.url);
    const test = url.searchParams.get('test') === '1';
    try {
      if (url.pathname === '/events' && req.method === 'GET') {
        // Public list: not-yet-started (lobby/upcoming), unfinished, unhidden events dated from (client-local "from", default now - 1 day) forward, soonest first.
        await purgeStale();
        // Not-yet-started games: only if the start is less than 3 hours ago. A game already in progress stays listed for 24 hours after its scheduled start, so players can find it the next morning.
        const from = ctLocal(Date.now() - 3 * 3600e3);
        const { rows } = await pool.query(`select code, data->>'name' as name, data->>'date' as date, data->>'place' as place, data->>'format' as format,
            coalesce(jsonb_array_length(data->'active'),0) as players, jsonb_array_length(coalesce(data->'rounds','[]'::jsonb)) as rounds,
            case when data->>'maxPlayers' in ('4','8','12','16') then (data->>'maxPlayers')::int end as max,
            coalesce(case when data->>'format'='club' then data->'club'->>'home' end, data->>'clubName', 'Stone Creek') as club
          from events where coalesce((data->>'finished')::boolean,false)=false and (coalesce((data->>'hidden')::boolean,false)=false or $2)
            and (data->>'date' >= $1 or (jsonb_array_length(coalesce(data->'rounds','[]'::jsonb)) > 0 and data->>'date' >= $4))
            order by data->>'date' asc limit $3`, [from, test, test ? 300 : 50, liveUntil()]); // test mode sees more (hidden e2e games pile up)
        return j({ events: rows });
      }
      if (url.pathname === '/past' && req.method === 'GET') {
        // Completed matches, newest first: open one to see its final standings (read-only).
        const { rows } = await pool.query(`select code, data->>'name' as name, data->>'date' as date, data->>'place' as place, data->>'format' as format,
            coalesce(jsonb_array_length(data->'active'),0) as players, jsonb_array_length(coalesce(data->'rounds','[]'::jsonb)) as rounds
            , coalesce(case when data->>'format'='club' then data->'club'->>'home' end, data->>'clubName', 'Stone Creek') as club, coalesce(case when data->>'format'='club' then data->'club'->>'away' end, data->>'awayClub') as away, coalesce((data->>'addedLater')::boolean,false) as added_later
          from events where coalesce((data->>'finished')::boolean,false)=true and (coalesce((data->>'hidden')::boolean,false)=false or $1)
            and (lower(coalesce(case when data->>'format'='club' then data->'club'->>'home' end, data->>'clubName', 'Stone Creek')) = $2 or (data->>'format'='club' and lower(data->'club'->>'away') = $2))
          order by data->>'date' desc limit ${test ? 300 : 100}`, [test, ck(url.searchParams.get('club') || SC)]);
        return j({ events: rows });
      }
      if (url.pathname === '/stats' && req.method === 'GET') {
        await ensureStats(); const club = ck(url.searchParams.get('club') || SC);
        const { rows } = await pool.query(`with p as (${PER} union all ${CREDIT_PER}), ct as (${CREDIT_TROPHIES}) select k, (array_agg(n order by date desc))[1] as name, count(*)::int games, sum((pf>pa)::int)::int wins, sum((pf<pa)::int)::int losses,
          sum(pf)::int pf, sum(pa)::int pa, sum(pf-pa)::int diff, count(distinct code)::int events,
          (select count(*)::int from trophies t where t.k = p.k and (t.hidden = false or $1) and lower(coalesce(t.club,'Stone Creek')) = $2 and coalesce(t.place,'gold') = 'gold') + coalesce((select sum(n) from ct where ct.k = p.k and ct.place = 'gold'), 0)::int trophies,
          (select count(*)::int from trophies t where t.k = p.k and (t.hidden = false or $1) and lower(coalesce(t.club,'Stone Creek')) = $2 and t.place = 'silver') + coalesce((select sum(n) from ct where ct.k = p.k and ct.place = 'silver'), 0)::int silver,
          sum((pf = 0 and pa > 0)::int)::int pickles,
          sum((pf = 0 and pa > 0 and golden)::int)::int golden,
          (select nullif(pp.nick,'') from people pp where pp.club = $2 and lower(pp.name) = p.k and (pp.hidden = false or $1) limit 1) nick from p group by k order by wins desc, diff desc, games desc limit ${test ? 3000 : 500}`, [test, club]); // test mode: hidden e2e players pile up
        return j({ players: rows, dec10Credited: CREDIT_ON });
      }
      if (url.pathname === '/belt' && req.method === 'GET') {
        // One lineal holder, recomputed from tracked games. Not a stat: the players payload is unchanged.
        await ensureStats(); const club = ck(url.searchParams.get('club') || SC);
        const { rows } = await pool.query(`select id, code, date, an, bn, sa, sb, excl from stat_matches
          where (hidden = false or $1) and (lower(coalesce(ca,'Stone Creek')) = $2 or lower(coalesce(cb, ca, 'Stone Creek')) = $2)`, [test, club]);
        const mapped = rows.map(r => ({ id: String(r.id), code: String(r.code), date: String(r.date || ''), an: r.an || [], bn: r.bn || [], sa: r.sa, sb: r.sb, excl: r.excl || [] }));
        const withKeys = async (h: { k: string; name: string; since: string } | null) => {
          if (!h) return null;
          const keys = new Set<string>([h.k]);
          const people = await pool.query('select nick, aliases from people where club=$1 and lower(name)=$2 and (hidden = false or $3)', [club, h.k, test]);
          for (const p of people.rows) {
            const nick = String(p.nick || '').trim().toLowerCase(); if (nick) keys.add(nick);
            for (const a of (p.aliases || []) as string[]) { const k = String(a || '').trim().toLowerCase(); if (k) keys.add(k); }
          }
          return { ...h, keys: [...keys] };
        };
        return j({ seed: BELT_SEED_ID, holder: await withKeys(linealBelt(mapped, BELT_SEED_ID)), icSeed: IC_BELT_SEED_ID, ic: await withKeys(linealBelt(mapped, IC_BELT_SEED_ID)) });
      }
      if (url.pathname === '/stats/player' && req.method === 'GET') {
        await ensureStats(); const k = (url.searchParams.get('name') || '').trim().toLowerCase(); const club = ck(url.searchParams.get('club') || SC);
        const { rows } = await pool.query(`select id, code, ev_name, date, an, bn, sa, sb, coalesce(golden,false) as golden from stat_matches where ($2 or hidden=false) and not ($1 = any(excl))
          and (($1 = any(ak) and lower(coalesce(ca,'Stone Creek')) = $3) or ($1 = any(bk) and lower(coalesce(cb,ca,'Stone Creek')) = $3))
          union all ${CREDIT_PLAYER_MATCHES} order by date desc, id desc limit 500`, [k, test, club]);
        const tr = await pool.query(`select code, ev_name, date, w, diff, coalesce(place,'gold') as place from trophies where k=$1 and (hidden=false or $2) and lower(coalesce(club,'Stone Creek')) = $3
          union all ${CREDIT_PLAYER_TROPHIES} order by date desc`, [k, test, club]);
        return j({ matches: rows, trophies: tr.rows });
      }
      if (url.pathname === '/stats/dupes' && req.method === 'GET') {
        await ensureStats(); if (!(await isAdmin(req))) return j({ error: 'admin only' }, 403);
        return j({ pairs: await listDupes(pool, test) });
      }
      if (url.pathname === '/stats/merge' && req.method === 'POST') {
        await ensureStats(); if (!(await isAdmin(req))) return j({ error: 'admin only' }, 403);
        const b = await req.json().catch(() => ({})) as { names?: unknown; confirm?: boolean };
        const names = Array.isArray(b.names) ? b.names.filter((n): n is string => typeof n === 'string') : [];
        const r = await mergePlayers(pool, names, !!b.confirm, syncStats);
        // Every merged spelling becomes a nickname of the kept player, so the next sign-up with it lands on them.
        if (b.confirm && r.status === 200 && (r.body as { ok?: boolean }).ok) { try { (r.body as Record<string, unknown>).aliases = (await afterMerge(pool, typeof (b as { club?: unknown }).club === 'string' ? (b as { club: string }).club : SC, (r.body as { kept: string }).kept, names, test)).aliases; } catch { /* merge itself is done */ } }
        return j(r.body, r.status);
      }
      if (url.pathname.startsWith('/people')) {
        // Player identity: which player this phone is, nicknames on file, and renames. See server/people.ts.
        await ensureStats(); const b = req.method === 'POST' ? await req.json().catch(() => ({})) as Record<string, unknown> : {};
        if (url.pathname === '/people/resolve' && req.method === 'POST') return j(await resolvePerson(pool, b, test));
        if (url.pathname === '/people/link' && req.method === 'POST') { const r = await linkPerson(pool, b, test); return j(r.body, r.status); }
        if (url.pathname === '/people/nick' && req.method === 'POST') { const r = await setNick(pool, b, await isAdmin(req), test); return j(r.body, r.status); }
        if (url.pathname === '/people/rename' && req.method === 'POST') { const r = await renamePerson(pool, b, await isAdmin(req), test, syncStats as never); return j(r.body, r.status); }
        if (!(await isAdmin(req))) return j({ error: 'admin only' }, 403);
        if (url.pathname === '/people' && req.method === 'GET') return j({ people: (await peopleIn(pool, url.searchParams.get('club') || SC, test)).map(p => ({ name: p.name, aliases: p.aliases, nick: p.nick || null })) });
        if (url.pathname === '/people/alias' && req.method === 'POST') { const r = await setAlias(pool, b, test); return j(r.body, r.status); }
        return j({ error: 'method' }, 405);
      }
      if (url.pathname === '/clubs' && req.method === 'GET') {
        await ensureStats(); const { rows } = await pool.query('select name from clubs where hidden=false or $1 order by lower(name)', [test]);
        return j({ clubs: [SC, ...rows.map(r => r.name)] });
      }
      if (url.pathname === '/clubs' && req.method === 'PUT') {
        await ensureStats(); const b = await req.json().catch(() => ({})) as { name?: string };
        const n = (b.name || '').trim().replace(/\s+/g, ' '); if (!n || n.length > 40) return j({ error: 'bad name' }, 400);
        await addClub(n, test); const { rows } = await pool.query('select name from clubs where k=$1', [ck(n)]);
        return j({ ok: true, name: ck(n) === ck(SC) ? SC : rows[0]?.name || n });
      }
      if (url.pathname === '/icons' && req.method === 'GET') {
        await ensureStats();
        const { rows } = await pool.query('select k, icon, (photo is not null) photo, v from player_icons where hidden=false or $1', [test]);
        return j({ icons: Object.fromEntries(rows.map(r => [r.k, { icon: r.icon, photo: r.photo, v: r.v }])) });
      }
      if (url.pathname === '/icon' && req.method === 'GET') {
        await ensureStats(); const { rows } = await pool.query('select photo from player_icons where k=$1', [nn(url.searchParams.get('k') || '')]);
        if (!rows[0]?.photo) return j({ error: 'not found' }, 404);
        const b = Uint8Array.from(atob(rows[0].photo.split(',')[1]), c => c.charCodeAt(0));
        return new Response(b, { headers: { 'access-control-allow-origin': '*', 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
      }
      if (url.pathname === '/icon' && req.method === 'PUT') {
        // Player icons: the first phone to set a name's icon gets a secret owner token; only that token (or the admin key) can change it; the admin can reset it.
        await ensureStats(); const b = await req.json().catch(() => ({})) as { name?: string; icon?: string; photo?: string; token?: string; reset?: boolean };
        const k = nn(b.name || ''); if (!k || k.length > 40 || /^guest$/.test(k)) return j({ error: 'bad name' }, 400);
        const admin = await isAdmin(req);
        const { rows } = await pool.query('select owner from player_icons where k=$1', [k]);
        if (b.reset) { if (!admin) return j({ error: 'admin only' }, 403); await pool.query('delete from player_icons where k=$1', [k]); return j({ ok: true }); }
        const icon = b.photo ? null : b.icon; if (b.photo ? !validPhoto(b.photo) : !ICONS.includes(icon || '')) return j({ error: 'bad icon' }, 400);
        if (rows[0]) {
          if (!admin && !(b.token && await sha(b.token) === rows[0].owner)) return j({ error: 'not owner' }, 403);
          await pool.query('update player_icons set icon=$2, photo=$3, v=v+1, updated_at=now() where k=$1', [k, icon, b.photo || null]); return j({ ok: true });
        }
        const token = Array.from(crypto.getRandomValues(new Uint8Array(24))).map(x => x.toString(16).padStart(2, '0')).join('');
        const ins = await pool.query('insert into player_icons(k,icon,photo,owner,hidden) values($1,$2,$3,$4,$5) on conflict do nothing', [k, icon, b.photo || null, await sha(token), test]);
        if (!ins.rowCount) return j({ error: 'not owner' }, 403);
        return j({ ok: true, token });
      }
      if (url.pathname === '/test/cleanup' && req.method === 'POST') {
        // Test cleanup (admin key only): deletes ONLY rows flagged hidden (test mode / e2e). Real (unhidden) games, stats, trophies, icons and clubs are never touched.
        await ensureStats(); if (!test || !(await isAdmin(req))) return j({ error: 'admin only' }, 403);
        const c = await pool.connect(); const n: Record<string, number> = {};
        try {
          await c.query('begin');
          const ev = await c.query("select code from events where coalesce((data->>'hidden')::boolean,false) = true");
          const codes = ev.rows.map(r => r.code as string);
          n.stats = (await c.query('delete from stat_matches where hidden = true')).rowCount || 0;
          n.trophies = (await c.query('delete from trophies where hidden = true')).rowCount || 0;
          n.icons = (await c.query('delete from player_icons where hidden = true')).rowCount || 0;
          n.clubs = (await c.query('delete from clubs where hidden = true')).rowCount || 0;
          n.games = (await c.query("delete from events where code = any($1::text[]) and coalesce((data->>'hidden')::boolean,false) = true", [codes])).rowCount || 0;
          n.push = (await c.query('delete from push_subs where test = true')).rowCount || 0;
          n.inbox = (await c.query('delete from push_inbox')).rowCount || 0;
          const bak = await c.query("select to_regclass('public.name_merge_backup') as t");
          n.people = (await c.query('delete from people where hidden = true')).rowCount || 0;
          n.devices = (await c.query('delete from person_devices where hidden = true')).rowCount || 0;
          n.backups = bak.rows[0]?.t ? ((await c.query('delete from name_merge_backup where hidden = true')).rowCount || 0) : 0;
          await c.query('commit');
        } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
        return j({ ok: true, deleted: n });
      }
      if (url.pathname === '/past-game' && req.method === 'POST') {
        // Add past game: anyone; saved closed (counts in stats/trophies like a normal game). The adding phone gets a secret token to edit/delete it.
        await ensureStats(); const text = await req.text(); if (text.length > 100_000) return j({ error: 'too large' }, 413);
        const b = JSON.parse(text || '{}'); if (test) b.hidden = true; else delete b.hidden;
        // Abuse cap: at most 20 real past games added per hour across the club (test mode has its own bucket).
        const recent = await pool.query("select count(*)::int n from events where coalesce((data->>'addedLater')::boolean,false) and (data->>'createdAt')::bigint > $2 and coalesce((data->>'hidden')::boolean,false) = $1", [!!b.hidden, Date.now() - 3600e3]);
        if (recent.rows[0].n >= (b.hidden ? 300 : 20)) return j({ error: 'too many past games added this hour; try later' }, 429);
        const token = Array.from(crypto.getRandomValues(new Uint8Array(24))).map(x => x.toString(16).padStart(2, '0')).join('');
        const code = Array.from(crypto.getRandomValues(new Uint8Array(6))).map(x => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 32]).join('');
        const r = buildPast(b, ctLocal(Date.now()).slice(0, 10), code, await sha(token), Date.now()); if (r.error) return j({ error: r.error }, 400);
        const ins = await pool.query('insert into events(code,data) values($1,$2) on conflict do nothing', [code, JSON.stringify(r.ev)]); if (!ins.rowCount) return j({ error: 'retry' }, 409);
        await addClub(r.ev!.clubName as string, !!r.ev!.hidden).catch(() => {}); if (r.ev!.awayClub) await addClub(r.ev!.awayClub as string, !!r.ev!.hidden).catch(() => {}); await syncStats(code, r.ev as Ev);
        return j({ ok: true, code, token });
      }
      const pg = url.pathname.match(/^\/past-game\/([A-Za-z0-9]{4,16})$/);
      if (pg && (req.method === 'PUT' || req.method === 'DELETE')) {
        // Edit/delete an added-later game: only the phone that added it (token) or the admin key. Normal games can never be touched here.
        await ensureStats(); const code = pg[1].toUpperCase(); const text = await req.text(); if (text.length > 100_000) return j({ error: 'too large' }, 413);
        const b = JSON.parse(text || '{}'); const cur = (await pool.query('select data from events where code=$1', [code])).rows[0]?.data as (Ev & { addedLater?: boolean; ownerHash?: string; createdAt?: number }) | undefined;
        if (!cur || !cur.addedLater) return j({ error: 'not found' }, 404);
        const owner = typeof b.token === 'string' && b.token.length >= 32 && !!cur.ownerHash && (await sha(b.token)) === cur.ownerHash;
        if (!owner && !(await isAdmin(req))) return j({ error: 'not owner' }, 403);
        if (req.method === 'DELETE') {
          await pool.query('delete from stat_matches where code=$1', [code]); await pool.query('delete from trophies where code=$1', [code]);
          await pool.query("delete from events where code=$1 and coalesce((data->>'addedLater')::boolean,false)", [code]); return j({ ok: true, deleted: code });
        }
        b.hidden = !!cur.hidden; const r = buildPast(b, ctLocal(Date.now()).slice(0, 10), code, cur.ownerHash || '', cur.createdAt || Date.now()); if (r.error) return j({ error: r.error }, 400);
        await pool.query("update events set data=$2, version=version+1, updated_at=now() where code=$1 and coalesce((data->>'addedLater')::boolean,false)", [code, JSON.stringify(r.ev)]);
        await addClub(r.ev!.clubName as string, !!r.ev!.hidden).catch(() => {}); if (r.ev!.awayClub) await addClub(r.ev!.awayClub as string, !!r.ev!.hidden).catch(() => {}); await syncStats(code, r.ev as Ev); return j({ ok: true, code });
      }
      if (url.pathname === '/admin' && req.method === 'GET') { await ensureStats(); return j({ admin: await isAdmin(req) }); }
      if (url.pathname === '/pickle' && req.method === 'POST') {
        await ensureStats(); if (!(await isAdmin(req))) return j({ error: 'admin only' }, 403);
        const b = await req.json().catch(() => ({})) as { code?: unknown; round?: unknown; court?: unknown; golden?: unknown; playoff?: unknown; dry?: unknown; preview?: unknown };
        const code = String(b.code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
        if (!/^[A-Z0-9]{4,16}$/.test(code)) return j({ error: 'bad code' }, 400);
        const round = Number(b.round); if (!Number.isInteger(round) || round < 1) return j({ error: 'bad round' }, 400);
        if (typeof b.court !== 'number' && typeof b.court !== 'string') return j({ error: 'bad court' }, 400);
        const { rows } = await pool.query('select data from events where code=$1', [code]);
        if (!rows[0]) return j({ error: 'not found' }, 404);
        const hit = setGoldenPickle(code, rows[0].data as Ev, { round, court: b.court, golden: b.golden !== false, playoff: !!b.playoff });
        if ('error' in hit) return j({ error: hit.error }, 400);
        const { ev: next, ...out } = hit;
        const dry = b.dry === true || b.preview === true;
        if (dry) return j({ ok: true, dry: true, ...out });
        await pool.query('update events set data=$2, version=version+1, updated_at=now() where code=$1', [code, JSON.stringify(next)]);
        const u = await pool.query('update stat_matches set golden=$2, updated_at=now() where id=$1', [out.id, out.golden]);
        return j({ ok: true, dry: false, stats: u.rowCount || 0, ...out });
      }
      if (url.pathname === '/push/key' && req.method === 'GET') { await ensureStats(); return j({ key: await vapidPublic(pool) }); }
      if (url.pathname === '/push/subscribe' && (req.method === 'POST' || req.method === 'DELETE')) {
        await ensureStats(); const b = await req.json().catch(() => ({})) as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
        const endpoint = String(b.endpoint || '');
        if (req.method === 'DELETE') { if (endpoint) await pool.query('delete from push_subs where endpoint=$1', [endpoint]); return j({ ok: true }); }
        const p256dh = String(b.keys?.p256dh || ''), authk = String(b.keys?.auth || '');
        if (!endpointOk(endpoint, test, url.host)) return j({ error: 'bad endpoint' }, 400);
        if (!/^[A-Za-z0-9_-]{16,200}$/.test(p256dh) || !/^[A-Za-z0-9_-]{10,100}$/.test(authk)) return j({ error: 'bad keys' }, 400);
        await pool.query('insert into push_subs(endpoint,p256dh,auth,test) values ($1,$2,$3,$4) on conflict (endpoint) do update set p256dh=excluded.p256dh, auth=excluded.auth, test=excluded.test', [endpoint, p256dh, authk, test]);
        return j({ ok: true });
      }
      const catchM = url.pathname.match(/^\/push\/catch\/([A-Za-z0-9]{8,64})$/);
      if (catchM && req.method === 'POST') {
        await ensureStats(); const buf = Buffer.from(await req.arrayBuffer()); if (buf.length > 65536) return j({ error: 'too large' }, 413);
        const headers = JSON.stringify({ authorization: req.headers.get('authorization') || '', encoding: req.headers.get('content-encoding') || '', ttl: req.headers.get('ttl') || '' });
        await pool.query('insert into push_inbox(id, body, headers) values ($1,$2,$3) on conflict (id) do update set body=excluded.body, headers=excluded.headers, created_at=now()', [catchM[1], buf, headers]);
        return new Response(null, { status: 201, headers: H });
      }
      if (catchM && req.method === 'GET') {
        await ensureStats(); const { rows } = await pool.query('select body, headers from push_inbox where id=$1', [catchM[1]]);
        if (!rows[0]) return j({ error: 'not found' }, 404);
        return j({ headers: JSON.parse(rows[0].headers), body: Buffer.from(rows[0].body).toString('base64') });
      }
      if (url.pathname === '/push/test-send' && req.method === 'POST') {
        if (!test) return j({ error: 'test only' }, 403);
        await ensureStats(); const b = await req.json().catch(() => ({})) as { name?: string; date?: string; code?: string };
        const code = String(b.code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase(); if (!/^[A-Z0-9]{4,16}$/.test(code)) return j({ error: 'bad code' }, 400);
        const note = noteFor(String(b.name || ''), String(b.date || ''), code);
        const { rows } = await pool.query('select endpoint, p256dh, auth from push_subs where test=true');
        const subs = (rows as { endpoint: string; p256dh: string; auth: string }[]).filter(r => endpointOk(r.endpoint, true, url.host));
        return j({ ok: true, sent: await notifySubs(pool, subs, note), note });
      }
      const m = url.pathname.match(/^\/e\/([A-Za-z0-9]{4,16})$/);
      if (!m) return j({ ok: true, service: 'pickleball' });
      const code = m[1].toUpperCase();
      if (req.method === 'GET') {
        await purgeStale();
        const { rows } = await pool.query('select data, version, updated_at from events where code=$1', [code]);
        if (rows[0]?.data?.ownerHash) delete rows[0].data.ownerHash; // edit/delete secret stays server-side
        return rows[0] ? j(rows[0]) : j({ error: 'not found' }, 404);
      }
      if (req.method === 'PUT') {
        const text = await req.text(); if (text.length > 1_000_000) return j({ error: 'too large' }, 413);
        const body = JSON.parse(text);
        const cur = (await pool.query('select data from events where code=$1', [code])).rows[0]?.data as Ev | undefined;
        // Nicknames are display only (max 24 chars); stats always use the player's name.
        if (body?.data && Array.isArray(body.data.players)) for (const p of body.data.players) if (p && typeof p === 'object' && 'nick' in p) { const n = cleanNick(p.nick); if (n && n.toLowerCase() !== String(p.name || '').trim().toLowerCase()) p.nick = n; else delete p.nick; }
        // A new sign-up typed as a nickname on file ("Totsy") joins as that player. Never blocks a save.
        if (body?.data && Array.isArray(body.data.players) && !cur?.finished) { try { await ensureStats(); await canonNewPlayers(pool, cur, body.data, side => side === 'away' && body.data.format === 'club' && body.data.club?.away?.trim() ? body.data.club.away : clubOf(body.data), !!body.data.hidden || test); } catch { /* keep the typed name */ } }
        const by = url.searchParams.get('by') || '';
        const orgQ = url.searchParams.get('org') === '1';
        const admin = await isAdmin(req);
        const setup = orgQ || admin;
        const isStarterEarly = !!cur && (cur.startedBy ? (by === cur.startedBy || (cur.startedBy === 'organizer' && orgQ)) : orgQ);
        // A completed game stays locked, except the host adding scored games after the ones already saved.
        const append = !!(cur?.finished && body.data?.finished && isStarterEarly && isScoreAppend(cur, body.data));
        if (cur?.finished && body.data && !append) return j({ error: 'finished', data: cur }, 409);
        const started = !!cur && (cur.rounds || []).length > 0;
        // Host: the phone that tapped Start. Older games with no starter treat the creator's phone as host.
        const isStarter = !!cur && (cur.startedBy ? (by === cur.startedBy || (cur.startedBy === 'organizer' && orgQ)) : orgQ);
                // Picked courts (by letter) must match the court count; anything malformed is dropped so the game falls back to A, B, C….
        if (body.data && 'courtSet' in body.data && !validCourtSet(body.data.courtSet, body.data.courts)) delete body.data.courtSet;
        // The player cap: creator before the start, host or creator after. 4/8/12/16, never below who is already in.
        if (cur && body.data) { const c = capChange(cur, body.data, { started, org: setup, host: started && isStarter }); if (c.error) return j({ error: c.error, data: cur }, 409); if (c.max) body.data.maxPlayers = c.max; else delete body.data.maxPlayers; }
        // Before the start, only the creator's phone or a club admin can change how many rounds are planned.
        if (!started && cur && body.data && Number(body.data.totalRounds) !== Number(cur.totalRounds) && !setup) body.data.totalRounds = cur.totalRounds;
        if (started && body.data) {
          // Start is one-time. A second start (different startedAt) or a re-draw of Round 1 is refused; caller gets the existing game.
          if (body.data.startedAt && cur.startedAt && body.data.startedAt !== cur.startedAt) return j({ error: 'already started', data: cur }, 409);
          if (!(body.data.rounds || []).length) return j({ error: 'already started', data: cur }, 409);
          // Setup is locked after the start: day/time, courts, format, seeding, DUPR balance, pairs/teams.
          for (const f of ['date', 'courts', 'courtSet', 'format', 'seeding', 'balanceDupr', 'teams', 'club', 'trophy', 'casual', 'clubName', 'noStats'] as const)
            if (f in body.data && JSON.stringify(body.data[f]) !== JSON.stringify(cur[f])) return j({ error: 'locked', field: f, data: cur }, 409);
          // Players can still join, and the host can add or drop. The round in progress (and every scored round) stays.
          const roster = rosterWrite(cur, body.data, isStarter); if (roster.error) return j({ error: roster.error, data: cur }, 409);
          if (overCap({ ...cur, maxPlayers: body.data.maxPlayers }, body.data)) return j({ error: 'full', max: capOf(body.data), data: cur }, 409);
          // Only the host (who tapped Start) can end/reopen the game or change the number of rounds. Older games with no starter are unchanged.
          // The creator's phone (org=1) counts as the starter when the game was started as 'organizer' (it may also have joined as a player).
          // Subs (approved exception to the locked roster): only the starter can add/undo them; entries must name players in the game.
          if (JSON.stringify(body.data.subs || []) !== JSON.stringify(cur.subs || [])) {
            if (cur.startedBy && !isStarter) return j({ error: 'host only', field: 'subs', data: cur }, 409);
            if (!validSubs(body.data.subs, new Set((cur.players || []).map(p => p.id)))) return j({ error: 'bad subs', data: cur }, 409);
          }
          if (cur.startedBy && !isStarter) {
            if (!!body.data.finished !== !!cur.finished) return j({ error: 'host only', field: 'finished', data: cur }, 409);
            if (body.data.totalRounds !== cur.totalRounds) return j({ error: 'host only', field: 'totalRounds', data: cur }, 409);
          }
          for (const f of ['startedAt', 'startedBy', 'host'] as const) if (cur[f] !== undefined) body.data[f] = cur[f];
        } else if (body.data && !(body.data.rounds || []).length && overCap(cur, body.data)) {
          // Before the start: no joining once the signed-up count reaches the cap. Drop outs / removals reopen spots.
          return j({ error: 'full', max: capOf(cur ?? body.data), data: cur }, 409);
        } else if (body.data && !(body.data.rounds || []).length && dupCount(body.data) > (cur ? dupCount(cur) : 0)) {
          // Before the start: no two players with the same name (trimmed, case-insensitive). Existing duplicates are left alone so they can be removed.
          return j({ error: 'duplicate name', data: cur }, 409);
        } else if (body.data && (body.data.rounds || []).length > 0) {
          // Starting: at least 4 players (8 for Team Battle). The 4/8/12/16 setting is a cap, not a minimum.
          const n = new Set(body.data.active || []).size;
          if (body.data.format === 'club') {
            // Club vs Club: exactly N home + N visiting teams of 2 (empty visitor spots become guests at the start).
            const c = body.data.club; const N = c?.n;
            if (!Number.isInteger(N) || N < 1 || N > 8 || n !== 4 * N || body.data.courts !== N || (c.homeTeams || []).length !== N || (c.awayTeams || []).length !== N) return j({ error: 'club teams incomplete', players: n, data: cur }, 409);
          } else if (body.data.format === 'team' && n < 8) return j({ error: 'need at least 8 players', players: n, data: cur }, 409);
          else if (n < 4) return j({ error: 'need at least 4 players', players: n, data: cur }, 409);
          if (overCap(cur, body.data)) return j({ error: 'full', max: capOf(cur ?? body.data), data: cur }, 409);
          // The starter must be someone in the game (a removed player's phone can't start as a ghost); otherwise the creator's phone ('organizer').
          const pids = new Set((body.data.players || []).map((p: { id: string }) => p.id));
          for (const f of ['startedBy', 'host'] as const) if (body.data[f] && body.data[f] !== 'organizer' && !pids.has(body.data[f])) body.data[f] = 'organizer';
        }
        const { rows } = await pool.query('insert into events(code,data) values($1,$2) on conflict(code) do update set data=excluded.data, version=events.version+1, updated_at=now() returning version, updated_at', [code, JSON.stringify(body.data)]);
        if (body.data) { await ensureStats(); await addClub(body.data.clubName, !!body.data.hidden).catch(() => {}); if (body.data.format === 'club') { await addClub(body.data.club?.home, !!body.data.hidden).catch(() => {}); await addClub(body.data.club?.away, !!body.data.hidden).catch(() => {}); } }
        let stats = 'ok'; try { if (body.data?.finished) await syncStats(code, body.data, append); else { await ensureStats(); await pool.query('delete from stat_matches where code=$1', [code]); await pool.query('delete from trophies where code=$1', [code]); } } catch (e) { stats = String(e); }
        // New public game: tell everyone who opted in. Hidden test games and edits stay quiet. A slow push service must not block the creator.
        let push = 0; try { if (shouldNotify(!cur, body.data)) { await ensureStats(); const note = noteFor(String(body.data?.name || ''), String(body.data?.date || ''), code); const { rows: subs } = await pool.query('select endpoint, p256dh, auth from push_subs where test=false'); push = await Promise.race([notifySubs(pool, subs, note), new Promise<number>(res => setTimeout(() => res(0), 8000))]); } } catch { /* still created */ }
        return j({ ...rows[0], stats, push });
      }
      if (req.method === 'DELETE') {
        // Creator cancels a game that has not started. A started game can never be deleted this way.
        const cur = (await pool.query('select data from events where code=$1', [code])).rows[0]?.data as Ev | undefined;
        if (!cur) return j({ error: 'not found' }, 404);
        if ((cur.rounds || []).length > 0) return j({ error: 'started' }, 409);
        await pool.query("delete from events where code=$1 and jsonb_array_length(coalesce(data->'rounds','[]'::jsonb))=0", [code]);
        return j({ ok: true, deleted: code });
      }
      return j({ error: 'method' }, 405);
    } catch (e) { return j({ error: String(e) }, 500); }
  },
};
