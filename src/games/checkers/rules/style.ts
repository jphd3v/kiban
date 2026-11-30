/**
 * What a player's own style in English draughts is made of, for a bot that learns it from their
 * games: each legal turn as a few numbers of about the same size (pieces taken, crowning, a king
 * moving, how far a man has come, leaving the back row, ending on an edge, the middle, being
 * left to a capture), and the search bot's own value of the position the turn leads to.
 */
import { evaluate } from './evaluate';
import { KING, MAN, colOf, colorOf, jumped, kindOf, legalTurns, play, rowOf, type GameState, type Move, type Turn } from './rules';

/** Written in the same order as the numbers `styleOf` gives. */
export const STYLE_NAMES = ['taken', 'crowns', 'king', 'advance', 'back row', 'edge', 'centre', 'exposed'] as const;

/** The turns the player to move may choose. */
export const turnsOf = (game: GameState): Turn[] => legalTurns(game);

/** The turn a kept move made; null for a resignation. */
export const turnOfMove = (m: unknown): Turn | null => {
  const move = m as Move | null;
  return move && 'path' in move ? { path: [...move.path] } : null;
};

/** The numbers describing making `turn`, each from 0 to about 1. */
export function styleOf(game: GameState, turn: Turn): number[] {
  const r = play(game, turn);
  if (!r.ok) return STYLE_NAMES.map(() => 0);
  const from = turn.path[0];
  const to = turn.path[turn.path.length - 1];
  const piece = game.board[from];
  const black = colorOf(piece) === 'black';
  const wasMan = kindOf(piece) === MAN;
  const crowns = wasMan && kindOf(r.state.board[to]) === KING;
  const rows = black ? rowOf(to) : 7 - rowOf(to);
  const backRow = black ? rowOf(from) === 0 : rowOf(from) === 7;
  const middle = Math.min(rowOf(to), 7 - rowOf(to)) + Math.min(colOf(to), 7 - colOf(to));
  const exposed = legalTurns(r.state).some((t) => jumped(t.path).includes(to));
  return [
    jumped(turn.path).length / 3,
    crowns ? 1 : 0,
    wasMan ? 0 : 1,
    wasMan ? rows / 7 : 0,
    wasMan && backRow ? 1 : 0,
    colOf(to) % 7 === 0 ? 1 : 0,
    middle / 6,
    exposed ? 1 : 0,
  ];
}

/** The search bot's value of making `turn`, in hundredths of a man for the player to move: a finished game counts by its winner. */
export function valueOf(game: GameState, turn: Turn): number {
  const r = play(game, turn);
  if (!r.ok) return -100_000;
  const after = r.state;
  if (after.result) return after.result.winner === null ? 0 : after.result.winner === game.toPlay ? 50_000 : -50_000;
  return -evaluate(after);
}
