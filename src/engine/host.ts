/** Who may finish a started game.
 * `me` is the player this phone tapped ('' if none). `org` is the phone that created the game or tapped Start.
 * A named starter matches that player. The phone that tapped Start, with nobody else checked in, can still finish
 * when the starter was stored as a player id and this phone never saved that id. A different checked-in player cannot. */
export function canFinish(startedBy: string | undefined, me: string, org: boolean): boolean {
  if (!startedBy || startedBy === 'organizer') return org;
  if (me && me === startedBy) return true;
  return org && !me;
}

/** The save request: `by` is the checked-in player id, or 'organizer' when that phone has no player selected. */
export function requestCanFinish(startedBy: string | undefined, by: string, org: boolean): boolean {
  const me = !by || by === 'organizer' ? '' : by;
  return canFinish(startedBy, me, org);
}
