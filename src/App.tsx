import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useCallback } from 'react';
import { nameTaken, removePlayer, capOf, isFull, fitCap, CAPS, normName, canonicalName, joinNames, canEditSetup } from './engine/lobby';
import { suggestName, whyText, matchText, type AliasWhy } from './engine/names';
import { shown, EventT, Round, Format, Player, Match, nextRound, nextPlayoffRound, standings, teamStandings, toCSV, scored, unscoredCourts, courtName, courtLabel, courtsText, courtList, ensurePlan, takeNextRound, newClub, setClubSlot, clubReady, clubStandings, trophyPodium, pickleCounts, rankBoard, slotName, subRound, subAt, resultDependent, isLocked, startEvent, startOk, startBlock, addRounds, endEvent, roundsAllScored, unitSize, addActivePlayer, dropPlayer, rosterOpen, appendScoredGame, isGoldenId, isGoldenMatch } from './engine/engine';
import * as S from './store';

const ICONS: Record<string, string> = {
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.2"/><circle cx="4.5" cy="12" r="1.2"/><circle cx="4.5" cy="18" r="1.2"/>',
  trophy: '<path d="M8 4h8v5a4 4 0 0 1-8 0z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4"/><path d="M12 13v4M8 21h8M9.5 17h5v4h-5z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1L7 17M17 7l2.1-2.1"/>',
  stats: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-2 4 2 4H5"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  alert: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
  medal: '<circle cx="12" cy="15" r="6"/><path d="M8 3l4 6 4-6M12 12.5v5"/>',
  userMinus: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6.5 7-6.5s7 2.5 7 6.5M16 11h6"/>',
  undo: '<path d="M9 14L4 9l5-5"/><path d="M4 9h10a6 6 0 0 1 0 12h-3"/>',
  shuffle: '<path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 21h16"/>',
  copy: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/>',
  play: '<path d="M7 4l13 8-13 8z"/>',
  checkCircle: '<circle cx="12" cy="12" r="9"/><path d="M8 12.5l3 3 5-6"/>',
};
/** Clean line icons (Stone Creek navy/blue via currentColor). */
const Icon = ({ n, size = 20 }: { n: string; size?: number }) => <svg className="ico" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" dangerouslySetInnerHTML={{ __html: ICONS[n] }} />;
/** Short share link built from the current origin + app base, so it follows a custom domain automatically. */
/** Shareable game link: a real page (HTTP 200) so iMessage/Facebook previews show the logo; opens straight to Add yourself. */
export function gameLink(code: string) { const p = location.pathname; const i = p.indexOf('/g/'); const base = i >= 0 ? p.slice(0, i + 1) : p.replace(/[^/]*$/, ''); return location.origin + base + '?g=' + code; }
const Logo = ({ size = 84 }: { size?: number }) => <img className="logoArt badge" src="./badge.webp" width={size} height={size} alt="Stone Creek" />;
/** Small perforated pickleball glyph for buttons/tabs. */
const Ball = () => <svg className="ballIcon" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.5" fill="#7CC242" stroke="#4E9A1E" strokeWidth="1.5" />{[[10, 10], [6, 7.5], [14, 7.5], [6, 12.5], [14, 12.5], [10, 4.5], [10, 15.5]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r="1.3" fill="#2F6B12" />)}</svg>;

const FORMATS: { id: Format; name: string; desc: string }[] = [
  { id: 'rotating', name: 'Round Robin', desc: 'Rotating partners — new partner every round, fewest repeats.' },
  { id: 'mixer', name: 'Mix-Up / Free-for-All', desc: 'Random social shuffle each round, byes kept fair.' },
  { id: 'mixed', name: 'Mixed Doubles', desc: 'Organizer sets the pairs; pairs stay together and rotate opponents.' },
  { id: 'fixed', name: 'Set Partners RR', desc: 'Same partner all event, rotate opponents.' },
  { id: 'kotc', name: 'King of the Court', desc: 'Up & down the river: winners move up a court, losers down, partners split.' },
  { id: 'ladder', name: 'Ladder', desc: 'Courts re-seeded by standings each round: best 4 on the top court.' },
  { id: 'team', name: 'Team Battle (4-player teams)', desc: 'MLP-style: teams of 4 play two doubles games per tie.' },
  { id: 'club', name: 'Club vs Club', desc: 'Two clubs, fixed 2-player teams. Home teams keep their court; visiting teams move one court each round.' },
];
const fmtName = (f: Format) => (FORMATS.find(x => x.id === f) ?? FORMATS[0]).name; // legacy formats (e.g. old 'mixed') show as Round Robin

function useRoute() {
  const [h, setH] = useState(location.hash);
  useEffect(() => { const f = () => setH(location.hash); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return h.replace(/^#\/?/, '').split('/');
}
const go = (p: string) => { location.hash = '#/' + p; };

export default function App() {
  const r = useRoute();
  if (r[0] === 'new') return <NewEvent />;
  if (r[0] === 'roster') return <Roster />;
  if (r[0] === 'join') return <Join />;
  if (r[0] === 'past') return <Past />;
  if (r[0] === 'addpast') return <AddPast code={r[1] ? r[1].toUpperCase() : undefined} />;
  if (r[0] === 'stats') return <Stats name={r[1] ? decodeURIComponent(r[1]) : undefined} />;
  if (r[0] === 'e' && r[1]) return <EventView code={r[1].toUpperCase()} joining={r[2] === 'join'} />;
  return <Home />;
}

function Header({ title, back }: { title: string; back?: string }) {
  return <header>{back !== undefined && <button className="ghost" onClick={() => go(back)} aria-label="Back">‹</button>}<h1>{title}</h1></header>;
}

function Home() {
  return <div className="page landing">
    <div className="logo"><h1 className="wordmark" aria-label="Stone Creek Pickleball"><img className="fullLogo" src="./logo.webp" width={920} height={880} alt="Stone Creek Pickleball" /></h1></div>
    <div className="landBtns">
      <button className="big primary huge" onClick={() => go('new')}>Create a game</button>
      <button className="big huge secondary" onClick={() => go('join')}>Join a game</button>
    </div>
    <div className="row landLinks"><button className="ghost statsLink" onClick={() => go('stats')}><Icon n="stats" /> Overall stats</button>
      <button className="ghost statsLink pastLink" onClick={() => go('past')}><Icon n="list" /> Past matches</button></div>
    <NotifyGames />
  </div>;
}

/** Opt in to a phone notification when someone creates a game. iPhone needs the Home Screen app (iOS 16.4+). */
function iosNeedsInstall() {
  if (typeof navigator === 'undefined') return false;
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent || '');
  const standalone = window.matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
  return ios && !standalone;
}
function NotifyGames() {
  const ios = iosNeedsInstall();
  const [on, setOn] = useState(false); const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('');
  useEffect(() => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    let stop = false;
    navigator.serviceWorker.ready.then(r => r.pushManager.getSubscription()).then(async s => {
      if (stop || !s) return;
      try { await S.savePushSub(s); if (!stop) setOn(true); } catch { if (!stop) { setOn(false); setMsg('Notifications are on this phone, but the server does not have them. Turn them on again.'); } }
    }).catch(() => {});
    return () => { stop = true; };
  }, []);
  const turnOn = async () => {
    setMsg('');
    if (ios) { setMsg('Add to Home Screen first'); return; }
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) { setMsg("This browser can't receive notifications."); return; }
    setBusy(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { setMsg('Notifications are blocked. Allow them for this site, then try again.'); return; }
      await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
      const reg = await navigator.serviceWorker.ready;
      const key = await S.pushPublicKey();
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: S.pushKeyBytes(key) });
      await S.savePushSub(sub);
      setOn(true);
    } catch (e) { setMsg("Couldn't turn on notifications. " + ((e as Error).message || 'Try again.')); }
    finally { setBusy(false); }
  };
  const turnOff = async () => {
    setBusy(true); setMsg('');
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (sub) { await S.deletePushSub(sub.endpoint); await sub.unsubscribe(); }
      setOn(false);
    } catch { setMsg("Couldn't turn notifications off. Try again."); }
    finally { setBusy(false); }
  };
  return <div className="notifyBox">
    {ios && <p className="iosHint" role="note"><b>Add to Home Screen first.</b> On iPhone, tap Share, then Add to Home Screen, and open the app from its icon (iOS 16.4 or later).</p>}
    {on
      ? <><p className="muted small" role="status">You'll be notified when a game is created.</p><button className="big" onClick={turnOff} disabled={busy}>Turn off notifications</button></>
      : <button className="big secondary" onClick={turnOn} disabled={busy}>{busy ? 'Turning on…' : 'Notify me when games are created'}</button>}
    {msg && <p className="warn" role="alert">{msg}</p>}
  </div>;
}

/** Completed matches, newest first; each opens read-only with its final standings. */
/** Club dropdown: Stone Creek first, then saved clubs; optional last option 'Add club…' opens a name box (saved server-side for everyone). */
function ClubSelect({ value, onChange, id, label, allowAdd, exclude }: { value: string; onChange: (c: string) => void; id: string; label: string; allowAdd?: boolean; exclude?: string }) {
  const [clubs, setClubs] = useState<string[]>([S.SC]); const [adding, setAdding] = useState(false); const [nm, setNm] = useState(''); const [err, setErr] = useState('');
  useEffect(() => { S.listClubs().then(setClubs); }, []);
  const opts = [...new Map([...clubs, value].filter(Boolean).map(c => [S.clubKey(c), c])).values()].filter(c => !exclude || S.clubKey(c) !== S.clubKey(exclude));
  const save = async () => { const n = nm.trim(); if (!n) return; setErr('');
    try { const got = await S.addClub(n); setClubs(await S.listClubs()); onChange(got); setAdding(false); setNm(''); } catch { setErr("Couldn't save the club (offline?)."); } };
  return <div className="clubSelect"><label htmlFor={id}>{label}</label>
    <select id={id} value={adding ? '__add' : value} onChange={e => { if (e.target.value === '__add') { setAdding(true); setNm(''); } else { setAdding(false); onChange(e.target.value); } }}>
      {!value && <option value="">Choose…</option>}
      {opts.map(c => <option key={c} value={c}>{c}</option>)}{allowAdd && <option value="__add">Add club…</option>}</select>
    {adding && <div className="row addClub"><input aria-label="New club name" placeholder="Club name" maxLength={40} value={nm} autoFocus onChange={e => setNm(e.target.value)} onKeyDown={e => e.key === 'Enter' && save()} />
      <button className="primary" onClick={save} disabled={!nm.trim()}>Save club</button><button className="ghost" onClick={() => setAdding(false)}>Cancel</button></div>}
    {err && <p className="warn">{err}</p>}</div>;
}
function TrophyBadge({ n, big }: { n?: number; big?: boolean }) { return n ? <span className={'trophyCount' + (big ? ' big' : '')} aria-label={n + (n === 1 ? ' gold trophy' : ' gold trophies')}>🏆 x{n}</span> : null; }
function SilverBadge({ n, big }: { n?: number; big?: boolean }) { return n ? <span className={'silverCount' + (big ? ' big' : '')} aria-label={n + (n === 1 ? ' silver trophy' : ' silver trophies')}>🥈 x{n}</span> : null; }
/** Gold pickle drawn in the same box as the 🥒 it replaces. The emoji stays in flow, hidden, so the line does not move. */
function PickleGlyph({ golden }: { golden?: boolean }) {
  const uid = useId().replace(/:/g, '');
  if (!golden) return <>🥒</>;
  const fill = uid + 'f';
  return <span className="gPickle"><span className="gPickleBox" aria-hidden="true">🥒</span><svg className="gPickleSvg" viewBox="0 0 32 32" aria-hidden="true" focusable="false"><defs><linearGradient id={fill} x1="6" y1="28" x2="28" y2="4" gradientUnits="userSpaceOnUse"><stop offset="0" stopColor="#8A5A12"/><stop offset=".42" stopColor="#E8B23A"/><stop offset=".78" stopColor="#FFE08A"/><stop offset="1" stopColor="#FFF6D0"/></linearGradient></defs><path d="M7 25c2.4-3.4 5.4-5.4 8.6-8.4 2.4-2.2 4.8-3.8 7.6-5" fill="none" stroke="#6E4710" strokeWidth="11" strokeLinecap="round"/><path d="M7 25c2.4-3.4 5.4-5.4 8.6-8.4 2.4-2.2 4.8-3.8 7.6-5" fill="none" stroke={'url(#' + fill + ')'} strokeWidth="8.4" strokeLinecap="round"/><path d="M10.4 21c1.6-1.7 3.2-2.6 5-3.8" fill="none" stroke="#FFF8DE" strokeWidth="2" strokeLinecap="round"/><path d="M26.2 3.2l1.15 2.7 2.85.85-2.85.9-1.15 2.7-1.15-2.7-2.85-.9 2.85-.85z" fill="#FFF8E4"/></svg></span>;
}
function PickleBadge({ n, big, golden }: { n?: number; big?: boolean; golden?: number }) {
  if (!n) return null;
  const gold = !!golden && golden === n; const word = gold ? 'golden pickle' : 'pickle';
  const tail = ' x' + n;
  return <span className={'pickleCount' + (big ? ' big' : '')} aria-label={n + (n === 1 ? ' ' + word : ' ' + word + 's')}>{gold ? <span className="gPickleLine"><PickleGlyph golden />{tail}</span> : '🥒' + tail}</span>;
}
const beltDate = (iso: string) => { const [y, m, d] = (iso || '').slice(0, 10).split('-').map(Number); if (!y || !m || !d) return ''; return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1] + ' ' + d + ', ' + y; };
/** Championship belt: white strap, red side plates, blue center. Icon only. */
function BeltMark({ since }: { since?: string }) {
  if (!since) return null;
  const label = 'Belt holder since ' + beltDate(since);
  return <span className="beltMark" title={label} aria-label={label}><svg viewBox="0 0 44 20" aria-hidden="true"><rect x="0.5" y="7" width="43" height="6" rx="2" fill="#FFFFFF"/><rect x="0.5" y="7" width="43" height="1.3" fill="#C8102E"/><rect x="0.5" y="11.7" width="43" height="1.3" fill="#C8102E"/><rect x="7" y="4.6" width="6" height="10.8" rx="1.2" fill="#C8102E" stroke="#FFFFFF" strokeWidth="0.9"/><rect x="31" y="4.6" width="6" height="10.8" rx="1.2" fill="#C8102E" stroke="#FFFFFF" strokeWidth="0.9"/><rect x="16.2" y="1.2" width="11.6" height="17.6" rx="1.8" fill="#1D4ED8" stroke="#FFFFFF" strokeWidth="1.1"/><circle cx="22" cy="10" r="3.2" fill="#FFFFFF"/><circle cx="22" cy="10" r="1.45" fill="#C8102E"/></svg></span>;
}
/** Silver strap, gold center plate. Out of the stats flow so the columns do not move. */
function IcBelt({ since }: { since?: string }) {
  const uid = useId().replace(/:/g, '');
  if (!since) return null;
  const label = 'Intercontinental belt holder since ' + beltDate(since);
  const strap = uid + 's', plate = uid + 'g';
  return <span className="icBelt" title={label} aria-label={label}><svg viewBox="0 0 28 16" width="18" height="11" aria-hidden="true"><defs><linearGradient id={strap} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#F7F9FB"/><stop offset=".5" stopColor="#C5CED6"/><stop offset="1" stopColor="#8E99A4"/></linearGradient><linearGradient id={plate} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFE7A3"/><stop offset=".55" stopColor="#E0B03A"/><stop offset="1" stopColor="#A67C1A"/></linearGradient></defs><rect x="0.6" y="5" width="26.8" height="6" rx="2" fill={'url(#' + strap + ')'} stroke="#6E7882" strokeWidth="0.6"/><rect x="4.5" y="3.4" width="4.6" height="9.2" rx="1" fill={'url(#' + strap + ')'} stroke="#6E7882" strokeWidth="0.7"/><rect x="18.9" y="3.4" width="4.6" height="9.2" rx="1" fill={'url(#' + strap + ')'} stroke="#6E7882" strokeWidth="0.7"/><rect x="9.6" y="1.6" width="8.8" height="12.8" rx="1.5" fill={'url(#' + plate + ')'} stroke="#8A6416" strokeWidth="0.7"/><circle cx="14" cy="8" r="1.5" fill="#FFF6D8"/></svg></span>;
}
/** Stats only: paint the Intercontinental belt in the spare room after the name. It is out of flow, and hidden when that room is not there. */
function LbIc({ since }: { since?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = ref.current; const parent = el?.parentElement; if (!el || !parent) return;
    const place = () => {
      const pr = parent.getBoundingClientRect();
      let end = 0;
      for (const child of [...parent.children]) { if (child === el) continue; const r = child.getBoundingClientRect(); end = Math.max(end, r.right - pr.left); }
      const w = el.getBoundingClientRect().width || 13;
      const left = end + 2;
      el.style.left = left + 'px';
      el.style.visibility = left + w <= parent.clientWidth + 1 ? 'visible' : 'hidden';
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(parent);
    return () => ro.disconnect();
  }, [since]);
  if (!since) return null;
  return <span ref={ref} className="lbIc" style={{ visibility: 'hidden' }}><IcBelt since={since} /></span>;
}
function useBelt(club?: string, season?: S.Season) {
  const c = club || S.SC;
  const [h, setH] = useState<S.Belts>(() => S.beltsNow(c, season));
  useEffect(() => { let on = true; S.loadBelts(c, season).then(x => { if (on) setH(x); }).catch(() => {}); return () => { on = false; }; }, [c, season]);
  return h;
}
const evClub = (ev: EventT) => ev.format === 'club' && ev.club ? ev.club.home : ev.clubName || S.SC;
const evSeason = (ev: { date?: string }): S.Season => (ev.date && ev.date >= '2027-01-01' ? '2027' : '2026');
function useClubView(): [string, (c: string) => void] { const [c, setC] = useState(S.clubView()); return [c, (x: string) => { S.setClubView(x); setC(x); }]; }
function useSeasonView(): [S.Season, (s: S.Season) => void] { const [s, setS] = useState<S.Season>(() => S.seasonView()); return [s, (x: S.Season) => { S.setSeasonView(x); setS(x); }]; }
function Past() {
  const [list, setList] = useState<S.Listed[] | null>(null); const [err, setErr] = useState(false); const [club, setClub] = useClubView();
  useEffect(() => { setList(null); S.listPast(club).then(setList).catch(() => setErr(true)); }, [club]);
  return <div className="page"><Header title="Past matches" back="" />
    <ClubSelect id="past-club" label="Club" value={club} onChange={setClub} />
    <button className="big secondary addPastBtn" onClick={() => go('addpast')}>+ Add past game</button>
    {err && <p className="warn">Couldn't load past matches (offline?).</p>}{!list && !err && <p className="muted">Loading…</p>}
    {list?.length === 0 && <div className="card empty"><b>No completed matches yet</b><p className="muted">A match shows here once its host ends it.</p></div>}
    {list?.map(g => <GameCard key={g.code} g={{ ...g, rounds: 0 }} onClick={() => { S.setTab(g.code, 'standings'); go('e/' + g.code); }} />)}
  </div>;
}

const fmtWhen = (iso: string) => { const d = new Date(iso); return isNaN(+d) ? { day: '', date: '', time: '' } : { day: d.toLocaleDateString([], { weekday: 'long' }), date: d.toLocaleDateString([], { month: 'short', day: 'numeric' }), time: d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) }; };
function GameCard({ g, onClick, join }: { g: { code: string; name: string; date: string; place?: string; players?: number; rounds?: number; max?: number | null; club?: string; away?: string | null; added_later?: boolean }; onClick: () => void; join?: boolean }) {
  const w = fmtWhen(g.date); const started = (g.rounds ?? 0) > 0; const live = started && new Date(g.date) <= new Date();
  const full = !started && !!g.max && (g.players ?? 0) >= g.max;
  // Started games open (tap your name); full games show Full (still openable by those already in).
  const pill = started ? 'Open' : full ? 'Full' : 'Join';
  return <button className="card tap game" onClick={onClick}>
    <div className="when"><div className="wday">{w.day.slice(0, 3)}</div><div className="wdate">{w.date}</div></div>
    <div className="gInfo"><div className="gTime">{w.day} · {w.time}{live && <span className="live">In progress</span>}</div>
      <div className="gName">{g.name}{g.club && S.clubKey(g.club) !== S.clubKey(S.SC) && <span className="clubTag">{g.club}</span>}{g.away && <span className="clubTag">vs {g.away}</span>}{g.added_later && <span className="clubTag addedLater">Added later</span>}</div>
      <div className="muted small">{g.place || 'Place TBA'}{g.players != null ? ` · ${g.max && !started ? g.players + '/' + g.max : g.players} players` : ''}</div></div>
    {join ? <span className={'joinPill' + (pill !== 'Join' ? ' pill' + pill : '')}>{pill}</span> : <span className="chev" aria-hidden="true">›</span>}</button>;
}

/** Join: only "Create a game" and the list of upcoming games. Pick a game → your name is already filled in on this phone. */
function Join() {
  const [list, setList] = useState<S.Listed[] | null>(null); const [err, setErr] = useState(false);
  useEffect(() => { S.listEvents().then(setList).catch(() => setErr(true)); }, []);
  return <div className="page"><Header title="Join a game" back="" />
    <button className="big primary createTop" onClick={() => go('new')}>Create a game</button>
    <h2>Upcoming games</h2>
    {list === null && !err && <p className="muted">Loading games…</p>}
    {err && <p className="warn">Couldn't load the games list (offline?). Pull down to retry.</p>}
    {list?.length === 0 && <div className="card empty"><div className="emptyIcon"><Logo size={72} /></div><b>No current games</b><p className="muted">Nobody has set up a game yet.</p></div>}
    <div className="gameList">{list?.map(g => <GameCard key={g.code} g={g} join onClick={() => go('e/' + g.code + '/join')} />)}</div>
  </div>;
}

const ITEM = 44;
function Wheel({ items, value, onChange, label }: { items: string[]; value: number; onChange: (i: number) => void; label: string }) {
  const ref = useRef<HTMLDivElement>(null); const t = useRef<number | undefined>(undefined);
  useEffect(() => { const el = ref.current; if (el && Math.round(el.scrollTop / ITEM) !== value) el.scrollTop = value * ITEM; }, [value]);
  const onScroll = () => { clearTimeout(t.current); t.current = window.setTimeout(() => { const el = ref.current!; const i = Math.max(0, Math.min(items.length - 1, Math.round(el.scrollTop / ITEM))); if (Math.abs(el.scrollTop - i * ITEM) > 1) el.scrollTo({ top: i * ITEM, behavior: 'smooth' }); if (i !== value) onChange(i); }, 90); };
  return <div className="wheel" ref={ref} onScroll={onScroll} role="listbox" aria-label={label} tabIndex={0}
    onKeyDown={e => { if (e.key === 'ArrowDown') { e.preventDefault(); onChange(Math.min(items.length - 1, value + 1)); } if (e.key === 'ArrowUp') { e.preventDefault(); onChange(Math.max(0, value - 1)); } }}>
    <div className="wpad" />{items.map((x, i) => <div key={x} role="option" aria-selected={i === value} className={'witem' + (i === value ? ' on' : '')} onClick={() => { ref.current?.scrollTo({ top: i * ITEM, behavior: 'smooth' }); onChange(i); }}>{x}</div>)}<div className="wpad" />
  </div>;
}
const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1)); const MINS = Array.from({ length: 12 }, (_, i) => String(i * 5).padStart(2, '0'));
function TimeWheel({ h24, min, onChange }: { h24: number; min: number; onChange: (h: number, m: number) => void }) {
  const pm = h24 >= 12; const h12 = h24 % 12 || 12;
  const set = (h: number, m: number, p: boolean) => onChange((h % 12) + (p ? 12 : 0), m);
  return <div className="timeWheel" aria-label="Start time">
    <Wheel label="Hour" items={HOURS} value={h12 - 1} onChange={i => set(i + 1, min, pm)} />
    <div className="colon">:</div>
    <Wheel label="Minute" items={MINS} value={Math.round(min / 5) % 12} onChange={i => set(h12, i * 5, pm)} />
    <Wheel label="AM/PM" items={['AM', 'PM']} value={pm ? 1 : 0} onChange={i => set(h12, min, i === 1)} />
    <div className="wheelBand" aria-hidden="true" />
  </div>;
}
function Calendar({ value, onChange }: { value: string; onChange: (d: string) => void }) {
  const sel = new Date(value + 'T00:00'); const [m, setM] = useState(new Date(sel.getFullYear(), sel.getMonth(), 1));
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const first = m.getDay(); const days = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
  const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return <div className="cal" aria-label="Game day">
    <div className="calHead"><button className="ghost" aria-label="Previous month" onClick={() => setM(new Date(m.getFullYear(), m.getMonth() - 1, 1))}>‹</button>
      <b>{m.toLocaleDateString([], { month: 'long', year: 'numeric' })}</b>
      <button className="ghost" aria-label="Next month" onClick={() => setM(new Date(m.getFullYear(), m.getMonth() + 1, 1))}>›</button></div>
    <div className="calGrid">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <div key={i} className="dow">{d}</div>)}
      {Array.from({ length: first }, (_, i) => <div key={'x' + i} />)}
      {Array.from({ length: days }, (_, i) => { const d = new Date(m.getFullYear(), m.getMonth(), i + 1); const k = ymd(d); const past = d < today;
        return <button key={k} disabled={past} aria-label={d.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' })} aria-pressed={k === value} className={'day' + (k === value ? ' on' : '') + (+d === +today ? ' today' : '')} onClick={() => onChange(k)}>{i + 1}</button>; })}
    </div></div>;
}

/** Join form identity hooks: check a typed name, change this phone's player's name. */
interface Ident { check: (name: string) => Promise<S.Resolved | null>; rename?: (to: string) => Promise<string | null>; renameOff?: (to: string) => Promise<string | null>; canRename?: boolean; defaultNick?: string }
function PlayerForm({ onAdd, label = 'Add', autoFocus, big, preset, known, ident }: { onAdd: (p: Player, fromMemory?: boolean) => void | Promise<void>; label?: string; autoFocus?: boolean; big?: boolean; preset?: { name: string; dupr?: number } | null; known?: string[]; ident?: Ident }) {
  const [name, setName] = useState(preset?.name || ''); const [dupr, setDupr] = useState(preset?.dupr ? String(preset.dupr) : '');
  const [mine, setMine] = useState(!!preset?.name); const [busy, setBusy] = useState(false); const [edited, setEdited] = useState(false);
  const [ask, setAsk] = useState<{ typed: string; list: { name: string; why: string }[]; players: string[] } | null>(null); const [find, setFind] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null); const [msg, setMsg] = useState('');
  const [nick, setNick] = useState(ident?.defaultNick || ''); const [nickAll, setNickAll] = useState(!!ident?.defaultNick);
  const alive = useRef(true); const inputRef = useRef<HTMLInputElement>(null); const [idp] = useState(S.uid);
  useEffect(() => () => { alive.current = false; }, []);
  // Until they type, show the existing spelling of the remembered name (stats / this game / roster).
  const shown = !edited && preset?.name && known ? (canonicalName(preset.name, known) || name) : name;
  // A phone that joined before: its player's name is shown, not typed. "Not you?" or "Edit my name" to change it.
  const locked = !!ident && mine && !!shown.trim();
  const change = () => { setEdited(true); setMine(false); setName(''); setDupr(''); setNick(''); setNickAll(false); setAsk(null); setMsg(''); setRenaming(null); inputRef.current?.focus(); };
  const finish = async (n: string, fromMemory: boolean, typedNick = '') => {
    const d = Number(dupr);
    const nk = (nick.trim() || typedNick).replace(/\s+/g, ' ').slice(0, 24);
    const extra = ident ? { ...(nk && normName(nk) !== normName(n) ? { nick: nk } : {}), nickDefault: nickAll } : {};
    try { await onAdd({ id: S.uid(), name: n, dupr: dupr && Number.isFinite(d) && d > 0 ? d : undefined, ...extra }, fromMemory); }
    finally { if (alive.current) setBusy(false); }
    if (!alive.current) return; setEdited(true); setName(''); setDupr(''); setMine(false); setAsk(null);
  };
  const submit = async () => {
    let n = known ? canonicalName(shown, known) : shown.trim(); if (!n || busy) return; setBusy(true); setMsg('');
    const fromMemory = mine && !!preset?.name && normName(n) === normName(preset.name);
    const knownExact = !!known && known.some(k => normName(k) === normName(n));
    if (ident && !fromMemory && !knownExact) {
      // Typed name: their name or a nickname on file joins as them. Anything else asks first (close names on top, then everyone in the club,
      // since a nickname can look nothing like the real name). A new player is made only after "No, I'm new". Nothing is merged here.
      const r = await ident.check(n); if (!alive.current) return;
      // Signed up with a nickname on file ("Totsy"): stats go to their name, the board shows what they typed for this game.
      if (r?.exact) { const typed = n; n = r.exact; if (normName(typed) !== normName(n)) { await finish(n, false, typed); return; } }
      else if (r && (r.suggestions.length || r.players?.length)) { setAsk({ typed: n, list: r.suggestions, players: (r.players || []).filter(x => !r.suggestions.some(y => normName(y.name) === normName(x))) }); setFind(''); setBusy(false); return; }
    }
    await finish(n, fromMemory);
  };
  const choose = (n: string) => { if (busy) return; setBusy(true); finish(n, false); };
  const saveName = async () => {
    const to = (renaming || '').trim().replace(/\s+/g, ' ').slice(0, 40); if (!to || !ident?.rename || busy) return;
    if (normName(to) === normName(shown) && to === shown.trim()) { setRenaming(null); return; }
    setBusy(true); const err = await ident.rename(to); if (!alive.current) return; setBusy(false);
    if (err) { setMsg(err); return; }
    setRenaming(null); setName(to); setEdited(true); setMine(true); setMsg('Name changed. Your games and stats moved with it.');
  };
  if (ask) return <div className="card pform askYou" role="dialog" aria-label="Is this you?">
    <h3>{ask.list.length ? 'Is this you?' : 'New here?'}</h3>
    <p className="muted small">{ask.list.length ? 'We found a player who may be you.' : `No one is signed up as ${ask.typed} yet.`} If you've played before, pick your name so your games and stats stay together.</p>
    {ask.list.map(x => <button key={x.name} className={'big full youPick' + (ask.list.length === 1 ? ' primary' : '')} disabled={busy} onClick={() => choose(x.name)}>Yes, I'm {x.name}<span className="muted small"> · {(matchText as Record<string, string>)[x.why] || x.why}</span></button>)}
    {ask.players.length > 0 && <details className="pickList" open={!ask.list.length}><summary>{ask.list.length ? 'Someone else? Find your name' : `Is "${ask.typed}" a nickname? Find your name`}</summary>
      <input className="nameInput" aria-label="Find your name" placeholder="Search players" value={find} onChange={e => setFind(e.target.value)} />
      <div className="chips">{ask.players.filter(x => !find.trim() || normName(x).includes(normName(find))).slice(0, 60).map(x => <button key={x} className="chip" disabled={busy} onClick={() => choose(x)}>{x}</button>)}</div></details>}
    <button className="big full ghost newPick" disabled={busy} onClick={() => choose(ask.typed)}>No, I'm new. Join as {ask.typed}</button>
    <button type="button" className="ghost small notYou" onClick={() => { setAsk(null); inputRef.current?.focus(); }}>Change what I typed</button>
  </div>;
  return <div className="card pform">
    <div className="nameHead"><label htmlFor={idp + '-n'}>{renaming !== null ? 'Your new name' : 'Player name'}</label>
      {mine && shown.trim() && renaming === null && <button type="button" className="ghost small notYou" onClick={change}>Not you? Change</button>}</div>
    {renaming !== null
      ? <input id={idp + '-n'} autoFocus className="nameInput" maxLength={40} autoCapitalize="words" value={renaming} onChange={e => setRenaming(e.target.value)} onKeyDown={e => e.key === 'Enter' && saveName()} />
      : <input id={idp + '-n'} ref={inputRef} autoFocus={autoFocus && !preset?.name} className="nameInput" placeholder="Full name" autoComplete={preset?.name ? 'off' : 'name'} autoCapitalize="words" maxLength={40} value={shown} readOnly={locked} aria-readonly={locked} onChange={e => { setEdited(true); setName(e.target.value); }} onKeyDown={e => e.key === 'Enter' && submit()} />}
    {locked && renaming === null && ident?.rename && ident.canRename !== false && <button type="button" className="ghost small notYou editMine" onClick={() => { setMsg(''); setRenaming(shown); }}>Edit my name</button>}
    {renaming !== null && <><p className="muted small">Same player, new name. Your games, stats, and trophies move with it.</p>
      <div className="row"><button className="primary" disabled={busy || !renaming.trim()} onClick={saveName}>{busy ? 'Saving…' : 'Save name'}</button><button className="ghost" onClick={() => { setRenaming(null); setMsg(''); }}>Cancel</button></div></>}
    {msg && <p className="didYou" role="status">{msg}</p>}
    {!ident && (() => { const guess = suggestName(shown, known || []); return guess ? <p className="didYou">Did you mean <button type="button" onClick={() => { setEdited(true); setMine(false); setName(guess); }}>{guess}</button>?</p> : null; })()}
    {ident && renaming === null && <div className="nickRow"><label htmlFor={idp + '-k'}>Nickname <span className="opt-tag">(optional, shown on the board)</span></label>
      <input id={idp + '-k'} className="nickInput" placeholder="e.g. Totsy" maxLength={24} autoCapitalize="words" value={nick} onChange={e => setNick(e.target.value)} onKeyDown={e => e.key === 'Enter' && submit()} />
      {nick.trim() && <label className="nickAll"><input type="checkbox" checked={nickAll} onChange={e => setNickAll(e.target.checked)} /> Use it every game and in overall stats</label>}
      <p className="muted small">Your stats stay under your name.</p></div>}
    {renaming === null && <><div className="duprRow"><label htmlFor={idp + '-d'}>DUPR <span className="opt-tag">(optional)</span></label>
      <input id={idp + '-d'} className="duprInput" placeholder="e.g. 3.75" inputMode="decimal" value={dupr} onChange={e => setDupr(e.target.value.replace(/[^0-9.]/g, '').slice(0, 5))} onKeyDown={e => e.key === 'Enter' && submit()} /></div>
    <button className={'primary full' + (big ? ' big' : '')} disabled={busy || !shown.trim()} onClick={submit}>{label}</button></>}</div>;
}

function Roster() {
  const [r, setR] = useState(S.getRoster());
  const [known, setKnown] = useState<string[]>([]);
  useEffect(() => { S.knownPlayerNames([S.SC]).then(setKnown).catch(() => {}); }, []);
  const save = (x: Player[]) => { S.setRoster(x); setR(x); };
  return <div className="page"><Header title="Player Roster" back="" />
    <PlayerForm known={known} onAdd={p => save([...r, { ...p, src: 'host' }])} label="Add player" />
    {r.sort((a, b) => a.name.localeCompare(b.name)).map(p => <div key={p.id} className="card row between"><span><b>{shown(p)}</b> <span className="muted">{p.dupr ? 'DUPR ' + p.dupr : ''}</span></span><button className="ghost danger" onClick={() => confirm('Remove ' + p.name + '?') && save(r.filter(x => x.id !== p.id))}>✕</button></div>)}
  </div>;
}

function localISO() { const d = new Date(); d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); }

function NewEvent() {
  const roster = S.getRoster();
  const [step, setStep] = useState(1);
  const [name, setName] = useState('Pickleball ' + new Date().toLocaleDateString([], { weekday: 'long' }));
  const [date, setDate] = useState(localISO());
  const [place, setPlace] = useState(localStorage.getItem('pb:lastPlace') || '');
  const [format, setFormat] = useState<Format>('rotating');
  const [courtSet, setCourtSet] = useState<number[]>([1, 2, 3]); const courts = courtSet.length; const [rounds, setRounds] = useState(8);
  const [balance, setBalance] = useState(false); const [seeding, setSeeding] = useState<'random' | 'dupr'>('random');
  const [players, setPlayers] = useState<Player[]>([]);
  const [maxP, setMaxP] = useState(8); const [track, setTrack] = useState(true); const [crowns, setCrowns] = useState(true);
  const [homeClub, setHomeClub] = useState(S.SC); const [awayClub, setAwayClub] = useState(''); const [nT, setNT] = useState(2);
  const [clubNames, setClubNames] = useState<{ home: string[][]; away: string[][] }>({ home: [['', ''], ['', '']], away: [['', ''], ['', '']] });
  const isClub = format === 'club';
  const setTeamsN = (n: number) => { setNT(n); setRounds(n); setCourtSet(Array.from({ length: n }, (_, i) => i + 1));
    const fit = (x: string[][]) => Array.from({ length: n }, (_, i) => x[i] || ['', '']); setClubNames({ home: fit(clubNames.home), away: fit(clubNames.away) }); };
  const pickFormat = (f: Format) => { setFormat(f); if (f === 'club') setTeamsN(nT); };
  useEffect(() => { if (players.length > maxP) { const c = fitCap(players.length); if (c) setMaxP(c); } }, [players.length, maxP]);
  const [busy, setBusy] = useState(false);
  const [known, setKnown] = useState<string[]>([]);
  useEffect(() => { S.knownPlayerNames([homeClub]).then(setKnown).catch(() => {}); }, [homeClub]);
  const sel = new Set(players.map(p => p.id));
  const toggle = (p: Player) => setPlayers(sel.has(p.id) ? players.filter(x => x.id !== p.id) : [...players, p]);
  const create = async () => {
    setBusy(true); localStorage.setItem('pb:lastPlace', place);
    players.forEach(S.addToRoster);
    const code = S.newCode();
    const flags = { ...(track ? (crowns ? { trophy: true } : { casual: true }) : { noStats: true }), ...(S.testMode() ? { hidden: true } : {}) };
    const ev: EventT = isClub
      ? { id: code, name, date, place, format, courts, courtSet, totalRounds: rounds, balanceDupr: false, seeding: 'random', players: [], active: [], teams: [], rounds: [], createdAt: Date.now(), clubName: homeClub, club: newClub(homeClub.trim() || S.SC, awayClub.trim() || 'Visitors', nT), ...flags }
      : { id: code, name, date, place, format, courts, courtSet, totalRounds: rounds, balanceDupr: balance, seeding, players, active: players.map(p => p.id), teams: [], rounds: [], createdAt: Date.now(), ...(players.length <= maxP ? { maxPlayers: maxP } : {}), ...(S.clubKey(homeClub) !== S.clubKey(S.SC) ? { clubName: homeClub } : {}), ...flags };
    if (isClub) (['home', 'away'] as const).forEach(sd => clubNames[sd].forEach((t, i) => t.forEach((nm, k) => { if (nm.trim()) setClubSlot(ev, sd, i, k, nm); })));
    S.setOrg(code);
    S.saveLocal(code, ev, true);
    try { await S.pushRemote(code, ev); S.saveLocal(code, ev, false); } catch { /* will push later */ }
    go('e/' + code);
  };
  const unit = unitSize(format);
  return <div className="page"><Header title={`New Event · ${step}/3`} back="" />
    {step === 1 && <>
      <label htmlFor="ev-name">Event name</label><input id="ev-name" value={name} onChange={e => setName(e.target.value)} />
      <label id="day-l">Day</label><Calendar value={date.slice(0, 10)} onChange={d => setDate(d + date.slice(10))} />
      <label id="time-l">Time · <span className="pickedTime">{fmtWhen(date).day} {fmtWhen(date).time}</span></label>
      <TimeWheel h24={Number(date.slice(11, 13))} min={Number(date.slice(14, 16))} onChange={(h, m) => setDate(date.slice(0, 11) + String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0'))} />
      <label htmlFor="ev-place">Place</label><input id="ev-place" value={place} placeholder="e.g. the gym" onChange={e => setPlace(e.target.value)} />
      <label id="fmt-label">Format</label>
      <div role="radiogroup" aria-labelledby="fmt-label">{FORMATS.map(f => <button type="button" role="radio" aria-checked={format === f.id} key={f.id} className={'card tap fmt ' + (format === f.id ? 'sel' : '')} onClick={() => pickFormat(f.id)}><span className="radio" aria-hidden="true">{format === f.id ? '✓' : ''}</span><span className="fmtText"><b>{f.name}</b><span className="muted small">{f.desc}</span></span></button>)}</div>
      <ClubSelect id="club-home" label={isClub ? 'Home club (stats go to this club)' : 'Club (stats go to this club)'} value={homeClub} onChange={setHomeClub} allowAdd />
      {isClub && <div className="card clubSetup">
        <ClubSelect id="club-away" label="Visiting club" value={awayClub} onChange={setAwayClub} allowAdd exclude={homeClub} />
        <label>Teams per club</label><Stepper value={nT} min={1} max={8} onChange={setTeamsN} />
        <p className="muted small">{nT} home team{nT === 1 ? '' : 's'} vs {nT} visiting team{nT === 1 ? '' : 's'} · 2 players per team · {nT * 4} players</p></div>}
      <button className="big primary" disabled={isClub && (!awayClub.trim() || S.clubKey(awayClub) === S.clubKey(homeClub))} onClick={() => setStep(2)}>{isClub ? 'Next: Teams ›' : 'Next: Players ›'}</button></>}
    {step === 2 && isClub && <>
      <p className="muted small">Optional — type the teams now, or later in the lobby. Players can also join by the game link and you place them on a team. Visitor spots left empty play as guests (not counted in Overall stats).</p>
      {(['home', 'away'] as const).map(sd => <div key={sd} className="card clubSide"><h3>{sd === 'home' ? (homeClub || 'Home') : (awayClub || 'Visitors')}</h3>
        {clubNames[sd].map((t, i) => <div key={i} className="clubTeam"><span className="pairNo">{i + 1}</span>{t.map((v, k) => <input key={k} aria-label={`${sd === 'home' ? 'Home' : 'Visiting'} team ${i + 1} player ${k + 1}`} placeholder={sd === 'home' ? 'Name' : 'Guest'} maxLength={40} value={v}
          onChange={e => { const x = { home: clubNames.home.map(r => r.slice()), away: clubNames.away.map(r => r.slice()) }; x[sd][i][k] = e.target.value; setClubNames(x); }} />)}</div>)}</div>)}
      <div className="row"><button className="big" onClick={() => setStep(1)}>‹ Back</button><button className="big primary" onClick={() => setStep(3)}>Next ›</button></div></>}
    {step === 2 && !isClub && <>
      <p className="muted small">Optional — anyone can also join by name from the game link, including after the game has started.</p>
      <PlayerForm known={known} onAdd={p => { const h = { ...p, src: 'host' as const }; S.addToRoster(h); setPlayers([...players, h]); }} label="Add new player" />
      <div className="row between"><h2>{players.length} selected</h2><button className="ghost" onClick={() => setPlayers(players.length ? [] : roster)}>{players.length ? 'Clear' : 'Select all'}</button></div>
      <div className="chips">{[...roster, ...players.filter(p => !roster.some(r => r.id === p.id))].map(p => <button key={p.id} className={'chip ' + (sel.has(p.id) ? 'on' : '')} onClick={() => toggle(p)}>{p.name}{p.dupr ? ` · ${p.dupr}` : ''}</button>)}</div>
      {unit > 1 && <p className="muted small">{unit === 2 ? 'Pairs' : 'Teams of 4'} are formed when the game starts; anyone left over rotates in as a sub.</p>}
      <div className="row"><button className="big" onClick={() => setStep(1)}>‹ Back</button><button className="big primary" onClick={() => setStep(3)}>Next ›</button></div></>}
    {step === 3 && <>
      {!isClub && <><label id="max-l">Max players</label>
      <div className="row maxRow" role="radiogroup" aria-labelledby="max-l">{CAPS.map(c => <button key={c} type="button" role="radio" aria-checked={maxP === c} disabled={c < players.length} className={'chip maxChip ' + (maxP === c ? 'on' : '')} onClick={() => setMaxP(c)}>{c}</button>)}</div></>}
      {!isClub && <p className="muted small">Join closes once {maxP} players have signed up; if someone drops out, the spot opens again.</p>}
      <CourtPicker value={courtSet} onChange={setCourtSet} />
      {isClub ? <p className={'muted small clubCourtsNeed' + (courts !== nT ? ' warn' : '')} role="status">Pick exactly {nT} court{nT === 1 ? '' : 's'} — one per home team (picked {courts}). Home team 1 plays on the first court, team 2 on the next, and so on. Visiting teams move one court each round.</p>
      : <p className="muted small">The max (4, 8, 12, or 16) is only a cap. A game can start with 4 or more players. Courts fill 4 at a time; anyone extra sits out and rotates. Partners don't repeat until they have to.</p>}
      <label>Number of rounds</label><Stepper value={rounds} min={1} max={40} onChange={setRounds} />
      {isClub && <p className="muted small">{nT} round{nT === 1 ? '' : 's'} = every home team plays every visiting team once.</p>}
      {(format === 'kotc' || format === 'ladder' || unit > 1) && <><label>Starting order / teams</label>
        <div className="row"><button className={'chip ' + (seeding === 'random' ? 'on' : '')} onClick={() => setSeeding('random')}>Random</button><button className={'chip ' + (seeding === 'dupr' ? 'on' : '')} onClick={() => setSeeding('dupr')}>Seed by DUPR</button></div></>}
      {!isClub && <label className="row check"><input type="checkbox" checked={balance} onChange={e => setBalance(e.target.checked)} /> Balance matchups by DUPR</label>}
      <label id="track-l">Stats</label>
      <div role="radiogroup" aria-labelledby="track-l">{([['Track stats', true], ['Just set up rounds (don\'t track)', false]] as const).map(([label, on]) => <button type="button" role="radio" aria-checked={track === on} key={label} className={'card tap fmt ' + (track === on ? 'sel' : '')} onClick={() => setTrack(on)}><span className="radio" aria-hidden="true">{track === on ? '✓' : ''}</span><span className="fmtText"><b>{label}</b></span></button>)}</div>
      {track && <><label id="crown-l">Crowns</label>
      <div role="radiogroup" aria-labelledby="crown-l">{([['Award crowns', true], ['No crowns', false]] as const).map(([label, on]) => <button type="button" role="radio" aria-checked={crowns === on} key={label} className={'card tap fmt ' + (crowns === on ? 'sel' : '')} onClick={() => setCrowns(on)}><span className="radio" aria-hidden="true">{crowns === on ? '✓' : ''}</span><span className="fmtText"><b>{label}</b></span></button>)}</div></>}
      <p className="muted small">{track ? (crowns ? 'Results count in Overall stats. 1st place wins gold and 2nd place wins silver, and pickles count, once the match ends.' : 'Results count in Overall stats and pickles. No gold or silver.') : 'Matchups and rotations only. This game stays out of Overall stats, the leaderboard, trophies, and pickles.'}</p>
      <div className="row"><button className="big" onClick={() => setStep(2)}>‹ Back</button><button className="big primary" disabled={busy || (isClub && courts !== nT)} onClick={create}>Create game <Ball /></button></div></>}
  </div>;
}

/** Pick courts by letter (A–H, More… for up to Z). At least one stays selected. */
function CourtPicker({ value, onChange, id = 'courts-l' }: { value: number[]; onChange: (v: number[]) => void; id?: string }) {
  const [more, setMore] = useState(false); const hi = value[value.length - 1] ?? 0; const n = value.length;
  return <><label id={id}>Courts</label>
    <div className="chips courtChips" role="group" aria-labelledby={id}>{Array.from({ length: more || hi > 8 ? 26 : 8 }, (_, i) => i + 1).map(c => { const on = value.includes(c);
      return <button key={c} type="button" aria-pressed={on} aria-label={'Court ' + courtName(c)} className={'chip courtChip ' + (on ? 'on' : '')} onClick={() => { if (on && n === 1) return; onChange(on ? value.filter(x => x !== c) : [...value, c].sort((a, b) => a - b)); }}>{courtName(c)}</button>; })}
      {!more && hi <= 8 && <button type="button" className="chip ghost moreCourts" onClick={() => setMore(true)}>More…</button>}</div>
    <p className="muted small courtRange">{n} court{n === 1 ? '' : 's'}: {courtsText({ courts: n, courtSet: value })}</p></>;
}

function Stepper({ value, min, max, onChange }: { value: number; min: number; max: number; onChange: (n: number) => void }) {
  return <div className="stepper"><button onClick={() => onChange(Math.max(min, value - 1))}>−</button><span>{value}</span><button onClick={() => onChange(Math.min(max, value + 1))}>+</button></div>;
}

type Tab = 'courts' | 'me' | 'schedule' | 'standings' | 'manage';
function EventView({ code, joining }: { code: string; joining?: boolean }) {
  const [ev, setEv] = useState<EventT | null>(S.localEvent(code));
  const [online, setOnline] = useState(true); const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>((S.takeTab(code) as Tab) || (joining || S.getMe(code) ? 'me' : 'courts'));
  const [stamp, setStamp] = useState<Date | null>(null); const [sharing, setSharing] = useState(false); const [watching, setWatching] = useState(false);
  const [completeAsk, setCompleteAsk] = useState(false);
  const refresh = useCallback(async () => { setLoading(true); const r = await S.load(code); if (r.ev) setEv(r.ev); setOnline(r.online); setStamp(new Date()); setLoading(false); }, [code]);
  useEffect(() => { refresh(); const f = () => refresh(); addEventListener('online', f); return () => removeEventListener('online', f); }, [refresh]);
  usePullToRefresh(refresh);
  // Added-later games have no live play: open on Standings (with the Added later note)
  useEffect(() => { if (ev?.addedLater) setTab(t => t === 'courts' || t === 'me' ? 'standings' : t); }, [ev?.addedLater]);
  // Serialize writes so a quick second action never re-reads the server before the first one has landed.
  const queue = useRef<Promise<void>>(Promise.resolve());
  const act = (fn: (e: EventT) => void) => (queue.current = queue.current.then(async () => { const base = S.localEvent(code) || ev; if (!base) return; const r = await S.mutate(code, fn, base); setEv(r.ev); setOnline(r.online); setStamp(new Date()); }).catch(() => {}));
  // A late join changes who plays later, so the preview is redrawn. That save has to wait
  // behind any score already being entered, or it would put the old round back.
  useEffect(() => { if (ev && !loading && ensurePlan(JSON.parse(JSON.stringify(ev)))) act(e => { ensurePlan(e); }); }, [ev, loading, code]);
  if (!ev) return <div className="page"><Header title="Event" back="" />{loading ? <p>Loading…</p> : <p>Event {code} not found{online ? '' : ' (offline)'}.</p>}</div>;
  const nm = (id: string) => shown(ev.players.find(p => p.id === id)) || '?';
  if (!ev.rounds.length) return <Lobby ev={ev} code={code} act={act} refresh={refresh} loading={loading} />;
  const meId = S.getMe(code); const member = !!meId && ev.players.some(p => p.id === meId && ev.active.includes(p.id));
  const enter = (id: string) => { const p = ev.players.find(x => x.id === id); if (p) S.claimPlayer(ev, p); S.setMe(code, id); setTab('me'); setWatching(true); };
  if (!member && !S.isOrg(code) && !watching && !ev.finished) {
    if (rosterOpen(ev) && isFull(ev)) return <FullCard ev={ev} onPick={enter} />;
    if (rosterOpen(ev)) return <LateJoin ev={ev} code={code} act={act} onPick={enter} onJoined={enter} />;
    return <Started ev={ev} code={code} onPick={enter} />;
  }
  return <div className="page withtabs">
    <header className="gameBar"><button className="ghost" onClick={() => go('')} aria-label="Back">‹</button><h1 title={ev.name}>{ev.name}</h1>
      <button className="ghost hdrShare" onClick={() => shareGame(ev, code, () => setSharing(true))} aria-label="Share game"><ShareIcon /></button>
      <button className="ghost refresh" onClick={refresh} aria-label="Refresh">{loading ? '…' : <Icon n="refresh" size={22} />}</button></header>
    {sharing && <ShareGame ev={ev} code={code} onClose={() => setSharing(false)} />}
    <div className={'status ' + (online ? '' : 'off')}>{online ? (stamp ? 'Updated ' + stamp.toLocaleTimeString([], { timeStyle: 'short' }) + ' · pull down or tap refresh' : '') : 'Offline — changes saved on this phone, will upload when back online'}</div>
    {isHost(ev, code) && <AddGame ev={ev} act={act} />}
    {!ev.finished && isHost(ev, code) && <div className={'card completeGame' + (roundsAllScored(ev) ? ' ready' : '')} role="region" aria-label="Complete game">
      <b>{roundsAllScored(ev) ? 'All scores are in' : 'Complete this game any time'}</b>
      <p className="muted small">{roundsAllScored(ev) ? (ev.noStats ? 'Lock the standings. This game is not tracked, so it stays out of Overall stats.' : ev.casual ? 'Lock the standings and post stats and pickles. No crowns.' : 'Lock the standings and post stats and pickles.') : 'Unscored games are left out. Tracked games post stats and pickles when you complete.'}</p>
      <button className="big primary" onClick={() => setCompleteAsk(true)}>Complete game</button></div>}
    {!ev.finished && !isHost(ev, code) && roundsAllScored(ev) && <div className="card hostOnly" role="note"><Icon n="lock" size={18} /> All scores are in. Only {hostName(ev)} (who started the game) can complete it.</div>}
    {tab === 'courts' && <Courts ev={ev} act={act} nm={nm} me={S.getMe(code)} host={isHost(ev, code)} onComplete={() => setCompleteAsk(true)} />}
    {tab === 'me' && <Me ev={ev} code={code} nm={nm} act={act} />}
    {tab === 'schedule' && <Schedule ev={ev} nm={nm} act={act} />}
    {tab === 'standings' && <Standings ev={ev} />}
    {tab === 'manage' && <Manage ev={ev} code={code} act={act} />}
    {completeAsk && <div className="sheetBg" onClick={() => setCompleteAsk(false)}><div className="sheet" role="alertdialog" aria-modal="true" aria-labelledby="done-t" onClick={e => e.stopPropagation()}>
      <h2 id="done-t"><Icon n="flag" size={22} /> Complete this game?</h2>
      <p>{roundsAllScored(ev) ? 'Every round is scored. The standings lock.' : 'The standings lock. Unscored games are left out.'} {ev.noStats ? 'This game is not tracked.' : ev.casual ? 'Stats and pickles are posted. No crowns.' : 'Stats and pickles are posted.'}</p>
      <button className="big primary" onClick={() => { setCompleteAsk(false); act(e => endEvent(e)); }}>Complete game</button>
      <button className="big" onClick={() => setCompleteAsk(false)}>Keep playing</button></div></div>}
    <nav className="tabs">{(['courts', 'me', 'schedule', 'standings', 'manage'] as Tab[]).map(t => <button key={t} className={tab === t ? 'on' : ''} onClick={() => { setTab(t); scrollTo(0, 0); }}>{{ courts: <><Ball /> Courts</>, me: <><Icon n="user" size={22} /> Me</>, schedule: <><Icon n="list" size={22} /> Rounds</>, standings: <><Icon n="trophy" size={22} /> Standings</>, manage: <><Icon n="settings" size={22} /> Manage</> }[t]}</button>)}</nav>
  </div>;
}

function AddGame({ ev, act }: { ev: EventT; act: Act }) {
  const players = ev.players.filter(p => ev.active.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name));
  const [open, setOpen] = useState(false);
  const [a1, setA1] = useState(''); const [a2, setA2] = useState(''); const [b1, setB1] = useState(''); const [b2, setB2] = useState('');
  const [sa, setSa] = useState(''); const [sb, setSb] = useState('');
  const pick = (id: string, set: (v: string) => void) => set(id);
  const opts = (value: string, set: (v: string) => void, label: string) => <label>{label}<select aria-label={label} value={value} onChange={e => pick(e.target.value, set)}><option value="">Choose</option>{players.map(p => <option key={p.id} value={p.id}>{shown(p)}</option>)}</select></label>;
  const save = () => { if (!ready) return; act(e => { appendScoredGame(e, [a1, a2], [b1, b2], Number(sa), Number(sb)); }); setOpen(false); setSa(''); setSb(''); };
  if (!open) return <div className="card" role="region" aria-label="Add a game"><b>Extra game</b><p className="muted small">Four players stayed for another game? Add that score here. It counts in the standings.</p><button className="big primary" onClick={() => setOpen(true)}>Add a game</button></div>;
  const ids = [a1, a2, b1, b2]; const ready = new Set(ids).size === 4 && ids.every(Boolean) && sa !== '' && sb !== '' && sa !== sb;
  return <div className="card" role="region" aria-label="Add a game"><h2>Add a game</h2>
    {opts(a1, setA1, 'Side A, player 1')}{opts(a2, setA2, 'Side A, player 2')}
    {opts(b1, setB1, 'Side B, player 1')}{opts(b2, setB2, 'Side B, player 2')}
    <div className="row"><label>Side A score<input aria-label="Side A score" inputMode="numeric" value={sa} onChange={e => setSa(e.target.value.replace(/\D/g, '').slice(0, 2))} /></label>
      <label>Side B score<input aria-label="Side B score" inputMode="numeric" value={sb} onChange={e => setSb(e.target.value.replace(/\D/g, '').slice(0, 2))} /></label></div>
    <button className="big primary" disabled={!ready} onClick={save}>Save game</button>
    <button className="big" onClick={() => setOpen(false)}>Cancel</button></div>;
}
function usePullToRefresh(fn: () => void) {
  const start = useRef<number | null>(null);
  useEffect(() => {
    const ts = (e: TouchEvent) => { start.current = scrollY <= 0 ? e.touches[0].clientY : null; };
    const te = (e: TouchEvent) => { if (start.current != null && e.changedTouches[0].clientY - start.current > 90) fn(); start.current = null; };
    addEventListener('touchstart', ts, { passive: true }); addEventListener('touchend', te);
    return () => { removeEventListener('touchstart', ts); removeEventListener('touchend', te); };
  }, [fn]);
}

type Act = (fn: (e: EventT) => void) => Promise<void>;
/** The player who tapped Start is the host: only they can end the game or add rounds. Older games without a starter fall back to the creator's phone. */
export function isHost(ev: EventT, code: string) { const me = S.getMe(code); if (!ev.startedBy) return S.isOrg(code); if (ev.startedBy === 'organizer') return S.isOrg(code); return !!me && me === ev.startedBy; }
const hostName = (ev: EventT) => shown(ev.players.find(p => p.id === ev.startedBy)) || 'the host';
function currentRound(ev: EventT) { return ev.rounds[ev.rounds.length - 1]; }
function roundLabel(ev: EventT, idx: number) { const r = ev.rounds[idx]; if (!r.playoff) return 'Round ' + r.n; const po = ev.rounds.filter(x => x.playoff); const left = po[po.indexOf(r)].matches.length; return left === 1 ? 'Final' : left === 2 ? 'Semifinals' : 'Quarterfinals'; }

type View = { kind: 'played'; idx: number; r: Round } | { kind: 'plan'; r: Round; n: number } | { kind: 'tbd'; n: number };
function allViews(ev: EventT): View[] {
  const v: View[] = ev.rounds.map((r, idx) => ({ kind: 'played', idx, r }));
  if (ev.finished || ev.rounds.some(r => r.playoff)) return v;
  const reg = ev.rounds.filter(r => !r.playoff).length;
  (ev.plan || []).forEach((r, k) => v.push({ kind: 'plan', r, n: reg + k + 1 }));
  for (let n = reg + (ev.plan?.length || 0) + 1; n <= ev.totalRounds; n++) v.push({ kind: 'tbd', n });
  return v;
}

function Courts({ ev, act, me, host, onComplete }: { ev: EventT; act: Act; nm: (id: string) => string; me?: string; host: boolean; onComplete: () => void }) {
  const { holder, ic } = useBelt(evClub(ev), evSeason(ev));
  const beltFor = (id: string, label: string) => S.beltSince(holder, label, ev.players.find(p => p.id === id)?.name, ev.players.find(p => p.id === id)?.nick);
  const icFor = (id: string, label: string) => S.beltSince(ic, label, ev.players.find(p => p.id === id)?.name, ev.players.find(p => p.id === id)?.nick);
  const views = allViews(ev); const curIdx = ev.rounds.length - 1;
  const [sel, setSel] = useState(curIdx);
  const lastCur = useRef(curIdx);
  useEffect(() => { if (lastCur.current !== curIdx) { lastCur.current = curIdx; setSel(curIdx); } }, [curIdx]);
  const vi = Math.min(Math.max(0, sel), views.length - 1); const v = views[vi];
  const [ask, setAsk] = useState(false);
  const r = currentRound(ev); const regular = ev.rounds.filter(x => !x.playoff).length; const isPO = !!r.playoff;
  const missing = unscoredCourts(r); const done = missing.length === 0;
  const advanceFn = (e: EventT) => { if (isPO || e.rounds.filter(x => !x.playoff).length >= e.totalRounds) { delete e.plan; const p = nextPlayoffRound(e); if (p) e.rounds.push(p); else e.finished = true; } else takeNextRound(e); };
  const advance = () => act(advanceFn);
  // Would this advance end the game? Only the host can do that.
  const willFinish = (() => { const c: EventT = JSON.parse(JSON.stringify(ev)); try { advanceFn(c); } catch { return false; } return !!c.finished; })();
  const canAdvance = host || !willFinish;
  const champion = ev.finished && isPO && r.matches.length === 1 && scored(r.matches[0]) ? (r.matches[0].sa! > r.matches[0].sb! ? r.matches[0].a : r.matches[0].b) : null;
  const tx = useRef<number | null>(null);
  const go2 = (d: number) => setSel(Math.min(Math.max(0, vi + d), views.length - 1));
  const title = v.kind === 'played' ? roundLabel(ev, v.idx) : 'Round ' + v.n;
  // names as of this round (subs show as "Guest (for Steve)")
  const vnm = (id: string) => slotName(ev, id, v.kind === 'played' ? subRound(v.r) : v.n);
  const showOf = v.kind !== 'played' || !v.r.playoff;
  const state = (x: View, i: number) => i === curIdx ? 'cur' : x.kind === 'played' ? (x.r.matches.every(scored) ? 'done' : 'part') : x.kind === 'plan' && isLocked(x.r) ? (x.r.matches.every(scored) ? 'done' : 'part') : 'up';
  const lastReg = !isPO && regular >= ev.totalRounds;
  const nextLabel = isPO ? (r.matches.length === 1 ? 'Finish event' : 'Next playoff round →') : regular >= ev.totalRounds ? (ev.club ? 'Finish game' : 'Start playoffs / finish →') : `Next: Round ${regular + 1} →`;
  return <div onTouchStart={e => { tx.current = e.touches[0].clientX; }} onTouchEnd={e => { if (tx.current == null) return; const dx = e.changedTouches[0].clientX - tx.current; tx.current = null; if (Math.abs(dx) > 60) go2(dx < 0 ? 1 : -1); }}>
    <div className="strip" role="tablist" aria-label="Rounds">{views.map((x, i) => <button key={i} role="tab" aria-selected={i === vi} aria-label={(x.kind === 'played' ? roundLabel(ev, x.idx) : 'Round ' + x.n) + ' ' + ({ cur: 'current', done: 'scored', part: 'partly scored', up: 'upcoming' } as Record<string, string>)[state(x, i)]} className={'dot ' + state(x, i) + (i === vi ? ' viewing' : '')} onClick={() => setSel(i)}>{x.kind === 'played' && x.r.playoff ? (roundLabel(ev, x.idx)[0]) : (x.kind === 'played' ? x.r.n : x.n)}{x.kind !== 'tbd' && x.r.matches.every(scored) && <i>✓</i>}</button>)}</div>
    <div className="roundNav"><button className="arrow" aria-label="Previous round" disabled={vi === 0} onClick={() => go2(-1)}>‹</button>
      <div className="rtitle"><h2>{title} {showOf && <span className="muted">of {ev.totalRounds}</span>}</h2><div className="small muted">{vi === curIdx ? (ev.finished ? 'Final round' : 'Now playing') : v.kind === 'played' ? 'Earlier round' : v.kind === 'plan' ? (isLocked(v.r) ? <>Playing ahead · pairings locked <Icon n="lock" size={14} /></> : 'Upcoming · preview') : 'Upcoming'}</div></div>
      <button className="arrow" aria-label="Next round" disabled={vi >= views.length - 1} onClick={() => go2(1)}>›</button></div>
    {vi === curIdx && champion && <div className="card champ"><Icon n="trophy" /> Champions: {champion.map(vnm).join(' & ')}</div>}
    {vi === curIdx && ev.finished && !champion && <div className="card champ"><Icon n="flag" /> Event finished — see Standings</div>}
    {ev.finished && <div className="lockNote readOnly" role="note"><Icon n="lock" size={18} /> Match complete · scores are final (read-only)</div>}
    {v.kind === 'tbd' ? <div className="card tbd">Pairings for Round {v.n} are drawn when it starts — {fmtName(ev.format)} moves players by results.</div> : <>
      {v.kind === 'plan' && !isLocked(v.r) && <p className="muted small">{v.r.matches.length > 1 ? 'Enter a score on a court to lock this round.' : 'Pairings already drawn — courts can play ahead: enter a score and this round locks. Unscored previews redraw only if players or courts change.'}</p>}
      {v.r.matches.map((m, i) => <Fragment key={vi + '-' + i}>{ev.club && <div className="clubMatchup">{clubMatchup(ev, m)}</div>}<CourtCard m={m} tight={v.r.matches.length > 1} nm={vnm} me={me} pickles={!ev.noStats} golden={isGoldenMatch(ev, v.r, m)} belt={id => beltFor(id, vnm(id))} ic={id => icFor(id, vnm(id))} cn={n => courtLabel(ev, n)} onScore={ev.finished ? undefined : v.kind === 'played' ? (a, b) => act(e => { const mm = e.rounds[v.idx].matches[i]; mm.sa = a; mm.sb = b; }) : (a, b) => act(e => { ensurePlan(e); const pr = e.plan?.[vi - e.rounds.length]; if (pr && pr.matches[i]) { pr.matches[i].sa = a; pr.matches[i].sb = b; } })} /></Fragment>)}
      {v.r.byes.length > 0 && <div className={'card bye' + (me && v.r.byes.includes(me) ? ' mine' : '')}><div className="courtHead"><span>Sitting out</span>{me && v.r.byes.includes(me) && <span className="tag">You</span>}</div><div className="byeNames">{v.r.byes.map((id, i) => <span key={id}>{i > 0 && ' · '}{vnm(id)}<BeltMark since={beltFor(id, vnm(id))} /><IcBelt since={icFor(id, vnm(id))} /></span>)}</div></div>}
      {unlisted(ev, v.r).length > 0 && <div className="card bye"><div className="courtHead"><span>Not on a court</span></div><div className="byeNames">{unlisted(ev, v.r).map((id, i) => <span key={id}>{i > 0 && ' · '}{vnm(id)}<BeltMark since={beltFor(id, vnm(id))} /><IcBelt since={icFor(id, vnm(id))} /></span>)}</div></div>}</>}
    {vi === curIdx && !ev.finished && !(lastReg) && canAdvance && <button className={'big next ' + (done ? 'primary' : '')} onClick={() => missing.length ? setAsk(true) : advance()}>{nextLabel}</button>}
    {vi === curIdx && !ev.finished && !canAdvance && !lastReg && <div className="card hostOnly" role="note"><Icon n="lock" size={18} /> Only {hostName(ev)} (who started the game) can finish it.</div>}
    {vi === curIdx && !ev.finished && lastReg && !host && <div className="card lastRound hostOnly"><b>That's the last round.</b><div className="muted small">Only {hostName(ev)} (who started the game) can end it or add rounds.</div>
      {canAdvance && <button className="big" onClick={() => missing.length ? setAsk(true) : advance()}>Start playoffs ›</button>}</div>}
    {vi === curIdx && !ev.finished && lastReg && host && <div className="card lastRound"><b>That's the last round.</b>
      <button className="big primary" onClick={onComplete}><Icon n="flag" /> End now</button>
      <div className="row addR"><button onClick={() => act(e => addRounds(e, 1))}>+1 round</button><button onClick={() => act(e => addRounds(e, 3))}>+3 rounds</button><button onClick={() => { const n = Number(prompt('How many more rounds?', '2')); if (n > 0) act(e => addRounds(e, n)); }}>Custom…</button></div>
      <button className="big" onClick={() => missing.length ? setAsk(true) : advance()}>Start playoffs ›</button></div>}
    {vi !== curIdx && <button className="big" onClick={() => setSel(curIdx)}>Back to current round</button>}
    {ask && <div className="sheetBg" onClick={() => setAsk(false)}><div className="sheet" role="alertdialog" aria-modal="true" aria-labelledby="unsc-t" onClick={e => e.stopPropagation()}>
      <h2 id="unsc-t"><Icon n="alert" size={22} /> {missing.length === 1 ? '1 court has' : missing.length + ' courts have'} no score</h2>
      <p>Court {missing.map(n => courtLabel(ev, n)).join(', ')} {missing.length === 1 ? "hasn't" : "haven't"} been scored. If you continue, {missing.length === 1 ? 'that game' : 'those games'} won't count in the standings.</p>
      <button className="big primary" onClick={() => setAsk(false)}>Go back and enter scores</button>
      <button className="big danger" onClick={() => { setAsk(false); advance(); }}>Continue anyway</button></div></div>}
  </div>;
}

function CourtCard({ m, nm, onScore, me, label, compact, tight, onName, cn = courtName, pickles = true, golden, belt, ic }: { m: Match; nm: (id: string) => string; onScore?: (a: number, b: number) => void; me?: string; label?: string; compact?: boolean; tight?: boolean; onName?: (id: string) => void; cn?: (n: number) => string; pickles?: boolean; golden?: boolean; belt?: (id: string) => string; ic?: (id: string) => string }) {
  const [a, setA] = useState<number | ''>(m.sa ?? ''); const [b, setB] = useState<number | ''>(m.sb ?? '');
  useEffect(() => { setA(m.sa ?? ''); setB(m.sb ?? ''); }, [m.sa, m.sb]);
  const [edit, setEdit] = useState(false);
  const has = m.sa != null && m.sb != null; const winA = has && m.sa! > m.sb!;
  const mine = !!me && (m.a.includes(me) || m.b.includes(me));
  const entering = !!onScore && (!has || edit);
  const pickled = (pts: number | undefined, opp: number | undefined) => pickles && has && !entering && pts === 0 && (opp ?? 0) > 0;
  const side = (t: string[], v: number | '', set: (n: number | '') => void, pts: number | undefined, opp: number | undefined, win: boolean, tag: string) => <div className={'side ' + (has && !entering ? (win ? 'win' : 'lose') : '') + (me && t.includes(me) ? ' myside' : '')}>
    <div className="names" aria-label={'Team ' + tag}>{t.map(p => onName ? <div key={p}><button className={'nameBtn' + (p === me ? ' meName' : '')} aria-label={'Player ' + nm(p) + ' options'} onClick={() => onName(p)}><Avatar name={nm(p)} size={22} /> {nm(p)}<BeltMark since={belt?.(p)} /><IcBelt since={ic?.(p)} /></button></div> : <div key={p} className={p === me ? 'meName' : ''}><Avatar name={nm(p)} size={22} /> {nm(p)}<BeltMark since={belt?.(p)} /><IcBelt since={ic?.(p)} /></div>)}</div>
    {entering ? <ScoreBox v={v} set={set} label={'Team ' + tag + ' score'} last={tag === 'B'} onDone={() => { if (a !== '' && b !== '' && a !== b && onScore) { onScore(Number(a), Number(b)); setEdit(false); } }} /> : <div className="pts" aria-label={'Team ' + tag + ' points'}>{pts ?? '–'}{pickled(pts, opp) && <span className="pickleBadge" aria-label={golden ? 'golden pickle' : 'pickle'}><PickleGlyph golden={golden} /></span>}</div>}
  </div>;
  return <div className={'card match' + (mine ? ' mine' : '') + (compact ? ' compact' : '') + (tight ? ' tight' : '')}>
    <div className="courtHead"><span className="court">{label ?? 'Court ' + cn(m.court)}</span>{mine && <span className="tag">You &amp; partner</span>}{has && !entering && <span className="final">Final</span>}{tight && onScore && entering && <button className="primary tightSave" disabled={a === '' || b === '' || a === b} onClick={() => { onScore(Number(a), Number(b)); setEdit(false); }}>Save score</button>}</div>
    {side(m.a, a, setA, m.sa, m.sb, winA, 'A')}<div className="vsLine"><span>VS</span></div>{side(m.b, b, setB, m.sb, m.sa, has && !winA, 'B')}
    {onScore && !tight && (entering ? <button className="primary full" disabled={a === '' || b === '' || a === b} onClick={() => { onScore(Number(a), Number(b)); setEdit(false); }}>Save score</button>
      : <button className="ghost small editBtn" onClick={() => setEdit(true)}>Edit score</button>)}
    {onScore && tight && !entering && <button className="ghost small editBtn" onClick={() => setEdit(true)}>Edit score</button>}
  </div>;
}
/** Typed-only score: number pad, starts empty ('–'), any whole number 0–99. Two digits (or Next) jumps to the other team's box. */
function ScoreBox({ v, set, label = 'Score', onDone, last }: { v: number | ''; set: (n: number | '') => void; label?: string; onDone?: () => void; last?: boolean }) {
  const advance = (el: HTMLInputElement) => { const boxes = [...(el.closest('.match')?.querySelectorAll<HTMLInputElement>('.scorebox input') || [])]; const nxt = boxes[boxes.indexOf(el) + 1]; if (nxt) nxt.focus(); else onDone?.(); };
  return <div className="scorebox"><input type="text" inputMode="numeric" pattern="[0-9]*" enterKeyHint={last ? 'done' : 'next'} autoComplete="off" aria-label={label} placeholder="–" onFocus={e => e.target.select()} value={v}
    onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); advance(e.currentTarget); } }}
    onChange={e => { const d = e.target.value.replace(/\D/g, '').slice(0, 2); set(d === '' ? '' : Number(d)); if (d.length === 2 && !last) advance(e.target); }} /></div>;
}

function Me({ ev, code, nm }: { ev: EventT; code: string; nm: (id: string) => string; act?: Act }) {
  const [me, setMeS] = useState(S.getMe(code));
  const pick = (id: string) => { S.setMe(code, id); setMeS(id); if (id) S.claimPlayer(ev, ev.players.find(x => x.id === id)); };
  if (!me || !ev.players.some(p => p.id === me)) return <div className="card"><h3 className="small muted">Already playing? Tap your name. New players use the game link — they join the next round.</h3>
    <div className="chips">{ev.players.filter(p => ev.active.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name)).map(p => <button key={p.id} className="chip" onClick={() => pick(p.id)}>{shown(p)}</button>)}</div></div>;
  const mine = ev.rounds.map((r, i) => ({ r, i, m: r.matches.find(m => m.a.includes(me) || m.b.includes(me)), bye: r.byes.includes(me) }));
  const cur = mine[mine.length - 1];
  const st = standings(ev); const rank = st.findIndex(s => s.id === me);
  const s = st[rank];
  const partner = (m: Match) => (m.a.includes(me) ? m.a : m.b).filter(p => p !== me);
  const opps = (m: Match) => (m.a.includes(me) ? m.b : m.a);
  return <div>
    <div className="row between"><h2>Hi, {nm(me)}</h2><button className="ghost small" onClick={() => pick('')}>Not you?</button></div>
    <div className="card next">{ev.finished ? <b>Event finished</b> : cur?.m ? <>
      <div className="muted">{scored(cur.m) ? 'Your latest game' : 'Your game now'} · {roundLabel(ev, cur.i)}</div>
      <div className="bigcourt">Court {courtLabel(ev, cur.m.court)}</div>
      <div>Partner: <b>{partner(cur.m).map(id => slotName(ev, id, subRound(cur.r))).join(', ') || '—'}</b></div>
      <div>vs <b>{opps(cur.m).map(id => slotName(ev, id, subRound(cur.r))).join(' & ')}</b></div></> : cur?.bye ? <b>You're sitting out this round</b> : <b>Not in the current round</b>}</div>
    {s && <div className="card"><b>#{rank + 1}</b> · {s.w}W–{s.l}L · diff {s.diff > 0 ? '+' : ''}{s.diff} · {s.pf} pts</div>}
    <h2>Every round</h2>
    {ev.rounds.map((r, i) => <FullRound key={i} ev={ev} me={me} label={roundLabel(ev, i)} r={r} nm={id => slotName(ev, id, subRound(r))} />)}
    {(ev.plan || []).map((r, k) => { const n = ev.rounds.filter(x => !x.playoff).length + k + 1; return <FullRound key={'p' + k} ev={ev} me={me} label={'Round ' + n + ' · upcoming'} r={r} nm={id => slotName(ev, id, n)} />; })}
    <h2>Standings</h2><Standings ev={ev} me={me} />
  </div>;
}

function namesIn(r: Round) { return new Set([...r.byes, ...r.matches.flatMap(m => [...m.a, ...m.b])]); }
function unlisted(ev: EventT, r: Round) { const seen = namesIn(r); return ev.active.filter(id => !seen.has(id) && ev.players.some(p => p.id === id)); }
function FullRound({ ev, me, label, r, nm }: { ev: EventT; me?: string; label: string; r: Round; nm: (id: string) => string }) {
  const line = (ids: string[]) => ids.map(nm).join(' & ');
  const left = unlisted(ev, r);
  return <div className="card fullRound">
    <div className="tightHead"><span className="court">{label}</span></div>
    {r.matches.map((m, i) => { const mine = !!me && (m.a.includes(me) || m.b.includes(me)); return <div key={i} className={'fullCourt' + (mine ? ' mine' : '')}><span className="fullCourtName">Court {courtLabel(ev, m.court)}</span><span>{line(m.a)} <span className="tightVs">vs</span> {line(m.b)}</span>{m.sa != null && m.sb != null && <b className="fullScore">{m.sa}–{m.sb}</b>}</div>; })}
    {r.byes.length > 0 && <div className="fullSit">Sitting out: {r.byes.map(nm).join(', ')}{me && r.byes.includes(me) ? ' (you)' : ''}</div>}
    {left.length > 0 && <div className="fullSit">Not on a court: {left.map(nm).join(', ')}</div>}
  </div>;
}
function Schedule({ ev, act }: { ev: EventT; nm: (id: string) => string; act: Act }) {
  const { holder, ic } = useBelt(evClub(ev), evSeason(ev));
  const beltFor = (id: string, label: string) => S.beltSince(holder, label, ev.players.find(p => p.id === id)?.name, ev.players.find(p => p.id === id)?.nick);
  const icFor = (id: string, label: string) => S.beltSince(ic, label, ev.players.find(p => p.id === id)?.name, ev.players.find(p => p.id === id)?.nick);
  const played = ev.rounds.filter(r => !r.playoff).length;
  const upcoming = (ev.plan || []).map((r, k) => ({ r, n: played + k + 1 }));
  return <div>
    {upcoming.map(({ r, n }) => <details key={'p' + n} open={n === played + 1}><summary>Round {n} <span className="muted">upcoming</span></summary>
      <FullRound ev={ev} label={'Round ' + n} r={r} nm={id => slotName(ev, id, n)} />
    </details>)}
    {[...ev.rounds].map((r, i) => <details key={i} open={i === ev.rounds.length - 1 && upcoming.length === 0}><summary>{roundLabel(ev, i)} <span className="muted">{r.matches.filter(scored).length}/{r.matches.length} scored</span></summary>
    {r.matches.map((m, j) => <CourtCard key={j} m={m} tight={r.matches.length > 1} pickles={!ev.noStats} golden={isGoldenMatch(ev, r, m)} belt={id => beltFor(id, slotName(ev, id, subRound(r)))} ic={id => icFor(id, slotName(ev, id, subRound(r)))} nm={id => slotName(ev, id, subRound(r))} cn={n => courtLabel(ev, n)} onScore={ev.finished ? undefined : (a, b) => act(e => { e.rounds[i].matches[j].sa = a; e.rounds[i].matches[j].sb = b; })} />)}
    {r.byes.length > 0 && <div className="muted small">Sitting out: {r.byes.map(id => slotName(ev, id, subRound(r))).join(', ')}</div>}
    {unlisted(ev, r).length > 0 && <div className="muted small">Not on a court: {unlisted(ev, r).map(id => slotName(ev, id, subRound(r))).join(', ')}</div>}
  </details>).reverse()}</div>;
}

function clubMatchup(ev: EventT, m: Match) {
  const c = ev.club!; const key = (t: string[]) => [...t].sort().join();
  const hi = c.homeTeams.findIndex(t => key(t) === key(m.a)); const ai = c.awayTeams.findIndex(t => key(t) === key(m.b));
  return <>{c.home} {hi + 1} <span className="muted">vs</span> {c.away} {ai + 1}</>;
}
function ClubBoard({ ev }: { ev: EventT }) {
  const s = clubStandings(ev); const c = ev.club!;
  const lead = s.totals.home.won === s.totals.away.won ? 0 : s.totals.home.won > s.totals.away.won ? 1 : -1;
  const tbl = (rows: typeof s.home) => <table className="clubTable"><thead><tr><th>Team</th><th>W</th><th>L</th><th>+/-</th></tr></thead><tbody>{rows.map(r => <tr key={r.side + r.idx}><td>{r.label}<div className="muted small">{r.names}</div></td><td>{r.w}</td><td>{r.l}</td><td>{r.diff > 0 ? '+' : ''}{r.diff}</td></tr>)}</tbody></table>;
  return <div className="clubBoard">
    <div className="card clubTotals" role="status" aria-label="Club totals">
      <div className={'clubTot' + (lead > 0 ? ' lead' : '')}><div className="clubName">{c.home}</div><div className="clubWon">{s.totals.home.won}</div><div className="muted small">matches won · {s.totals.home.pf} pts</div></div>
      <div className="muted">vs</div>
      <div className={'clubTot' + (lead < 0 ? ' lead' : '')}><div className="clubName">{c.away}</div><div className="clubWon">{s.totals.away.won}</div><div className="muted small">matches won · {s.totals.away.pf} pts</div></div></div>
    <h3>{c.home} teams</h3>{tbl(s.home)}<h3>{c.away} teams</h3>{tbl(s.away)}<h3>Players</h3></div>;
}
function ClubTeams({ ev, act, edit, me }: { ev: EventT; act: Act; edit: boolean; me?: string }) {
  const c = ev.club!; const nm = (id: string) => shown(ev.players.find(p => p.id === id));
  const placed = new Set([...c.homeTeams.flat(), ...c.awayTeams.flat()]);
  const free = ev.players.filter(p => ev.active.includes(p.id) && !placed.has(p.id));
  const freeOf = (sd: 'home' | 'away') => free.filter(p => !p.side || p.side === sd);
  const mine = ev.players.find(p => p.id === me); const iPlaced = !!me && placed.has(me);
  const take = (sd: 'home' | 'away', i: number, k: number) => { let bad = false; act(x => { if (x.rounds.length) return; const mp = x.players.find(p => p.id === me); if (!mp || !setClubSlot(x, sd, i, k, mp.name)) bad = true; }).then(() => { if (bad) alert("Couldn't take that spot — try again."); }); };
  const leave = (sd: 'home' | 'away', i: number, k: number) => act(x => { if (x.rounds.length) return; const t = (sd === 'home' ? x.club!.homeTeams : x.club!.awayTeams)[i]; if (t[k] === me) t[k] = ''; });
  const side = (sd: 'home' | 'away') => <div className="card clubSide" key={sd}><h3>{sd === 'home' ? c.home : c.away}</h3>
    {(sd === 'home' ? c.homeTeams : c.awayTeams).map((t, i) => <div className="clubTeam" key={i}><span className="pairNo">{i + 1}</span>
      {t.map((id, k) => { const label = `${sd === 'home' ? 'Home' : 'Visiting'} team ${i + 1} player ${k + 1}`;
        if (!edit && id && id === me) return <span key={k} className="chip static on mySpot" aria-label={label}>{nm(id)} <button className="ghost small" aria-label="Leave this spot" onClick={() => leave(sd, i, k)}>✕</button></span>;
        if (!edit && !id && mine && !iPlaced && (!mine.side || mine.side === sd)) return <button key={k} className="chip takeSpot" aria-label={'Take ' + label} onClick={() => take(sd, i, k)}>Take this spot</button>;
        return edit ? <input key={k + ':' + id} list={'club-free-' + sd} aria-label={label} defaultValue={nm(id)} placeholder={sd === 'home' ? 'Name' : 'Guest'} maxLength={40}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
          onBlur={e => { const v = e.target.value.trim(); if (v === nm(id)) return; let bad = false; act(x => { if (x.rounds.length) return; if (!setClubSlot(x, sd, i, k, v)) bad = true; }).then(() => { if (bad) alert(v + ' is already on another team.'); }); }} />
          : <span key={k} className={'chip static' + (id ? '' : ' empty')} aria-label={label}>{id ? nm(id) : (sd === 'home' ? 'open' : 'guest')}</span>; })}</div>)}</div>;
  const list = (sd: 'home' | 'away', title: string) => { const xs = free.filter(p => p.side === sd); return xs.length > 0 && <p className={'muted small clubFree clubFree-' + sd}>{title} joined, not on a team yet: <b>{xs.map(p => p.name).join(', ')}</b>{edit ? ' — type a name into a team spot.' : ''}</p>; };
  const other = free.filter(p => !p.side);
  return <div className="clubTeams">{(['home', 'away'] as const).map(sd => <datalist key={sd} id={'club-free-' + sd}>{freeOf(sd).map(p => <option key={p.id} value={p.name} />)}</datalist>)}{side('home')}{side('away')}
    {list('home', c.home)}{list('away', c.away + ' (visitors)')}
    {other.length > 0 && <p className="muted small clubFree">Joined, not on a team yet: <b>{other.map(p => p.name).join(', ')}</b>{edit ? ' — type a name into a team spot.' : ''}</p>}
    {mine && !iPlaced && !edit && <p className="small clubPickHint">Tap “Take this spot” on an open {mine.side === 'away' ? c.away : mine.side === 'home' ? c.home : ''} team spot.</p>}
    <p className="muted small">Empty visitor spots play as guests (not counted in Overall stats).</p></div>;
}
function Standings({ ev, me }: { ev: EventT; me?: string }) {
  const { holder, ic } = useBelt(evClub(ev), evSeason(ev));
  const st = standings(ev); const pod = trophyPodium(ev); const tw = pod.gold; const sw = pod.silver;
  const twIds = new Set(tw.map(t => t.id)); const swIds = new Set(sw.map(t => t.id));
  const pk = Object.fromEntries(pickleCounts(ev).map(p => [p.id, p]));
  const [tc, setTc] = useState<Record<string, { g: number; s: number }>>({});
  useEffect(() => { const c = ev.format === 'club' && ev.club ? ev.club.home : ev.clubName || S.SC; S.statsBoard(c, evSeason(ev)).then(b => setTc(Object.fromEntries(b.filter(x => x.trophies || x.silver).map(x => [x.k, { g: x.trophies || 0, s: x.silver || 0 }])))).catch(() => {}); }, [ev.finished, ev.clubName, ev.format, ev.club, ev.date]);
  const teams = unitSize(ev.format) > 1;
  const life = (name: string) => tc[name.trim().toLowerCase()];
  return <div>
    {ev.addedLater && <PastOwnerBar ev={ev} />}
    {tw.length > 0 && <div className="card trophyWin" role="status"><span aria-hidden="true">🏆</span> {tw.length > 1 ? 'Winners' : 'Winner'}: <b>{tw.map(t => t.name).join(' & ')}</b>{tw.length > 1 ? ' (co-winners)' : ''}</div>}
    {sw.length > 0 && <div className="card silverWin" role="status"><span aria-hidden="true">🥈</span> 2nd place: <b>{sw.map(t => t.name).join(' & ')}</b>{sw.length > 1 ? ' (tie)' : ''}</div>}
    <div className={'lockNote ' + (ev.finished ? 'readOnly' : 'liveNote')} role="note">{ev.noStats ? <>{ev.finished ? 'Final standings' : 'Live'} · not counted in Overall stats, trophies, or pickles</> : ev.finished ? <><Icon n="lock" size={18} /> Final standings · match complete</> : <>Live · updates as scores are entered · counts toward Overall stats once the match ends</>}</div>
    {!ev.noStats && !ev.casual && !ev.finished && <div className="card trophyNote"><span aria-hidden="true">🏆</span> 1st place wins gold, 2nd place wins silver when the game is completed</div>}
    {ev.casual && <div className="card" role="note">Stats only · no crowns</div>}
    {ev.finished && st[0] && !tw.length && !ev.casual && <div className="card champ"><Icon n="medal" /> Top player: {st[0].name} ({st[0].w}W, {st[0].diff > 0 ? '+' : ''}{st[0].diff})</div>}
    {ev.club && <ClubBoard ev={ev} />}
    {teams && !ev.club && <><h3>Teams</h3><table><thead><tr><th>#</th><th>Team</th><th>W</th><th>L</th><th>+/-</th></tr></thead><tbody>{teamStandings(ev).map((t, i) => <tr key={t.id}><td>{i + 1}</td><td>{t.name}</td><td>{t.w}</td><td>{t.l}</td><td>{t.diff}</td></tr>)}</tbody></table><h3>Players</h3></>}
    <table><thead><tr><th>#</th><th>Player</th><th>W</th><th>L</th><th>Win%</th><th>GP</th><th>PF</th><th>PA</th><th>+/-</th></tr></thead>
      <tbody>{st.map((s, i) => <tr key={s.id} className={s.id === me ? 'meRow' : ''}><td>{i + 1}</td><td><Avatar name={ev.players.find(p => p.id === s.id)?.name || s.name} size={22} /> {s.name}<BeltMark since={S.beltSince(holder, s.name, ev.players.find(p => p.id === s.id)?.name, ev.players.find(p => p.id === s.id)?.nick)} /><IcBelt since={S.beltSince(ic, s.name, ev.players.find(p => p.id === s.id)?.name, ev.players.find(p => p.id === s.id)?.nick)} />{twIds.has(s.id) && <span className="trophyBadge" aria-label="gold">🏆</span>}{swIds.has(s.id) && <span className="silverBadge" aria-label="silver">🥈</span>}{pk[s.id]?.n ? <span className="pickleBadge" aria-label={pk[s.id].g === pk[s.id].n ? (pk[s.id].n === 1 ? 'golden pickle' : pk[s.id].n + ' golden pickles') : (pk[s.id].n === 1 ? 'pickle' : pk[s.id].n + ' pickles')}><PickleGlyph golden={pk[s.id].g === pk[s.id].n} />{pk[s.id].n > 1 ? ' x' + pk[s.id].n : ''}</span> : null}<TrophyBadge n={life(s.name)?.g} /><SilverBadge n={life(s.name)?.s} />{s.id.startsWith('sub:') ? <span className="wd subTag">sub</span> : !ev.active.includes(s.id) ? <span className="wd">withdrawn</span> : ''}</td><td>{s.w}</td><td>{s.l}</td><td>{s.gp ? Math.round(100 * s.w / s.gp) + '%' : '–'}</td><td>{s.gp}</td><td>{s.pf}</td><td>{s.pa}</td><td>{s.diff > 0 ? '+' : ''}{s.diff}</td></tr>)}</tbody></table>
    <p className="muted small">Ranked by win %, then point differential, then games played. Playoff games not included. Gold and silver use wins, then point differential.</p>
  </div>;
}

function Manage({ ev, code, act }: { ev: EventT; code: string; act: Act }) {
  const link = gameLink(code);
  const [sharing, setSharing] = useState(false);
  const download = () => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([toCSV(ev)], { type: 'text/csv' })); a.download = ev.name.replace(/\W+/g, '_') + '.csv'; a.click(); };
  const unit = unitSize(ev.format);
  const host = isHost(ev, code);
  return <div>
    <div className="card"><b>Share with players</b><div className="muted small break">{link}</div><div className="row shareRow"><button className="primary" onClick={() => shareGame(ev, code, () => setSharing(true))}>Share game</button></div></div>
    {sharing && <ShareGame ev={ev} code={code} onClose={() => setSharing(false)} />}
    <h2>Players ({ev.active.length} playing)</h2>
    {rosterOpen(ev) && host && <LateRoster ev={ev} act={act} />}
    {rosterOpen(ev) && !host && <><div className="lockNote" role="note"><Icon n="lock" size={18} /> Players can still join with the game link. Only {hostName(ev)} can add or remove someone.</div>
      <div className="chips">{ev.players.filter(p => ev.active.includes(p.id)).map(p => <span key={p.id} className="chip static">{shown(p)}</span>)}</div></>}
    {!rosterOpen(ev) && <div className="lockNote" role="note"><Icon n="lock" size={18} /> Roster locked{ev.format === 'club' ? ' for Club vs Club' : ev.rounds.some(r => r.playoff) ? ' once playoffs start' : ''}. The starter can still sub someone in below.</div>}
    {!rosterOpen(ev) && <div className="chips">{ev.players.filter(p => ev.active.includes(p.id)).map(p => <span key={p.id} className="chip static">{shown(p)}</span>)}</div>}
    <SubIn ev={ev} act={act} host={host} />
    <h2>Settings</h2>
    <div className="lockNote" role="note"><Icon n="lock" size={18} /> Locked: game started</div>
    <div className="card locked"><div className="muted small">Day &amp; time</div><div className="lockedVal">{fmtWhen(ev.date).day} {fmtWhen(ev.date).date} · {fmtWhen(ev.date).time}</div>
      <div className="muted small">Courts · Format</div><div className="lockedVal">{ev.courts} court{ev.courts === 1 ? '' : 's'} ({courtsText(ev)}) · {fmtName(ev.format)}{ev.balanceDupr ? ' · DUPR balanced' : ''}</div>
      {unit > 1 && <><div className="muted small">{unit === 2 ? 'Pairs' : 'Teams'}</div><div className="lockedVal">{ev.teams.filter(t => t.length === unit).map(t => t.map(id => ev.players.find(p => p.id === id)?.name || '?').join(' & ')).join(' · ')}</div></>}</div>
    {host ? <><label>Total rounds</label><Stepper value={ev.totalRounds} min={Math.max(1, ev.rounds.filter(r => !r.playoff).length)} max={60} onChange={n => act(e => { e.totalRounds = n; e.finished = false; })} />
      {!ev.finished && <button className="big danger" onClick={() => confirm('End the event now? Standings are final; unplayed rounds are dropped.') && act(e => endEvent(e))}><Icon n="flag" /> End early</button>}
</>
      : <div className="card hostOnly" role="note"><Icon n="lock" size={18} /> {ev.totalRounds} rounds · only {hostName(ev)} (who started the game) can end it or add rounds.</div>}
    <button className="big" onClick={download}><Icon n="download" /> Export scores (CSV)</button>
    <button className="big" onClick={() => { const code2 = S.newCode(); const copy: EventT = { ...JSON.parse(JSON.stringify(ev)), id: code2, rounds: [], finished: false, date: localISO(), createdAt: Date.now() }; delete copy.plan; delete copy.planKey; delete copy.startedAt; delete copy.startedBy; delete copy.host; S.setOrg(code2); S.saveLocal(code2, copy, true); S.pushRemote(code2, copy).then(() => S.saveLocal(code2, copy, false)).catch(() => {}); go('e/' + code2); }}><Icon n="copy" /> Duplicate as new event</button>
    <button className="big danger" onClick={() => confirm('Remove from this phone? (Others with the link keep it.)') && (S.forget(code), go(''))}>Remove from my list</button>
  </div>;
}

function Lobby({ ev, code, act, refresh, loading }: { ev: EventT; code: string; act: Act; refresh: () => void; loading: boolean }) {
  const { holder, ic } = useBelt(evClub(ev), evSeason(ev));
  const [me, setMeS] = useState(S.getMe(code)); const [ask, setAsk] = useState(false); const [starting, setStarting] = useState(false);
  const [pickC, setPickC] = useState<number[]>([]); const [icFor, setIcFor] = useState('');
  const openStart = () => { setPickC(courtList(ev)); setAsk(true); };
  const start = () => { const cs = pickC.length ? pickC : courtList(ev); setAsk(false); if (starting) return; setStarting(true); const stamp = Date.now();
    // Start once: if someone else already started, startEvent is a no-op on the fresh server copy and the API refuses a second draw.
    act(e => { if (e.rounds.length || !(e.club ? clubReady(e.club) && cs.length === e.club.n : startOk(e.active.length, e.format))) return; e.courts = cs.length; e.courtSet = cs; startEvent(e); e.startedAt = stamp; e.startedBy = me || 'organizer'; if (!e.host) e.host = me || 'organizer'; })
      .then(() => { if (S.localEvent(code)?.startedAt === stamp) S.setOrg(code); setStarting(false); refresh(); }); };
  const pick = (id: string) => { S.setMe(code, id); setMeS(id); if (id) { const e2 = S.localEvent(code) || ev; S.claimPlayer(e2, e2.players.find(x => x.id === id)); } };
  // This phone forgets a name that was removed (by the creator) or dropped elsewhere, so it can join again.
  useEffect(() => { if (me && !loading && !ev.players.some(p => p.id === me)) { S.setMe(code, ''); setMeS(''); } }, [me, loading, ev, code]);
  const joined = ev.players.filter(p => ev.active.includes(p.id));
  const cap = capOf(ev); const full = isFull(ev);
  const club = ev.format === 'club' && ev.club ? ev.club : null;
  const canStart = S.isOrg(code) || (!!me && ev.players.some(p => p.id === me)); const ok = club ? clubReady(club) : startOk(joined.length, ev.format);
  const courtsOk = !club || pickC.length === club.n;
  const org = S.isOrg(code);
  const drop = (id: string, name: string, self: boolean) => { if (!confirm(self ? 'Drop out of this game?' : 'Remove ' + name + ' from this game?')) return;
    act(e => { removePlayer(e, id); }).then(() => { if (self) pick(''); }); };
  const cancelGame = async () => { if (!confirm('Cancel and delete this game for everyone? This can\'t be undone.')) return;
    try { await S.deleteRemote(code); S.forget(code); go(''); } catch (e) { alert(String(e).includes('started') ? 'This game already started and can no longer be cancelled.' : 'Could not cancel (offline?). Try again.'); } };
  const w = fmtWhen(ev.date); const link = gameLink(code);
  const [sharing, setSharing] = useState(false);
  // Rename before the start: the creator's phone or an admin. Saved like any other lobby edit (server bumps the version).
  const canRename = org || !!S.adminKey(); const [renaming, setRenaming] = useState<string | null>(null);
  const saveName = () => { const n = (renaming || '').trim().replace(/\s+/g, ' ').slice(0, 60); setRenaming(null); if (!n || n === ev.name) return; act(e => { if (!e.rounds.length) e.name = n; }); };
  return <div className="page">
    <header className="gameBar"><button className="ghost" onClick={() => go('')} aria-label="Back">‹</button><h1 title={ev.name}>{ev.name}</h1>
      <button className="ghost hdrShare" onClick={() => shareGame(ev, code, () => setSharing(true))} aria-label="Share game"><ShareIcon /></button>
      <button className="ghost refresh" onClick={refresh} aria-label="Refresh">{loading ? '…' : <Icon n="refresh" size={22} />}</button></header>
    {canRename && (renaming === null ? <button className="ghost small editName" onClick={() => setRenaming(ev.name)}>Edit name</button>
      : <div className="card nameEdit"><label htmlFor="lobby-name">Game name</label><input id="lobby-name" autoFocus maxLength={60} value={renaming} onChange={e => setRenaming(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') setRenaming(null); }} />
        <div className="row"><button className="primary" disabled={!renaming.trim()} onClick={saveName}>Save name</button><button className="ghost" onClick={() => setRenaming(null)}>Cancel</button></div></div>)}
    <div className="card lobbyWhen"><div className="when"><div className="wday">{w.day.slice(0, 3)}</div><div className="wdate">{w.date}</div></div><div><b>{w.day} · {w.time}</b><div className="muted">{ev.place || 'Place TBA'}</div><div className="muted small">{ev.courts} courts ({courtsText(ev)}) · {ev.totalRounds} rounds{cap ? ` · max ${cap} players` : ''}</div></div></div>
    <div className="lobbyStatus"><span className="pulse" aria-hidden="true" /> {full ? 'Full' : 'Signing up'} · <b>{joined.length} joined</b>{cap ? <span className="muted"> · {cap} max</span> : null}</div>
    {canEditSetup(!!ev.rounds.length, org, !!S.adminKey()) && !club && <div className="card maxEdit"><div className="muted small" id="lobby-max-l">Max players</div>
      <div className="row maxRow" role="radiogroup" aria-labelledby="lobby-max-l">{CAPS.map(c => <button key={c} type="button" role="radio" aria-checked={cap === c} disabled={c < joined.length} className={'chip maxChip ' + (cap === c ? 'on' : '')}
        onClick={() => cap !== c && act(e => { if (!e.rounds.length && c >= new Set(e.active).size) e.maxPlayers = c; })}>{c}</button>)}</div>
      <label id="lobby-rounds-l">Rounds</label>
      <Stepper value={ev.totalRounds} min={1} max={40} onChange={n => act(e => { if (!e.rounds.length) e.totalRounds = n; })} />
      {!cap && <div className="muted small">No limit set</div>}</div>}
    {canStart && <button className="big primary huge" disabled={starting || !ok} onClick={() => ok && openStart()}><Icon n="play" /> {starting ? 'Starting…' : 'Start game'}</button>}
    {canStart && !ok && <p className="startNeed" role="status">{club ? 'Fill every home team spot to start (empty visitor spots play as guests)' : startBlock(joined.length, ev.format)}</p>}
    {club && <ClubTeams ev={ev} act={act} edit={org} me={me} />}
    {!me && full && <FullCard ev={ev} onPick={pick} />}
    {!me && !full && <JoinForm ev={ev} onJoin={(p, fromMemory) => { const done = act(e => { if (e.rounds.length || nameTaken(e, p.name) || isFull(e)) return; e.players.push(p); e.active.push(p.id); }); return done.then(() => { const cur = S.localEvent(code); if (cur?.players.some(x => x.id === p.id)) { pick(p.id); return; } const same = fromMemory ? cur?.players.find(x => cur.active.includes(x.id) && normName(x.name) === normName(p.name)) : undefined; if (same) { pick(same.id); return; } if (cur && isFull(cur)) alert('Game is full. All ' + capOf(cur) + ' spots are taken. If someone drops out, a spot opens up.'); else if (cur?.rounds.length) refresh(); else alert('Someone named "' + p.name.trim() + '" is already in this game. If that\'s you, tap your name below; otherwise add a last initial.'); }); }} onPick={pick} />}
    {me && ev.players.some(p => p.id === me) && <div className="card youIn"><Icon n="checkCircle" /> You're in as <b>{shown(ev.players.find(p => p.id === me))}</b> <button className="ghost small" onClick={() => pick('')}>Not you?</button> <button className="ghost small" onClick={() => setIcFor(ev.players.find(p => p.id === me)!.name)}>Set icon</button> <button className="ghost small" onClick={() => { const cur = ev.players.find(p => p.id === me); const v = prompt('Nickname for this game (shown on the board; stats stay under ' + (cur?.name || 'your name') + '). Leave blank for none.', cur?.nick || ''); if (v === null) return; const nk = v.trim().replace(/\s+/g, ' ').slice(0, 24); act(e => { const x = e.players.find(p => p.id === me); if (!x) return; if (nk && normName(nk) !== normName(x.name)) x.nick = nk; else delete x.nick; }); }}>Nickname</button></div>}
    {icFor && <IconEditor name={icFor} onClose={() => setIcFor('')} />}
    {unitSize(ev.format) === 2 && canStart && <PairBuilder ev={ev} act={act} />}
    <h2>Players ({joined.length})</h2>
    <ul className="lobbyList">{joined.map(p => <li key={p.id} className={'lobbyRow' + (p.id === me ? ' on' : '')}><span className="grow"><Avatar name={p.name} /> {shown(p)}<BeltMark since={S.beltSince(holder, shown(p), p.name, p.nick)} /><IcBelt since={S.beltSince(ic, shown(p), p.name, p.nick)} />{p.id === me && <span className="tag">You</span>}</span>
      {p.id === me ? <button className="ghost small danger dropBtn" onClick={() => drop(p.id, p.name, true)}>Drop out</button>
        : org && <button className="ghost small danger" aria-label={'Remove ' + p.name} onClick={() => drop(p.id, p.name, false)}>✕</button>}</li>)}</ul>
    {joined.length === 0 && <p className="muted">No one yet — share the link.</p>}
    {org && <button className="big danger cancelGame" onClick={cancelGame}>Cancel game</button>}
    <div className="row shareRow"><button className="big primary shareBig" onClick={() => shareGame(ev, code, () => setSharing(true))}>Share game</button></div>
    {sharing && <ShareGame ev={ev} code={code} onClose={() => setSharing(false)} />}
    {ask && <div className="sheetBg" onClick={() => setAsk(false)}><div className="sheet" role="alertdialog" aria-modal="true" aria-labelledby="st-t" onClick={e => e.stopPropagation()}>
      <h2 id="st-t">{club ? `Start ${club.home} vs ${club.away}?` : `Start with ${joined.length} player${joined.length === 1 ? '' : 's'}?`}</h2>
      <CourtPicker id="start-courts-l" value={pickC} onChange={setPickC} />
      {club && (() => { const pl = new Set([...club.homeTeams.flat(), ...club.awayTeams.flat()]); const un = joined.filter(p => !pl.has(p.id)); return un.length > 0 && <p className="warn startUnplaced" role="status">Not on a team (won't play): {un.map(p => p.name).join(', ')}</p>; })()}
      {club ? <p className={'startCourts' + (courtsOk ? '' : ' warn')} role="status">Pick exactly {club.n} court{club.n === 1 ? '' : 's'} — one per home team (picked {pickC.length})</p> : (() => { const out = Math.max(0, joined.length - Math.min(pickC.length, Math.floor(joined.length / 4)) * 4); return <p className="startCourts" role="status">{Math.min(pickC.length, Math.floor(joined.length / 4))} game{Math.min(pickC.length, Math.floor(joined.length / 4)) === 1 ? '' : 's'} per round on Court{pickC.length === 1 ? '' : 's'} {courtsText({ courts: pickC.length, courtSet: pickC })}{out ? ` · ${out} sit out each round` : ''}</p>; })()}
      <p>The whole schedule is drawn now from everyone who has joined{joined.length % 4 ? ` — with ${joined.length} players, sit-outs rotate evenly` : ''}. Courts are locked once you start. After the start, players can still join from the link and you can add or remove people: this round stays, and later rounds are redrawn (sit-outs rotate when the count is not a multiple of 4). Only you can end the game or add rounds. Anyone playing can enter scores.</p>
      <button className="big primary" disabled={starting || !ok || !courtsOk} onClick={start}>Start game</button>
      <button className="big" onClick={() => setAsk(false)}>Keep waiting</button></div></div>}
  </div>;
}

function useIcons() { const [, f] = useState(0); useEffect(() => { const u = S.onIcons(() => f(x => x + 1)); S.loadIcons(); return u; }, []); return S.iconsNow(); }
function Avatar({ name, size = 26 }: { name: string; size?: number }) {
  const ic = useIcons()[S.iconKey(name)]; const st = { width: size, height: size, minWidth: size, fontSize: Math.round(size * (name.length ? 0.42 : 0.6)), whiteSpace: 'nowrap' as const, overflow: 'hidden' };
  const ini = name.trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase();
  if (ic?.photo) return <img className="av" style={st} src={S.photoUrl(S.iconKey(name), ic.v)} alt="" aria-hidden="true" data-icon="photo" loading="lazy" />;
  if (ic?.icon && S.ICONS[ic.icon]) return <span className="av avIcon" style={st} aria-hidden="true" data-icon={ic.icon} data-g={S.ICONS[ic.icon]} />;
  return <span className="av avInit" style={st} aria-hidden="true" data-icon="none" data-g={ini} />;
}
/** Resize/crop to a 256px square JPEG on the phone before upload. */
async function toPhoto(f: File): Promise<string> {
  const img = await createImageBitmap(f); const c = document.createElement('canvas'); c.width = c.height = 256;
  const sz = Math.min(img.width, img.height); c.getContext('2d')!.drawImage(img, (img.width - sz) / 2, (img.height - sz) / 2, sz, sz, 0, 0, 256, 256);
  for (const qy of [0.82, 0.7, 0.55, 0.4]) { const d = c.toDataURL('image/jpeg', qy); if (d.length <= 110000) return d; }
  throw new Error('too big');
}
function IconEditor({ name, onClose }: { name: string; onClose: () => void }) {
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const save = async (v: { icon?: string; photo?: string }) => { setBusy(true); setMsg(''); const r = await S.setIcon(name, v); setBusy(false);
    if (r === 'ok') onClose(); else setMsg(r === 'notOwner' ? `${name}'s icon was set on another phone. Only that phone (or the club admin) can change it.` : "Couldn't save (offline?). Try again."); };
  return <div className="sheetBg" onClick={onClose}><div className="sheet" role="dialog" aria-modal="true" aria-labelledby="ic-t" onClick={e => e.stopPropagation()}>
    <h2 id="ic-t"><Avatar name={name} size={40} /> Icon for {name}</h2>
    <p className="muted small">The first phone to set this name's icon owns it; only that phone can change it later.</p>
    <div className="iconGrid">{Object.entries(S.ICONS).map(([id, g]) => <button key={id} type="button" className="chip iconPick" aria-label={'Icon ' + id} disabled={busy} onClick={() => save({ icon: id })}>{g}</button>)}</div>
    <div className="row photoBtns">{([['Take photo', true], ['Choose photo', false]] as const).map(([l, cam]) => <label key={l} className="big uploadBtn">{cam ? '📷 ' : '🖼️ '}{l}<input type="file" accept="image/*" {...(cam ? { capture: 'user' as const } : {})} aria-label={l} hidden disabled={busy} onChange={async e => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; try { await save({ photo: await toPhoto(f) }); } catch { setMsg("That photo couldn't be used. Try another."); } }} /></label>)}</div>
    {msg && <p className="warn" role="alert">{msg}</p>}
    {S.adminKey() && <button className="big danger" onClick={async () => { await S.resetIcon(name); onClose(); }}>Reset icon (admin)</button>}
    <button className="big" onClick={onClose}>Close</button></div></div>;
}
function AdminKey({ onChange }: { onChange?: (on: boolean) => void }) {
  const [on, setOn] = useState(!!S.adminKey());
  const set = (v: boolean) => { setOn(v); onChange?.(v); };
  return <button className="ghost small adminBtn" onClick={async () => { if (on) { if (confirm('Turn off club admin on this phone?')) { localStorage.removeItem('pb:admin'); set(false); } return; }
    const k = prompt('Club admin key'); if (!k) return; if (await S.checkAdmin(k.trim())) { localStorage.setItem('pb:admin', k.trim()); set(true); } else alert('That key is not valid.'); }}>{on ? 'Club admin: on' : 'Club admin'}</button>;
}
function PossibleDupes({ onMerged, club = S.SC }: { onMerged: () => void; club?: string }) {
  const [pairs, setPairs] = useState<S.Dupe[] | null>(null); const [msg, setMsg] = useState('');
  useEffect(() => { S.nameDupes().then(setPairs).catch(() => setPairs([])); }, []);
  if (!pairs?.length) return null;
  const merge = async (d: S.Dupe) => {
    const plan = await S.mergeNames([d.a, d.b], false, club);
    if (plan.error || !plan.kept) { setMsg(plan.error || "Couldn't check those names."); return; }
    if (!confirm(`Merge ${d.a} and ${d.b} into ${plan.kept}?\n\n${plan.why}\n\nGames already played stay under that name.`)) return;
    const done = await S.mergeNames([d.a, d.b], true, club);
    if (done.error || !done.ok) { setMsg(done.error || "Couldn't merge those names."); return; }
    setMsg(`Merged into ${done.kept}.`); onMerged(); setPairs(await S.nameDupes());
  };
  return <div className="card dupes"><h2>Possible duplicates</h2>
    <p className="muted small">These names look like the same player in one club. A name with no tag is Stone Creek. (FC) is Franco's and is never paired with Stone Creek. Merge keeps the name they entered on Join. Nothing changes until you confirm.</p>
    {pairs.map(d => <div key={d.a + '\n' + d.b} className="dupeRow"><span className="grow"><b>{d.a}</b> and <b>{d.b}</b> <span className="muted small">{whyText[d.why as AliasWhy] || d.why}. Will keep {d.kept}.</span></span>
      <button className="primary" onClick={() => merge(d)}>Merge</button></div>)}
    {msg && <p role="status">{msg}</p>}</div>;
}
/** Club admin: merge any two players (stats combined, history kept, old spelling becomes a nickname), add or remove nicknames, rename a player. One club at a time. */
function PlayerTools({ club, names, onChanged }: { club: string; names: string[]; onChanged: () => void }) {
  const sorted = useMemo(() => [...new Set(names)].sort((a, b) => a.localeCompare(b)), [names]);
  const [a, setA] = useState(''); const [b, setB] = useState(''); const [who, setWho] = useState(''); const [nick, setNick] = useState(''); const [to, setTo] = useState('');
  const [people, setPeople] = useState<{ name: string; aliases: string[]; nick?: string | null }[]>([]); const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false);
  const reload = useCallback(() => { S.listPeople(club).then(setPeople).catch(() => {}); }, [club]);
  useEffect(() => { reload(); }, [reload]);
  const nicks = people.find(p => normName(p.name) === normName(who))?.aliases || [];
  const shownNick = people.find(p => normName(p.name) === normName(who))?.nick || ''; const [dn, setDn] = useState('');
  const run = async (f: () => Promise<string>) => { if (busy) return; setBusy(true); try { setMsg(await f()); } finally { setBusy(false); } reload(); onChanged(); };
  const merge = () => run(async () => {
    const plan = await S.mergeNames([a, b], false, club);
    if (plan.error || !plan.kept) return plan.error === 'different club' ? 'Those two are in different clubs.' : plan.error || "Couldn't check those names.";
    if (!confirm(`Merge ${a} and ${b} into ${plan.kept}?\n\nTheir games and stats are combined. Nothing is deleted, and the other spelling becomes a nickname.`)) return '';
    const done = await S.mergeNames([a, b], true, club);
    if (done.error || !done.ok) return done.error === 'played together' ? `${a} and ${b} played in the same match, so they're two people.` : done.error || "Couldn't merge.";
    setA(''); setB(''); return `Merged into ${done.kept}.`;
  });
  const addNick = (remove?: string) => run(async () => {
    const r = await S.setPlayerAlias(club, who, remove || nick, !!remove);
    if (r.error === 'is a player') return `${r.name} is a player with their own stats. Use Merge instead.`;
    if (r.error === 'used by') return `That nickname is already ${r.name}'s.`;
    if (r.error) return "Couldn't save the nickname.";
    setNick(''); return remove ? `Removed "${remove}".` : `Saved. Signing up as "${nick.trim()}" now joins as ${r.name}.`;
  });
  const rename = () => run(async () => {
    const r = await S.renamePlayer(club, to, who);
    if (r.error === 'taken') return `${r.name} is already a player. Use Merge instead.`;
    if (r.error === 'live game') return `${who} is in a game being played right now. Rename after it ends.`;
    if (r.error) return "Couldn't rename.";
    const old = who; setWho(r.name || to); setTo(''); return `Renamed ${old} to ${r.name}. "${old}" stays as a nickname.`;
  });
  return <div className="card playerTools"><h2>Players and nicknames</h2>
    <p className="muted small">{club}. A phone that joined before always signs up as its player. Nicknames turn into the player's name when someone signs up with them.</p>
    <h3>Merge two players</h3>
    <select aria-label="First player" value={a} onChange={e => setA(e.target.value)}><option value="">Pick a player</option>{sorted.map(n => <option key={n}>{n}</option>)}</select>
    <select aria-label="Second player" value={b} onChange={e => setB(e.target.value)}><option value="">Pick the duplicate</option>{sorted.filter(n => n !== a).map(n => <option key={n}>{n}</option>)}</select>
    <button className="primary" disabled={busy || !a || !b || a === b} onClick={merge}>Merge</button>
    <h3>Nicknames</h3>
    <select aria-label="Player" value={who} onChange={e => { setWho(e.target.value); setMsg(''); }}><option value="">Pick a player</option>{sorted.map(n => <option key={n}>{n}</option>)}</select>
    {who && <>
      <div className="aliasRow">{nicks.length ? nicks.map(x => <span key={x} className="chip static">{x} <button className="ghost small danger" aria-label={'Remove nickname ' + x} onClick={() => addNick(x)}>✕</button></span>) : <span className="muted small">No nicknames yet.</span>}</div>
      <input aria-label="New nickname" placeholder="Nickname, e.g. Totsy" maxLength={40} value={nick} onChange={e => setNick(e.target.value)} onKeyDown={e => e.key === 'Enter' && nick.trim() && addNick()} />
      <button className="primary" disabled={busy || !nick.trim()} onClick={() => addNick()}>Add nickname</button>
      <p className="muted small">Board name: <b>{shownNick || who}</b>{shownNick ? ` (stats stay under ${who})` : ''}</p>
      <input aria-label="Board nickname" placeholder="Board nickname (blank = real name)" maxLength={24} value={dn} onChange={e => setDn(e.target.value)} />
      <button disabled={busy} onClick={() => run(async () => { const r = await S.setNickname(club, dn, who); if (r.error === 'taken') return `${r.name} already uses that name.`; if (r.error) return "Couldn't save."; setDn(''); return r.nick ? `${who} now shows as ${r.nick}. Stats stay under ${who}.` : `${who} shows by name again.`; })}>Save board nickname</button>
      <input aria-label="Rename player" placeholder={'Rename ' + who} maxLength={40} value={to} onChange={e => setTo(e.target.value)} />
      <button disabled={busy || !to.trim()} onClick={rename}>Rename everywhere</button></>}
    {msg && <p role="status">{msg}</p>}</div>;
}
function CountMark({ kind, n, golden }: { kind: 'gold' | 'silver' | 'pickle'; n: number; golden?: number }) {
  if (!n) return null;
  const gold = kind === 'pickle' && !!golden && golden === n;
  const icon = kind === 'gold' ? '🏆' : kind === 'silver' ? '🥈' : null;
  const cls = kind === 'gold' ? 'trophyCount' : kind === 'silver' ? 'silverCount' : 'pickleCount';
  const word = kind === 'pickle' ? (gold ? 'golden pickle' : 'pickle') : kind + ' trophy';
  const tail = ' x' + n;
  const body = icon != null ? icon + tail : gold ? <span className="gPickleLine"><PickleGlyph golden />{tail}</span> : '🥒' + tail;
  return <span className={cls} aria-label={n + ' ' + word + (n === 1 ? '' : 's')}>{body}</span>;
}
/** First name plus the last initial, used only when the full name cannot fit on one line. */
function shortName(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length < 2) return name;
  return parts[0] + ' ' + parts[parts.length - 1].charAt(0).toUpperCase() + '.';
}
/** Full name, then a smaller size, then "First L." Never clips a word with an ellipsis. */
function FitName({ name }: { name: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [view, setView] = useState({ text: name, small: false });
  useLayoutEffect(() => {
    const el = ref.current; const parent = el?.parentElement; if (!el || !parent) return;
    let w = parent.clientWidth;
    const ro = new ResizeObserver(() => { const nw = parent.clientWidth; if (nw !== w) { w = nw; setView({ text: name, small: false }); } });
    ro.observe(parent);
    return () => ro.disconnect();
  }, [name]);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const fits = () => el.scrollWidth <= el.clientWidth + 1;
    const short = shortName(name);
    if (fits()) return;
    if (view.text === name && !view.small) { setView({ text: name, small: true }); return; }
    if (view.text === name && view.small && short !== name) { setView({ text: short, small: false }); return; }
    if (view.text !== name && !view.small) { setView({ text: short, small: true }); return; }
    if (view.text !== name && view.text !== short) setView({ text: name, small: false });
  }, [name, view]);
  return <span ref={ref} className={'lbName' + (view.small ? ' sm' : '')} title={view.text === name ? undefined : name}>{view.text}</span>;
}
/** One compact line: rank, name, W-L, win %, +/-, then only the awards they have. */
function LeaderList({ rows, mode, holder, ic }: { rows: S.Stat[]; mode: 'players' | 'trophies'; holder?: S.BeltHolder | null; ic?: S.BeltHolder | null }) {
  const players = mode === 'players';
  return <ol className={'lb board' + (players ? '' : ' trophyBoard')}>
    <li className="lbSlot"><div className="lbHead" aria-hidden="true">
      <span>#</span><span className="lbHName">Player</span>
      {players ? <><span>W-L</span><span>Win%</span><span>GP</span><span>+/-</span><span className="lbHAw">Awards</span></> : <><span>Gold</span><span>Silver</span></>}
    </div></li>
    {rows.map((b, i) => {
      const pct = b.games ? Math.round(100 * b.wins / b.games) + '%' : '–';
      const since = S.beltSince(holder || null, b.name, b.nick, b.k);
      return <li key={b.k} className="lbSlot"><button type="button" className="lbRow" onClick={() => go('stats/' + encodeURIComponent(b.k))}>
        <span className="lbRank">{i + 1}</span>
        <span className="lbWho"><FitName name={b.nick ? (S.adminKey() ? `${b.nick} (${b.name})` : b.nick) : b.name} /><BeltMark since={since} /><LbIc since={S.beltSince(ic || null, b.name, b.nick, b.k)} /></span>
        {players && <span className="lbWl" aria-label={b.wins + ' wins, ' + b.losses + ' losses'}>{b.wins}-{b.losses}</span>}
        {players && <span className="lbPct">{pct}</span>}
        {players && <span className="lbGp" aria-label={b.games + ' games played'}>{b.games}</span>}
        {players && <span className="lbDiff">{(b.diff > 0 ? '+' : '') + b.diff}</span>}
        {players
          ? <span className="lbAw"><CountMark kind="gold" n={b.trophies || 0} /><CountMark kind="silver" n={b.silver || 0} /><CountMark kind="pickle" n={b.pickles || 0} golden={b.golden} /></span>
          : <><span className="lbAw"><CountMark kind="gold" n={b.trophies || 0} /></span><span className="lbAw"><CountMark kind="silver" n={b.silver || 0} /></span></>}
      </button></li>;
    })}
  </ol>;
}
function Stats({ name: requestedName }: { name?: string }) {
  const [board, setBoard] = useState<S.Stat[] | null>(null); const [hist, setHist] = useState<S.StatMatch[] | null>(null); const [err, setErr] = useState(false);
  const [tro, setTro] = useState<S.Trophy[]>([]); const [editIc, setEditIc] = useState(false); const [club, setClub] = useClubView();
  const name = requestedName ? S.stoneCreekStatsName(requestedName, club) : requestedName;
  const [season, setSeason] = useSeasonView();
  const [admin, setAdmin] = useState(!!S.adminKey());
  const isSC = S.isStoneCreek(club);
  const activeSeason = isSC ? season : undefined;
  const { holder, ic } = useBelt(club, activeSeason);
  useEffect(() => { setErr(false); setBoard(null); if (name) { setHist(null); setTro([]); S.statsPlayer(name, club, activeSeason).then(setHist).catch(() => setErr(true)); S.playerTrophies(name, club, activeSeason).then(setTro).catch(() => {}); } S.statsBoard(club, activeSeason).then(b => setBoard(rankBoard(b))).catch(() => setErr(true)); }, [name, club, activeSeason]);
  const picker = <><ClubSelect id="stats-club" label="Club" value={club} onChange={setClub} />{isSC && <div className="row statTabs" role="tablist" aria-label="Season">{S.SEASONS.map(yr => <button key={yr} type="button" role="tab" aria-selected={season === yr} className={'chip ' + (season === yr ? 'on' : '')} onClick={() => setSeason(yr)}>{yr === '2026' ? '2026 (Final)' : '2027'}</button>)}</div>}</>;
  const [tab, setTab] = useState<'players' | 'trophies'>('players');
  if (name) { const k = name.toLowerCase(); const st = board?.find(b => b.k === k);
    return <div className="page"><Header title={st?.nick || st?.name || name} back="stats" />{st?.nick && <p className="muted small realName">Stats under {st.name}</p>}
      <div className="row playerHead"><Avatar name={st?.name || name} size={64} /><BeltMark since={S.beltSince(holder, st?.name, st?.nick, name)} /><IcBelt since={S.beltSince(ic, st?.name, st?.nick, name)} /><TrophyBadge n={tro.filter(t => t.place !== 'silver').length} big /><SilverBadge n={tro.filter(t => t.place === 'silver').length} big /><PickleBadge n={st?.pickles} golden={hist ? hist.reduce((n, m) => { const onA = m.an.some(x => x.toLowerCase() === k); const pf = onA ? m.sa : m.sb, pa = onA ? m.sb : m.sa; return n + (pf === 0 && pa > 0 && isGoldenId(m.id, m.golden) ? 1 : 0); }, 0) : st?.golden} big /><button className="ghost small" onClick={() => setEditIc(true)}>Change icon</button></div>
      {picker}
      <div className="card trophyCase" aria-label="Trophy case"><div className="row between"><h2>Trophy case</h2><span className="row" style={{ gap: '.35rem' }}><span className="trophyCount big">🏆 x{tro.filter(t => t.place !== 'silver').length}</span><SilverBadge n={tro.filter(t => t.place === 'silver').length} big /></span></div>
        {tro.length ? <ul className="trophyList">{tro.map(t => <li key={t.code + (t.place || 'gold')} className="trophyItem"><span aria-hidden="true">{t.place === 'silver' ? '🥈' : '🏆'}</span><span className="trophyItemBody"><b>{t.ev_name}</b><span className="muted small">{t.place === 'silver' ? '2nd' : '1st'} · {fmtWhen(t.date).date} · {fmtWhen(t.date).day}</span></span></li>)}</ul>
          : <p className="muted small">No trophies yet{club !== S.SC ? ' for ' + club : ''} — finish a tracked game in 1st or 2nd.</p>}</div>
      {editIc && <IconEditor name={st?.name || name} onClose={() => setEditIc(false)} />}
      {st && <div className="statGrid">{([['Games', st.games], ['Wins', st.wins], ['Losses', st.losses], ['Win %', st.games ? Math.round(100 * st.wins / st.games) + '%' : '–'], ['Pts for', st.pf], ['Pts against', st.pa], ['+/-', (st.diff > 0 ? '+' : '') + st.diff], ['Events', st.events], ['Gold', st.trophies || 0], ['Silver', st.silver || 0], ['Pickles', st.pickles || 0]] as [string, string | number][]).map(([l, v]) => <div key={l} className="stat"><div className="sv">{v}</div><div className="sl">{l}</div></div>)}</div>}
      <h2>Match history</h2>{err && <p className="warn">Couldn't load stats (offline?).</p>}{!hist && !err && <p className="muted">Loading…</p>}
      {hist?.length === 0 && <p className="muted">No scored games yet.</p>}
      {hist?.map(m => { const onA = m.an.some(x => x.toLowerCase() === k); const mine = onA ? m.an : m.bn, opp = onA ? m.bn : m.an; const pf = onA ? m.sa : m.sb, pa = onA ? m.sb : m.sa; const won = pf > pa; const d = fmtWhen(m.date); const pickled = pf === 0 && pa > 0; const gold = pickled && isGoldenId(m.id, m.golden);
        return <div key={m.id} className="card hist"><div className={'res ' + (won ? 'w' : 'l')}>{won ? 'W' : 'L'}</div><div className="grow"><div className="small muted">{d.date} · {m.ev_name}</div>
          <div>with <b>{mine.filter(x => x.toLowerCase() !== k).join(' & ') || '—'}</b></div><div>vs <b>{opp.join(' & ')}</b></div></div><div className="hScore">{pf}–{pa}{pickled && <span className="pickleBadge" aria-label={gold ? 'golden pickle' : 'pickle'}><PickleGlyph golden={gold} /></span>}</div></div>; })}
    </div>; }
  return <div className="page"><Header title="Overall stats" back="" />
    {picker}
    {err && <p className="warn">Couldn't load stats (offline?).</p>}{!board && !err && <p className="muted">Loading…</p>}
    {board?.length === 0 && <div className="card empty"><b>No scored games yet</b><p className="muted">Results are added when a match is completed.</p></div>}
    <div className="row statTabs" role="tablist">{(['players', 'trophies'] as const).map(t => <button key={t} role="tab" aria-selected={tab === t} className={'chip ' + (tab === t ? 'on' : '')} onClick={() => setTab(t)}>{t === 'players' ? 'Players' : '🏆 Trophies'}</button>)}</div>
    {board && tab === 'trophies' && (() => { const tb = board.filter(b => b.trophies || b.silver).sort((a, b) => (b.trophies || 0) - (a.trophies || 0) || (b.silver || 0) - (a.silver || 0) || b.wins - a.wins); return tb.length ? <LeaderList rows={tb} mode="trophies" holder={holder} ic={ic} />
      : <div className="card empty"><b>No trophies yet{club !== S.SC ? ' for ' + club : ''}</b><p className="muted">Finish a tracked game. 1st place wins gold and 2nd place wins silver.</p></div>; })()}
    {board && board.length > 0 && tab === 'players' && <LeaderList rows={board} mode="players" holder={holder} ic={ic} />}
    {board && board.length > 0 && tab === 'players' && <p className="muted small">Ranked by win %, then point differential, then games played.</p>}
    <p className="muted small">Completed matches only (in-progress matches count once their host ends them). Matched by name, not case-sensitive.</p>
    {admin && <PossibleDupes club={club} onMerged={() => { S.statsBoard(club, activeSeason).then(b => setBoard(rankBoard(b))).catch(() => {}); }} />}
    {admin && board && <PlayerTools club={club} names={board.map(b => b.name)} onChanged={() => { S.statsBoard(club, activeSeason).then(b => setBoard(rankBoard(b))).catch(() => {}); }} />}
    <AdminKey onChange={setAdmin} />
  </div>;
}

/** Organizer sets the pairs (Mixed Doubles / Set Partners): tap two players to pair them. Unpaired players are auto-paired at start. */
function PairBuilder({ ev, act }: { ev: EventT; act: Act }) {
  const [first, setFirst] = useState('');
  const nm = (id: string) => shown(ev.players.find(p => p.id === id)) || '?';
  const pairs = (ev.teams || []).filter(t => t.length === 2 && t.every(p => ev.active.includes(p)));
  const paired = new Set(pairs.flat()); const free = ev.players.filter(p => ev.active.includes(p.id) && !paired.has(p.id));
  const tap = (id: string) => { if (!first) return setFirst(id); if (first === id) return setFirst(''); const a = first; setFirst(''); act(e => { e.teams = [...(e.teams || []).filter(t => !t.includes(a) && !t.includes(id)), [a, id]]; }); };
  return <div className="card pairs"><b>Pairs ({pairs.length})</b>
    <p className="muted small">{first ? `Now tap ${nm(first)}'s partner.` : 'Tap two players to pair them. Anyone left unpaired is paired automatically when the game starts.'}</p>
    {pairs.map((t, i) => <div key={t.join()} className="pairRow"><span className="pairNo">{i + 1}</span><span className="grow pairNames">{nm(t[0])} &amp; {nm(t[1])}</span>
      <button className="ghost small" aria-label={'Unpair ' + nm(t[0]) + ' and ' + nm(t[1])} onClick={() => act(e => { e.teams = (e.teams || []).filter(x => x.join() !== t.join()); })}>✕</button></div>)}
    {free.length > 0 && <div className="chips">{free.map(p => <button key={p.id} className={'chip ' + (first === p.id ? 'on' : '')} onClick={() => tap(p.id)}>{shown(p)}</button>)}</div>}
  </div>;
}

const ShareIcon = () => <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v12" /><path d="M7 8l5-5 5 5" /><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></svg>;
/** Native share sheet with just the link; fallback is a simple Copy link sheet. */
async function shareGame(_ev: EventT, code: string, fallback: () => void) {
  const url = gameLink(code);
  if (navigator.share) { try { await navigator.share({ url }); return; } catch (e) { if ((e as Error)?.name === 'AbortError') return; } }
  fallback();
}
function ShareGame({ code, onClose }: { ev?: EventT; code: string; onClose: () => void }) {
  const url = gameLink(code); const [copied, setCopied] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(url); } catch { const t = document.createElement('textarea'); t.value = url; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); } setCopied(true); };
  return <div className="sheetBg" onClick={onClose}><div className="sheet shareSheet" role="dialog" aria-modal="true" aria-labelledby="sh-t" onClick={e => e.stopPropagation()}>
    <h2 id="sh-t">Share game</h2>
    <p className="muted small shareCode">Code {code}</p>
    <div className="linkBox" data-testid="share-link">{url}</div>
    <button className="big primary" onClick={copy}>{copied ? 'Link copied' : <><Icon n="copy" /> Copy link</>}</button>
    <button className="big" onClick={onClose}>Done</button>
  </div></div>;
}

/** Shown when a visitor opens a started game they are not in: join for the next round, or tap a name if they are already in. */
function LateJoin({ ev, code, act, onPick, onJoined }: { ev: EventT; code: string; act: Act; onPick: (id: string) => void; onJoined: (id: string) => void }) {
  return <div className="page"><Header title={ev.name} back="" />
    <p className="muted small">This game has started. Joining puts you in from the next round — the round on court now stays as it is.</p>
    <JoinForm ev={ev} onPick={onPick} onJoin={(p, fromMemory) => {
      let added = false;
      const done = act(e => { added = addActivePlayer(e, p); });
      return done.then(() => {
        const cur = S.localEvent(code);
        if (added && cur?.players.some(x => x.id === p.id)) { onJoined(p.id); return; }
        const same = fromMemory ? cur?.players.find(x => cur.active.includes(x.id) && normName(x.name) === normName(p.name)) : undefined;
        if (same) { onJoined(same.id); return; }
        if (cur && isFull(cur)) alert('Game is full. All ' + capOf(cur) + ' spots are taken. If someone drops out, or the host raises the max, a spot opens up.');
        else alert(cur?.rounds.some(r => r.playoff) ? 'Playoffs have started, so no one new can be added.' : 'Could not join. If that name is already in the game, tap it below.');
      });
    }} />
  </div>;
}
function LateRoster({ ev, act }: { ev: EventT; act: Act }) {
  const [name, setName] = useState('');
  const [known, setKnown] = useState<string[]>([]);
  useEffect(() => { S.knownPlayerNames([ev.clubName || S.SC, ev.club?.home || '', ev.club?.away || ''].filter(Boolean)).then(setKnown).catch(() => {}); }, [ev.clubName, ev.club?.home, ev.club?.away]);
  const cap = capOf(ev); const n = new Set(ev.active).size;
  const guess = suggestName(name, known);
  const add = () => { const nm = name.trim().replace(/\s+/g, ' '); if (!nm) return; setName(''); act(e => { if (!addActivePlayer(e, { id: S.uid(), name: nm, src: 'host' })) return; }); };
  const drop = (id: string, who: string) => { if (!confirm('Remove ' + who + ' from the next round on? This round stays, and games they already played still count.')) return; act(e => { dropPlayer(e, id, { when: 'next' }); }); };
  return <div className="card lateRoster">
    <p className="muted small">Add or remove players. This round stays. From the next round, matchups and sit-outs are redrawn. Games already played still count.</p>
    {cap > 0 && <div className="maxEdit"><div className="muted small" id="live-max-l">Max players</div>
      <div className="row maxRow" role="radiogroup" aria-labelledby="live-max-l">{CAPS.map(c => <button key={c} type="button" role="radio" aria-checked={cap === c} disabled={c < n} className={'chip maxChip ' + (cap === c ? 'on' : '')}
        onClick={() => cap !== c && act(e => { if (rosterOpen(e) && c >= new Set(e.active).size) e.maxPlayers = c; })}>{c}</button>)}</div></div>}
    <label htmlFor="late-name">Add a player</label>
    <div className="row"><input id="late-name" value={name} maxLength={40} placeholder="Full name" onChange={e => setName(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') add(); }} />
      <button className="primary" disabled={!name.trim() || isFull(ev)} onClick={add}>Add player</button></div>
    {guess && <p className="didYou">Did you mean <button type="button" onClick={() => setName(guess)}>{guess}</button>?</p>}
    <div className="chips" style={{ marginTop: 8 }}>{ev.players.filter(p => ev.active.includes(p.id)).map(p => <span key={p.id} className="chip static">{shown(p)} <button className="ghost small danger" aria-label={'Remove ' + p.name} onClick={() => drop(p.id, p.name)}>✕</button></span>)}</div>
  </div>;
}
function Started({ ev, code, onPick }: { ev: EventT; code: string; onPick: (id: string) => void }) {
  const joined = ev.players.filter(p => ev.active.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name));
  return <div className="page"><Header title={ev.name} back="" />
    <div className="card startedCard"><h2>This game already started</h2>
      <p className="muted">{ev.name} is underway ({code}), so no one new can be added.</p>
      <button className="big primary" onClick={() => go('join')}>Find another game</button></div>
    {joined.length > 0 && <div className="card"><h3 className="small muted">Already playing? Tap your name</h3>
      <div className="chips">{joined.map(p => <button key={p.id} className="chip" onClick={() => onPick(p.id)}>{shown(p)}</button>)}</div></div>}
  </div>;
}

/** Shared-link landing: this phone's player (linked on the server, else the name remembered here) is pre-filled for a one-tap Join. "Not you? Change" for a shared phone. */
function JoinForm({ ev, onJoin, onPick }: { ev: EventT; onJoin: (p: Player, fromMemory?: boolean) => void | Promise<void>; onPick: (id: string) => void }) {
  const [who, setWhoS] = useState<S.Who | null>(() => S.getWho());
  const [known, setKnown] = useState<string[]>([]);
  const knownRef = useRef<string[]>([]); const pending = useRef<Promise<void>>(Promise.resolve());
  const joined = ev.players.filter(p => ev.active.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name));
  const [side, setSide] = useState<'home' | 'away' | ''>('');
  const c = ev.format === 'club' ? ev.club : undefined;
  const clubs = c ? [c.home, c.away || ''] : [ev.clubName || S.SC];
  const clubKey = clubs.join('\n');
  // The club this sign-up counts for: players are per club.
  const myClub = c ? (side === 'away' ? c.away : c.home) : (ev.clubName || S.SC);
  const [ready, setReady] = useState(false); const [owner, setOwner] = useState(true); const [dNick, setDNick] = useState('');
  useEffect(() => {
    let stop = false; setReady(false);
    const saved = S.getWho();
    const t = setTimeout(() => { if (!stop) setReady(true); }, 2500);
    (async () => {
      const r = await S.resolvePlayer(myClub, saved?.name);
      if (stop) return;
      const name = r?.me?.name || r?.exact || saved?.name;
      if (name) setWhoS({ name, ...(saved?.dupr ? { dupr: saved.dupr } : {}) }); else setWhoS(null);
      setOwner(r?.me ? r.me.owner : true); setDNick(r?.me?.nick || '');
      setReady(true);
    })().catch(() => { if (!stop) setReady(true); });
    return () => { stop = true; clearTimeout(t); };
  }, [myClub]);
  useEffect(() => {
    let stop = false;
    const list = clubKey ? clubKey.split('\n') : [S.SC];
    const job = (async () => {
      const [board, hit] = await Promise.all([S.knownPlayerNames(list), who?.name ? S.lookupName(who.name, list) : Promise.resolve(null)]);
      if (stop) return;
      const ns = hit ? [hit, ...board] : board; knownRef.current = ns; setKnown(ns);
    })().catch(() => {});
    pending.current = job;
    return () => { stop = true; };
  }, [clubKey, who?.name]);
  const names = useMemo(() => joinNames(known, joined.map(p => p.name), S.getRoster().map(p => p.name)), [known, joined]);
  const add = async (p: Player, fromMemory?: boolean) => {
    await Promise.race([pending.current, new Promise(r => setTimeout(r, 8000))]);
    const cur = S.localEvent(ev.id) || ev;
    const hit = await Promise.race([S.lookupName(p.name, clubs), new Promise<null>(r => setTimeout(() => r(null), 8000))]);
    const list = joinNames(hit ? [hit, ...knownRef.current] : knownRef.current, cur.players.filter(x => cur.active.includes(x.id)).map(x => x.name), S.getRoster().map(x => x.name));
    const n = canonicalName(p.name, list);
    const { nickDefault, ...pp } = p as Player & { nickDefault?: boolean };
    await onJoin({ ...pp, name: n, src: 'self' }, !!(fromMemory && normName(n) === normName(p.name)));
    // Joined: this phone is that player from now on (the server may have turned a nickname into their name).
    const after = S.localEvent(ev.id); const me = after?.players.find(x => x.id === p.id && after.active.includes(x.id)) || after?.players.find(x => after.active.includes(x.id) && normName(x.name) === normName(n));
    if (me) { await S.linkPlayer(myClub, me.name); if (nickDefault && p.nick && p.nick !== dNick) S.setNickname(myClub, p.nick); }
  };
  const ident: Ident = {
    check: name => S.resolvePlayer(myClub, name),
    canRename: owner, defaultNick: dNick,
    renameOff: async to => {
      let r = await S.renamePlayer(myClub, to);
      if (r.error === 'not linked' && who?.name) { await S.linkPlayer(myClub, who.name); r = await S.renamePlayer(myClub, to); }
      if (!r.error) { setWhoS({ name: r.name || to, ...(who?.dupr ? { dupr: who.dupr } : {}) }); return null; }
      if (r.error === 'taken') return `${r.name || to} is already another player. If that's you, ask the club admin to merge you.`;
      if (r.error === 'live game') return "You're in a game being played right now. Change your name after it ends.";
      if (r.error === 'not owner') return `Only the phone that first joined as ${who?.name || 'you'}, or the club admin, can change this name.`;
      if (r.error === 'offline') return "Couldn't reach the server. Try again.";
      return "Couldn't change the name. Try again.";
    },
  };
  return <div className="joinForm"><h2>Add yourself to this game</h2>
    {c && <div className="row joinSide" role="radiogroup" aria-label="Your club">{(['home', 'away'] as const).map(sd => <button key={sd} type="button" role="radio" aria-checked={side === sd} className={'big chip ' + (side === sd ? 'on primary' : '')} onClick={() => setSide(sd)}>Join as {sd === 'home' ? c.home : c.away}</button>)}</div>}
    {c && !side ? <p className="muted small">Pick your club first.</p> : !ready ? <div className="card pform"><p className="muted">Loading…</p></div>
      : <PlayerForm key={myClub + '\n' + (who?.name || '')} autoFocus big preset={who} known={names} ident={ident} label={c ? 'Join as ' + (side === 'home' ? c.home : c.away) : 'Join'} onAdd={(p, fromMemory) => add(c && side ? { ...p, side } : p, fromMemory)} />}
    {joined.length > 0 && <><h3 className="small muted">Already joined? Tap your name</h3>
      <div className="chips">{joined.map(p => <button key={p.id} className="chip" onClick={() => onPick(p.id)}>{shown(p)}</button>)}</div></>}
  </div>;
}

/** Join closed: the game reached its player cap. Those already in can still tap their name. */
function FullCard({ ev, onPick }: { ev: EventT; onPick: (id: string) => void }) {
  const joined = ev.players.filter(p => ev.active.includes(p.id)).sort((a, b) => a.name.localeCompare(b.name));
  return <div className="card fullCard" role="status"><h2>Game is full</h2>
    <p className="muted">All {capOf(ev)} spots are taken. If someone drops out, a spot opens up.</p>
    <button className="big" onClick={() => go('join')}>Find another game</button>
    {joined.length > 0 && <><h3 className="small muted">Already playing? Tap your name</h3>
      <div className="chips">{joined.map(p => <button key={p.id} className="chip" onClick={() => onPick(p.id)}>{shown(p)}</button>)}</div></>}
  </div>;
}

/** Starter only: someone plays a player's spot from a round on (pairings unchanged); results go to the sub. Undo, or put the player back in for a later round. */
function SubIn({ ev, act, host }: { ev: EventT; act: Act; host: boolean }) {
  const [who, setWho] = useState(''); const reg = ev.rounds.filter(r => !r.playoff).length;
  const [from, setFrom] = useState(Math.max(1, reg)); const [name, setName] = useState(''); const [back, setBack] = useState(false);
  const nm = (id: string) => shown(ev.players.find(p => p.id === id)) || '?';
  const subs = [...(ev.subs || [])].sort((a, b) => nm(a.slot).localeCompare(nm(b.slot)) || a.from - b.from);
  const open = (id: string, isBack: boolean) => { setWho(id); setBack(isBack); setName(''); setFrom(Math.max(1, reg)); };
  const save = () => { const id = who, f = from, n = back ? null : (name.trim() || 'Guest'); setWho('');
    act(e => { e.subs = [...(e.subs || []).filter(x => !(x.slot === id && x.from === f)), { slot: id, from: f, name: n, at: Date.now() }]; }); };
  const rounds = Array.from({ length: Math.max(ev.totalRounds, reg) }, (_, i) => i + 1);
  if (!host && !subs.length) return null;
  return <div className="card subsCard"><b>Subs</b>
    {host && !ev.finished && <p className="muted small">Someone filling in for a player? Tap Sub in. Pairings stay the same; from that round on, that spot's games count for the sub (Guest stays out of Overall stats).</p>}
    {subs.map(x => <div key={x.slot + x.from} className="pairRow subRow"><span className="grow">{x.name ? <><b>{x.name}</b> for {nm(x.slot)}</> : <><b>{nm(x.slot)}</b> back in</>} · from Round {x.from}</span>
      {host && !ev.finished && <button className="ghost small" aria-label={'Undo sub ' + nm(x.slot) + ' round ' + x.from} onClick={() => act(e => { e.subs = (e.subs || []).filter(y => !(y.slot === x.slot && y.from === x.from)); })}>Undo</button>}</div>)}
    {host && !ev.finished && <div className="subList">{ev.players.filter(p => ev.active.includes(p.id)).map(p => { const out = !!subAt(ev, p.id, 9999);
      return <div key={p.id} className="pairRow"><span className="grow">{p.name}{out && <span className="tag">subbed out</span>}</span>
        <button className="ghost small" aria-label={'Sub in for ' + p.name} onClick={() => open(p.id, false)}>Sub in</button>
        {out && <button className="ghost small" aria-label={'Put ' + p.name + ' back in'} onClick={() => open(p.id, true)}>Back in</button>}</div>; })}</div>}
    {who && <div className="sheetBg" onClick={() => setWho('')}><div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sub-t" onClick={e => e.stopPropagation()}>
      <h2 id="sub-t">{back ? `Put ${nm(who)} back in` : `Sub in for ${nm(who)}`}</h2>
      <label htmlFor="sub-from">Starting round</label>
      <select id="sub-from" value={from} onChange={e => setFrom(Number(e.target.value))}>{rounds.map(n => <option key={n} value={n}>Round {n}{n < reg ? ' (played)' : n === reg ? ' (current)' : ''}</option>)}</select>
      {!back && <><label htmlFor="sub-name">Sub's name</label><input id="sub-name" placeholder="Guest" maxLength={40} autoCapitalize="words" value={name} onChange={e => setName(e.target.value)} />
        <p className="muted small">Leave blank for Guest (not counted in Overall stats).</p></>}
      <button className="big primary" onClick={save}>{back ? 'Put back in' : 'Sub in'}</button>
      <button className="big" onClick={() => setWho('')}>Cancel</button></div></div>}
  </div>;
}

/** Added-later game: note + Edit/Delete for the phone that added it (or club admin). */
function PastOwnerBar({ ev }: { ev: EventT }) {
  const can = S.ownsPast(ev.id) || !!S.adminKey(); const [err, setErr] = useState('');
  return <div className="card addedLaterNote" role="note"><span className="clubTag addedLater">Added later</span> <span className="muted small">Entered after the game was played.</span>
    {can && <div className="row"><button className="ghost" onClick={() => go('addpast/' + ev.id)}>Edit past game</button>
      <button className="ghost danger" onClick={async () => { if (!confirm('Delete this past game? Its results come out of the stats.')) return; try { await S.deletePast(ev.id); go('past'); } catch (e) { setErr(String((e as Error).message)); } }}>Delete past game</button></div>}
    {err && <p className="warn">{err}</p>}</div>;
}
type PM = { a: [string, string]; b: [string, string]; court: number; sa: string; sb: string };
const blankPM = (): PM => ({ a: ['', ''], b: ['', ''], court: 0, sa: '', sb: '' });
const ymd = (d: Date) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 10); };
/** Add past game: date (past only), club, optional name + trophy, then matches one by one (2 v 2, optional court, scores). Saved closed. */
function AddPast({ code }: { code?: string }) {
  const yday = ymd(new Date(Date.now() - 864e5));
  const [date, setDate] = useState(''); const [club, setClub] = useState(S.clubView() || S.SC); const [name, setName] = useState('');
  const [ms, setMs] = useState<PM[]>([blankPM()]); const [names, setNames] = useState<string[]>([]); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [loaded, setLoaded] = useState(!code);
  useEffect(() => { S.statsBoard(club).then(b => setNames(b.map(x => x.name))).catch(() => {}); }, [club]);
  useEffect(() => { if (!code) return; S.fetchRemote(code).then(e => { if (!e || !e.addedLater) { setErr('Past game not found.'); return; } const nm = (id: string) => e.players.find(p => p.id === id)?.name || '';
    setDate(e.date.slice(0, 10)); setClub(e.clubName || S.SC); setName(e.name === 'Past game' ? '' : e.name);
    setMs(e.rounds.flatMap(r => r.matches).map(m => ({ a: [nm(m.a[0]), nm(m.a[1])], b: [nm(m.b[0]), nm(m.b[1])], court: m.court || 0, sa: String(m.sa ?? ''), sb: String(m.sb ?? '') }))); setLoaded(true); }).catch(() => setErr("Couldn't load (offline?).")); }, [code]);
  const used = [...new Set([...names, ...ms.flatMap(m => [...m.a, ...m.b]).map(x => x.trim()).filter(Boolean)])].sort((a, b) => a.localeCompare(b));
  const upd = (i: number, f: (m: PM) => void) => setMs(xs => xs.map((m, j) => { if (j !== i) return m; const c = { ...m, a: [...m.a] as [string, string], b: [...m.b] as [string, string] }; f(c); return c; }));
  // Typed name matches an existing one in a different case → use the existing spelling (avoids duplicate players).
  const order = [...names, ...ms.flatMap(m => [...m.a, ...m.b]).map(x => x.trim().replace(/\s+/g, ' ')).filter(Boolean)]; // saved names first, then first spelling typed
  const canon = (v: string) => { const t = v.trim().replace(/\s+/g, ' '); return order.find(u => u.toLowerCase() === t.toLowerCase()) || t; };
  const problem = (m: PM, i: number) => { const ps = [...m.a, ...m.b].map(x => x.trim()); if (ps.some(x => !x)) return `Match ${i + 1}: enter all 4 players.`; if (new Set(ps.map(x => x.toLowerCase())).size < 4) return `Match ${i + 1}: 4 different players.`;
    const a = +m.sa, b = +m.sb; if (m.sa === '' || m.sb === '' || !Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a > 99 || b > 99) return `Match ${i + 1}: enter both scores.`; if (a === b) return `Match ${i + 1}: scores can't tie.`; return ''; };
  const save = async () => { setErr('');
    if (!date || date > yday) return setErr('Pick a past date.'); for (let i = 0; i < ms.length; i++) { const p = problem(ms[i], i); if (p) return setErr(p); }
    const g: S.PastGame = { date, club, name: name.trim(), trophy: true, matches: ms.map(m => ({ a: [canon(m.a[0]), canon(m.a[1])], b: [canon(m.b[0]), canon(m.b[1])], court: m.court || undefined, sa: +m.sa, sb: +m.sb })) };
    setBusy(true); try { if (code) { await S.updatePast(code, g); S.setTab(code, 'standings'); go('e/' + code); } else { const c = await S.addPast(g); S.setTab(c, 'standings'); go('e/' + c); } } catch (e) { setErr("Couldn't save: " + (e as Error).message); } finally { setBusy(false); } };
  const pin = (i: number, side: 'a' | 'b', k: 0 | 1, label: string) => <input aria-label={`Match ${i + 1} ${label}`} list="pastNames" placeholder="Player name" maxLength={40} autoComplete="off" value={ms[i][side][k]} onChange={e => upd(i, m => { m[side][k] = e.target.value; })} onBlur={e => upd(i, m => { m[side][k] = canon(e.target.value); })} />;
  if (!loaded) return <div className="page"><Header title="Edit past game" back="past" />{err ? <p className="warn">{err}</p> : <p className="muted">Loading…</p>}</div>;
  return <div className="page addPast"><Header title={code ? 'Edit past game' : 'Add past game'} back="past" />
    <p className="muted small">For games played before the app or missed. Saved as a completed game: it shows in Past matches (marked “Added later”) and counts in that club’s stats and trophies.</p>
    <label htmlFor="past-date">Date played</label><input id="past-date" type="date" max={yday} value={date} onChange={e => setDate(e.target.value)} />
    <ClubSelect id="addpast-club" label="Club" value={club} onChange={setClub} allowAdd />
    <label htmlFor="past-name">Name (optional)</label><input id="past-name" maxLength={60} placeholder="e.g. Friday open play" value={name} onChange={e => setName(e.target.value)} />
    <p className="muted small">1st place wins gold and 2nd place wins silver. A shutout still counts as a pickle.</p>
    <datalist id="pastNames">{used.map(n => <option key={n} value={n} />)}</datalist>
    {ms.map((m, i) => <div key={i} className="card pastMatch"><div className="row between"><b>Match {i + 1}</b>{ms.length > 1 && <button className="ghost danger small" aria-label={`Remove match ${i + 1}`} onClick={() => setMs(xs => xs.filter((_, j) => j !== i))}>✕</button>}</div>
      <div className="pmTeams"><div><div className="muted small">Team 1</div>{pin(i, 'a', 0, 'Team 1 player 1')}{pin(i, 'a', 1, 'Team 1 player 2')}<input aria-label={`Match ${i + 1} Team 1 score`} inputMode="numeric" placeholder="Score" value={m.sa} onChange={e => upd(i, x => { x.sa = e.target.value.replace(/\D/g, '').slice(0, 2); })} /></div>
        <div><div className="muted small">Team 2</div>{pin(i, 'b', 0, 'Team 2 player 1')}{pin(i, 'b', 1, 'Team 2 player 2')}<input aria-label={`Match ${i + 1} Team 2 score`} inputMode="numeric" placeholder="Score" value={m.sb} onChange={e => upd(i, x => { x.sb = e.target.value.replace(/\D/g, '').slice(0, 2); })} /></div></div>
      <label className="small">Court (optional) <select aria-label={`Match ${i + 1} court`} value={m.court} onChange={e => upd(i, x => { x.court = +e.target.value; })}><option value={0}>–</option>{[1, 2, 3, 4].map(c => <option key={c} value={c}>{courtName(c)}</option>)}</select></label></div>)}
    {ms.length < 40 && <button className="big secondary" onClick={() => setMs(xs => [...xs, { ...blankPM(), a: [...xs[xs.length - 1].a] as [string, string], b: [...xs[xs.length - 1].b] as [string, string] }])}>+ Add match</button>}
    {err && <p className="warn" role="alert">{err}</p>}
    <button className="big primary" disabled={busy} onClick={save}>{busy ? 'Saving…' : code ? 'Save changes' : 'Save past game'}</button>
  </div>;
}
