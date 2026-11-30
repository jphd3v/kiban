import { Api, ApiError, type Account, type Player } from '../net/api';
import { SeatedApi, type EventRow, type SeatedRow, type Seats } from '../net/seated';

export const ME = 'aaaaaaaa-0000-4000-8000-000000000001';
export const PEER = 'bbbbbbbb-0000-4000-8000-000000000002';
export const gameId = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;

/** What the fake needs of a game's rules to judge its turns as the game's database does. */
export interface FakeRules<S extends string, G, T> {
  seats: Seats<S>;
  newGame: () => G;
  play: (state: G, turn: T) => { ok: true; state: G } | { ok: false; reason: string };
  resign: (state: G, seat: S) => G;
  /** The event the database stores for `turn`, played from `seat`. */
  event: (turn: T, seat: S) => unknown;
  /** The error the database raises for a refused turn, when it isn't the rules' own reason. */
  refusal?: (reason: string) => string;
}

type Row<S extends string> = SeatedRow<S> & { result: unknown };

/**
 * A game's server in memory, for screen tests: this phone's member, one other, and their games. It
 * judges turns with the rules, as the database does, and tells watchers at once.
 */
export class FakeSeated<S extends string, G extends { toPlay: S; result?: unknown }, T> extends SeatedApi<S, Row<S>> {
  readonly seats: Seats<S>;
  protected readonly channelName = 'fake';
  people: Player[] = [
    { id: ME, name: 'John Doe', avatar: null, last_seen_at: '2026-11-11T10:00:00Z' },
    { id: PEER, name: 'Jane Doe', avatar: '🦉', last_seen_at: '2026-11-11T10:00:00Z' },
  ];
  games = new Map<string, { row: Row<S>; state: G; events: EventRow[] }>();
  present: (string | null)[] = [];
  private watchers = new Set<() => void>();

  constructor(private readonly rules: FakeRules<S, G, T>) {
    // Every call the screen makes is answered here, so the fake needs no client.
    super(null as never);
    this.seats = rules.seats;
  }

  override extend<T extends Api>(): T {
    return this as never;
  }
  override async account(): Promise<Account> {
    return { id: ME, email: 'john.doe@example.com' };
  }
  override async me() {
    return this.people[0];
  }
  override async players(ids: readonly string[]) {
    return this.people.filter((p) => ids.includes(p.id));
  }
  override async seenPlayers(me: string) {
    return this.people.filter((p) => p.id !== me);
  }
  override async takenAvatars() {
    return [];
  }
  override async bePresent(game: string | null) {
    this.present.push(game);
    return new Date(Date.now()).toISOString();
  }

  override async listGames(me: string) {
    return [...this.games.values()]
      .map((g) => g.row)
      .filter((g) => g.status === 'open' || this.seats.some((s) => g[s] === me))
      .map((g) => ({ ...g }));
  }
  override async openGame(color: S, invited: string | null = null) {
    return this.open(ME, color, invited);
  }
  override async joinGame(id: string) {
    this.join(ME, id);
  }
  override async cancelGame(id: string) {
    const g = this.games.get(id);
    if (!g || g.row.status !== 'open' || g.row.created_by !== ME) throw new ApiError('game_not_open', 'game_not_open');
    this.games.delete(id);
    this.changed();
  }
  async play(id: string, n: number, turn: T) {
    this.move(ME, id, n, turn);
  }
  override async resign(id: string, n: number) {
    this.resignAs(ME, id, n);
  }
  override async loadGame(id: string) {
    const g = this.games.get(id);
    if (!g) throw new ApiError('unknown', 'not found');
    return { game: { ...g.row }, events: [...g.events] };
  }
  override watchGame(_id: string, on: { change: () => void; ready: () => void }) {
    this.watchers.add(on.change);
    on.ready();
    return () => void this.watchers.delete(on.change);
  }
  override watchLobby(onChange: () => void) {
    this.watchers.add(onChange);
    return () => void this.watchers.delete(onChange);
  }

  /** A game `by` opens, playing `color`, for anyone or for `invited` alone. */
  open(by: string, color: S, invited: string | null = null): string {
    const id = gameId(this.games.size + 1);
    const seats = Object.fromEntries(this.seats.map((s) => [s, s === color ? by : null])) as { [K in S]: string | null };
    const row = {
      id,
      rules_version: 1,
      ...seats,
      created_by: by,
      invited,
      status: 'open',
      to_play: this.seats[0],
      move_count: 0,
      result: null,
      created_at: '2026-11-11T10:00:00Z',
      updated_at: '2026-11-11T10:00:00Z',
    } as Row<S>;
    this.games.set(id, { row, state: this.rules.newGame(), events: [] });
    this.changed();
    return id;
  }

  join(by: string, id: string) {
    const g = this.games.get(id);
    if (!g || g.row.status !== 'open') throw new ApiError('game_not_open', 'game_not_open');
    if (g.row.invited && g.row.invited !== by) throw new ApiError('not_invited', 'not_invited');
    for (const s of this.seats) Object.assign(g.row, { [s]: g.row[s] ?? by });
    g.row.status = 'playing';
    this.changed();
  }

  move(by: string, id: string, n: number, turn: T) {
    const g = this.running(by, id, n);
    if (g.row[g.row.to_play] !== by) throw new ApiError('not_your_turn', 'not_your_turn');
    const r = this.rules.play(g.state, turn);
    if (!r.ok) throw new ApiError(this.rules.refusal?.(r.reason) ?? r.reason, r.reason);
    this.record(g, by, r.state, this.rules.event(turn, g.row.to_play));
  }

  resignAs(by: string, id: string, n: number) {
    const g = this.running(by, id, n);
    const color = this.seats.find((s) => g.row[s] === by)!;
    this.record(g, by, this.rules.resign(g.state, color), { kind: 'resign', color });
  }

  private running(by: string, id: string, n: number) {
    const g = this.games.get(id);
    if (!g || g.row.status !== 'playing') throw new ApiError('game_not_running', 'game_not_running');
    if (!this.seats.some((s) => g.row[s] === by)) throw new ApiError('not_your_game', 'not_your_game');
    if (n !== g.row.move_count + 1) throw new ApiError('out_of_sync', 'out_of_sync');
    return g;
  }

  private record(g: { row: Row<S>; state: G; events: EventRow[] }, by: string, state: G, event: unknown) {
    g.state = state;
    g.events.push({ game_id: g.row.id, n: g.row.move_count + 1, player: by, event, created_at: '2026-11-11T10:00:00Z' });
    Object.assign(g.row, {
      move_count: g.row.move_count + 1,
      to_play: state.toPlay,
      status: state.result ? 'over' : 'playing',
      result: state.result ?? null,
    });
    this.changed();
  }

  private changed() {
    this.watchers.forEach((on) => on());
  }
}
