/**
 * What a player's own style in Reversi is made of, for a bot that learns it from their games: each
 * legal square as a few numbers of about the same size (discs turned, corner, the squares beside an
 * empty corner, edge, moves left to the other side, discs bordering empty squares), and the search
 * bot's own value of the move.
 */
import { CORNERS, X_SQUARES, evaluate } from './evaluate';
import {
  SQUARES,
  colOf,
  discOf,
  EMPTY,
  flips,
  legalSquares,
  mobility,
  other,
  play,
  rowOf,
  type Disc,
  type GameState,
  type Move,
} from './rules';

const C_SQUARES = [1, 8, 6, 15, 48, 57, 55, 62];
/** Written in the same order as the numbers `styleOf` gives. */
export const STYLE_NAMES = ['turned', 'corner', 'x-square', 'c-square', 'edge', 'their moves', 'frontier'] as const;

/** The squares the player to move may choose. */
export const turnsOf = (game: GameState): number[] => legalSquares(game);

/** The square a kept move played; null for a resignation. */
export const turnOfMove = (m: unknown): number | null => {
  const move = m as Move;
  return move && 'square' in move ? move.square : null;
};

const cornerOpen = (board: readonly Disc[], i: number) => board[CORNERS[i]] === EMPTY;

function frontier(board: readonly Disc[], disc: Disc): number {
  let n = 0;
  for (let s = 0; s < SQUARES; s++) {
    if (board[s] !== disc) continue;
    const r = rowOf(s);
    const c = colOf(s);
    let open = false;
    for (let dr = -1; dr <= 1 && !open; dr++)
      for (let dc = -1; dc <= 1; dc++) {
        const rr = r + dr;
        const cc = c + dc;
        if ((dr || dc) && rr >= 0 && rr < 8 && cc >= 0 && cc < 8 && board[rr * 8 + cc] === EMPTY) {
          open = true;
          break;
        }
      }
    if (open) n++;
  }
  return n;
}

/** The numbers describing playing `square`, each from 0 to about 1. */
export function styleOf(game: GameState, square: number): number[] {
  const r = play(game, square);
  if (!r.ok) return STYLE_NAMES.map(() => 0);
  const board = r.state.board;
  const edge = rowOf(square) % 7 === 0 || colOf(square) % 7 === 0;
  const x = X_SQUARES.findIndex((s) => s === square);
  const c = C_SQUARES.includes(square) ? Math.floor(C_SQUARES.indexOf(square) / 2) : -1;
  return [
    flips(game.board, game.toPlay, square).length / 8,
    CORNERS.includes(square) ? 1 : 0,
    x >= 0 && cornerOpen(game.board, x) ? 1 : 0,
    c >= 0 && cornerOpen(game.board, c) ? 1 : 0,
    edge && !CORNERS.includes(square) ? 1 : 0,
    mobility(board, other(game.toPlay)) / 10,
    frontier(board, discOf(game.toPlay)) / 20,
  ];
}

/** The search bot's value of playing `square`, in points for the player to move: a finished game counts by its winner. */
export function valueOf(game: GameState, square: number): number {
  const r = play(game, square);
  if (!r.ok) return -1000;
  const after = r.state;
  if (after.result) return after.result.winner === null ? 0 : after.result.winner === game.toPlay ? 500 : -500;
  return after.toPlay === game.toPlay ? evaluate(after) : -evaluate(after);
}
