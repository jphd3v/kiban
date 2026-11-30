import { t } from '../../ui/i18n';
import type { Match } from './online/match';
import { counts, type Color } from './rules/rules';

/** The status line of the online game on the board, once it is not being played: waiting to start, or over. */
export function matchStatus({ row, seat, game }: Match, nameOf: (id: string | null) => string | undefined): string {
  const other = nameOf(seat === 'black' ? row.white : row.black) ?? t('Opponent');
  if (row.status === 'open') {
    const invited = nameOf(row.invited);
    return invited ? t('Waiting for {name} to join', { name: invited }) : t('Waiting for someone to join');
  }
  const r = row.result;
  if (!r) return '';
  if (r.reason === 'resignation') return r.winner === seat ? t('{name} resigned', { name: other }) : t('You resigned');
  const { black, white } = counts(game.board);
  const empty = 64 - black - white;
  if (r.winner === null) {
    const draw = t('A draw, {a}–{b}.', { a: r.black, b: r.white });
    return empty > 0 ? `${draw} ${t('The empty squares are shared.')}` : draw;
  }
  const won = r.winner === 'black' ? r.black : r.white;
  const lost = r.winner === 'black' ? r.white : r.black;
  const line = r.winner === seat ? t('You win {a}–{b}!', { a: won, b: lost }) : t('{name} wins {a}–{b}.', { name: other, a: won, b: lost });
  if (empty === 0) return line;
  return `${line} ${empty === 1 ? t('The empty square counts for the winner.') : t('The {n} empty squares count for the winner.', { n: empty })}`;
}

/** Who had to pass after the last move of the online game, from the player's side. */
export function matchPassText({ row, seat }: Match, passed: Color, nameOf: (id: string | null) => string | undefined): string {
  const other = nameOf(seat === 'black' ? row.white : row.black) ?? t('Opponent');
  return passed === seat
    ? t('You have no move, so {name} plays again.', { name: other })
    : t('{name} has no move, so you play again.', { name: other });
}
