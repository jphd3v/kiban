/** What checkers asks of the backend beyond the family: its games and their moves, in its own schema. */
import { KNOWN } from '../../../net/api';
import { SeatedApi, type SeatedRow } from '../../../net/seated';
import type { Color, Move, Result, Turn } from '../rules/rules';

/** The errors Checkers's database functions raise, besides the family's. */
const CHECKERS_ERRORS = [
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
  'not_yours',
  'illegal',
  'too_many_open_games',
] as const;

export type GameRow = SeatedRow<Color, Result>;

const isColor = (v: unknown): v is Color => v === 'black' || v === 'white';
const isPath = (v: unknown): v is number[] =>
  Array.isArray(v) && v.length >= 2 && v.every((s) => typeof s === 'number' && Number.isInteger(s));

/** An event as the server stored it, read as a move of the rules; throws on anything else. */
export function moveOf(event: unknown): Move {
  if (typeof event === 'object' && event !== null) {
    const { kind, color, path } = event as Record<string, unknown>;
    if (kind === 'resign' && isColor(color)) return { kind, color };
    if (kind === undefined && isColor(color) && isPath(path)) return { color, path };
  }
  throw new Error(`Not a checkers move: ${JSON.stringify(event)}`);
}

/** Checkers's seats, the one that moves first first. */
export const SEATS = ['black', 'white'] as const;

export class CheckersApi extends SeatedApi<Color, GameRow> {
  protected override readonly errors: readonly string[] = [...KNOWN, ...CHECKERS_ERRORS];
  readonly seats = SEATS;
  protected readonly channelName = 'checkers';

  /** Move number `n`: the caller's turn. Throws `out_of_sync` when another event got there first. */
  async play(id: string, n: number, turn: Turn): Promise<void> {
    await this.request(
      this.game.rpc('play', {
        p_game: id,
        p_n: n,
        p_path: [...turn.path],
      }),
    );
  }
}
