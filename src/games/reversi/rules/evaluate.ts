/**
 * How good a position is for the player to move, in points: corners, which can never be lost, and
 * the edge discs held from them; the squares next to an empty corner, which give it away; having
 * more moves than the other side; fewer discs bordering empty squares, which hand the other side
 * moves; and, late in the game, the discs themselves. The bot's search uses only this, so a stronger
 * evaluation can replace it without touching the search.
 */
import { bitsOf, has, moveCount, popcount, type Bits } from './bits';
import { other, type Position } from './rules';

export const CORNERS = [0, 7, 56, 63];
/** For each corner, the diagonal square next to it (an X-square) and the two edge squares beside it (C-squares). */
export const X_SQUARES = [9, 14, 49, 54];
const C_SQUARES = [
  [1, 8],
  [6, 15],
  [48, 57],
  [55, 62],
];
/** For each corner, the two directions along its edges. */
const EDGES = [
  [1, 8],
  [-1, 8],
  [1, -8],
  [-1, -8],
];

const CORNER = 30;
const X_SQUARE = 15;
const C_SQUARE = 5;
const STABLE = 6;
const MOVE = 6;
const FRONTIER = 2;
/** From this many empty squares on, each disc counts. */
const LATE = 16;

/** 1 for the mover's disc on `s`, -1 for the other side's, 0 for none. */
const owner = (p: Bits, o: Bits, s: number) => (has(p, s) ? 1 : has(o, s) ? -1 : 0);

/** The mover's lead in discs that run unbroken along an edge from a corner they hold: they can't be turned. */
function stableEdges(p: Bits, o: Bits): number {
  let lead = 0;
  for (let i = 0; i < 4; i++) {
    const corner = CORNERS[i];
    const side = owner(p, o, corner);
    if (side === 0) continue;
    for (let e = 0; e < 2; e++) {
      const step = EDGES[i][e];
      for (let k = 1, s = corner + step; k < 7 && owner(p, o, s) === side; k++, s += step) lead += side;
    }
  }
  return lead;
}

/** The squares next to an empty square, in any direction. */
function nextToEmpty(p: Bits, o: Bits): Bits {
  const eLo = ~(p.lo | o.lo);
  const eHi = ~(p.hi | o.hi);
  // Along a row first, kept from wrapping round the edge, then up and down from those.
  const rowLo = eLo | ((eLo << 1) & 0xfefefefe) | ((eLo >>> 1) & 0x7f7f7f7f);
  const rowHi = eHi | ((eHi << 1) & 0xfefefefe) | ((eHi >>> 1) & 0x7f7f7f7f);
  return {
    lo: rowLo | (rowLo << 8) | (rowLo >>> 8) | (rowHi << 24),
    hi: rowHi | (rowHi << 8) | (rowHi >>> 8) | (rowLo >>> 24),
  };
}

/** The value for the side with discs `p`, to move, against `o`. */
export function evaluateBits(p: Bits, o: Bits): number {
  const mine = popcount(p.lo) + popcount(p.hi);
  const theirs = popcount(o.lo) + popcount(o.hi);
  let score = 0;
  for (let i = 0; i < 4; i++) {
    const corner = owner(p, o, CORNERS[i]);
    if (corner !== 0) {
      score += CORNER * corner;
      continue;
    }
    score -= X_SQUARE * owner(p, o, X_SQUARES[i]);
    score -= C_SQUARE * (owner(p, o, C_SQUARES[i][0]) + owner(p, o, C_SQUARES[i][1]));
  }
  score += STABLE * stableEdges(p, o);
  score += MOVE * (moveCount(p, o) - moveCount(o, p));
  const near = nextToEmpty(p, o);
  score -= FRONTIER * (popcount(p.lo & near.lo) + popcount(p.hi & near.hi) - popcount(o.lo & near.lo) - popcount(o.hi & near.hi));
  if (64 - mine - theirs <= LATE) score += mine - theirs;
  return score;
}

export const evaluate = (position: Position) =>
  evaluateBits(bitsOf(position.board, position.toPlay), bitsOf(position.board, other(position.toPlay)));
