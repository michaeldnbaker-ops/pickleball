import type { EventT, Player } from './engine/engine';
import { bestNames, normName } from './engine/lobby';
import { creditBoard, creditMatches, creditTrophies } from './engine/credit';
import { combineUnique, computeSeasonBoard, dateInSeason, defaultSeason, filterBySeason, isStoneCreek, SEASONS, stoneCreekStatsName, type Season, type SeasonEv } from './engine/season';
export { stoneCreekStatsName };
import { STONE_CREEK_2026_BELTS, STONE_CREEK_2026_BOARD } from './engine/archive2026';
export { defaultSeason, isStoneCreek, SEASONS, type Season };
export const API = 'https://br-weathered-heart-b520ib6i-pbapi.compute.c-7.us-east-2.aws.neon.tech';
const LS = localStorage;
export const uid = () => Math.random().toString(36).slice(2, 10);
export const newCode = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join('');
export const getRoster = (): Player[] => JSON.parse(LS.getItem('pb:roster') || '[]');
export const setRoster = (r: Player[]) => LS.setItem('pb:roster', JSON.stringify(r));
export function addToRoster(p: Player) { const r = getRoster(); if (!r.some(x => x.name.toLowerCase() === p.name.toLowerCase())) { r.push(p); setRoster(r); } }
export const localEvent = (code: string): EventT | null => JSON.parse(LS.getItem('pb:ev:' + code) || 'null');
export const isDirty = (code: string) => LS.getItem('pb:dirty:' + code) === '1';
export function saveLocal(code: string, ev: EventT, dirty: boolean) {
  LS.setItem('pb:ev:' + code, JSON.stringify(ev)); dirty ? LS.setItem('pb:dirty:' + code, '1') : LS.removeItem('pb:dirty:' + code);
  const list = myEvents().filter(e => e.code !== code); list.unshift({ code, name: ev.name, date: ev.date }); LS.setItem('pb:list', JSON.stringify(list.slice(0, 50)));
}
export const myEvents = (): { code: string; name: string; date: string }[] => JSON.parse(LS.getItem('pb:list') || '[]');
export const forget = (code: string) => { LS.setItem('pb:list', JSON.stringify(myEvents().filter(e => e.code !== code))); };
export const getMe = (code: string) => LS.getItem('pb:me:' + code) || '';
export const setMe = (code: string, id: string) => LS.setItem('pb:me:' + code, id);

// No accounts: this phone remembers the player so the next Join is one tap. Per-game "me" (pb:me:CODE) still says who is checked into that game.
export interface Who { name: string; dupr?: number }
const cleanWho = (s: string) => (s || '').trim().replace(/\s+/g, ' ').slice(0, 40);
const duprOf = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined;
function readWho(): Who | null {
  try {
    const o = JSON.parse(LS.getItem('pb:who') || 'null');
    const name = cleanWho(typeof o?.name === 'string' ? o.name : '');
    if (!name || /^guest$/i.test(name)) return null;
    const dupr = duprOf(o?.dupr);
    return { name, ...(dupr ? { dupr } : {}) };
  } catch { return null; }
}
/** The player this phone last joined as. Falls back to the latest game it is still checked into. */
export function getWho(): Who | null {
  const saved = readWho();
  if (saved) return saved;
  for (const e of myEvents()) {
    const id = getMe(e.code); if (!id) continue;
    const p = localEvent(e.code)?.players.find(x => x.id === id);
    if (!p?.name || p.guest || /^guest$/i.test(p.name.trim())) continue;
    const name = cleanWho(p.name); if (!name) continue;
    const dupr = duprOf(p.dupr);
    return { name, ...(dupr ? { dupr } : {}) };
  }
  return null;
}
/** Remember this player on the phone. Same person keeps a DUPR already saved here when the new one is blank. */
export function setWho(w: Who) {
  const name = cleanWho(w.name);
  if (!name || /^guest$/i.test(name)) return;
  const prev = readWho();
  const dupr = duprOf(w.dupr) ?? (prev && normName(prev.name) === normName(name) ? prev.dupr : undefined);
  LS.setItem('pb:who', JSON.stringify({ name, ...(dupr ? { dupr } : {}) }));
}
export function rememberPlayer(p?: { name?: string; dupr?: number; guest?: boolean } | null) {
  if (!p?.name || p.guest) return;
  setWho({ name: p.name, dupr: p.dupr });
}
/** All-time player spellings for these clubs (most games wins). Empty if offline — join still works. */
let boardCache: { key: string; at: number; names: string[] } | null = null;
export async function knownPlayerNames(clubs: string[]): Promise<string[]> {
  const keys = [...new Set(clubs.map(c => (c || '').trim()).filter(Boolean))];
  const list = keys.length ? keys : [SC]; const key = list.join('|');
  if (boardCache && boardCache.key === key && Date.now() - boardCache.at < 60000) return boardCache.names;
  const boards = await Promise.all(list.map(async c => { try { return { ok: true as const, rows: await statsBoard(c) }; } catch { return { ok: false as const, rows: [] as Stat[] }; } }));
  const names = bestNames(boards.flatMap(b => b.rows).map(p => ({ name: p.name, games: p.games })));
  if (boards.some(b => b.ok)) boardCache = { key, at: Date.now(), names };
  return names;
}
const looked = new Map<string, Promise<string | null>>();
/** Spelling Overall stats already uses for this person (newest scored game). Null if they have none, or offline. Works for any player, not only the top of the board. */
export function lookupName(typed: string, clubs: string[]): Promise<string | null> {
  const cleaned = cleanWho(typed); if (!cleaned) return Promise.resolve(null);
  const list = [...new Set((clubs.length ? clubs : [SC]).map(c => (c || '').trim() || SC))];
  const ck = list.join('|') + '\n' + cleaned.toLowerCase();
  const prev = looked.get(ck); if (prev) return prev;
  const k = cleaned.toLowerCase();
  const job = (async () => {
    for (const club of list) {
      let rows: StatMatch[] = []; try { rows = await statsPlayer(cleaned, club); } catch { continue; }
      for (const m of rows) for (const n of [...(m.an || []), ...(m.bn || [])]) { const t = (n || '').trim(); if (t.toLowerCase() === k) return t; }
    }
    return null;
  })();
  looked.set(ck, job); job.then(v => { if (!v) looked.delete(ck); }, () => looked.delete(ck));
  return job;
}

export async function fetchRemote(code: string): Promise<EventT | null> {
  const r = await fetch(`${API}/e/${code}`, { cache: 'no-store' });
  if (r.status === 404) return null; if (!r.ok) throw new Error('HTTP ' + r.status);
  return (await r.json()).data;
}
export class StartedError extends Error { reason: string; constructor(reason = 'started') { super(reason); this.reason = reason; } }
export async function pushRemote(code: string, ev: EventT) {
  const r = await fetch(`${API}/e/${code}?by=${encodeURIComponent(getMe(code) || (isOrg(code) ? 'organizer' : ''))}${isOrg(code) ? '&org=1' : ''}`, { method: 'PUT', headers: { 'content-type': 'application/json', ...(adminKey() ? { 'x-admin': adminKey() } : {}) }, body: JSON.stringify({ data: ev }) });
  if (r.status === 409) { let why = 'started'; try { why = (await r.json()).error || why; } catch { /* keep */ } throw new StartedError(why); }
  if (!r.ok) throw new Error('HTTP ' + r.status);
}
/** Server refused a join because the game already started: drop the local edit and take the server copy. */
async function rejected(code: string, fallback: EventT): Promise<{ ev: EventT; online: boolean; started: true }> {
  let ev = fallback; try { ev = (await fetchRemote(code)) || fallback; } catch { /* keep */ }
  saveLocal(code, ev, false); return { ev, online: true, started: true };
}
/** Load: push pending local changes first, else take server copy. Falls back to local offline. */
export async function load(code: string): Promise<{ ev: EventT | null; online: boolean }> {
  const local = localEvent(code);
  try {
    if (local && isDirty(code)) { try { await pushRemote(code, local); } catch (e) { if (e instanceof StartedError) return rejected(code, local); throw e; } saveLocal(code, local, false); return { ev: local, online: true }; }
    const remote = await fetchRemote(code);
    if (remote) { saveLocal(code, remote, false); return { ev: remote, online: true }; }
    return { ev: local, online: true };
  } catch { return { ev: local, online: false }; }
}
/** Mutate: re-fetch latest (to avoid clobbering others), apply change, save locally, push. */
export async function mutate(code: string, fn: (e: EventT) => void, current: EventT): Promise<{ ev: EventT; online: boolean; started?: boolean }> {
  let base = current;
  try { if (!isDirty(code)) { const r = await fetchRemote(code); if (r) base = r; } } catch { /* offline */ }
  const ev: EventT = JSON.parse(JSON.stringify(base)); fn(ev);
  saveLocal(code, ev, true);
  try { await pushRemote(code, ev); saveLocal(code, ev, false); return { ev, online: true }; } catch (e) { if (e instanceof StartedError) return rejected(code, base); return { ev, online: false }; }
}

export interface Listed { code: string; name: string; date: string; place: string; format: string; players: number; rounds: number; max?: number | null; club?: string; away?: string | null; added_later?: boolean }
/** Public upcoming games not yet started, soonest first (hides events more than a day past). */
export async function listEvents(): Promise<Listed[]> {
  const d = new Date(Date.now() - 864e5); d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  const r = await fetch(`${API}/events?from=${d.toISOString().slice(0, 16)}${testMode() ? '&test=1' : ''}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status); return (await r.json()).events;
}
export const testMode = () => LS.getItem('pb:hidden') === '1';

export interface Stat { k: string; name: string; nick?: string | null; games: number; wins: number; losses: number; pf: number; pa: number; diff: number; events: number; trophies?: number; silver?: number; pickles?: number; golden?: number }
export interface StatMatch { id: string; code: string; ev_name: string; date: string; an: string[]; bn: string[]; sa: number; sb: number; golden?: boolean }
const q = () => (testMode() ? '&test=1' : '');
const evCache = new Map<string, SeasonEv>();
async function fetchEventData(code: string): Promise<SeasonEv | null> {
  if (evCache.has(code)) return evCache.get(code)!;
  const r = await fetch(`${API}/e/${encodeURIComponent(code)}`, { cache: 'no-store' });
  if (!r.ok) return null;
  const body = await r.json();
  const ev = (body.data || body) as SeasonEv;
  if (ev?.finished) evCache.set(code, ev);
  return ev;
}
export async function statsBoard(club = SC, season?: Season): Promise<Stat[]> {
  if (isStoneCreek(club) && !testMode()) {
    const yr = season ?? defaultSeason();
    if (yr === '2026') return STONE_CREEK_2026_BOARD.map(r => ({ ...r }));
    const past = (await listPast(SC)).filter(e => dateInSeason(e.date, '2027'));
    if (!past.length) return [];
    const loaded: { code: string; ev: SeasonEv }[] = [];
    for (let i = 0; i < past.length; i += 8) {
      const batch = past.slice(i, i + 8);
      const res = await Promise.all(batch.map(e => fetchEventData(e.code)));
      batch.forEach((e, idx) => { if (res[idx]) loaded.push({ code: e.code, ev: res[idx]! }); });
    }
    return computeSeasonBoard(loaded, SC);
  }
  const r = await fetch(`${API}/stats?x=1${q()}&club=${encodeURIComponent(club)}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const body = await r.json();
  return creditBoard(body.players, club, !!body.dec10Credited);
}
export interface BeltHolder { k: string; name: string; since: string; keys?: string[] }
export interface Belts { holder: BeltHolder | null; ic: BeltHolder | null }
let beltMem: { key: string; at: number; row: Belts } | null = null;
const beltKey = (club: string) => (club || SC).trim().toLowerCase() + (testMode() ? ':t' : '');
const emptyBelts = (): Belts => ({ holder: null, ic: null });
export const beltsNow = (club = SC, season?: Season): Belts => {
  if (isStoneCreek(club) && !testMode()) {
    const yr = season ?? defaultSeason();
    return yr === '2026' ? STONE_CREEK_2026_BELTS : emptyBelts();
  }
  return beltMem && beltMem.key === beltKey(club) ? beltMem.row : emptyBelts();
};
export const beltNow = (club = SC): BeltHolder | null => beltsNow(club).holder;
/** Heavyweight and Intercontinental holders. Recomputed on the server from match history. */
export async function loadBelts(club = SC, season?: Season): Promise<Belts> {
  if (isStoneCreek(club) && !testMode()) {
    const yr = season ?? defaultSeason();
    return yr === '2026' ? STONE_CREEK_2026_BELTS : emptyBelts();
  }
  const key = beltKey(club);
  if (beltMem && beltMem.key === key && Date.now() - beltMem.at < 30000) return beltMem.row;
  const r = await fetch(`${API}/belt?x=1${q()}&club=${encodeURIComponent(club || SC)}`, { cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const body = await r.json();
  const row = { holder: (body.holder || null) as BeltHolder | null, ic: (body.ic || null) as BeltHolder | null };
  beltMem = { key, at: Date.now(), row };
  return row;
}
export async function loadBelt(club = SC): Promise<BeltHolder | null> { return (await loadBelts(club)).holder; }
const beltName = (n?: string | null) => (n || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/\s*\(for .+\)\s*$/, '').trim();
/** Since-date when any of these labels is the holder (real name, nickname, or alias). Blank otherwise. */
export function beltSince(holder: BeltHolder | null, ...names: (string | null | undefined)[]): string {
  if (!holder) return '';
  const keys = new Set((holder.keys && holder.keys.length ? holder.keys : [holder.k]).map(k => k.trim().toLowerCase()));
  keys.add(holder.k);
  for (const n of names) { const t = beltName(n); if (t && keys.has(t)) return holder.since; }
  return '';
}
async function ericStats(club: string): Promise<{ matches: StatMatch[]; trophies: Trophy[] }> {
  const rows = await Promise.all(['Eric Deroche', 'Eric'].map(async n => {
    const r = await fetch(`${API}/stats/player?name=${encodeURIComponent(n)}${q()}&club=${encodeURIComponent(club)}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return await r.json() as { matches?: StatMatch[]; trophies?: Trophy[] };
  }));
  const matches = combineUnique(rows[0].matches || [], rows[1].matches || [], m => m.id);
  const trophies = combineUnique(rows[0].trophies || [], rows[1].trophies || [], t => t.code + ':' + (t.place || 'gold'));
  if ((rows[1].matches || []).length) matches.sort((a, b) => (b.date || '').localeCompare(a.date || '') || b.id.localeCompare(a.id));
  return { matches, trophies };
}
const isEricStats = (name: string, club: string) => isStoneCreek(club) && !testMode() && stoneCreekStatsName(name, club) === 'Eric Deroche';

export async function statsPlayer(name: string, club = SC, season?: Season): Promise<StatMatch[]> {
  const eric = isEricStats(name, club) ? await ericStats(club) : null;
  if (eric) name = 'Eric Deroche';
  let matches: StatMatch[];
  if (eric) matches = eric.matches;
  else {
    const r = await fetch(`${API}/stats/player?name=${encodeURIComponent(name)}${q()}&club=${encodeURIComponent(club)}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    matches = (await r.json()).matches || [];
  }
  const show = (list: StatMatch[]) => list.map(m => ({ ...m, an: m.an.map(n => stoneCreekStatsName(n, club)), bn: m.bn.map(n => stoneCreekStatsName(n, club)) }));
  if (isStoneCreek(club) && !testMode()) {
    const yr = season ?? defaultSeason();
    if (yr === '2027') return show(filterBySeason(matches, '2027'));
    return filterBySeason(creditMatches(matches, name, club), '2026');
  }
  return creditMatches(matches, name, club);
}
export const isOrg = (code: string) => LS.getItem('pb:org:' + code) === '1';
export const setOrg = (code: string) => LS.setItem('pb:org:' + code, '1');
export async function listPast(club = SC): Promise<Listed[]> { const r = await fetch(`${API}/past?x=1${q()}&club=${encodeURIComponent(club)}`, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); return (await r.json()).events; }
export const setTab = (code: string, t: string) => sessionStorage.setItem('pb:tab:' + code, t);
export const takeTab = (code: string) => { const t = sessionStorage.getItem('pb:tab:' + code); sessionStorage.removeItem('pb:tab:' + code); return t; };
/** Creator cancels an unstarted game: deleted on the server for everyone. */
export async function deleteRemote(code: string) {
  const r = await fetch(`${API}/e/${code}`, { method: 'DELETE' });
  if (r.status === 409) throw new Error('started'); if (!r.ok && r.status !== 404) throw new Error('HTTP ' + r.status);
  LS.removeItem('pb:ev:' + code); LS.removeItem('pb:dirty:' + code);
}

// ---- Player icons ----
export const ICONS: Record<string, string> = { paddle: '🏓', ball: '🥎', star: '⭐', fire: '🔥', bolt: '⚡', eagle: '🦅', tiger: '🐯', fox: '🦊', bear: '🐻', turtle: '🐢', cactus: '🌵', wave: '🌊', clover: '🍀', crown: '👑', rocket: '🚀', target: '🎯' };
export interface IconT { icon: string | null; photo: boolean; v: number }
export const iconKey = (n: string) => (n || '').trim().replace(/\s+/g, ' ').toLowerCase();
let icons: Record<string, IconT> = (() => { try { return JSON.parse(LS.getItem('pb:icons') || '{}'); } catch { return {}; } })();
const subs = new Set<() => void>(); let lastLoad = 0;
export const iconsNow = () => icons;
export function onIcons(f: () => void) { subs.add(f); return () => { subs.delete(f); }; }
export async function loadIcons(force = false) {
  if (!force && Date.now() - lastLoad < 30000) return; lastLoad = Date.now();
  try { const r = await fetch(`${API}/icons?x=1${q()}`, { cache: 'no-store' }); if (!r.ok) return; icons = (await r.json()).icons || {}; LS.setItem('pb:icons', JSON.stringify(icons)); subs.forEach(f => f()); } catch { /* offline: cached */ }
}
export const photoUrl = (k: string, v: number) => `${API}/icon?k=${encodeURIComponent(k)}&v=${v}`;
export const adminKey = () => LS.getItem('pb:admin') || '';
const ah = (): Record<string, string> => adminKey() ? { 'x-admin': adminKey() } : {};
export const ownsIcon = (name: string) => !!LS.getItem('pb:iconTok:' + iconKey(name));
/** Set a player's icon (built-in id or JPEG data URL). 'notOwner' = another phone owns this name's icon. */
export async function setIcon(name: string, v: { icon?: string; photo?: string }): Promise<'ok' | 'notOwner' | 'error'> {
  const k = iconKey(name);
  try {
    const r = await fetch(`${API}/icon?x=1${q()}`, { method: 'PUT', headers: { 'content-type': 'application/json', ...ah() }, body: JSON.stringify({ name, ...v, token: LS.getItem('pb:iconTok:' + k) || undefined }) });
    if (r.status === 403) return 'notOwner'; if (!r.ok) return 'error';
    const b = await r.json(); if (b.token) LS.setItem('pb:iconTok:' + k, b.token);
    await loadIcons(true); return 'ok';
  } catch { return 'error'; }
}
export async function resetIcon(name: string) {
  const r = await fetch(`${API}/icon?x=1${q()}`, { method: 'PUT', headers: { 'content-type': 'application/json', ...ah() }, body: JSON.stringify({ name, reset: true }) });
  await loadIcons(true); return r.ok;
}
export async function checkAdmin(key: string) { const r = await fetch(`${API}/admin`, { headers: { 'x-admin': key }, cache: 'no-store' }); return r.ok && !!(await r.json()).admin; }
export interface Trophy { code: string; ev_name: string; date: string; w: number; diff: number; place?: 'gold' | 'silver' }
export async function playerTrophies(name: string, club = SC, season?: Season): Promise<Trophy[]> {
  let trophies: Trophy[];
  if (isEricStats(name, club)) { name = 'Eric Deroche'; trophies = (await ericStats(club)).trophies; }
  else {
    const r = await fetch(`${API}/stats/player?name=${encodeURIComponent(name)}${q()}&club=${encodeURIComponent(club)}`, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    trophies = (await r.json()).trophies || [];
  }
  if (isStoneCreek(club) && !testMode()) {
    const yr = season ?? defaultSeason();
    if (yr === '2027') return filterBySeason(trophies, '2027');
    return filterBySeason(creditTrophies(trophies, name, club), '2026');
  }
  return creditTrophies(trophies, name, club);
}
export interface Dupe { a: string; b: string; why: string; kept: string; reason: string }
export async function nameDupes(): Promise<Dupe[]> {
  const r = await fetch(`${API}/stats/dupes?x=1${q()}`, { headers: ah(), cache: 'no-store' });
  if (!r.ok) throw new Error('HTTP ' + r.status); return (await r.json()).pairs || [];
}
export async function mergeNames(names: string[], confirm: boolean, club = SC): Promise<{ ok?: boolean; kept?: string; why?: string; error?: string }> {
  const r = await fetch(`${API}/stats/merge?x=1${q()}`, { method: 'POST', headers: { 'content-type': 'application/json', ...ah() }, body: JSON.stringify({ names, confirm, club }) });
  const b = await r.json().catch(() => ({})); if (!r.ok) return { error: b.error || 'merge failed' }; return b;
}

// ---- Clubs (stats scope). Branding stays Stone Creek; missing club = Stone Creek. ----
export const SC = 'Stone Creek';
export const clubKey = (n: string) => (n || '').trim().replace(/\s+/g, ' ').toLowerCase();
export async function listClubs(): Promise<string[]> {
  try { const r = await fetch(`${API}/clubs?x=1${q()}`, { cache: 'no-store' }); if (r.ok) { const c = (await r.json()).clubs as string[]; LS.setItem('pb:clubs', JSON.stringify(c)); return c; } } catch { /* offline */ }
  try { return JSON.parse(LS.getItem('pb:clubs') || '') as string[]; } catch { return [SC]; }
}
/** Saves a club for everyone (case-insensitive: an existing club's spelling wins). Returns the stored name. */
export async function addClub(name: string): Promise<string> {
  const r = await fetch(`${API}/clubs?x=1${q()}`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) });
  if (!r.ok) throw new Error('HTTP ' + r.status); return (await r.json()).name;
}
export const clubView = () => LS.getItem('pb:clubView') || SC;
export const setClubView = (c: string) => LS.setItem('pb:clubView', c);
export const seasonView = (): Season => {
  const def = defaultSeason();
  try {
    const v = sessionStorage.getItem('pb:season:' + def);
    if (v === '2026' || v === '2027') return v;
  } catch { /* ignore */ }
  return def;
};
export const setSeasonView = (s: Season) => { try { sessionStorage.setItem('pb:season:' + defaultSeason(), s); } catch { /* ignore */ } };

/** VAPID public key (base64url) for PushManager.subscribe. */
export async function pushPublicKey(): Promise<string> {
  const r = await fetch(`${API}/push/key`, { cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); return (await r.json()).key;
}
export function pushKeyBytes(b64: string) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const s = (b64 + pad).replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
export async function savePushSub(sub: PushSubscription) {
  const r = await fetch(`${API}/push/subscribe?x=1${q()}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(sub.toJSON()) });
  if (!r.ok) { let m = 'HTTP ' + r.status; try { m = (await r.json()).error || m; } catch { /* keep */ } throw new Error(m); }
}
export async function deletePushSub(endpoint: string) {
  const r = await fetch(`${API}/push/subscribe?x=1${q()}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ endpoint }) });
  if (!r.ok && r.status !== 404) throw new Error('HTTP ' + r.status);
}

/** Add past game: one match = Team 1 vs Team 2 (names), optional court 1–4, scores. */
export interface PastMatch { a: [string, string]; b: [string, string]; court?: number; sa: number; sb: number }
export interface PastGame { date: string; club: string; name: string; trophy: boolean; matches: PastMatch[] }
export const ownsPast = (code: string) => !!LS.getItem('pb:pastTok:' + code);
const pastErr = async (r: Response) => { let m = 'HTTP ' + r.status; try { m = (await r.json()).error || m; } catch { /* keep */ } return new Error(m); };
export async function addPast(g: PastGame): Promise<string> {
  const r = await fetch(`${API}/past-game?x=1${q()}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(g) });
  if (!r.ok) throw await pastErr(r); const b = await r.json(); LS.setItem('pb:pastTok:' + b.code, b.token); return b.code;
}
export async function updatePast(code: string, g: PastGame) {
  const r = await fetch(`${API}/past-game/${code}?x=1${q()}`, { method: 'PUT', headers: { 'content-type': 'application/json', ...ah() }, body: JSON.stringify({ ...g, token: LS.getItem('pb:pastTok:' + code) || undefined }) });
  if (!r.ok) throw await pastErr(r); LS.removeItem('pb:ev:' + code); LS.removeItem('pb:dirty:' + code);
}
export async function deletePast(code: string) {
  const r = await fetch(`${API}/past-game/${code}?x=1${q()}`, { method: 'DELETE', headers: { 'content-type': 'application/json', ...ah() }, body: JSON.stringify({ token: LS.getItem('pb:pastTok:' + code) || undefined }) });
  if (!r.ok && r.status !== 404) throw await pastErr(r); LS.removeItem('pb:pastTok:' + code); LS.removeItem('pb:ev:' + code); LS.removeItem('pb:dirty:' + code);
}

// ---- Player identity: this phone is one player per club, and nicknames on file resolve to that player. ----
/** A secret for this phone (never shown). The server keeps only a hash. */
export function deviceId(): string {
  let d = LS.getItem('pb:dev');
  if (!d || !/^[a-f0-9]{32,64}$/.test(d)) { d = Array.from(crypto.getRandomValues(new Uint8Array(16))).map(x => x.toString(16).padStart(2, '0')).join(''); LS.setItem('pb:dev', d); }
  return d;
}
export interface Resolved { me?: { name: string; owner: boolean; nick?: string }; exact?: string; suggestions: { name: string; why: string }[]; players?: string[] }
const post = (path: string, body: unknown) => fetch(`${API}${path}?x=1${q()}`, { method: 'POST', headers: { 'content-type': 'application/json', ...ah() }, body: JSON.stringify(body) });
/** Who this phone is in the club, and who a typed name belongs to. Null when offline (join still works). */
export async function resolvePlayer(club: string, name?: string): Promise<Resolved | null> {
  try { const r = await Promise.race([post('/people/resolve', { club: club || SC, name, device: deviceId() }), new Promise<null>(res => setTimeout(() => res(null), 6000))]); if (!r || !r.ok) return null; return await r.json(); } catch { return null; }
}
/** After a join or "tap your name": this phone is that player from now on. */
export async function linkPlayer(club: string, name: string) {
  try { const r = await post('/people/link', { club: club || SC, name, device: deviceId() }); if (r.ok) { const b = await r.json(); if (b.name) setWho({ name: b.name, dupr: readWho()?.dupr }); return b.name as string; } } catch { /* offline */ }
  return null;
}
/** Change this phone's player's name everywhere. Errors: taken (name), live game, not owner, not linked. */
export async function renamePlayer(club: string, to: string, from?: string): Promise<{ ok?: boolean; name?: string; error?: string }> {
  try { const r = await post('/people/rename', { club: club || SC, to, from, device: deviceId() }); const b = await r.json().catch(() => ({})); if (r.ok && b.name && !from) setWho({ name: b.name, dupr: readWho()?.dupr }); return r.ok ? b : { error: b.error || 'error', name: b.name }; } catch { return { error: 'offline' }; }
}
export async function listPeople(club: string): Promise<{ name: string; aliases: string[] }[]> {
  const r = await fetch(`${API}/people?x=1${q()}&club=${encodeURIComponent(club || SC)}`, { headers: ah(), cache: 'no-store' }); if (!r.ok) throw new Error('HTTP ' + r.status); return (await r.json()).people || [];
}
export async function setPlayerAlias(club: string, name: string, alias: string, remove = false): Promise<{ ok?: boolean; aliases?: string[]; error?: string; name?: string }> {
  const r = await post('/people/alias', { club: club || SC, name, alias, remove }); const b = await r.json().catch(() => ({})); return r.ok ? b : { error: b.error || 'error', name: b.name };
}
/** The club a player in this game counts for (their side in Club vs Club). */
export const playerClub = (ev: EventT, p?: { side?: string } | null) => (ev.format === 'club' && ev.club ? (p?.side === 'away' ? ev.club.away : ev.club.home) : ev.clubName) || SC;
/** "Tap your name" / joined: remember the player here and link this phone to them (not for guests). */
export function claimPlayer(ev: EventT, p?: Player | null) {
  if (!p?.name || p.guest || /^guest$/i.test(p.name.trim())) return;
  rememberPlayer(p); linkPlayer(playerClub(ev, p), p.name);
}
/** Default nickname for this phone's player (admin: any player by name). Blank clears it. */
export async function setNickname(club: string, nick: string, name?: string): Promise<{ ok?: boolean; nick?: string | null; error?: string; name?: string }> {
  try { const r = await post('/people/nick', { club: club || SC, nick, name, device: deviceId() }); const b = await r.json().catch(() => ({})); return r.ok ? b : { error: b.error || 'error', name: b.name }; } catch { return { error: 'offline' }; }
}
