// Player-facing wording for the online lobby, the online game and its outcomes.
import type { LobbyProblem, LobbyState } from './online/lobby';
import type { ActProblem, MatchView } from './online/match';
import type { RefusedReason } from './online/log';
import type { Color, IllegalReason } from '../../go/rules';
import { illegalText, scoringText } from './copy';
import { passTooText, placementHint } from './gameText';
import { familyProblemText } from '../../ui/familyText';
import { phrase, t } from '../../ui/i18n';

const gameProblems = {
  gameTaken: phrase('Someone already joined or cancelled this game.'),
  tooManyOpenGames: phrase('You have too many games waiting for someone to join. Open one and cancel it, then try again.'),
};

/** Why the last action in the online lobby failed. */
export const lobbyProblemText = (p: LobbyProblem) =>
  p === 'gameTaken' || p === 'tooManyOpenGames' ? t(gameProblems[p]) : familyProblemText(p);

const refused: Record<Exclude<RefusedReason, IllegalReason>, string> = {
  notYourTurn: phrase('Wait for your turn.'),
  notScoring: phrase('That only works while counting.'),
  gameOver: phrase('The game has ended.'),
  alreadyAccepted: phrase('You already accepted. Waiting for the other player.'),
  badDeadList: phrase('That is not possible right now.'),
  brokenChain: phrase('That is not possible right now.'),
  hashMismatch: phrase('That is not possible right now.'),
};

const refusedText = (r: RefusedReason) => (r in refused ? t(refused[r as keyof typeof refused]) : illegalText(r as IllegalReason));

export function actProblemText(p: ActProblem): string {
  switch (p.kind) {
    case 'illegal':
      return refusedText(p.reason);
    case 'stale':
      return t('The other player was quicker. Check the board and try again.');
    case 'offline':
      return t('Could not reach the server. If your move arrived, it shows on the board.');
    case 'stopped':
      return t('This game has stopped.');
    case 'rejected':
      return t('Something went wrong with that move. It was reported.');
  }
}

const otherColor = (c: Color): Color => (c === 'black' ? 'white' : 'black');

/** The status line over an online game, from this phone's seat. */
export function onlineStatus(view: MatchView, s: { error: string; preview: number | null; nameOf: (c: Color) => string }): string {
  if (view.kind === 'loading') return s.error || t('Loading game…');
  if (view.kind === 'unsupported') return t('This game was started with a newer version of the app. Update the app to play it.');
  if (view.kind === 'stopped') {
    return t('This game was stopped because the two phones no longer agree about move {n}. A report was sent so it can be fixed.', {
      n: view.n,
    });
  }
  if (s.error) return s.error;
  const { turn, you, state } = view;
  const other = otherColor(you ?? 'black');
  switch (turn) {
    case 'waiting':
      return t('Waiting for someone to join');
    case 'over':
      return t('Game over');
    case 'scoring':
      if (you && state.accepted[you]) return t('You already accepted. Waiting for the other player.');
      if (you && state.accepted[other]) return t('{name} accepted the count. Check the marks, then Count', { name: s.nameOf(other) });
      return scoringText(state.game);
    case 'theirs':
      return t('Waiting for the other player');
    case 'yours': {
      if (s.preview !== null) return placementHint(state.game.size, s.preview);
      const last = state.game.moves[state.game.moves.length - 1];
      if (last?.kind === 'pass') return passTooText({ name: s.nameOf(other) });
      return t('Your turn to play');
    }
  }
}

/** When a family member was last seen with Play online open. */
export function seenText(online: boolean, lastSeen: string | null | undefined, now: number): string {
  if (online) return t('Online now');
  const minutes = Math.max(1, Math.round((now - Date.parse(lastSeen ?? '')) / 60_000));
  if (minutes < 60) return t('Seen {n} min ago', { n: minutes });
  if (minutes < 60 * 24) return t('Seen {n} h ago', { n: Math.round(minutes / 60) });
  return t('Seen {n} d ago', { n: Math.round(minutes / 60 / 24) });
}

/**
 * What shows beside the other player's card: whether they have the app open, or, while this phone can't
 * reach the server, that it is trying again, since their presence is unknown then. No text before anyone joins.
 */
export function opponentStatus(
  reachable: boolean,
  them: string | null,
  lobby: LobbyState | null,
): { tone: 'online' | 'away' | 'offline'; text: string | null } {
  if (!reachable) return { tone: 'offline', text: t('Offline. Trying again…') };
  if (!them || !lobby) return { tone: 'away', text: null };
  if (lobby.isOnline(them)) return { tone: 'online', text: t('Online now') };
  const seen = lobby.playerOf(them)?.last_seen_at;
  return { tone: 'away', text: seen ? seenText(false, seen, lobby.now()) : null };
}

/** The rating-based starting position, before the players choose their own settings. */
export function suggestedStartText(fit: { handicap: number; black: 'a' | 'b' }, name: string): string {
  if (!fit.handicap) return t('Your ratings are close. No extra stones are suggested.');
  if (fit.handicap === 1)
    return fit.black === 'a'
      ? t('Suggested from your ratings: you play Black, and White gets only half a point extra.')
      : t('Suggested from your ratings: {name} plays Black, and White gets only half a point extra.', { name });
  return fit.black === 'a'
    ? t('Suggested from your ratings: you start with {n} black stones.', { n: fit.handicap })
    : t('Suggested from your ratings: {name} starts with {n} black stones.', { name, n: fit.handicap });
}
