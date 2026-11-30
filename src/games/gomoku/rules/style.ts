/**
 * What a player's own style in Gomoku is made of, for a bot that learns it from their games: each
 * candidate point as a few numbers of about the same size (the lines it makes, the opponent's lines it
 * blocks, nearness to the centre, to the last move and to stones), and the search bot's own value of it.
 */
import { moveValue } from './bot';
import { EMPTY, SIZE, cellOf, other, play, type Cell, type GameState, type Move } from './rules';

/** Written in the same order as the numbers `styleOf` gives. */
export const STYLE_NAMES = [
  'five',
  'open four',
  'four',
  'open three',
  'blocks four',
  'blocks open three',
  'from centre',
  'by last move',
  'by own stones',
  'by their stones',
] as const;

const CENTRE = Math.floor((SIZE * SIZE) / 2);
const DIRECTIONS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
] as const;

/**
 * Every empty point within two of a stone, or the centre on an empty board. The whole board is
 * hundreds of points, which slows training and flattens the softmax, and a player's move is nearly
 * always in this window (the search bot's own is).
 */
export function turnsOf(game: GameState): number[] {
  const { board } = game;
  if (board.every((c) => c === EMPTY)) return [CENTRE];
  const out: number[] = [];
  for (let p = 0; p < board.length; p++) {
    if (board[p] !== EMPTY) continue;
    const row = Math.floor(p / SIZE);
    const col = p % SIZE;
    let near = false;
    for (let r = Math.max(0, row - 2); r <= Math.min(SIZE - 1, row + 2) && !near; r++)
      for (let c = Math.max(0, col - 2); c <= Math.min(SIZE - 1, col + 2); c++)
        if (board[r * SIZE + c] !== EMPTY) {
          near = true;
          break;
        }
    if (near) out.push(p);
  }
  return out;
}

/** The point a kept move played; null for a resignation. */
export const turnOfMove = (m: unknown): number | null => {
  const move = m as Move;
  return move && move.kind === 'play' ? move.point : null;
};

/** The longest line (length, then open ends) a stone of `cell` at `point` would make in any direction. */
function bestLine(board: readonly Cell[], point: number, cell: Cell): { length: number; open: number } {
  const row = Math.floor(point / SIZE);
  const col = point % SIZE;
  let top = { length: 1, open: 0 };
  for (const [dr, dc] of DIRECTIONS) {
    let length = 1;
    let open = 0;
    for (const sign of [1, -1]) {
      let r = row + sign * dr;
      let c = col + sign * dc;
      while (r >= 0 && r < SIZE && c >= 0 && c < SIZE && board[r * SIZE + c] === cell) {
        length++;
        r += sign * dr;
        c += sign * dc;
      }
      if (r >= 0 && r < SIZE && c >= 0 && c < SIZE && board[r * SIZE + c] === EMPTY) open++;
    }
    if (length > top.length || (length === top.length && open > top.open)) top = { length, open };
  }
  return top;
}

function neighbours(board: readonly Cell[], point: number, cell: Cell): number {
  const row = Math.floor(point / SIZE);
  const col = point % SIZE;
  let n = 0;
  for (let dr = -1; dr <= 1; dr++)
    for (let dc = -1; dc <= 1; dc++) {
      const r = row + dr;
      const c = col + dc;
      if ((dr || dc) && r >= 0 && r < SIZE && c >= 0 && c < SIZE && board[r * SIZE + c] === cell) n++;
    }
  return n;
}

/** The numbers describing playing `point`, each from 0 to about 1. */
export function styleOf(game: GameState, point: number): number[] {
  const mine = cellOf(game.toPlay);
  const theirs = cellOf(other(game.toPlay));
  const own = bestLine(game.board, point, mine);
  const their = bestLine(game.board, point, theirs);
  const row = Math.floor(point / SIZE);
  const col = point % SIZE;
  const last = game.moves[game.moves.length - 1];
  const lastNear =
    last?.kind === 'play' && Math.max(Math.abs(Math.floor(last.point / SIZE) - row), Math.abs((last.point % SIZE) - col)) <= 1;
  return [
    own.length >= 5 ? 1 : 0,
    own.length === 4 && own.open === 2 ? 1 : 0,
    own.length === 4 && own.open > 0 ? 1 : 0,
    own.length === 3 && own.open === 2 ? 1 : 0,
    their.length >= 4 ? 1 : 0,
    their.length === 3 && their.open === 2 ? 1 : 0,
    Math.max(Math.abs(row - 7), Math.abs(col - 7)) / 7,
    lastNear ? 1 : 0,
    neighbours(game.board, point, mine) / 8,
    neighbours(game.board, point, theirs) / 8,
  ];
}

/** The search bot's value of playing `point`, for the player to move, before the other player answers. */
export function valueOf(game: GameState, point: number): number {
  if (!play(game, point).ok) return -1000;
  return moveValue(game.board, point, cellOf(game.toPlay), cellOf(other(game.toPlay)));
}
