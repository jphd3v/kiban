/** How an online game's stored events replay as a position, for the shared match hook. */
import type { Match as SeatedMatch, MatchRules } from '../../../net/useMatch';
import { RULES_VERSION, replay, type Color, type GameState } from '../rules/rules';
import { moveOf, type GameRow } from './api';

export type Match = SeatedMatch<Color, GameRow, GameState>;

export const matchRules: MatchRules<GameState> = { version: RULES_VERSION, replay: (events) => replay(events.map(moveOf)) };
