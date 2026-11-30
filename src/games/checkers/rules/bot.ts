/**
 * The offline opponent: alpha-beta search, deepened one move at a time while a fixed number of
 * positions allows. Where the search would stop with a capture on the board, it goes on through the
 * captures, which are forced, so it never judges a position in the middle of an exchange. Bigger
 * captures and crownings are tried first. A position and a seed always give the same move; the seed
 * adds a few hundredths of a man to each of the bot's choices, so among moves about as good it picks
 * a different one from game to game.
 */
import { evaluate, pieceValue } from './evaluate';
import { MAN, QUIET_LIMIT, apply, jumped, kindOf, legalTurns, positionKey, rowOf, type GameState, type Position, type Turn } from './rules';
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

const MAX_DEPTH = 20;
/** About a second a move on a phone, delay included. */
export const BUDGET = 20_000;
const WIN = 1_000_000;
/** The most the seed adds to a move's score, in hundredths of a man. */
const JITTER = 8;

class OutOfBudget extends Error {}

const isCapture = (t: Turn) => jumped(t.path).length > 0;

/** The most valuable capture first, then crownings, then the rest in the order given. */
function ordered(p: Position, turns: Turn[]): Turn[] {
  const score = (t: Turn) => {
    const taken = jumped(t.path).reduce((n, s) => n + pieceValue(p.board[s]), 0);
    const piece = p.board[t.path[0]];
    const to = t.path[t.path.length - 1];
    const crowns = kindOf(piece) === MAN && (rowOf(to) === 0 || rowOf(to) === 7) ? 1 : 0;
    return 10 * taken + 50 * crowns;
  };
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

function search(p: Position, depth: number, ply: number, alpha: number, beta: number, s: Search): number {
  if (--s.left < 0) throw new OutOfBudget();
  const turns = legalTurns(p);
  // No move, or no piece, loses; sooner wins score higher.
  if (turns.length === 0) return -WIN + ply;
  if (p.quiet >= QUIET_LIMIT) return 0;
  // Out of depth: stop unless a capture is on, which the player would have to make.
  if (depth <= 0 && !isCapture(turns[0])) return evaluate(p);
  const key = positionKey(p);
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
  const here = state.history[state.history.length - 1];
  let chosen = turns[0];
  for (let depth = 1; depth <= MAX_DEPTH; depth++) {
    let best = -Infinity;
    let bestTurn: Turn | null = null;
    s.seen.push(here);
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
    if (best >= WIN - MAX_DEPTH) break;
    turns = [chosen, ...turns.filter((t) => t !== chosen)];
  }
  return chosen;
}

/** The bot's move at a level (`levels.ts`): a position, a seed and a level always give the same move. */
export const botTurnAt = (state: GameState, seed: number, level: number): Turn => botTurn(state, seed, budgetOf(level));
