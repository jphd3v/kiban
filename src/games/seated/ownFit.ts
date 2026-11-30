import { fitQuality, type OwnFit } from '../../learn/own';
import { lessonsOf, ownBotOptions } from '../../results/ownBot';
import type { SeatedRow } from '../../net/seated';
import type { SeatedGame, SeatedState } from './types';

/** How well a game's own bot knows the player, from their games on this phone, for Stats; absent for a game with no such bot. */
export function ownFitOf<C extends string, T, G extends SeatedState<C>, Row extends SeatedRow<C>>(
  game: SeatedGame<C, T, G, Row>,
): (() => Promise<OwnFit | null>) | undefined {
  const { learn, id, rules } = game;
  return learn && (async () => fitQuality(learn, lessonsOf(id, rules.version), !!ownBotOptions(id)?.steady));
}
