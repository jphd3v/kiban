/**
 * Online play for a game of two seats, which every game but Go shares: a member opens a game for the
 * family or for one member, another joins it, and each turn goes through the game's own schema, whose
 * database functions check it by the rules. A game names its seats and sends its own turns; the rest is here.
 */
import type { RealtimeChannel } from '@supabase/supabase-js';
import { Api, ApiError, type Player } from './api';
import type { GameOnline, LiveGame, OnlineLoad } from './onlineGames';

export type GameStatus = 'open' | 'playing' | 'over';

/** A row of a game's `games` table: one column per seat, holding the member who sits there. */
export type SeatedRow<S extends string, R = unknown> = {
  id: string;
  rules_version: number;
  created_by: string;
  /** The family member an open game is addressed to, who alone can join it; null for a game open to anyone. */
  invited: string | null;
  status: GameStatus;
  to_play: S;
  move_count: number;
  result: R | null;
  created_at: string;
  updated_at: string;
} & { [K in S]: string | null };

export interface EventRow {
  game_id: string;
  n: number;
  player: string;
  /** Untrusted until the game reads it as a move. */
  event: unknown;
  created_at: string;
}

/** The two seats, the one that moves first first. */
export type Seats<S extends string> = readonly [S, S];

/** The seat the member `me` holds in game `g`, or null. */
export const seatOf = <S extends string>(seats: Seats<S>, g: { [K in S]: string | null }, me: string | undefined): S | null =>
  (!!me && seats.find((s) => g[s] === me)) || null;

/** The member's games that wait for their move. */
const yourMoveGames = <S extends string>(games: readonly SeatedRow<S>[], me: string | undefined) =>
  games.filter((g) => !!me && g.status === 'playing' && g[g.to_play] === me);

/** How many of the member's games wait for their move. */
export const yourMoveCount = <S extends string>(games: readonly SeatedRow<S>[], me: string | undefined) => yourMoveGames(games, me).length;

/** How many games addressed to the member wait for their answer. */
export const invitationCount = <S extends string>(games: readonly SeatedRow<S>[], me: string | undefined) =>
  games.filter((g) => !!me && g.status === 'open' && g.invited === me).length;

/** A finished online game from one member's side. The server keeps the game itself, with its moves and their times. */
export interface FinishedOnline<S extends string> {
  id: string;
  seat: S;
  /** The other member; null when they have left the family since. */
  opponent: string | null;
  outcome: 'won' | 'lost' | 'drawn';
  endedAt: string;
  rules: number;
  /** Every move counted, a resignation included. */
  moves: number;
  result: { winner: S | null; reason: string };
}

/** The member's finished games among `games`, each from their side. */
export function finishedFor<S extends string>(seats: Seats<S>, games: readonly SeatedRow<S>[], me: string): FinishedOnline<S>[] {
  return games.flatMap((g) => {
    const seat = seatOf(seats, g, me);
    const result = g.result as FinishedOnline<S>['result'] | null;
    if (g.status !== 'over' || !seat || !result) return [];
    const other = seats.find((s) => s !== seat) as S;
    const outcome = result.winner === null ? 'drawn' : result.winner === seat ? 'won' : 'lost';
    return [{ id: g.id, seat, opponent: g[other], outcome, endedAt: g.updated_at, rules: g.rules_version, moves: g.move_count, result }];
  });
}

export interface SeatedLoad<Row> extends OnlineLoad {
  games: readonly Row[];
}

/** A game's online games as one family refresh loads them, and what they ask of the member. */
export async function loadSeated<S extends string, Row extends SeatedRow<S>>(
  api: Pick<SeatedApi<S, Row>, 'listGames' | 'seats'>,
  me: Player,
): Promise<SeatedLoad<Row>> {
  const games = await api.listGames(me.id);
  const named = games.flatMap((g) => [g.created_by, g.invited, ...api.seats.map((s) => g[s])]);
  const waiting = yourMoveGames(games, me.id);
  const live: LiveGame[] = games.flatMap((g) =>
    g.status === 'over'
      ? []
      : [
          {
            id: g.id,
            status: g.status,
            createdBy: g.created_by,
            invited: g.invited,
            seats: [g[api.seats[0]], g[api.seats[1]]],
            toMove: g.status === 'playing' ? g[g.to_play] : null,
            createdAt: g.created_at,
            updatedAt: g.updated_at,
          },
        ],
  );
  return {
    games,
    live,
    players: [...new Set(named.filter((id): id is string => !!id))],
    yourMove: waiting.length,
    yourMoveGame: waiting.length === 1 ? waiting[0].id : undefined,
    invitations: invitationCount(games, me.id),
  };
}

/** A game of two seats' online play, for the shell: loaded with each family refresh, and acted on from the shell's pages. */
export function seatedOnline<S extends string, Row extends SeatedRow<S>>(
  api: (connection: Api) => SeatedApi<S, Row>,
): GameOnline<SeatedLoad<Row>> {
  return {
    connect(connection) {
      const a = api(connection);
      return {
        load: (me) => loadSeated(a, me),
        actions: {
          join: (id) => a.joinGame(id),
          cancel: (id) => a.cancelGame(id),
          ask: (seat, invited) => a.openGame(a.seats[seat], invited),
          watch: (onChange) => a.watchLobby(onChange),
        },
      };
    },
  };
}

/** What a game of two seats asks of the backend beyond the family: its games and their events, in its own schema. */
export abstract class SeatedApi<S extends string, Row extends SeatedRow<S>> extends Api {
  /** The seat columns of the game's table, the one that moves first first. */
  abstract readonly seats: Seats<S>;
  /** Names the game's realtime channels. */
  protected abstract readonly channelName: string;

  protected get game() {
    return this.db.schema(this.gameSchema);
  }

  private get columns() {
    return `id,rules_version,${this.seats.join(',')},created_by,invited,status,to_play,move_count,result,created_at,updated_at`;
  }

  /**
   * Open games plus the caller's own, most recently active first. The caller's live games come in a
   * query of their own, so finished games and other people's open ones never push them off the list.
   */
  async listGames(me: string): Promise<Row[]> {
    const games = () => this.game.from('games').select(this.columns).order('updated_at', { ascending: false });
    const mine = this.seats.map((s) => `${s}.eq.${me}`).join(',');
    const [live, open, finished] = await Promise.all([
      this.request(games().in('status', ['open', 'playing']).or(mine).limit(100).returns<Row[]>()),
      this.request(games().eq('status', 'open').limit(50).returns<Row[]>()),
      this.request(games().eq('status', 'over').or(mine).limit(20).returns<Row[]>()),
    ]);
    const byId = new Map([live, open, finished].flatMap((r) => r ?? []).map((g) => [g.id, g]));
    return [...byId.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  /** Every finished game the member sat in, or without a member every finished game in the family, most recently ended first. */
  async finishedGames(me?: string): Promise<Row[]> {
    const PAGE = 1000;
    const all: Row[] = [];
    for (let from = 0; ; from += PAGE) {
      const over = this.game.from('games').select(this.columns).eq('status', 'over');
      const page = await this.request(
        (me ? over.or(this.seats.map((s) => `${s}.eq.${me}`).join(',')) : over)
          .order('updated_at', { ascending: false })
          .order('id')
          .range(from, from + PAGE - 1)
          .returns<Row[]>(),
      );
      all.push(...(page ?? []));
      if (!page || page.length < PAGE) return all;
    }
  }

  /** A game open to the family, or with `invited`, to that member alone; the caller sits at `seat`. */
  async openGame(seat: S, invited: string | null = null): Promise<string> {
    return (await this.request(this.game.rpc('open_game', { p_color: seat, p_invited: invited }))) as string;
  }

  async joinGame(id: string): Promise<void> {
    await this.request(this.game.rpc('join_game', { p_game: id }));
  }

  async cancelGame(id: string): Promise<void> {
    await this.request(this.game.rpc('cancel_game', { p_game: id }));
  }

  /** Event number `n`: the caller resigns. */
  async resign(id: string, n: number): Promise<void> {
    await this.request(this.game.rpc('resign', { p_game: id, p_n: n }));
  }

  async loadGame(id: string): Promise<{ game: Row; events: EventRow[] }> {
    const game = await this.request(this.game.from('games').select(this.columns).eq('id', id).maybeSingle<Row>());
    if (!game) throw new ApiError('unknown', `Game ${id} not found`);
    const events =
      (await this.request(
        this.game
          .from('game_events')
          .select('game_id,n,player,event,created_at')
          .eq('game_id', id)
          .lte('n', game.move_count)
          .order('n')
          .returns<EventRow[]>(),
      )) ?? [];
    if (events.length !== game.move_count || events.some((e, i) => e.n !== i + 1))
      throw new ApiError('out_of_sync', 'Game history is incomplete');
    return { game, events };
  }

  /**
   * Calls back whenever the game changes. `ready` fires once the database confirms the subscription,
   * to catch up on anything missed before it. Realtime is only a hint: callers also reload on their own.
   */
  watchGame(id: string, on: { change: () => void; ready: () => void }): () => void {
    const channel = this.db
      .channel(`${this.channelName}:${id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: this.gameSchema, table: 'games', filter: `id=eq.${id}` }, () => on.change())
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') on.ready();
      });
    return () => void this.remove(channel);
  }

  /** Calls back whenever any of the game's games changes, so the lobby can refresh. */
  watchLobby(onChange: () => void): () => void {
    const channel = this.db
      .channel(`${this.channelName}-lobby`)
      .on('postgres_changes', { event: '*', schema: this.gameSchema, table: 'games' }, () => onChange())
      .subscribe();
    return () => void this.remove(channel);
  }

  private async remove(channel: RealtimeChannel) {
    await this.db.removeChannel(channel);
  }
}
