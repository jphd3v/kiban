/**
 * What a player's own style in Nine Men's Morris is made of, for a bot that learns it from their
 * games: each legal turn as a few numbers of about the same size (closing a mill, blocking, building
 * a pair, room to move, junction points, flying), and the search bot's own value of the turn.
 */
import { evaluate } from './bot';
import {
  ADJACENT,
  EMPTY,
  MILLS,
  cellOf,
  legalTurns,
  other,
  phaseOf,
  play,
  type Cell,
  type Color,
  type GameState,
  type Move,
  type Turn,
} from './rules';

/** Written in the same order as the numbers `styleOf` gives. */
export const STYLE_NAMES = [
  'closes a mill',
  'breaks a pair',
  'blocks a pair',
  'builds a pair',
  'their room',
  'own room',
  'junction',
  'flies',
  'opens a mill',
  'leaves them three',
] as const;

/** Every turn the player to move may take. */
export const turnsOf = (game: GameState): Turn[] => legalTurns(game);

/** The turn a kept move was, written the way `turnsOf` writes it; null for a resignation. */
export function turnOfMove(m: unknown): Turn | null {
  const move = m as Move | null;
  if (!move || move.kind === 'resign') return null;
  const remove = move.remove === undefined ? {} : { remove: move.remove };
  return move.kind === 'place' ? { kind: 'place', to: move.to, ...remove } : { kind: 'move', from: move.from, to: move.to, ...remove };
}

const pairs = (board: readonly Cell[], color: Color) =>
  MILLS.filter((m) => m.filter((p) => board[p] === cellOf(color)).length === 2 && m.every((p) => board[p] !== cellOf(other(color)))).length;

const room = (board: readonly Cell[], color: Color) =>
  board.reduce<number>((n, c, p) => n + (c === cellOf(color) ? ADJACENT[p].filter((q) => board[q] === EMPTY).length : 0), 0);

const inMill = (board: readonly Cell[], p: number) => MILLS.some((m) => m.includes(p) && m.every((q) => board[q] === board[p]));

/** The numbers describing `turn`, each from 0 to about 1. */
export function styleOf(game: GameState, turn: Turn): number[] {
  const r = play(game, turn);
  if (!r.ok) return STYLE_NAMES.map(() => 0);
  const me = game.toPlay;
  const them = other(me);
  const before = game.board;
  const after = r.state.board;
  const lineWith = (cell: Cell) => MILLS.filter((m) => m.includes(turn.to) && m.filter((p) => before[p] === cell).length === 2);
  const blocks = lineWith(cellOf(them)).filter((m) => m.every((p) => before[p] !== cellOf(me)));
  const left = after.filter((c) => c === cellOf(them)).length + r.state.inHand[them];
  return [
    turn.remove !== undefined ? 1 : 0,
    turn.remove !== undefined && pairs(before, them) > pairs(after, them) ? 1 : 0,
    blocks.length > 0 ? 1 : 0,
    Math.max(0, pairs(after, me) - pairs(before, me)) / 2,
    room(after, them) / 24,
    room(after, me) / 24,
    ADJACENT[turn.to].length / 4,
    phaseOf(game, me) === 'flying' ? 1 : 0,
    turn.kind === 'move' && inMill(before, turn.from) ? 1 : 0,
    left === 3 ? 1 : 0,
  ];
}

/** The search bot's value of `turn`, in points for the player making it: a finished game counts by its winner. */
export function valueOf(game: GameState, turn: Turn): number {
  const r = play(game, turn);
  if (!r.ok) return -1000000;
  const after = r.state;
  if (after.result) return after.result.winner === null ? 0 : after.result.winner === game.toPlay ? 1000000 : -1000000;
  return -evaluate(after, after.toPlay);
}
