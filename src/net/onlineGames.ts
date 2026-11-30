/**
 * Every online game of the build, kept by the shell: each family refresh also loads each game's online
 * games, one load per game, through the game's own source. What was loaded stays while the game's screen
 * is closed, for the screens of the shell. A game reads back its own load in the shape its source gave it.
 */
import type { Api, Player } from './api';
import type { Family } from './family';

/**
 * What one refresh loaded of a game's online games for a member: the members its rows name, with the
 * game's fields, and what the game's rows ask of that member, by the game's own rules.
 */
export interface OnlineLoad {
  players: readonly string[];
  /** How many online games wait for the member's move. */
  yourMove: number;
  /** The online game that waits for the member's move, when exactly one does. */
  yourMoveGame?: string;
  /** How many invitations to play wait for the member's answer. */
  invitations: number;
  /** Composed onto the family's rows of these members, as `FamilyShare.gamePlayers`. */
  gamePlayers?: readonly Player[];
  /**
   * The games still open or being played, for the shell's inbox and Online page; a game whose online play
   * the shell doesn't show gives none, and keeps its counts on its card.
   */
  live?: readonly LiveGame[];
}

/** An online game of two seats that is open or being played, as the shell lists it. */
export interface LiveGame {
  id: string;
  status: 'open' | 'playing';
  createdBy: string;
  /** The one member an open game is addressed to; null when anyone may join. */
  invited: string | null;
  /** Who sits in each seat, the seat that moves first first. */
  seats: readonly [string | null, string | null];
  /** The member whose move it is in a game being played. */
  toMove: string | null;
  createdAt: string;
  /** When the game last changed: its last move, or when it was joined. */
  updatedAt: string;
}

/** A game's own choices when asking someone to play, beyond the side: Go's board size and handicap. */
export type AskOptions = Readonly<Record<string, number>>;

/** Where a game sets its own choices in the shell's ask sheet, under the choice of side. */
export interface AskOptionsProps {
  me: string;
  /** The member asked, or null for a game anyone may join. */
  invited: string | null;
  /** The game's last load, as its source gave it. */
  load: OnlineLoad | undefined;
  side: 0 | 1;
  onSide: (side: 0 | 1) => void;
  value: AskOptions;
  onChange: (value: AskOptions) => void;
}

/** What the shell does with a game's online games, on the game's own server. */
export interface OnlineActions {
  join(id: string): Promise<void>;
  cancel(id: string): Promise<void>;
  /** Opens a game for `invited` alone, or for anyone, with the caller in seat `seat` (0 moves first); returns its id. */
  ask(seat: 0 | 1, invited: string | null, options?: AskOptions): Promise<string>;
  /** Calls back whenever any of the game's games changes; returns the stop. */
  watch(onChange: () => void): () => void;
}

/** A game's online games for one family member, over the shell's connection. */
export interface OnlineSource<L extends OnlineLoad = OnlineLoad> {
  load(me: Player): Promise<L>;
  /** Present when the shell lists the game's online games and acts on them. */
  actions?: OnlineActions;
}

/** A game's online play, as its registry entry gives it to the shell. */
export interface GameOnline<L extends OnlineLoad = OnlineLoad> {
  connect(connection: Api): OnlineSource<L>;
}

export class OnlineGames {
  private loads = new Map<string, OnlineLoad>();

  constructor(
    private readonly family: Family,
    /** Each online game of the build, by its id, with the online play it was connected from. */
    private readonly sources: readonly (readonly [string, OnlineSource, GameOnline?])[],
  ) {}

  /** Has every family refresh load every game's online games; returns the stop. */
  start(): () => void {
    const stops = this.sources.map(([game, source]) =>
      this.family.join(async (me) => {
        const load = await source.load(me);
        return { players: load.players, gamePlayers: load.gamePlayers, commit: () => void this.loads.set(game, load) };
      }),
    );
    return () => stops.forEach((stop) => stop());
  }

  /** The actions on `game`'s online games, when the shell lists them. */
  actions(game: string): OnlineActions | undefined {
    return this.sources.find(([id]) => id === game)?.[1].actions;
  }

  /** What the last refresh loaded of `game`; undefined before one. */
  loaded(game: string): OnlineLoad | undefined {
    return this.loads.get(game);
  }

  /** What the last refresh loaded through a game's own online play, in the shape it loads; undefined before one. */
  loadOf<L extends OnlineLoad>(online: GameOnline<L>): L | undefined {
    const id = this.sources.find(([, , o]) => o === online)?.[0];
    // The load under that id came from `online`'s own source, so it has its shape.
    return id === undefined ? undefined : (this.loads.get(id) as L | undefined);
  }
}
