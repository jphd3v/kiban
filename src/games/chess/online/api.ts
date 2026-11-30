/** What chess asks of the backend beyond the family: its games and their moves, in its own schema. */
import { KNOWN } from '../../../net/api';
import { SeatedApi, type SeatedRow } from '../../../net/seated';
import type { Color, Move, Promotion, Result, Turn } from '../rules/rules';

/** The errors Chess's database functions raise, besides the family's. */
const CHESS_ERRORS = [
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
  'promotion_required',
  'cannot_promote',
  'too_many_open_games',
] as const;

export type GameRow = SeatedRow<Color, Result>;

const isColor = (v: unknown): v is Color => v === 'white' || v === 'black';
const isSquare = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);
const isPromotion = (v: unknown): v is Promotion => v === 'q' || v === 'r' || v === 'b' || v === 'n';

/** An event as the server stored it, read as a move of the rules; throws on anything else. */
export function moveOf(event: unknown): Move {
  if (typeof event === 'object' && event !== null) {
    const { kind, color, from, to, promotion } = event as Record<string, unknown>;
    if (kind === 'resign' && isColor(color)) return { kind, color };
    if (kind === undefined && isColor(color) && isSquare(from) && isSquare(to)) {
      if (promotion === undefined) return { color, from, to };
      if (isPromotion(promotion)) return { color, from, to, promotion };
    }
  }
  throw new Error(`Not a chess move: ${JSON.stringify(event)}`);
}

/** Chess's seats, the one that moves first first. */
export const SEATS = ['white', 'black'] as const;

export class ChessApi extends SeatedApi<Color, GameRow> {
  protected override readonly errors: readonly string[] = [...KNOWN, ...CHESS_ERRORS];
  readonly seats = SEATS;
  protected readonly channelName = 'chess';

  /** Move number `n`: the caller's turn. Throws `out_of_sync` when another event got there first. */
  async play(id: string, n: number, turn: Turn): Promise<void> {
    await this.request(
      this.game.rpc('play', {
        p_game: id,
        p_n: n,
        p_from: turn.from,
        p_to: turn.to,
        p_promotion: turn.promotion ?? null,
      }),
    );
  }
}
