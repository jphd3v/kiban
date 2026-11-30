/** How the pieces look: pictures of what they are, or their traditional characters. Only the look. */
export type PieceStyle = 'pictures' | 'characters';

const PIECES_KEY = 'xiangqi.pieces';

export function loadPieceStyle(): PieceStyle {
  try {
    return localStorage.getItem(PIECES_KEY) === 'characters' ? 'characters' : 'pictures';
  } catch {
    return 'pictures';
  }
}

export function savePieceStyle(style: PieceStyle) {
  try {
    localStorage.setItem(PIECES_KEY, style);
  } catch {
    // Only the look is lost on a restart.
  }
}
