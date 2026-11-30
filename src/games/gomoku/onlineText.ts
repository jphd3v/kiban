import { t } from '../../ui/i18n';
import type { Match } from './online/match';

/** The status line of the online game on the board, once it is not being played: waiting to start, or over. */
export function matchStatus({ row, seat }: Match, nameOf: (id: string | null) => string | undefined): string {
  const other = nameOf(seat === 'black' ? row.white : row.black) ?? t('Opponent');
  if (row.status === 'open') {
    const invited = nameOf(row.invited);
    return invited ? t('Waiting for {name} to join', { name: invited }) : t('Waiting for someone to join');
  }
  const r = row.result;
  if (!r) return '';
  if (r.reason === 'draw') return t('A draw: the board is full');
  if (r.reason === 'resignation') return r.winner === seat ? t('{name} resigned', { name: other }) : t('You resigned');
  return r.winner === seat ? t('You win!') : t('{name} wins', { name: other });
}
