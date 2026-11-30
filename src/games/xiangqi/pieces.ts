/** The traditional discs and the two sets of Chinese chess pieces. */
import { type Color } from './rules/rules';
import { PICTURE_SVG } from './picturePieces';

export const INK: Record<Color, string> = { red: '#B3261E', black: '#1F1A17' };
const FACE = '#F4E4C1';

/** The disc a piece is drawn on. */
export const disc = (c: Color, inner = '') =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="47" fill="${FACE}" stroke="${INK[c]}" stroke-width="4"/><circle cx="50" cy="50" r="40" fill="none" stroke="${INK[c]}" stroke-width="1.5"/>${inner}</svg>`;

const PICTURE_KINDS = ['', 'pawn', 'advisor', 'elephant', 'horse', 'chariot', 'cannon', 'king'];

export const pictureSvg = (kind: number, c: Color) => PICTURE_SVG[`${c}_${PICTURE_KINDS[kind]}`];

/** The traditional characters, by kind: Red's and Black's differ. */
export const CHARACTERS: Record<Color, readonly string[]> = {
  red: ['', '兵', '仕', '相', '傌', '俥', '炮', '帥'],
  black: ['', '卒', '士', '象', '馬', '車', '砲', '將'],
};
