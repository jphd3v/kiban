import { t } from '../../ui/i18n';
import { QUIET_LIMIT } from './rules/rules';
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
  if (r.reason === 'draw') return t('A draw: {n} moves without a mill', { n: QUIET_LIMIT });
  if (r.reason === 'resignation') return r.winner === seat ? t('{name} resigned', { name: other }) : t('You resigned');
  if (r.reason === 'pieces')
    return r.winner === seat
      ? t('You win! {name} has only two pieces left.', { name: other })
      : t('{name} wins. You have only two pieces left.', { name: other });
  return r.winner === seat ? t('You win! {name} cannot move.', { name: other }) : t('{name} wins. You cannot move.', { name: other });
}
