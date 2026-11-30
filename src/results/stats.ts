/**
 * One summary per game, whatever kept it: the phone's record or the family's server. Stats and screens
 * read only these, so the records underneath can grow without them changing. Go's games come through
 * Go's own adapter, as shared code reads no game.
 */
import { build } from '../config';
import { finishedFor, type FinishedOnline, type SeatedApi, type SeatedRow } from '../net/seated';
import { familyGameOf, type FamilyLoad } from './family';
import { loadFinished, outcomeOf, type FinishedGame, type Outcome } from './finished';

export interface GameStat {
  game: string;
  id: string;
  mode: 'bot' | 'face_to_face' | 'online';
  /** How it went for the player; null when it wasn't theirs alone (face to face). */
  outcome: Outcome | null;
  /** The winning colour; null for a draw or a game left unfinished. */
  winner: string | null;
  /** The bot was the player's own, learned from their games. */
  ownBot?: true;
  /** The other family member in an online game; null otherwise, or once they left the family. */
  opponent: string | null;
  startedAt: string | null;
  endedAt: string;
  /** Milliseconds from the first move to the last, when known. */
  playMs: number | null;
  /** Moves played; a resignation is how a game ended, not a move. */
  moves: number;
  /** Why it ended, in the game's words (`checkmate`, `resignation`, …); null when left unfinished. */
  reason: string | null;
}

const playedOwnBot = (r: FinishedGame) => Object.values(r.seats).some((s) => s.kind === 'bot' && s.model === 'own');

export function statOfLocal(r: FinishedGame): GameStat {
  return {
    game: r.game,
    id: r.id,
    mode: r.mode,
    outcome: outcomeOf(r),
    winner: r.result?.winner ?? null,
    opponent: null,
    ...(playedOwnBot(r) ? { ownBot: true as const } : {}),
    startedAt: r.startedAt,
    endedAt: r.endedAt,
    playMs: r.moveTimes?.length ? r.moveTimes[r.moveTimes.length - 1] : null,
    moves: r.moves.filter((m) => (m as { kind?: unknown } | null)?.kind !== 'resign').length,
    reason: r.result?.reason ?? null,
  };
}

export function statOfOnline(game: string, f: FinishedOnline<string>): GameStat {
  return {
    game,
    id: f.id,
    mode: 'online',
    outcome: f.outcome,
    winner: f.result.winner,
    opponent: f.opponent,
    startedAt: null,
    endedAt: f.endedAt,
    playMs: null,
    moves: f.result.reason === 'resignation' ? Math.max(0, f.moves - 1) : f.moves,
    reason: f.result.reason,
  };
}

export type Tally = Record<Outcome, number>;

/** One game's results as Stats shows them. */
export interface StatsLoad {
  games: readonly GameStat[];
  /** Games against the bot counted before each game was recorded, which have no rows. */
  earlier?: Partial<Tally>;
  /** The online games could not be read just now (offline, say): the counts hold the phone's alone. */
  onlineMissing?: boolean;
}

/**
 * A game of two seats' results: its records on this phone and, given the server and the member, its
 * finished online games. A record from a test build stays out of the released app's stats.
 */
export async function seatedStats<S extends string>(
  game: string,
  online: { api: Pick<SeatedApi<S, SeatedRow<S>>, 'finishedGames' | 'seats'>; me: string } | null,
  earlier?: Partial<Tally>,
): Promise<StatsLoad> {
  const kept = loadFinished(game)
    .filter((r) => build.variant !== 'prod' || r.app?.variant === 'prod')
    .map(statOfLocal);
  if (!online) return { games: kept, earlier };
  try {
    const rows = await online.api.finishedGames(online.me);
    return { games: [...kept, ...finishedFor(online.api.seats, rows, online.me).map((f) => statOfOnline(game, f))], earlier };
  } catch {
    return { games: kept, earlier, onlineMissing: true };
  }
}

/** A game of two seats' finished online games across the family. */
export async function seatedFamily<S extends string>(
  game: string,
  api: Pick<SeatedApi<S, SeatedRow<S>>, 'finishedGames' | 'seats'>,
): Promise<FamilyLoad> {
  const rows = await api.finishedGames();
  return { games: rows.flatMap((r) => familyGameOf(game, api.seats, r) ?? []) };
}

export interface Summary {
  /** Every game of the player's, with the earlier ones. */
  all: Tally;
  bot: Tally;
  /** The games against the player's own bot, which `bot` holds too. */
  ownBot: Tally;
  online: Tally;
  faceToFace: number;
  /** Online results against each family member, by their id. */
  opponents: ReadonlyMap<string, Tally>;
  /** Earlier games against the bot, counted in `all` and `bot`. */
  earlier: number;
}

const zero = (): Tally => ({ won: 0, lost: 0, drawn: 0, left: 0 });

export function summarize(load: StatsLoad): Summary {
  const bot = { ...zero(), ...load.earlier };
  const online = zero();
  const ownBot = zero();
  const opponents = new Map<string, Tally>();
  let faceToFace = 0;
  for (const g of load.games) {
    if (g.mode === 'face_to_face') faceToFace += 1;
    if (!g.outcome) continue;
    if (g.mode === 'bot') bot[g.outcome] += 1;
    if (g.mode === 'bot' && g.ownBot) ownBot[g.outcome] += 1;
    if (g.mode === 'online') {
      online[g.outcome] += 1;
      if (g.opponent) {
        const t = opponents.get(g.opponent) ?? zero();
        t[g.outcome] += 1;
        opponents.set(g.opponent, t);
      }
    }
  }
  const all = zero();
  for (const t of [bot, online]) for (const k of Object.keys(all) as Outcome[]) all[k] += t[k];
  const earlier = (load.earlier?.won ?? 0) + (load.earlier?.lost ?? 0) + (load.earlier?.drawn ?? 0);
  return { all, bot, ownBot, online, faceToFace, opponents, earlier };
}

/** The games newest first, as Stats lists them. */
export const newestFirst = (games: readonly GameStat[]): GameStat[] => [...games].sort((a, b) => b.endedAt.localeCompare(a.endedAt));
