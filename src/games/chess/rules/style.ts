/**
 * What a player's own style in chess is made of, for a bot that learns it from their games: each
 * legal move as numbers of about the same size (what it takes, check, promotion, castling, whether
 * the piece lands where it can be taken, development, the centre, pawn pushes, king moves, retreats
 * and which piece moves), and a cheap value of the move from the evaluation the search bot uses.
 */
import { VALUE, evaluate } from './evaluate';
import {
  BISHOP,
  EMPTY,
  KING,
  KNIGHT,
  PAWN,
  QUEEN,
  ROOK,
  apply,
  attacked,
  inCheck,
  kindOf,
  legalCaptures,
  legalTurns,
  other,
  type GameState,
  type Move,
  type Position,
  type Turn,
} from './rules';

/** Written in the same order as the numbers `styleOf` gives. */
export const STYLE_NAMES = [
  'takes',
  'capture',
  'check',
  'promotion',
  'castle',
  'attacked',
  'undefended',
  'develops',
  'centre',
  'pawn push',
  'king move',
  'retreat',
  'pawn',
  'knight',
  'bishop',
  'rook',
  'queen',
  'king',
] as const;

/** What a mate is worth, in the units of `evaluate`: more than all the pieces on the board. */
const MATE = 5000;

/** The moves the player to move may choose, a promotion once for each piece it may become. */
export const turnsOf = (game: GameState): Turn[] => legalTurns(game);

/** The turn a kept move played; null for a resignation. */
export const turnOfMove = (m: unknown): Turn | null => {
  const move = m as Move;
  if (!move || !('from' in move)) return null;
  return move.promotion === undefined ? { from: move.from, to: move.to } : { from: move.from, to: move.to, promotion: move.promotion };
};

const rankOf = (s: number) => s >> 3;
const fileOf = (s: number) => s & 7;

/** Distance from the player's own back rank, 0 to 7. */
const advance = (s: number, white: boolean) => (white ? rankOf(s) : 7 - rankOf(s));

const takenBy = (p: Position, t: Turn) =>
  p.board[t.to] !== EMPTY ? VALUE[kindOf(p.board[t.to])] : kindOf(p.board[t.from]) === PAWN && t.to === p.enPassant ? VALUE[PAWN] : 0;

/** The numbers describing the move, each from 0 to about 1. */
export function styleOf(game: GameState, turn: Turn): number[] {
  const white = game.toPlay === 'white';
  const piece = kindOf(game.board[turn.from]);
  const after = apply(game, turn);
  const them = other(game.toPlay);
  const landed = after.board[turn.to];
  const takes = takenBy(game, turn);
  const hit = attacked(after.board, turn.to, them);
  const centre = Math.max(0, 3 - Math.max(Math.abs(fileOf(turn.to) - 3.5), Math.abs(rankOf(turn.to) - 3.5)) + 0.5);
  const castles = piece === KING && Math.abs(turn.to - turn.from) === 2;
  const gained = advance(turn.to, white) - advance(turn.from, white);
  return [
    takes / VALUE[QUEEN],
    takes > 0 ? 1 : 0,
    inCheck(after) ? 1 : 0,
    kindOf(landed) !== piece ? 1 : 0,
    castles ? 1 : 0,
    hit ? 1 : 0,
    hit && !attacked(after.board, turn.to, game.toPlay) ? 1 : 0,
    (piece === KNIGHT || piece === BISHOP) && advance(turn.from, white) === 0 ? 1 : 0,
    centre / 3,
    piece === PAWN ? gained / 2 : 0,
    piece === KING && !castles ? 1 : 0,
    gained < 0 ? -gained / 7 : 0,
    ...[PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING].map((k) => (k === piece ? 1 : 0)),
  ];
}

/** The best the side to move gets from the captures on `square`, standing pat otherwise. */
function settle(p: Position, square: number, standPat: number): number {
  let best = standPat;
  for (const c of legalCaptures(p)) {
    if (c.to !== square) continue;
    best = Math.max(best, -evaluate(apply(p, c)));
  }
  return best;
}

/**
 * The search bot's evaluation after the move, in hundredths of a pawn for the player making it: a
 * mate counts as a win, and a capture the other side can answer by taking back or taking the piece
 * is followed one step so a hanging piece costs what it is worth.
 */
export function valueOf(game: GameState, turn: Turn): number {
  const after = apply(game, turn);
  if (legalTurns(after).length === 0) return inCheck(after) ? MATE : 0;
  let theirs = evaluate(after);
  for (const c of legalCaptures(after)) {
    const next = apply(after, c);
    theirs = Math.max(theirs, -settle(next, c.to, evaluate(next)));
  }
  return -theirs;
}
