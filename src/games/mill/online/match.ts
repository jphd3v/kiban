/** How an online game's stored events replay as a position, for the shared match hook. */
import type { Match as SeatedMatch, MatchRules } from '../../../net/useMatch';
import { RULES_VERSION, replay, type Color, type GameState, type Move } from '../rules/rules';
import type { GameRow } from './api';

const isColor = (v: unknown): v is Color => v === 'white' || v === 'black';
const isPoint = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v);

/** An event as the server stored it, read as a move of the rules; throws on anything else. */
export function moveOf(event: unknown): Move {
  if (typeof event === 'object' && event !== null) {
    const { kind, color, from, to, remove } = event as Record<string, unknown>;
    const taken = remove === undefined ? {} : isPoint(remove) ? { remove } : null;
    if (kind === 'resign' && isColor(color)) return { kind, color };
    if (kind === 'place' && isColor(color) && isPoint(to) && taken) return { kind, color, to, ...taken };
    if (kind === 'move' && isColor(color) && isPoint(from) && isPoint(to) && taken) return { kind, color, from, to, ...taken };
  }
  throw new Error(`Not a Mill move: ${JSON.stringify(event)}`);
}

export type Match = SeatedMatch<Color, GameRow, GameState>;

export const matchRules: MatchRules<GameState> = { version: RULES_VERSION, replay: (events) => replay(events.map(moveOf)) };
