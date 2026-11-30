import { t } from '../../ui/i18n';
import type { Match } from './online/match';

/** The status line of the online game on the board, once it is not being played: waiting to start, or over. */
export function matchStatus({ row, seat }: Match, nameOf: (id: string | null) => string | undefined): string {
  const other = nameOf(seat === 'red' ? row.black : row.red) ?? t('Opponent');
  if (row.status === 'open') {
    const invited = nameOf(row.invited);
    return invited ? t('Waiting for {name} to join', { name: invited }) : t('Waiting for someone to join');
  }
  const r = row.result;
  if (!r) return '';
  switch (r.reason) {
    case 'material':
      return t('A draw: neither side has a piece left that can attack.');
    case 'repetition':
      return t('A draw: the same position came a third time.');
    case 'moveLimit':
      return t('A draw: 60 moves each with no piece taken.');
    case 'resignation':
      return r.winner === seat ? t('{name} resigned', { name: other }) : t('You resigned');
    case 'checkmate':
      return r.winner === seat ? t('Checkmate! You win.') : t('Checkmate. {name} wins.', { name: other });
    case 'stalemate':
      return r.winner === seat
        ? t('You win: {name} has no move left.', { name: other })
        : t('{name} wins: you have no move left.', { name: other });
    case 'perpetualCheck':
      return r.winner === seat
        ? t('You win: {name} kept repeating the same checks.', { name: other })
        : t('{name} wins: you kept repeating the same checks.', { name: other });
  }
}
