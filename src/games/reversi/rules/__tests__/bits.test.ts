import { bitsOf, flipBits, legalBits, moveCount, popcount, squaresOf } from '../bits';
import { evaluate } from '../evaluate';
import {
  BLACK,
  EMPTY,
  WHITE,
  colOf,
  flips,
  fromTranscript,
  isLegal,
  mobility,
  other,
  rowOf,
  type GameState,
  type Position,
} from '../rules';
import { GAMES } from './games/games';

/** Every position of every game, the start included. */
const positions: GameState[] = GAMES.flatMap((g) =>
  Array.from({ length: g.transcript.length / 2 + 1 }, (_, i) => fromTranscript(g.transcript.slice(0, 2 * i))),
);

/** `evaluate` written square by square, as plainly as it reads: what the bot's masks must agree with. */
function plainEvaluate(p: Position): number {
  const b = p.board;
  const sign = (s: number) => (b[s] === BLACK ? 1 : b[s] === WHITE ? -1 : 0);
  const corners = [0, 7, 56, 63];
  const xs = [9, 14, 49, 54];
  const cs = [
    [1, 8],
    [6, 15],
    [48, 57],
    [55, 62],
  ];
  const edges = [
    [1, 8],
    [-1, 8],
    [1, -8],
    [-1, -8],
  ];
  let score = 0;
  let discs = 0;
  let frontier = 0;
  let empty = 0;
  for (let s = 0; s < 64; s++) {
    if (b[s] === EMPTY) {
      empty++;
      continue;
    }
    discs += sign(s);
    const near = [-1, 0, 1].some((dr) =>
      [-1, 0, 1].some((dc) => {
        const r = rowOf(s) + dr;
        const c = colOf(s) + dc;
        return (dr || dc) && r >= 0 && r < 8 && c >= 0 && c < 8 && b[r * 8 + c] === EMPTY;
      }),
    );
    if (near) frontier += sign(s);
  }
  corners.forEach((corner, i) => {
    if (b[corner] !== EMPTY) {
      score += 30 * sign(corner);
      for (const step of edges[i])
        for (let k = 1, s = corner + step; k < 7 && b[s] === b[corner]; k++, s += step) score += 6 * sign(corner);
      return;
    }
    score -= 15 * sign(xs[i]) + 5 * (sign(cs[i][0]) + sign(cs[i][1]));
  });
  score += 6 * (mobility(b, 'black') - mobility(b, 'white'));
  score -= 2 * frontier;
  if (empty <= 16) score += discs;
  return p.toPlay === 'black' ? score : -score;
}

describe('Reversi bot’s board', () => {
  it('counts bits in either half, the sign bit included', () => {
    expect(popcount(0)).toBe(0);
    expect(popcount(-1)).toBe(32);
    expect(popcount(0x80000001 | 0)).toBe(2);
  });

  it('agrees with the rules on every legal square and every disc turned, in every position of every game', () => {
    for (const g of positions) {
      for (const color of ['black', 'white'] as const) {
        const p = bitsOf(g.board, color);
        const o = bitsOf(g.board, other(color));
        const legal = [...Array(64).keys()].filter((s) => isLegal(g.board, color, s));
        expect(squaresOf(legalBits(p, o))).toEqual(legal);
        expect(moveCount(p, o)).toBe(legal.length);
        for (const s of legal) expect(squaresOf(flipBits(p, o, s))).toEqual(flips(g.board, color, s).sort((a, b) => a - b));
      }
    }
  });

  it('judges every position of every game as the plain square-by-square evaluation does', () => {
    for (const g of positions)
      for (const toPlay of ['black', 'white'] as const) expect(evaluate({ ...g, toPlay }) + 0).toBe(plainEvaluate({ ...g, toPlay }) + 0);
  });
});
