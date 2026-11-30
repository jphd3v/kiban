// Player-facing wording for the shell's online play: the inbox, the Online page and asking someone.
import { ApiError } from '../net/api';
import { problemOf } from '../net/family';
import { familyProblemText } from '../ui/familyText';
import { t } from '../ui/i18n';

/** How long since `at`, in the largest whole unit: minutes, hours or days. */
export function waitedText(at: string, now: number): string {
  const minutes = Math.max(1, Math.floor((now - Date.parse(at)) / 60_000));
  if (minutes < 60) return t('{n} min', { n: minutes });
  if (minutes < 60 * 24) return t('{n} h', { n: Math.floor(minutes / 60) });
  return t('{n} d', { n: Math.floor(minutes / 60 / 24) });
}

/** Why an action on an online game failed: joining, cancelling or asking someone to play. */
export function lobbyProblemText(e: unknown): string {
  if (e instanceof ApiError && (e.code === 'game_not_open' || e.code === 'not_invited'))
    return t('Someone already joined or cancelled this game.');
  if (e instanceof ApiError && e.code === 'too_many_open_games')
    return t('You have too many games waiting for someone to join. Open one and cancel it, then try again.');
  return familyProblemText(problemOf(e));
}
