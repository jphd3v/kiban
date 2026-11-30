/** What Gomoku asks of the backend beyond the family: its games and their moves, in its own schema. */
import { KNOWN } from '../../../net/api';
import { SeatedApi, type SeatedRow } from '../../../net/seated';
import type { Color, Result } from '../rules/rules';

/** The errors Gomoku's database functions raise, besides the family's. */
const GOMOKU_ERRORS = [
  'game_not_open',
  'game_not_running',
  'own_game',
  'not_invited',
  'bad_player',
  'bad_color',
  'out_of_sync',
  'not_your_turn',
  'not_your_game',
  'bad_point',
  'occupied',
  'too_many_open_games',
] as const;

export type GameRow = SeatedRow<Color, Result>;

/** Gomoku's seats, the one that moves first first. */
export const SEATS = ['black', 'white'] as const;

export class GomokuApi extends SeatedApi<Color, GameRow> {
  protected override readonly errors: readonly string[] = [...KNOWN, ...GOMOKU_ERRORS];
  readonly seats = SEATS;
  protected readonly channelName = 'gomoku';

  /** Move number `n`: the caller's stone on `point`. Throws `out_of_sync` when another event got there first. */
  async play(id: string, n: number, point: number): Promise<void> {
    await this.request(this.game.rpc('play', { p_game: id, p_n: n, p_point: point }));
  }
}
