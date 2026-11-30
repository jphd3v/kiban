/** What Mill asks of the backend beyond the family: its games and their moves, in its own schema. */
import { KNOWN } from '../../../net/api';
import { SeatedApi, type SeatedRow } from '../../../net/seated';
import type { Color, Result, Turn } from '../rules/rules';

/** The errors Mill's database functions raise, besides the family's. */
const MILL_ERRORS = [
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
  'must_place',
  'must_move',
  'not_yours',
  'not_adjacent',
  'no_mill',
  'remove_required',
  'cannot_remove',
  'too_many_open_games',
] as const;

export type GameRow = SeatedRow<Color, Result>;

/** Mill's seats, the one that moves first first. */
export const SEATS = ['white', 'black'] as const;

export class MillApi extends SeatedApi<Color, GameRow> {
  protected override readonly errors: readonly string[] = [...KNOWN, ...MILL_ERRORS];
  readonly seats = SEATS;
  protected readonly channelName = 'mill';

  /** Move number `n`: the caller's turn. Throws `out_of_sync` when another event got there first. */
  async play(id: string, n: number, turn: Turn): Promise<void> {
    await this.request(
      this.game.rpc('play', {
        p_game: id,
        p_n: n,
        p_from: turn.kind === 'move' ? turn.from : null,
        p_to: turn.to,
        p_remove: turn.remove ?? null,
      }),
    );
  }
}
