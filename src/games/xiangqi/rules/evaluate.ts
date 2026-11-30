/**
 * How good a position is for the player to move, in hundredths of a soldier: material, plus a table
 * per piece of the points it stands well on (soldiers across the river and near the palace, horses
 * and chariots forward and central, the general at home). The bot's search uses only this, so a
 * stronger evaluation can replace it without touching the search.
 */
import { BLACK, EMPTY, GENERAL, POINTS, kindOf, rankOf, type Position } from './rules';

/** By kind: soldier, advisor, elephant, horse, chariot, cannon, general. */
export const VALUE = [0, 100, 200, 200, 400, 900, 450, 0];

/* Each table is drawn as Red sees the board, rank 9 at the top; Red's point p reads row 9 - rank. */
// prettier-ignore
const TABLES: number[][] = [
  [],
  [ // soldier
     0,  3,  6,  9, 12,  9,  6,  3,  0,
    18, 36, 56, 80,120, 80, 56, 36, 18,
    14, 26, 42, 60, 80, 60, 42, 26, 14,
    10, 20, 30, 34, 40, 34, 30, 20, 10,
     6, 12, 18, 18, 20, 18, 18, 12,  6,
     2,  0,  8,  0,  8,  0,  8,  0,  2,
     0,  0, -2,  0,  4,  0, -2,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
  ],
  [ // advisor
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  3,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
  ],
  [ // elephant
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0, -2,  0,  0,  0, -2,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
    -2,  0,  0,  0,  3,  0,  0,  0, -2,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
  ],
  [ // horse
     4,  8, 16, 12,  4, 12, 16,  8,  4,
     4, 20, 28, 26, 14, 26, 28, 20,  4,
    12, 14, 32, 30, 32, 30, 32, 14, 12,
     8, 24, 18, 30, 26, 30, 18, 24,  8,
     6, 16, 28, 22, 26, 22, 28, 16,  6,
     4, 12, 16, 14, 12, 14, 16, 12,  4,
     2,  6,  8,  6, 10,  6,  8,  6,  2,
     4,  2,  8,  8,  4,  8,  8,  2,  4,
     0,  2,  4,  4, -2,  4,  4,  2,  0,
     0, -4,  0,  0,  0,  0,  0, -4,  0,
  ],
  [ // chariot
     6,  8,  7, 13, 14, 13,  7,  8,  6,
     6, 12,  9, 16, 33, 16,  9, 12,  6,
     6,  8,  7, 14, 16, 14,  7,  8,  6,
     6, 13, 13, 16, 16, 16, 13, 13,  6,
     8, 11, 11, 14, 15, 14, 11, 11,  8,
     8, 12, 12, 14, 15, 14, 12, 12,  8,
     4,  9,  4, 12, 14, 12,  4,  9,  4,
    -2,  8,  4, 12, 12, 12,  4,  8, -2,
     5,  8,  6, 12,  0, 12,  6,  8,  5,
    -6,  6,  4, 12,  0, 12,  4,  6, -6,
  ],
  [ // cannon
     4,  4,  0, -5, -6, -5,  0,  4,  4,
     2,  2,  0, -4, -7, -4,  0,  2,  2,
     1,  1,  0, -5, -4, -5,  0,  1,  1,
     0,  3,  3,  2,  4,  2,  3,  3,  0,
     0,  0,  0,  0,  4,  0,  0,  0,  0,
    -1,  0,  3,  0,  4,  0,  3,  0, -1,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     1,  0,  4,  3,  5,  3,  4,  0,  1,
     0,  1,  2,  2,  2,  2,  2,  1,  0,
     0,  0,  1,  3,  3,  3,  1,  0,  0,
  ],
  [ // general
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,  0,  0,  0,  0,  0,  0,
     0,  0,  0,-15,-15,-15,  0,  0,  0,
     0,  0,  0, -8, -8, -8,  0,  0,  0,
     0,  0,  0,  1,  5,  1,  0,  0,  0,
  ],
];

/** Indexed by piece (kind, plus BLACK for Black's) and point: its worth for Red. */
const WORTH: number[][] = Array.from({ length: 16 }, (_, piece) => {
  const kind = piece & 7;
  if (kind === EMPTY || kind > GENERAL) return [];
  return Array.from({ length: POINTS }, (_, p) => {
    // Black's tables are Red's turned around; every table is symmetric left to right.
    const row = piece & BLACK ? rankOf(p) : 9 - rankOf(p);
    const value = VALUE[kind] + TABLES[kind][row * 9 + (p % 9)];
    return piece & BLACK ? -value : value;
  });
});

export function evaluate(p: Position): number {
  let score = 0;
  for (let s = 0; s < POINTS; s++) {
    const piece = p.board[s];
    if (piece !== EMPTY) score += WORTH[piece][s];
  }
  return p.toPlay === 'red' ? score : -score;
}

export const pieceValue = (piece: number) => VALUE[kindOf(piece)];
