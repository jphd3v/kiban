/** How an online game's stored events replay as a position, for the shared match hook. */
import type { Match as SeatedMatch, MatchRules } from '../../../net/useMatch';
import { RULES_VERSION, replay, type Color, type GameState, type Move } from '../rules/rules';
import type { GameRow } from './api';

const isColor = (v: unknown): v is Color => v === 'black' || v === 'white';

/** An event as the server stored it, read as a move of the rules; throws on anything else. */
export function moveOf(event: unknown): Move {
  if (typeof event === 'object' && event !== null) {
    const { kind, color, point } = event as Record<string, unknown>;
    if (kind === 'resign' && isColor(color)) return { kind, color };
    if (kind === 'play' && isColor(color) && typeof point === 'number') return { kind, color, point };
  }
  throw new Error(`Not a Gomoku move: ${JSON.stringify(event)}`);
}

export type Match = SeatedMatch<Color, GameRow, GameState>;

export const matchRules: MatchRules<GameState> = { version: RULES_VERSION, replay: (events) => replay(events.map(moveOf)) };
