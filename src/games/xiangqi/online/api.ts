/** What xiangqi asks of the backend beyond the family: its games and their moves, in its own schema. */
import { KNOWN } from '../../../net/api';
import { SeatedApi, type SeatedRow } from '../../../net/seated';
import type { Color, Move, Result, Turn } from '../rules/rules';

/** The errors Xiangqi's database functions raise, besides the family's. */
const XIANGQI_ERRORS = [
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
  'not_yours',
  'illegal',
  'too_many_open_games',
] as const;

export type GameRow = SeatedRow<Color, Result>;

const isColor = (v: unknown): v is Color => v === 'red' || v === 'black';
const isPoint = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** An event as the server stored it, read as a move of the rules; throws on anything else. */
export function moveOf(event: unknown): Move {
  if (typeof event === 'object' && event !== null) {
    const { kind, color, from, to } = event as Record<string, unknown>;
    if (kind === 'resign' && isColor(color)) return { kind, color };
    if (kind === undefined && isColor(color) && isPoint(from) && isPoint(to)) return { color, from, to };
  }
  throw new Error(`Not a xiangqi move: ${JSON.stringify(event)}`);
}

/** Xiangqi's seats, the one that moves first first. */
export const SEATS = ['red', 'black'] as const;

export class XiangqiApi extends SeatedApi<Color, GameRow> {
  protected override readonly errors: readonly string[] = [...KNOWN, ...XIANGQI_ERRORS];
  readonly seats = SEATS;
  protected readonly channelName = 'xiangqi';

  /** Move number `n`: the caller's turn. Throws `out_of_sync` when another event got there first. */
  async play(id: string, n: number, turn: Turn): Promise<void> {
    await this.request(
      this.game.rpc('play', {
        p_game: id,
        p_n: n,
        p_from: turn.from,
        p_to: turn.to,
      }),
    );
  }
}
