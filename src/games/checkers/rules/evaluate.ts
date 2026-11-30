/**
 * How good a position is for the player to move, in hundredths of a man: material, men nearer to
 * crowning, men kept on the back row while the other side has men to crown, pieces in the centre,
 * and, for the side ahead, fewer pieces left and kings closing in, so a lead turns into a win rather
 * than a draw. The bot's search uses only this, so a stronger evaluation can replace it without
 * touching the search.
 */
import { KING, MAN, SQUARES, WHITE, colOf, colorOf, kindOf, rowOf, type Color, type Position } from './rules';

export const MAN_VALUE = 100;
export const KING_VALUE = 150;

/** Rows a man has advanced from its own back row, 0 to 6. */
const advance = (s: number, c: Color) => (c === 'black' ? rowOf(s) : 7 - rowOf(s));
/** 0 on the edge, up to 3 in the middle, by row and column. */
const central = (s: number) => Math.min(rowOf(s), 7 - rowOf(s)) + Math.min(colOf(s), 7 - colOf(s));
const distance = (a: number, b: number) => Math.max(Math.abs(rowOf(a) - rowOf(b)), Math.abs(colOf(a) - colOf(b)));

export function evaluate(p: Position): number {
  const score = { black: 0, white: 0 };
  const material = { black: 0, white: 0 };
  const men = { black: 0, white: 0 };
  const pieces: Record<Color, number[]> = { black: [], white: [] };
  for (let s = 0; s < SQUARES; s++) {
    const piece = p.board[s];
    const c = colorOf(piece);
    if (!c) continue;
    pieces[c].push(s);
    if (kindOf(piece) === MAN) {
      men[c]++;
      material[c] += MAN_VALUE;
      score[c] += 3 * advance(s, c) + central(s);
    } else {
      material[c] += KING_VALUE;
      score[c] += 2 * central(s);
    }
  }
  // A man left on the back row keeps the other side from crowning there.
  for (const c of ['black', 'white'] as const) {
    const them: Color = c === 'black' ? 'white' : 'black';
    if (men[them] === 0) continue;
    for (const s of pieces[c]) if (kindOf(p.board[s]) === MAN && advance(s, c) === 0) score[c] += 6;
  }
  const lead = material.black - material.white;
  if (lead !== 0) {
    const ahead: Color = lead > 0 ? 'black' : 'white';
    const behind: Color = lead > 0 ? 'white' : 'black';
    const left = pieces.black.length + pieces.white.length;
    // Trading down while ahead is worth up to about a third of a man.
    score[ahead] += (24 - left) * 3;
    // The side ahead brings its kings toward the other side's pieces, so a won ending is played out.
    for (const s of pieces[ahead]) {
      if (kindOf(p.board[s]) !== KING || pieces[behind].length === 0) continue;
      score[ahead] -= 2 * Math.min(...pieces[behind].map((t) => distance(s, t)));
    }
  }
  const total = material.black - material.white + score.black - score.white;
  return p.toPlay === 'black' ? total : -total;
}

/** A piece's value, by its code on the board. */
export const pieceValue = (piece: number) => ((piece & ~WHITE) === KING ? KING_VALUE : MAN_VALUE);
