/** What Go asks of the backend beyond the family: games, their events and the player's records. */
import type { RealtimeChannel } from '@supabase/supabase-js';
import type { FinishedGame } from '../../../go/finished';
import type { Level } from '../../../go/rating';
import type { Color, Result } from '../../../go/rules';
import { Api, ApiError, idBatches, KNOWN } from '../../../net/api';
import type { Player } from '../../../net/api';
import type { SealedEvent, Summary } from './log';

/** The errors Go's database functions raise, besides the family's. */
const GO_ERRORS = [
  'game_not_open',
  'game_not_running',
  'game_disputed',
  'own_game',
  'not_invited',
  'bad_player',
  'out_of_sync',
  'broken_chain',
  'not_your_turn',
  'not_your_game',
  'not_scoring',
  'already_accepted',
  'wrong_color',
  'bad_event',
  'bad_summary',
  'bad_game',
  'bad_level',
  'too_many_open_games',
] as const;

export type GameStatus = 'open' | 'playing' | 'scoring' | 'over' | 'disputed';

export interface GameRow {
  id: string;
  size: number;
  komi: number;
  black: string | null;
  white: string | null;
  created_by: string;
  /** The family member an open game is addressed to, who alone can join it; null for a game open to anyone. */
  invited?: string | null;
  status: GameStatus;
  to_play: Color;
  move_count: number;
  result: Result | null;
  rules_version: number;
  /** Black's handicap stones, 0 for an even game. */
  handicap: number;
  /** Hash of the last event; null before the first one. */
  head_hash: string | null;
  black_accepted: boolean;
  white_accepted: boolean;
  dispute: { n: number; reason: string; by: string } | null;
  /** When a player put the game away from the lobby, for both players; a move brings it back. Null otherwise. */
  put_away_at?: string | null;
  created_at: string;
  updated_at: string;
}

export interface EventRow {
  game_id: string;
  n: number;
  player: string;
  /** Untrusted until checked with parseEvent. */
  event: unknown;
  /** When the server stored it. */
  created_at: string;
}

/** One of the player's own finished-game records as the server keeps it. */
export interface RecordRow {
  id: string;
  /** Untrusted until read with `readFinished`. */
  record: unknown;
  uploaded_at: string;
}

/** Where reading the player's records stopped: the last record read. */
export interface RecordCursor {
  uploadedAt: string;
  id: string;
}

const GAME_COLUMNS =
  'id,size,komi,black,white,created_by,invited,status,to_play,move_count,result,rules_version,handicap,head_hash,black_accepted,white_accepted,dispute,put_away_at,created_at,updated_at';

/** A family member with what Go keeps about them, from `player_profiles`. */
export interface GoPlayer extends Player {
  /** EGF-scale rating, worked out by the server from the player's game records; null until their phone reports a level. */
  rating: number | null;
  rated_games: number;
  /** The level the player's rating last started from, and when; null until their phone reports it. */
  level: Level | null;
  rating_since: string | null;
}

type GoPlayerProfile = Pick<GoPlayer, 'id' | 'level' | 'rating' | 'rated_games' | 'rating_since'>;

export class GoApi extends Api {
  protected override readonly errors: readonly string[] = [...KNOWN, ...GO_ERRORS];

  override async me(): Promise<GoPlayer | null> {
    const player = await super.me();
    if (!player) return null;
    return (await this.withGoProfiles([player]))[0];
  }

  override async players(ids: readonly string[]): Promise<GoPlayer[]> {
    return this.withGoProfiles(await super.players(ids));
  }

  override async seenPlayers(me: string): Promise<GoPlayer[]> {
    return this.withGoProfiles(await super.seenPlayers(me));
  }

  private async withGoProfiles(players: readonly Player[]): Promise<GoPlayer[]> {
    if (!players.length) return [];
    const batches = await Promise.all(
      idBatches(players.map((p) => p.id)).map((ids) =>
        this.request(
          this.db
            .schema(this.gameSchema)
            .from('player_profiles')
            .select('id,level,rating,rated_games,rating_since')
            .in('id', ids)
            .returns<GoPlayerProfile[]>(),
        ),
      ),
    );
    const byId = new Map(batches.flatMap((profiles) => profiles ?? []).map((p) => [p.id, p]));
    return players.map((p) => ({ ...p, ...(byId.get(p.id) ?? { level: null, rating: null, rated_games: 0, rating_since: null }) }));
  }

  /**
   * The level the player's rating starts from, and since when: the server works out the rating from
   * their game records since then. An older choice than the stored one changes nothing.
   */
  async setMyLevel(level: Level, since: string): Promise<void> {
    await this.request(this.db.schema(this.gameSchema).rpc('set_my_level', { p_level: level, p_since: since }));
  }

  /**
   * Open games plus the caller's own, most recently active first. The caller's live games come in
   * a query of their own, so finished games and other people's open ones never push them off the list.
   */
  async listGames(me: string): Promise<GameRow[]> {
    const games = () => this.db.schema(this.gameSchema).from('games').select(GAME_COLUMNS).order('updated_at', { ascending: false });
    const mine = `black.eq.${me},white.eq.${me}`;
    const [live, open, finished] = await Promise.all([
      this.request(games().in('status', ['open', 'playing', 'scoring']).or(mine).limit(100).returns<GameRow[]>()),
      this.request(games().eq('status', 'open').limit(50).returns<GameRow[]>()),
      this.request(games().in('status', ['over', 'disputed']).or(mine).limit(20).returns<GameRow[]>()),
    ]);
    const byId = new Map([live, open, finished].flatMap((r) => r ?? []).map((g) => [g.id, g]));
    return [...byId.values()].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }

  /** Every finished game in the family, most recently ended first. */
  async familyFinished(): Promise<GameRow[]> {
    const PAGE = 1000;
    const all: GameRow[] = [];
    for (let from = 0; ; from += PAGE) {
      const page = await this.request(
        this.db
          .schema(this.gameSchema)
          .from('games')
          .select(GAME_COLUMNS)
          .eq('status', 'over')
          .order('updated_at', { ascending: false })
          .order('id')
          .range(from, from + PAGE - 1)
          .returns<GameRow[]>(),
      );
      all.push(...(page ?? []));
      if (!page || page.length < PAGE) return all;
    }
  }

  async createGame(size: number, color: Color, handicap = 0): Promise<string> {
    const args = { p_size: size, p_color: color, p_handicap: handicap };
    return (await this.request(this.db.schema(this.gameSchema).rpc('create_game', args))) as string;
  }

  /** Creates an open game only `player` can join. */
  async askToPlay(player: string, size: number, color: Color, handicap = 0): Promise<string> {
    const args = { p_player: player, p_size: size, p_color: color, p_handicap: handicap };
    return (await this.request(this.db.schema(this.gameSchema).rpc('ask_to_play', args))) as string;
  }

  async joinGame(id: string): Promise<void> {
    await this.request(this.db.schema(this.gameSchema).rpc('join_game', { p_game: id }));
  }

  async cancelGame(id: string): Promise<void> {
    await this.request(this.db.schema(this.gameSchema).rpc('cancel_game', { p_game: id }));
  }

  /** Puts a game the caller sits in away from the lobby for both players, or brings it back. */
  async putAwayGame(id: string, away: boolean): Promise<void> {
    await this.request(this.db.schema(this.gameSchema).rpc('put_away_game', { p_game: id, p_away: away }));
  }

  async gameRow(id: string): Promise<GameRow> {
    const game = await this.request(this.db.schema(this.gameSchema).from('games').select(GAME_COLUMNS).eq('id', id).maybeSingle<GameRow>());
    if (!game) throw new ApiError('unknown', `Game ${id} not found`);
    return game;
  }

  /**
   * Events after number `after`, up to and including `upTo`, in order. Throws `out_of_sync`
   * if any is missing, so a caller never sees a history with gaps.
   */
  async eventsAfter(id: string, after: number, upTo: number): Promise<EventRow[]> {
    const events: EventRow[] = [];
    while (after + events.length < upTo) {
      const from = after + events.length;
      const batch = await this.request(
        this.db
          .schema(this.gameSchema)
          .from('game_events')
          .select('game_id,n,player,event,created_at')
          .eq('game_id', id)
          .gt('n', from)
          .lte('n', upTo)
          .order('n')
          .limit(1000)
          .returns<EventRow[]>(),
      );
      if (!batch?.length || batch.some((e, i) => e.n !== from + i + 1)) throw new ApiError('out_of_sync', 'Game history is incomplete');
      events.push(...batch);
    }
    return events;
  }

  async loadGame(id: string): Promise<{ game: GameRow; events: EventRow[] }> {
    const game = await this.gameRow(id);
    return { game, events: await this.eventsAfter(id, 0, game.move_count) };
  }

  /** Stops a game whose stored history this phone cannot verify, at event `n`. */
  async disputeGame(id: string, n: number, reason: string): Promise<void> {
    await this.request(this.db.schema(this.gameSchema).rpc('dispute_game', { p_game: id, p_n: n, p_reason: reason }));
  }

  /** Appends event number `n`. Throws `out_of_sync` when another event got there first. */
  async addEvent(id: string, n: number, event: SealedEvent, s: Summary): Promise<void> {
    await this.request(
      this.db.schema(this.gameSchema).rpc('add_event', {
        p_game: id,
        p_n: n,
        p_event: event,
        p_status: s.status,
        p_to_play: s.toPlay,
        p_result: s.result,
      }),
    );
  }

  /**
   * Calls back on every new event and game update. `ready` fires once the database
   * confirms the subscription, to catch up on anything missed before it; `lost` when
   * the connection drops (the client reconnects by itself). Realtime is only a hint:
   * callers must also poll, because changes can be missed around reconnects.
   */
  watchGame(
    id: string,
    on: { event: (e: EventRow) => void; game: (g: GameRow) => void; ready: () => void; lost?: (why: string) => void },
  ): () => void {
    const channel = this.db
      .channel(`game:${id}`)
      .on('postgres_changes', { event: 'INSERT', schema: this.gameSchema, table: 'game_events', filter: `game_id=eq.${id}` }, (p) =>
        on.event(p.new as EventRow),
      )
      .on('postgres_changes', { event: 'UPDATE', schema: this.gameSchema, table: 'games', filter: `id=eq.${id}` }, (p) =>
        on.game(p.new as GameRow),
      )
      .on('system', {}, (p: { extension?: string; status?: string }) => {
        if (p.extension === 'postgres_changes' && p.status === 'ok') on.ready();
      })
      .subscribe((status, err) => {
        if (status !== 'SUBSCRIBED') on.lost?.(`${status}${err ? `: ${err.message}` : ''}`);
      });
    return () => void this.remove(channel);
  }

  /** Calls back whenever any game changes, so the lobby can refresh; `name` keeps the shell's watch apart from Go's own. */
  watchLobby(onChange: () => void, onReady: () => void, name = 'lobby'): () => void {
    const channel = this.db
      .channel(name)
      .on('postgres_changes', { event: '*', schema: this.gameSchema, table: 'games' }, () => onChange())
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') onReady();
      });
    return () => void this.remove(channel);
  }

  /**
   * Keeps a finished game on the server as it is, under its own id: sending it again changes
   * nothing, and a recount replaces it.
   */
  async recordFinishedGame(g: FinishedGame, appVersion: string): Promise<void> {
    await this.request(this.db.schema(this.gameSchema).rpc('record_game', { p: g, version: appVersion }));
  }

  /**
   * The player's own records kept or replaced after `after` (the last one the phone has), oldest
   * first, at most `limit`. Each record is untrusted until read with `readFinished`.
   */
  async myRecords(after: RecordCursor | null, limit = 100): Promise<RecordRow[]> {
    return (
      ((await this.request(
        this.db
          .schema(this.gameSchema)
          .rpc('my_game_records', { p_after: after?.uploadedAt ?? null, p_after_id: after?.id ?? null, p_limit: limit }),
      )) as RecordRow[] | null) ?? []
    );
  }

  private async remove(channel: RealtimeChannel) {
    await this.db.removeChannel(channel);
  }
}
