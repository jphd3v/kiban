import { loadGame, loadOnlineGame } from './prefs';
import type { GameSummary } from '../types';

/** Go has a game to continue: an unfinished one on this phone, or an online game left open. */
export function goSummary(account: { id: string } | null): GameSummary {
  const saved = loadGame();
  const unfinished = !!saved && saved.game.phase !== 'over' && saved.game.moves.length > 0;
  if (loadOnlineGame(account?.id)) return { inProgress: true, opponent: 'online' };
  return unfinished ? { inProgress: true, opponent: saved.settings.opponent === 'ai' ? 'bot' : 'human' } : { inProgress: false };
}
