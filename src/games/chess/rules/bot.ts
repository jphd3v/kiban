/**
 * The offline opponent: alpha-beta search, deepened one move at a time while a fixed number of
 * positions allows, then a search of captures only (quiescence) so it never stops in the middle of
 * an exchange. Captures are tried first, the most valuable piece taken by the least valuable one.
 * A position and a seed always give the same move; the seed adds a few hundredths of a pawn to each
 * of the bot's choices, so among moves about as good it picks a different one from game to game.
 */
import { evaluate, pieceValue } from './evaluate';
import {
  EMPTY,
  PAWN,
  apply,
  inCheck,
  kindOf,
  legalCaptures,
  legalTurns,
  positionKey,
  type GameState,
  type Position,
  type Turn,
} from './rules';
import { budgetOf } from './levels';

/** A small seeded generator (mulberry32): the same seed, the same numbers. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MAX_DEPTH = 8;
/** About a second a move on a phone. */
export const BUDGET = 12_000;
const MATE = 1_000_000;
/** The most the seed adds to a move's score, in hundredths of a pawn. */
const JITTER = 12;

class OutOfBudget extends Error {}

const isCapture = (p: Position, t: Turn) => p.board[t.to] !== EMPTY || (kindOf(p.board[t.from]) === PAWN && t.to === p.enPassant);

/** Captures first, the best trade first, then promotions, then the rest in the order given. */
function ordered(p: Position, turns: Turn[]): Turn[] {
  const score = (t: Turn) =>
    (isCapture(p, t) ? 10 * (pieceValue(p.board[t.to]) || 100) - pieceValue(p.board[t.from]) / 10 : 0) + (t.promotion === 'q' ? 8000 : 0);
  return turns
    .map((t, i) => ({ t, k: score(t), i }))
    .sort((a, b) => b.k - a.k || a.i - b.i)
    .map(({ t }) => t);
}

interface Search {
  left: number;
  /** Keys of the positions already played and those on the line being searched. */
  seen: string[];
}

/**
 * Captures only, with the player free to stop capturing and keep the position as it stands. Only a
 * player in check has every move looked at, so a mate is seen; a stalemate here is not.
 */
function quiesce(p: Position, ply: number, alpha: number, beta: number, s: Search): number {
  if (--s.left < 0) throw new OutOfBudget();
  if (inCheck(p) && legalTurns(p).length === 0) return -MATE + ply;
  const standPat = evaluate(p);
  if (standPat >= beta) return standPat;
  if (standPat > alpha) alpha = standPat;
  const captures = legalCaptures(p).filter((t) => t.promotion === undefined || t.promotion === 'q');
  for (const t of ordered(p, captures)) {
    const value = -quiesce(apply(p, t), ply + 1, -beta, -alpha, s);
    if (value >= beta) return value;
    if (value > alpha) alpha = value;
  }
  return alpha;
}

function search(p: Position, depth: number, ply: number, alpha: number, beta: number, s: Search): number {
  if (depth <= 0) return quiesce(p, ply, alpha, beta, s);
  if (--s.left < 0) throw new OutOfBudget();
  const turns = legalTurns(p);
  // Sooner mates score higher, and later ones lower.
  if (turns.length === 0) return inCheck(p) ? -MATE + ply : 0;
  if (p.halfmoves >= 100) return 0;
  const key = positionKey(p, turns);
  // A position met again is scored as the draw it can lead to.
  if (s.seen.includes(key)) return 0;
  s.seen.push(key);
  try {
    let best = -Infinity;
    for (const t of ordered(p, turns)) {
      const value = -search(apply(p, t), depth - 1, ply + 1, -beta, -alpha, s);
      if (value > best) best = value;
      if (value > alpha) alpha = value;
      if (alpha >= beta) break;
    }
    return best;
  } finally {
    s.seen.pop();
  }
}

/** The bot's move for the player to move; the game must not be over. */
export function botTurn(state: GameState, seed: number, budget = BUDGET): Turn {
  const random = rng(seed);
  const shuffled = legalTurns(state)
    .map((t) => ({ t, k: random(), bonus: Math.floor(random() * JITTER) }))
    .sort((a, b) => a.k - b.k);
  if (shuffled.length === 0) throw new Error('No legal move');
  const bonus = new Map(shuffled.map(({ t, bonus }) => [t, bonus]));
  let turns = ordered(
    state,
    shuffled.map(({ t }) => t),
  );
  if (turns.length === 1) return turns[0];
  // Positions that came earlier in the game; the one on the board is added by the search.
  const s: Search = { left: budget, seen: state.history.slice(0, -1) };
  let chosen = turns[0];
  for (let depth = 1; depth <= MAX_DEPTH; depth++) {
    let best = -Infinity;
    let bestTurn: Turn | null = null;
    s.seen.push(state.history[state.history.length - 1]);
    try {
      for (const t of turns) {
        const b = bonus.get(t)!;
        const value = -search(apply(state, t), depth - 1, 1, -Infinity, -(best - b), s) + b;
        if (value > best) {
          best = value;
          bestTurn = t;
        }
      }
    } catch (e) {
      if (!(e instanceof OutOfBudget)) throw e;
      // The best move so far was searched first, so a move that beat it in this pass is better.
      if (bestTurn) chosen = bestTurn;
      break;
    } finally {
      s.seen.pop();
    }
    chosen = bestTurn!;
    if (best >= MATE - MAX_DEPTH) break;
    turns = [chosen, ...turns.filter((t) => t !== chosen)];
  }
  return chosen;
}

/** The bot's move at a level (`levels.ts`): a position, a seed and a level always give the same move. */
export const botTurnAt = (state: GameState, seed: number, level: number): Turn => botTurn(state, seed, budgetOf(level));
