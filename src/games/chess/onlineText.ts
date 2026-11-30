import { t } from '../../ui/i18n';
import type { Match } from './online/match';

/** The status line of the online game on the board, once it is not being played: waiting to start, or over. */
export function matchStatus({ row, seat }: Match, nameOf: (id: string | null) => string | undefined): string {
  const other = nameOf(seat === 'white' ? row.black : row.white) ?? t('Opponent');
  if (row.status === 'open') {
    const invited = nameOf(row.invited);
    return invited ? t('Waiting for {name} to join', { name: invited }) : t('Waiting for someone to join');
  }
  const r = row.result;
  if (!r) return '';
  switch (r.reason) {
    case 'stalemate':
      return t('A draw by stalemate: no move left, but not in check.');
    case 'material':
      return t('A draw: neither side has the pieces left to checkmate.');
    case 'repetition':
      return t('A draw: the same position came a third time.');
    case 'fiftyMoves':
      return t('A draw: 50 moves each with no piece taken and no pawn moved.');
    case 'resignation':
      return r.winner === seat ? t('{name} resigned', { name: other }) : t('You resigned');
    case 'checkmate':
      return r.winner === seat ? t('Checkmate! You win.') : t('Checkmate. {name} wins.', { name: other });
  }
}
