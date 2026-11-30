/**
 * The family's results, worked out on the phone from the finished online games the server keeps: who
 * leads, who plays most, who has improved, who has played whom, and each member's facts. Games against
 * the bot stay on each phone, so they never count here. Nothing here is a rating: Go's rating is Go's own.
 */

/** A finished online game between two family members. */
export interface FamilyGame {
  game: string;
  id: string;
  /** The two members; null for one who has left the family since. */
  players: readonly [string | null, string | null];
  /** The winning member; null for a draw, or when the winner has left the family. */
  winner: string | null;
  drawn: boolean;
  endedAt: string;
  moves: number;
}

/** A game's online games for the family, and, for a game with ratings (Go), each member's rank. */
export interface FamilyLoad {
  games: readonly FamilyGame[];
  /** Members by rating, best first, with their rank. */
  ratings?: readonly { member: string; rating: number; rank: string }[];
}

/** Each game's ratings, by game id, for the games that have them. */
export type RatedGames = readonly { game: string; ratings: NonNullable<FamilyLoad['ratings']> }[];

export const ratedGames = (loads: readonly (readonly [string, FamilyLoad])[]): RatedGames =>
  loads.flatMap(([game, l]) => (l.ratings ? [{ game, ratings: l.ratings }] : []));

/** A finished online game as the family reads it, from a game's row on the server, seats named by colour. */
export function familyGameOf<S extends string>(
  game: string,
  seats: readonly [S, S],
  row: { id: string; move_count: number; updated_at: string; result: unknown } & { [K in S]: string | null },
): FamilyGame | null {
  const result = row.result as { winner: S | null; reason: string } | null;
  if (!result) return null;
  return {
    game,
    id: row.id,
    players: [row[seats[0]], row[seats[1]]],
    winner: result.winner ? row[result.winner] : null,
    drawn: result.winner === null,
    endedAt: row.updated_at,
    moves: result.reason === 'resignation' ? Math.max(0, row.move_count - 1) : row.move_count,
  };
}

export interface Standing {
  member: string;
  games: number;
  won: number;
  drawn: number;
  lost: number;
  /** Won games over all games. */
  rate: number;
}

/** A member's finished online games, or only those against `against`: how many, and how they went for the member. */
export function memberRecord(
  games: readonly FamilyGame[],
  member: string,
  against?: string,
): { games: number; won: number; lost: number; drawn: number } {
  const theirs = games.filter((g) => g.players.includes(member) && (against === undefined || g.players.includes(against)));
  const won = theirs.filter((g) => !g.drawn && g.winner === member).length;
  const drawn = theirs.filter((g) => g.drawn).length;
  return { games: theirs.length, won, lost: theirs.length - won - drawn, drawn };
}

/** Nobody is ranked before this many finished online games of a game. */
export const RANKED_AFTER = 5;

const membersOf = (g: FamilyGame) => g.players.filter((p): p is string => !!p);

/** Members by wins, then win rate, once they have played enough; the others apart. */
export function topPlayers(games: readonly FamilyGame[]): { ranked: Standing[]; unranked: Standing[] } {
  const by = new Map<string, Standing>();
  for (const g of games) {
    for (const member of membersOf(g)) {
      const s = by.get(member) ?? { member, games: 0, won: 0, drawn: 0, lost: 0, rate: 0 };
      s.games += 1;
      if (g.drawn) s.drawn += 1;
      else if (g.winner === member) s.won += 1;
      else s.lost += 1;
      s.rate = s.won / s.games;
      by.set(member, s);
    }
  }
  const all = [...by.values()].sort((a, b) => b.won - a.won || b.rate - a.rate || a.member.localeCompare(b.member));
  return { ranked: all.filter((s) => s.games >= RANKED_AFTER), unranked: all.filter((s) => s.games < RANKED_AFTER) };
}

/** Each member's games ended in the calendar month of `now`, on the phone's clock, most first. */
export function mostGames(games: readonly FamilyGame[], now: Date): { member: string; games: number }[] {
  const counts = new Map<string, number>();
  for (const g of games) {
    const at = new Date(g.endedAt);
    if (at.getFullYear() !== now.getFullYear() || at.getMonth() !== now.getMonth()) continue;
    for (const member of membersOf(g)) counts.set(member, (counts.get(member) ?? 0) + 1);
  }
  return [...counts].map(([member, n]) => ({ member, games: n })).sort((a, b) => b.games - a.games || a.member.localeCompare(b.member));
}

const STRETCH = 10;

/** The member whose wins grew most from the ten games before their last ten to those ten; null when nobody's did. */
export function mostImproved(games: readonly FamilyGame[]): { member: string; before: number; after: number } | null {
  const by = new Map<string, FamilyGame[]>();
  for (const g of games) for (const member of membersOf(g)) by.set(member, [...(by.get(member) ?? []), g]);
  let best: { member: string; before: number; after: number } | null = null;
  for (const [member, list] of by) {
    if (list.length < 2 * STRETCH) continue;
    const recent = [...list].sort((a, b) => a.endedAt.localeCompare(b.endedAt)).slice(-2 * STRETCH);
    const wins = (part: FamilyGame[]) => part.filter((g) => g.winner === member).length;
    const before = wins(recent.slice(0, STRETCH));
    const after = wins(recent.slice(STRETCH));
    if (after > before && (!best || after - before > best.after - best.before)) best = { member, before, after };
  }
  return best;
}

/** How many games each member has won against each other member. */
export function headToHead(games: readonly FamilyGame[]): Map<string, Map<string, number>> {
  const table = new Map<string, Map<string, number>>();
  for (const g of games) {
    const [a, b] = g.players;
    if (!a || !b || !g.winner) continue;
    const loser = g.winner === a ? b : a;
    const row = table.get(g.winner) ?? new Map<string, number>();
    row.set(loser, (row.get(loser) ?? 0) + 1);
    table.set(g.winner, row);
  }
  return table;
}

/** A member's online games in every game: how many, the game they play most, and their last game. */
export function playerFacts(
  games: readonly FamilyGame[],
  member: string,
): { games: number; playsMost: string | null; last: { game: string; opponent: string | null; endedAt: string } | null } {
  const theirs = games.filter((g) => g.players.includes(member));
  const counts = new Map<string, number>();
  for (const g of theirs) counts.set(g.game, (counts.get(g.game) ?? 0) + 1);
  const playsMost = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? null;
  const latest = [...theirs].sort((a, b) => b.endedAt.localeCompare(a.endedAt))[0];
  const last = latest ? { game: latest.game, opponent: latest.players.find((p) => p !== member) ?? null, endedAt: latest.endedAt } : null;
  return { games: theirs.length, playsMost, last };
}

export type LastOnline =
  { kind: 'today' } | { kind: 'yesterday' } | { kind: 'days'; n: number } | { kind: 'weeks'; n: number } | { kind: 'longer' };

/** When a member was last online, in whole days on the phone's calendar: never the hour. Null when never seen. */
export function lastOnline(seenAt: string | null | undefined, now: Date): LastOnline | null {
  if (!seenAt) return null;
  const seen = new Date(seenAt);
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.max(0, Math.round((day(now) - day(seen)) / 86_400_000));
  if (days === 0) return { kind: 'today' };
  if (days === 1) return { kind: 'yesterday' };
  if (days < 14) return { kind: 'days', n: days };
  if (days <= 30) return { kind: 'weeks', n: Math.floor(days / 7) };
  return { kind: 'longer' };
}
