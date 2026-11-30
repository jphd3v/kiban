/**
 * Go's view of the family lobby: the games this phone can open or join, and the actions on them, on top of the
 * family itself. A tap never gets in the way of a background refresh, as in the family's `act`.
 */
import type { Color } from '../../../go/rules';
import { ApiError, Player } from '../../../net/api';
import type { Family, FamilyProblem, FamilyState } from '../../../net/family';
import type { LiveGame, OnlineLoad } from '../../../net/onlineGames';
import type { GameRow, GoApi, GoPlayer } from './api';
import { playable } from './match';

export type LobbyBackend = Pick<GoApi, 'createGame' | 'joinGame' | 'cancelGame'>;

/** What one family refresh loads of Go's online games. */
export interface GoLoad extends OnlineLoad {
  games: readonly GameRow[];
  /** Go's profiles of the people the lobby lists and the players its games name. */
  gamePlayers: readonly GoPlayer[];
}

/** Whether the player `me` sits in game `g`, in either colour. */
export const seatedIn = (g: Pick<GameRow, 'black' | 'white'>, me: string | undefined) => !!me && (g.black === me || g.white === me);

/** The player `me`'s games that wait for their move. */
const yourMoveGames = (games: readonly GameRow[], me: string | undefined) =>
  games.filter((g) => !!me && g.status === 'playing' && playable(g) && g[g.to_play] === me);

/** How many of the player `me`'s games wait for their move: the "your move" count on the way into Play online. */
export function yourMoveCount(games: readonly GameRow[], me: string | undefined): number {
  return yourMoveGames(games, me).length;
}

/** How many asks to play, addressed to the player `me`, wait for their answer. */
export function invitationCount(games: readonly GameRow[], me: string | undefined): number {
  return games.filter((g) => !!me && !seatedIn(g, me) && playable(g) && g.invited === me).length;
}

export async function loadGo(api: Pick<GoApi, 'listGames' | 'players' | 'seenPlayers'>, me: Player): Promise<GoLoad> {
  const [games, seen] = await Promise.all([api.listGames(me.id), api.seenPlayers(me.id)]);
  const players = games.flatMap((g) => [g.created_by, g.black, g.white, g.invited]).filter((id): id is string => !!id);
  // Go's profiles of the people the lobby lists too, for the start it suggests against someone never played.
  const gamePlayers = [...seen, ...(await api.players([...new Set(players)]))];
  const waiting = yourMoveGames(games, me.id);
  // Counting is part of playing; a game of rules this app can't replay is left out, as it is from the counts.
  const live: LiveGame[] = games.flatMap((g) =>
    g.status === 'over' || g.status === 'disputed' || !playable(g)
      ? []
      : [
          {
            id: g.id,
            status: g.status === 'open' ? 'open' : 'playing',
            createdBy: g.created_by,
            invited: g.invited ?? null,
            seats: [g.black, g.white],
            toMove: g.status === 'playing' ? g[g.to_play] : null,
            createdAt: g.created_at,
            updatedAt: g.updated_at,
          },
        ],
  );
  return {
    games,
    live,
    players,
    gamePlayers,
    yourMove: waiting.length,
    yourMoveGame: waiting.length === 1 ? waiting[0].id : undefined,
    invitations: invitationCount(games, me.id),
  };
}

/** Why the last action failed. Stays until the next action. */
export type LobbyProblem = FamilyProblem | 'gameTaken' | 'tooManyOpenGames';

export type LobbyState = Omit<FamilyState, 'problem' | 'playerOf'> & {
  games: readonly GameRow[];
  problem: LobbyProblem | null;
  /** Everything the family and Go know about a member, or undefined while they are not loaded. */
  playerOf(playerId: string | null): GoPlayer | undefined;
  /** A family member's rating as the server works it out from their games, or null. */
  ratingOf(playerId: string | null): number | null;
};

const NO_PROFILE = { rating: null, rated_games: 0, level: null, rating_since: null } as const;

function gameProblemOf(e: unknown): 'gameTaken' | 'tooManyOpenGames' | null {
  if (!(e instanceof ApiError)) return null;
  if (e.code === 'game_not_open' || e.code === 'not_invited') return 'gameTaken';
  if (e.code === 'too_many_open_games') return 'tooManyOpenGames';
  return null;
}

export class Lobby {
  private problem: 'gameTaken' | 'tooManyOpenGames' | null = null;
  private listeners = new Set<(s: LobbyState) => void>();
  private busy = false;

  constructor(
    readonly family: Family,
    /** The shell's latest load of Go's games, which it loads with each family refresh (`goOnline.ts`). */
    private readonly loaded: () => GoLoad | undefined,
    private readonly api: LobbyBackend,
  ) {}

  private get games(): readonly GameRow[] {
    return this.loaded()?.games ?? [];
  }

  /** Follows the family's changes, which bring the shell's latest load of Go's games; returns the stop. */
  start(): () => void {
    return this.family.subscribe((f) => {
      // Another action on the family starts: a failure of the last game action is no longer news.
      if (f.busy && !this.busy) this.problem = null;
      this.emit();
    });
  }

  state(): LobbyState {
    const f = this.family.state();
    const goPlayers = new Map((this.loaded()?.gamePlayers ?? []).map((p) => [p.id, p]));
    // The family's own row of this phone's player wins over the copy a game names, as it always has.
    const profile = (id: string | null) => (id && id !== f.me?.id ? goPlayers.get(id) : undefined);
    return {
      ...f,
      games: this.games,
      problem: this.problem ?? f.problem,
      playerOf: (id) => {
        const p = f.playerOf(id);
        return p && { ...NO_PROFILE, ...profile(id), ...p };
      },
      ratingOf: (id) => profile(id)?.rating ?? null,
    };
  }

  subscribe(listener: (s: LobbyState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  refresh(): Promise<void> {
    return this.family.refresh();
  }

  present(game: string | null): Promise<void> {
    return this.family.present(game);
  }

  /** Creates a game with this phone in the given seat, with optional handicap; returns its id. */
  create(size: number, color: Color, handicap = 0): Promise<string | null> {
    return this.act(() => this.api.createGame(size, color, handicap), null);
  }

  /** Opens one of this phone's games, or joins someone else's open game. Returns the game id. */
  async open(gameId: string): Promise<string | null> {
    const me = this.family.state().me;
    const game = this.games.find((g) => g.id === gameId);
    if (me && game && (game.black === me.id || game.white === me.id)) return gameId;
    return this.act(async () => {
      await this.api.joinGame(gameId);
      return gameId;
    }, null);
  }

  /** Withdraws an open game this phone created. */
  cancel(gameId: string): Promise<boolean> {
    return this.act(async () => {
      await this.api.cancelGame(gameId);
      return true;
    }, false);
  }

  private async act<T>(work: () => Promise<T>, failed: T): Promise<T> {
    if (this.family.state().busy) return failed;
    this.problem = null;
    this.busy = true;
    try {
      return await this.family.act(work, failed, (e) => {
        this.problem = gameProblemOf(e);
        return this.problem !== null;
      });
    } finally {
      this.busy = false;
    }
  }

  private emit() {
    const state = this.state();
    for (const l of this.listeners) l(state);
  }
}
