/**
 * What a player's own style in Chinese chess is made of, for a bot that learns it from their games:
 * each legal move as a few numbers of about the same size (piece taken, capture, check, crossing the
 * river, which piece moves, leaving it attacked, a soldier's advance, the centre file), and the
 * search bot's own value of the move.
 */
import { evaluate, pieceValue } from './evaluate';
import {
  CANNON,
  CHARIOT,
  EMPTY,
  GENERAL,
  HORSE,
  SOLDIER,
  apply,
  fileOf,
  inCheck,
  kindOf,
  legalCaptures,
  legalTurns,
  play,
  rankOf,
  type GameState,
  type Move,
  type Turn,
} from './rules';

/** Written in the same order as the numbers `styleOf` gives. */
export const STYLE_NAMES = [
  'taken',
  'capture',
  'check',
  'crosses river',
  'chariot',
  'horse',
  'cannon',
  'general',
  'attacked after',
  'soldier advance',
  'centre file',
] as const;

const WIN = 5000;
const CHARIOT_VALUE = pieceValue(CHARIOT);

/** The moves the player to move may choose. */
export const turnsOf = (game: GameState): Turn[] => legalTurns(game);

/** The turn a kept move played; null for a resignation. */
export const turnOfMove = (m: unknown): Turn | null => {
  const move = m as Move;
  return move && 'from' in move ? { from: move.from, to: move.to } : null;
};

/** Whether a point is on Red's side of the river. */
const redHalf = (p: number) => p < 45;

/** The numbers describing `turn`, each from 0 to about 1. */
export function styleOf(game: GameState, turn: Turn): number[] {
  const piece = game.board[turn.from];
  const kind = kindOf(piece);
  const target = game.board[turn.to];
  const after = apply(game, turn);
  const attacked = legalCaptures(after).some((c) => c.to === turn.to);
  const forward = game.toPlay === 'red' ? rankOf(turn.to) - rankOf(turn.from) : rankOf(turn.from) - rankOf(turn.to);
  return [
    target === EMPTY ? 0 : pieceValue(target) / CHARIOT_VALUE,
    target === EMPTY ? 0 : 1,
    inCheck(after) ? 1 : 0,
    redHalf(turn.from) !== redHalf(turn.to) ? 1 : 0,
    kind === CHARIOT ? 1 : 0,
    kind === HORSE ? 1 : 0,
    kind === CANNON ? 1 : 0,
    kind === GENERAL ? 1 : 0,
    attacked ? 1 : 0,
    kind === SOLDIER && forward > 0 ? 1 : 0,
    1 - Math.abs(fileOf(turn.to) - 4) / 4,
  ];
}

/**
 * The search bot's value of `turn`, in points for the player making it: the position after it, with
 * the other side free to take something first; a finished game counts by its winner.
 */
export function valueOf(game: GameState, turn: Turn): number {
  const r = play(game, turn);
  if (!r.ok) return -WIN;
  const { state } = r;
  if (state.result) return state.result.winner === null ? 0 : state.result.winner === game.toPlay ? WIN : -WIN;
  let theirs = evaluate(state);
  for (const c of legalCaptures(state)) theirs = Math.max(theirs, -evaluate(apply(state, c)));
  return -theirs;
}
