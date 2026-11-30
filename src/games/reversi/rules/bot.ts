/**
 * The offline opponent: alpha-beta search, deepened one move at a time while a fixed number of
 * positions allows. Near the end the search reaches the last move and plays for the final score.
 * Corners are tried first and the squares that give a corner away last. A pass is no move: when the
 * other side must pass, the same side searches on. A position and a seed always give the same move;
 * the seed adds a few points to each of the bot's choices, so among moves about as good it picks a
 * different one from game to game. The search runs on the bot's own fast board (`bits.ts`).
 */
import { bitsOf, flipBits, hasMove, legalBits, popcount, type Bits } from './bits';
import { CORNERS, X_SQUARES, evaluateBits } from './evaluate';
import { SQUARES, legalSquares, other, type GameState } from './rules';
import { budgetOf } from './levels';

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

const MAX_DEPTH = SQUARES;
/** About a second a move on a phone, delay included. */
export const BUDGET = 12_000;
/** A won game scores above any evaluation, by its margin. */
const WIN = 100_000;
/** The most the seed adds to a move's score, in points. */
const JITTER = 3;

class OutOfBudget extends Error {}

const count = (b: Bits) => popcount(b.lo) + popcount(b.hi);
const isSet = (b: Bits, s: number) => (s < 32 ? (b.lo >>> s) & 1 : (b.hi >>> (s - 32)) & 1) === 1;

/** The final score for the side with `p` when neither side can move: a win or loss, by its margin with the empty squares. */
function final(p: Bits, o: Bits): number {
  const mine = count(p);
  const theirs = count(o);
  const empty = SQUARES - mine - theirs;
  if (mine > theirs) return WIN + mine + empty - theirs;
  if (mine < theirs) return -WIN - (theirs + empty - mine);
  return 0;
}

/** The squares of `moves`: corners first, the squares beside an empty corner last, the rest in order. */
function ordered(moves: Bits, p: Bits, o: Bits): number[] {
  const first: number[] = [];
  const middle: number[] = [];
  const last: number[] = [];
  for (let s = 0; s < SQUARES; s++) {
    if (!isSet(moves, s)) continue;
    const x = X_SQUARES.indexOf(s);
    if (CORNERS.includes(s)) first.push(s);
    else if (x >= 0 && !isSet(p, CORNERS[x]) && !isSet(o, CORNERS[x])) last.push(s);
    else middle.push(s);
  }
  return first.concat(middle, last);
}

interface Search {
  left: number;
}

/** The value of playing `square` for the side with `p`, searched `depth` moves on. */
function valueOf(p: Bits, o: Bits, square: number, depth: number, alpha: number, beta: number, s: Search): number {
  const f = flipBits(p, o, square);
  const bit = square < 32 ? { lo: 1 << square, hi: 0 } : { lo: 0, hi: 1 << (square - 32) };
  const mine = { lo: p.lo | f.lo | bit.lo, hi: p.hi | f.hi | bit.hi };
  const theirs = { lo: o.lo & ~f.lo, hi: o.hi & ~f.hi };
  if (hasMove(theirs, mine)) return -search(theirs, mine, depth, -beta, -alpha, s);
  // The other side passes: the same player moves again, from the same side of the window.
  if (hasMove(mine, theirs)) return search(mine, theirs, depth, alpha, beta, s);
  return final(mine, theirs);
}

/** The value for the side with `p`, to move and with a move. */
function search(p: Bits, o: Bits, depth: number, alpha: number, beta: number, s: Search): number {
  if (--s.left < 0) throw new OutOfBudget();
  if (depth <= 0) return evaluateBits(p, o);
  let best = -Infinity;
  for (const square of ordered(legalBits(p, o), p, o)) {
    const value = valueOf(p, o, square, depth - 1, alpha, beta, s);
    if (value > best) best = value;
    if (value > alpha) alpha = value;
    if (alpha >= beta) break;
  }
  return best;
}

/** The bot's move for the player to move; the game must not be over. */
export function botMove(state: GameState, seed: number, budget = BUDGET): number {
  const random = rng(seed);
  const shuffled = legalSquares(state)
    .map((sq) => ({ sq, k: random(), bonus: Math.floor(random() * (JITTER + 1)) }))
    .sort((a, b) => a.k - b.k);
  if (shuffled.length === 0) throw new Error('No legal move');
  const bonus = new Map(shuffled.map(({ sq, bonus }) => [sq, bonus]));
  const p = bitsOf(state.board, state.toPlay);
  const o = bitsOf(state.board, other(state.toPlay));
  const rank = (sq: number) => {
    const x = X_SQUARES.indexOf(sq);
    if (CORNERS.includes(sq)) return 2;
    return x >= 0 && state.board[CORNERS[x]] === 0 ? 0 : 1;
  };
  let squares = shuffled.map(({ sq }) => sq).sort((a, b) => rank(b) - rank(a));
  if (squares.length === 1) return squares[0];
  const empty = SQUARES - count(p) - count(o);
  const s: Search = { left: budget };
  let chosen = squares[0];
  for (let depth = 1; depth <= MAX_DEPTH; depth++) {
    let best = -Infinity;
    let bestSquare: number | null = null;
    try {
      for (const sq of squares) {
        // A score the search reached the end for is exact, and the seed leaves it as it is.
        const raw = valueOf(p, o, sq, depth - 1, best - JITTER, Infinity, s);
        const value = Math.abs(raw) < WIN ? raw + bonus.get(sq)! : raw;
        if (value > best) {
          best = value;
          bestSquare = sq;
        }
      }
    } catch (e) {
      if (!(e instanceof OutOfBudget)) throw e;
      // The best move so far was searched first, so a move that beat it in this pass is better.
      if (bestSquare !== null) chosen = bestSquare;
      break;
    }
    chosen = bestSquare!;
    // Searched to the last empty square: every line ended, so deeper finds nothing new.
    if (depth >= empty) break;
    squares = [chosen, ...squares.filter((sq) => sq !== chosen)];
  }
  return chosen;
}

/** The bot's move at a level (`levels.ts`): a position, a seed and a level always give the same move. */
export const botMoveAt = (state: GameState, seed: number, level: number): number => botMove(state, seed, budgetOf(level));
