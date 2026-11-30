/**
 * Gomoku, freestyle: on a 15×15 board Black and White take turns placing a stone on an empty point,
 * Black first, and the first to make an unbroken line of five or more, across, down or diagonally,
 * wins. A full board without one is a draw. Either player may resign.
 */

export type Color = 'black' | 'white';
export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;
export type Cell = typeof EMPTY | typeof BLACK | typeof WHITE;

export const SIZE = 15;
export const COLUMN_LETTERS = 'ABCDEFGHJKLMNOP';

/**
 * The rules a game is played under, by number. Online games carry it, so an app meeting a higher
 * number knows a newer app made the game. Bump it when a rules change would replay a game differently.
 */
export const RULES_VERSION = 1;

export const other = (c: Color): Color => (c === 'black' ? 'white' : 'black');
export const cellOf = (c: Color): Cell => (c === 'black' ? BLACK : WHITE);

export type Move = { color: Color; kind: 'play'; point: number } | { color: Color; kind: 'resign' };

export type Result = { winner: Color; reason: 'five' | 'resignation' } | { winner: null; reason: 'draw' };

export interface GameState {
  board: readonly Cell[];
  toPlay: Color;
  moves: readonly Move[];
  result?: Result;
  /** The winning line's points, when the game ended with five or more. */
  five?: readonly number[];
}

export type IllegalReason = 'over' | 'outOfBounds' | 'occupied';

export type PlayResult = { ok: true; state: GameState } | { ok: false; reason: IllegalReason };

export const newGame = (): GameState => ({ board: Array<Cell>(SIZE * SIZE).fill(EMPTY), toPlay: 'black', moves: [] });

/** A point's name: its column letter (no I, as on a Go board) and its row counted from the bottom. */
export const pointName = (p: number) => `${COLUMN_LETTERS[p % SIZE]}${SIZE - Math.floor(p / SIZE)}`;

export function pointFromName(name: string): number {
  const column = COLUMN_LETTERS.indexOf(name[0]?.toUpperCase());
  const row = Number(name.slice(1));
  if (column < 0 || !Number.isInteger(row) || row < 1 || row > SIZE) throw new Error(`Not a point: ${name}`);
  return (SIZE - row) * SIZE + column;
}

const DIRECTIONS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
] as const;

/** The longest line of `point`'s colour through it, if it is five or more long. */
export function fiveThrough(board: readonly Cell[], point: number): number[] | null {
  const cell = board[point];
  const row = Math.floor(point / SIZE);
  const column = point % SIZE;
  let best: number[] = [];
  for (const [dr, dc] of DIRECTIONS) {
    const line = [point];
    for (const sign of [1, -1]) {
      for (let r = row + sign * dr, c = column + sign * dc; r >= 0 && r < SIZE && c >= 0 && c < SIZE; r += sign * dr, c += sign * dc) {
        if (board[r * SIZE + c] !== cell) break;
        line.push(r * SIZE + c);
      }
    }
    if (line.length > best.length) best = line;
  }
  return best.length >= 5 ? best : null;
}

export function play(state: GameState, point: number): PlayResult {
  if (state.result) return { ok: false, reason: 'over' };
  if (!Number.isInteger(point) || point < 0 || point >= SIZE * SIZE) return { ok: false, reason: 'outOfBounds' };
  if (state.board[point] !== EMPTY) return { ok: false, reason: 'occupied' };
  const color = state.toPlay;
  const board = state.board.slice();
  board[point] = cellOf(color);
  const moves = [...state.moves, { color, kind: 'play' as const, point }];
  const five = fiveThrough(board, point);
  if (five) return { ok: true, state: { board, toPlay: other(color), moves, result: { winner: color, reason: 'five' }, five } };
  const full = board.every((c) => c !== EMPTY);
  return { ok: true, state: { board, toPlay: other(color), moves, ...(full && { result: { winner: null, reason: 'draw' } }) } };
}

export function resign(state: GameState, color: Color): GameState {
  if (state.result) return state;
  return { ...state, moves: [...state.moves, { color, kind: 'resign' }], result: { winner: other(color), reason: 'resignation' } };
}

/** The game the moves make; throws on a move the rules refuse, or one out of turn. */
export function replay(moves: readonly Move[]): GameState {
  return moves.reduce((state, move) => {
    if (move.kind === 'resign') {
      if (state.result) throw new Error('Resigned after the end');
      return resign(state, move.color);
    }
    if (move.color !== state.toPlay) throw new Error(`Out of turn: ${move.color}`);
    const r = play(state, move.point);
    if (!r.ok) throw new Error(`Refused move ${move.point}: ${r.reason}`);
    return r.state;
  }, newGame());
}

/** The board as 225 characters from A15 row by row, b for Black, w for White and . for empty, then the side to play. */
export function toText(state: GameState): string {
  return state.board.map((c) => (c === BLACK ? 'b' : c === WHITE ? 'w' : '.')).join('') + ' ' + (state.toPlay === 'black' ? 'b' : 'w');
}
