/**
 * The offline opponent: a short look-ahead, up to three turns, that weighs pieces, mills about to
 * close and room to move. It deepens only while a fixed number of positions allows, so flying, with
 * its many choices, stays quick, and a position and a seed always give the same turn. Equal turns are
 * ordered by a seeded generator, so its games vary with the seed.
 */
import { ADJACENT, EMPTY, MILLS, cellOf, legalTurns, other, play, type Color, type GameState, type Turn } from './rules';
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

const DEPTH = 3;
export const BUDGET = 30_000;
const WIN = 1_000_000;

/** How good the position is for `color`. */
export function evaluate(state: GameState, color: Color): number {
  const mine = cellOf(color);
  const theirs = cellOf(other(color));
  let score = 0;
  const pieces = (cell: typeof mine) => state.board.filter((c) => c === cell).length;
  score += 100 * (pieces(mine) + state.inHand[color] - pieces(theirs) - state.inHand[other(color)]);
  for (const m of MILLS) {
    const own = m.filter((p) => state.board[p] === mine).length;
    const opp = m.filter((p) => state.board[p] === theirs).length;
    if (opp === 0 && own === 2) score += 12;
    if (own === 0 && opp === 2) score -= 12;
    if (own === 3) score += 6;
    if (opp === 3) score -= 6;
  }
  const room = (cell: typeof mine) =>
    state.board.reduce<number>((n, c, p) => n + (c === cell ? ADJACENT[p].filter((q) => state.board[q] === EMPTY).length : 0), 0);
  score += 2 * (room(mine) - room(theirs));
  return score;
}

class OutOfBudget extends Error {}

/** Closing turns first, so the search cuts off sooner. */
const ordered = (turns: Turn[]) => [...turns.filter((t) => t.remove !== undefined), ...turns.filter((t) => t.remove === undefined)];

function search(state: GameState, depth: number, alpha: number, beta: number, budget: { left: number }): number {
  if (--budget.left < 0) throw new OutOfBudget();
  if (state.result) {
    if (state.result.winner === null) return 0;
    // Sooner wins score higher, and later losses lower.
    return (state.result.winner === state.toPlay ? WIN : -WIN) + (state.result.winner === state.toPlay ? depth : -depth);
  }
  if (depth === 0) return evaluate(state, state.toPlay);
  let best = -Infinity;
  for (const t of ordered(legalTurns(state))) {
    const r = play(state, t);
    if (!r.ok) continue;
    const value = -search(r.state, depth - 1, -beta, -alpha, budget);
    if (value > best) best = value;
    if (value > alpha) alpha = value;
    if (alpha >= beta) break;
  }
  return best;
}

/** The bot's turn for the player to play; the game must not be over. */
export function botTurn(state: GameState, seed: number, budget = BUDGET): Turn {
  const random = rng(seed);
  const turns = ordered(
    legalTurns(state)
      .map((t) => ({ t, k: random() }))
      .sort((a, b) => a.k - b.k)
      .map(({ t }) => t),
  );
  if (turns.length === 0) throw new Error('No legal turn');
  let chosen = turns[0];
  const spent = { left: budget };
  for (let depth = 1; depth <= DEPTH; depth++) {
    try {
      let best = -Infinity;
      let bestTurn = turns[0];
      for (const t of turns) {
        const r = play(state, t);
        if (!r.ok) continue;
        const value = -search(r.state, depth - 1, -Infinity, -best, spent);
        if (value > best) {
          best = value;
          bestTurn = t;
        }
      }
      chosen = bestTurn;
    } catch (e) {
      if (e instanceof OutOfBudget) break;
      throw e;
    }
  }
  return chosen;
}

/** The bot's move at a level (`levels.ts`): a position, a seed and a level always give the same move. */
export const botTurnAt = (state: GameState, seed: number, level: number): Turn => botTurn(state, seed, budgetOf(level));
