import { t } from '../../ui/i18n';
import type { Match } from './online/match';
import { QUIET_LIMIT } from './rules/rules';

/** The status line of the online game on the board, once it is not being played: waiting to start, or over. */
export function matchStatus({ row, seat }: Match, nameOf: (id: string | null) => string | undefined): string {
  const other = nameOf(seat === 'black' ? row.white : row.black) ?? t('Opponent');
  if (row.status === 'open') {
    const invited = nameOf(row.invited);
    return invited ? t('Waiting for {name} to join', { name: invited }) : t('Waiting for someone to join');
  }
  const r = row.result;
  if (!r) return '';
  switch (r.reason) {
    case 'repetition':
      return t('A draw: the same position came a third time.');
    case 'moveLimit':
      return t('A draw: {n} moves each with no jump and no piece other than a king moved.', { n: QUIET_LIMIT / 2 });
    case 'resignation':
      return r.winner === seat ? t('{name} resigned', { name: other }) : t('You resigned');
    case 'captured':
      return r.winner === seat
        ? t('You win! {name} has no pieces left.', { name: other })
        : t('{name} wins. You have no pieces left.', { name: other });
    case 'blocked':
      return r.winner === seat ? t('You win! {name} cannot move.', { name: other }) : t('{name} wins. You cannot move.', { name: other });
  }
}
