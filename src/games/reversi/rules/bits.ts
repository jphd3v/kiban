/**
 * The bot's own fast board: each side's discs as a 64-bit mask, kept as two 32-bit halves (`lo` for
 * a1 to h4, `hi` for a5 to h8; square s is bit s % 32 of its half), since JavaScript has no 64-bit
 * integers that bitwise operators take. Legal moves for every square at once, and the discs a move
 * turns, come from shifting whole masks one step in each of the eight directions. The phone runs the
 * bot in an interpreter, where this is many times faster than walking the squares one by one; the
 * tests check it against `rules.ts`, which stays the authority.
 */
import { BLACK, WHITE, type Color, type Disc } from './rules';

/** A side's discs, or any set of squares. */
export interface Bits {
  lo: number;
  hi: number;
}

/* Masks that keep a step from wrapping from one edge of the board to the other. */
const NOT_A = 0xfefefefe | 0;
const NOT_H = 0x7f7f7f7f;
const INNER = 0x7e7e7e7e;

/** Each direction as its shift (positive moves toward h8) and the opponent mask a line along it may run through. */
const SHIFTS = [1, -1, 8, -8, 9, -9, 7, -7];
const LINE_MASK = [INNER, INNER, -1, -1, INNER, INNER, INNER, INNER];
/** Where a disc can land after a step: a step east can't land on column a, a step west can't land on h. */
const LAND_MASK = [NOT_A, NOT_H, -1, -1, NOT_A, NOT_H, NOT_H, NOT_A];

/* The result of `step`, in two variables rather than an object, so the search allocates nothing. */
let outLo = 0;
let outHi = 0;

function step(lo: number, hi: number, n: number) {
  if (n > 0) {
    outHi = (hi << n) | (lo >>> (32 - n));
    outLo = lo << n;
  } else {
    const m = -n;
    outLo = (lo >>> m) | (hi << (32 - m));
    outHi = hi >>> m;
  }
}

export function popcount(x: number): number {
  x = x - ((x >>> 1) & 0x55555555);
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333);
  return (((x + (x >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

let movesLo = 0;
let movesHi = 0;

/** The squares where the side with discs `p` may play against discs `o`, left in `movesLo` and `movesHi`. */
function moves(pLo: number, pHi: number, oLo: number, oHi: number) {
  const emptyLo = ~(pLo | oLo);
  const emptyHi = ~(pHi | oHi);
  let mLo = 0;
  let mHi = 0;
  // `step` written out in each loop: this runs twice for every position the bot judges.
  for (let d = 0; d < 8; d++) {
    const n = SHIFTS[d];
    const lineLo = oLo & LINE_MASK[d];
    const lineHi = oHi & LINE_MASK[d];
    let tLo: number;
    let tHi: number;
    if (n > 0) {
      const back = 32 - n;
      tLo = (pLo << n) & lineLo;
      tHi = ((pHi << n) | (pLo >>> back)) & lineHi;
      for (let k = 0; k < 5; k++) {
        const nextHi = (tHi << n) | (tLo >>> back);
        tLo |= (tLo << n) & lineLo;
        tHi |= nextHi & lineHi;
      }
      mLo |= (tLo << n) & emptyLo & LAND_MASK[d];
      mHi |= ((tHi << n) | (tLo >>> back)) & emptyHi & LAND_MASK[d];
    } else {
      const m = -n;
      const back = 32 - m;
      tLo = ((pLo >>> m) | (pHi << back)) & lineLo;
      tHi = (pHi >>> m) & lineHi;
      for (let k = 0; k < 5; k++) {
        const nextLo = (tLo >>> m) | (tHi << back);
        tHi |= (tHi >>> m) & lineHi;
        tLo |= nextLo & lineLo;
      }
      mLo |= ((tLo >>> m) | (tHi << back)) & emptyLo & LAND_MASK[d];
      mHi |= (tHi >>> m) & emptyHi & LAND_MASK[d];
    }
  }
  movesLo = mLo;
  movesHi = mHi;
}

/** The squares the side with `p` may play on, as a mask. */
export function legalBits(p: Bits, o: Bits): Bits {
  moves(p.lo, p.hi, o.lo, o.hi);
  return { lo: movesLo, hi: movesHi };
}

export const hasMove = (p: Bits, o: Bits) => (moves(p.lo, p.hi, o.lo, o.hi), (movesLo | movesHi) !== 0);
export const moveCount = (p: Bits, o: Bits) => (moves(p.lo, p.hi, o.lo, o.hi), popcount(movesLo) + popcount(movesHi));

/** The discs of `o` that a disc of `p` on `square` turns over, as a mask. */
export function flipBits(p: Bits, o: Bits, square: number): Bits {
  let fLo = 0;
  let fHi = 0;
  const startLo = square < 32 ? 1 << square : 0;
  const startHi = square < 32 ? 0 : 1 << (square - 32);
  for (let d = 0; d < 8; d++) {
    const n = SHIFTS[d];
    const lineLo = o.lo & LINE_MASK[d];
    const lineHi = o.hi & LINE_MASK[d];
    let runLo = 0;
    let runHi = 0;
    step(startLo, startHi, n);
    let tLo = outLo & lineLo;
    let tHi = outHi & lineHi;
    while (tLo | tHi) {
      runLo |= tLo;
      runHi |= tHi;
      step(tLo, tHi, n);
      if ((outLo & p.lo) | (outHi & p.hi)) {
        fLo |= runLo;
        fHi |= runHi;
        break;
      }
      tLo = outLo & lineLo;
      tHi = outHi & lineHi;
    }
  }
  return { lo: fLo, hi: fHi };
}

/** A side's discs on a board of the rules. */
export function bitsOf(board: readonly Disc[], color: Color): Bits {
  const disc = color === 'black' ? BLACK : WHITE;
  let lo = 0;
  let hi = 0;
  for (let s = 0; s < 32; s++) if (board[s] === disc) lo |= 1 << s;
  for (let s = 32; s < 64; s++) if (board[s] === disc) hi |= 1 << (s - 32);
  return { lo, hi };
}

export const has = (b: Bits, square: number) => (square < 32 ? (b.lo >>> square) & 1 : (b.hi >>> (square - 32)) & 1) === 1;

/** The squares of a mask, in order. */
export function squaresOf(b: Bits): number[] {
  const out: number[] = [];
  for (let s = 0; s < 64; s++) if (has(b, s)) out.push(s);
  return out;
}
