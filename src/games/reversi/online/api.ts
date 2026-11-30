/** What Reversi asks of the backend beyond the family: its games and their moves, in its own schema. */
import { KNOWN } from '../../../net/api';
import { SeatedApi, type SeatedRow } from '../../../net/seated';
import type { Color, Move, Result } from '../rules/rules';

/** The errors Reversi's database functions raise, besides the family's. */
const REVERSI_ERRORS = [
  'game_not_open',
  'game_not_running',
  'own_game',
  'not_invited',
  'bad_player',
  'bad_color',
  'out_of_sync',
  'not_your_turn',
  'not_your_game',
  'bad_square',
  'illegal',
  'too_many_open_games',
] as const;

export type GameRow = SeatedRow<Color, Result>;

const isColor = (v: unknown): v is Color => v === 'black' || v === 'white';
const isSquare = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v < 64;

/** An event as the server stored it, read as a move of the rules; throws on anything else. */
export function moveOf(event: unknown): Move {
  if (typeof event === 'object' && event !== null) {
    const { kind, color, square } = event as Record<string, unknown>;
    if (kind === 'resign' && isColor(color)) return { kind, color };
    if (kind === undefined && isColor(color) && isSquare(square)) return { color, square };
  }
  throw new Error(`Not a Reversi move: ${JSON.stringify(event)}`);
}

/** Reversi's seats, the one that moves first first. */
export const SEATS = ['black', 'white'] as const;

export class ReversiApi extends SeatedApi<Color, GameRow> {
  protected override readonly errors: readonly string[] = [...KNOWN, ...REVERSI_ERRORS];
  readonly seats = SEATS;
  protected readonly channelName = 'reversi';

  /** Move number `n`: the caller's disc on `square`. Throws `out_of_sync` when another event got there first. */
  async play(id: string, n: number, square: number): Promise<void> {
    await this.request(this.game.rpc('play', { p_game: id, p_n: n, p_square: square }));
  }
}
