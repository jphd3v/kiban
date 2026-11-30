/**
 * The offline opponent: it scores every empty point near the stones by the lines a stone there would
 * make for itself and would take from the other player, and plays the best. Equal points are chosen
 * by a seeded generator, so a position and a seed always give the same move.
 */
import { EMPTY, SIZE, cellOf, other, type Cell, type GameState } from './rules';

/** A small seeded generator (mulberry32): the same seed, the same numbers. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DIRECTIONS = [
  [0, 1],
  [1, 0],
  [1, 1],
  [1, -1],
] as const;

/** What a line of `length` stones with `open` empty ends is worth. */
function lineValue(length: number, open: number): number {
  if (length >= 5) return 1_000_000;
  if (open === 0) return 0;
  if (length === 4) return open === 2 ? 100_000 : 10_000;
  if (length === 3) return open === 2 ? 5_000 : 500;
  if (length === 2) return open === 2 ? 200 : 50;
  return open === 2 ? 10 : 2;
}

interface Line {
  length: number;
  open: number;
}

/** The line a stone of `cell` at `point` would make in each of the four directions. */
function linesAt(board: readonly Cell[], point: number, cell: Cell): Line[] {
  const row = Math.floor(point / SIZE);
  const column = point % SIZE;
  return DIRECTIONS.map(([dr, dc]) => {
    let length = 1;
    let open = 0;
    for (const sign of [1, -1]) {
      let r = row + sign * dr;
      let c = column + sign * dc;
      while (r >= 0 && r < SIZE && c >= 0 && c < SIZE && board[r * SIZE + c] === cell) {
        length++;
        r += sign * dr;
        c += sign * dc;
      }
      if (r >= 0 && r < SIZE && c >= 0 && c < SIZE && board[r * SIZE + c] === EMPTY) open++;
    }
    return { length, open };
  });
}

/** What a stone of `cell` at `point` would make, summed over the four directions. */
export function valueFor(board: readonly Cell[], point: number, cell: Cell): number {
  return linesAt(board, point, cell).reduce((total, l) => total + lineValue(l.length, l.open), 0);
}

/**
 * `valueFor` and the threats a stone makes together: a four with an open three, two fours or two open
 * threes cannot all be answered, so they count as nearly a win.
 */
function threatValue(board: readonly Cell[], point: number, cell: Cell): number {
  const lines = linesAt(board, point, cell);
  let total = 0;
  let fours = 0;
  let threes = 0;
  for (const l of lines) {
    total += lineValue(l.length, l.open);
    if (l.length === 4 && l.open > 0) fours++;
    else if (l.length === 3 && l.open === 2) threes++;
  }
  if (fours >= 2 || (fours === 1 && threes >= 1)) total += 200_000;
  else if (threes >= 2) total += 50_000;
  return total;
}

/** Whether a stone lies within two points of `point`. */
function nearStones(board: readonly Cell[], point: number): boolean {
  const row = Math.floor(point / SIZE);
  const column = point % SIZE;
  for (let r = Math.max(0, row - 2); r <= Math.min(SIZE - 1, row + 2); r++)
    for (let c = Math.max(0, column - 2); c <= Math.min(SIZE - 1, column + 2); c++) if (board[r * SIZE + c] !== EMPTY) return true;
  return false;
}

/** How many of the best points by the one-move score are looked at a reply deep. */
const CANDIDATES = 8;
/** How much of the other player's best attack after a move counts against it, set against what the move itself is worth. */
const REPLY_WEIGHT = 0.3;

/** What playing `point` is worth to `mine` before the other player answers: lines made count a little more than lines taken. */
export function moveValue(board: readonly Cell[], point: number, mine: Cell, theirs: Cell): number {
  return threatValue(board, point, mine) * 1.1 + threatValue(board, point, theirs);
}

/** The empty points near stones with their one-move scores for `mine` to play, best first. */
function candidates(board: readonly Cell[], mine: Cell, theirs: Cell, random: () => number): { point: number; value: number }[] {
  const out: { point: number; value: number }[] = [];
  for (let p = 0; p < board.length; p++) {
    if (board[p] !== EMPTY || !nearStones(board, p)) continue;
    out.push({ point: p, value: moveValue(board, p, mine, theirs) + random() });
  }
  return out.sort((x, y) => y.value - x.value);
}

/** The most a stone of `cell` could make on any point near stones: what the other player threatens. */
function bestAttack(board: readonly Cell[], cell: Cell): number {
  let best = 0;
  for (let p = 0; p < board.length; p++) {
    if (board[p] === EMPTY && nearStones(board, p)) best = Math.max(best, threatValue(board, p, cell));
  }
  return best;
}

/**
 * The bot's move for the player to play; the game must not be over. The best few points by the one-move
 * score are each tried, and the best the other player could then make is counted against it, so a move
 * that leaves them a winning threat is not played. Equal points go by a seeded generator.
 */
export function botMove(state: GameState, seed: number): number {
  const { board } = state;
  const centre = Math.floor((SIZE * SIZE) / 2);
  if (board.every((c) => c === EMPTY)) return centre;
  const mine = cellOf(state.toPlay);
  const theirs = cellOf(other(state.toPlay));
  const random = rng(seed);
  const options = candidates(board, mine, theirs, random);
  if (options.length === 0) return board.findIndex((c) => c === EMPTY);
  // A win, or the other player's win to stop, is not weighed against anything.
  if (options[0].value >= 1_000_000) return options[0].point;
  let best = options[0].point;
  let bestValue = -Infinity;
  for (const { point, value } of options.slice(0, CANDIDATES)) {
    const after = board.slice();
    after[point] = mine;
    const total = value - REPLY_WEIGHT * bestAttack(after, theirs);
    if (total > bestValue) {
      best = point;
      bestValue = total;
    }
  }
  return best;
}
