import { botTurn, botTurnAt } from '../bot';
import { DEFAULT_LEVEL, LEVELS, budgetOf } from '../levels';
import { evaluate } from '../evaluate';
import { CHARIOT, fromFen, legalTurns, newGame, play, pointName, type GameState, type Turn } from '../rules';
import { playIccs } from './helpers';

const named = (t: Turn) => `${pointName(t.from)}${pointName(t.to)}`;

function after(g: GameState, t: Turn): GameState {
  const r = play(g, t);
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}

describe('Xiangqi evaluation', () => {
  it('scores the start as even and an extra piece as better, for the side to move', () => {
    expect(evaluate(newGame())).toBe(0);
    const up = fromFen('r1bakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1');
    expect(evaluate(up)).toBeGreaterThan(300);
    expect(evaluate({ ...up, toPlay: 'black' })).toBe(-evaluate(up));
  });

  it('values a soldier more once it has crossed the river', () => {
    const home = fromFen('3k5/9/9/9/9/9/4P4/9/9/4K4 w - - 0 1');
    const across = fromFen('3k5/9/9/9/4P4/9/9/9/9/4K4 w - - 0 1');
    expect(evaluate(across)).toBeGreaterThan(evaluate(home));
  });
});

describe('Xiangqi bot', () => {
  it('plays a legal move, the same one for the same position and seed', () => {
    const g = newGame();
    const t = botTurn(g, 7);
    expect(legalTurns(g)).toContainEqual(t);
    expect(botTurn(g, 7)).toEqual(t);
  });

  it('varies its opening with the seed', () => {
    const openings = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => named(botTurn(newGame(), seed))));
    expect(openings.size).toBeGreaterThan(1);
  });

  it('takes a piece left undefended', () => {
    const g = fromFen('3aka3/9/9/9/n8/9/9/9/9/R2K5 w - - 0 1');
    expect(named(botTurn(g, 1))).toBe('a0a5');
  });

  it('moves its chariot away from a horse that attacks it', () => {
    const g = fromFen('5k3/1n7/3R5/9/9/9/9/9/9/4K4 w - - 0 1');
    for (const seed of [1, 2, 3]) {
      const next = after(g, botTurn(g, seed));
      const chariot = next.board.indexOf(CHARIOT);
      expect(legalTurns(next).filter((t) => t.to === chariot)).toEqual([]);
    }
  });

  it('finds mate in one', () => {
    const g = fromFen('4k4/R8/9/9/9/9/9/9/7R1/3K5 w - - 0 1');
    expect(named(botTurn(g, 1))).toBe('h1h9');
  });

  it('answers a threat of mate in one', () => {
    const g = fromFen('4k4/R8/9/9/8r/9/9/9/7R1/3K5 b - - 0 1');
    for (const seed of [1, 2, 3, 4]) {
      const next = after(g, botTurn(g, seed));
      const mates = legalTurns(next).filter((t) => after(next, t).result?.reason === 'checkmate');
      expect(mates).toEqual([]);
    }
  });

  it('wins by leaving the other side no move, even out of check', () => {
    // g1-f1 takes the last points from the black general without checking it; the soldier on g5 bars g1-g9.
    const g = fromFen('4k4/9/4P4/9/6P2/9/9/9/6R2/3K5 w - - 0 1');
    const next = after(g, botTurn(g, 1));
    expect(next.result).toEqual({ winner: 'red', reason: 'stalemate' });
  });

  it('stops checking before a perpetual check would lose the game', () => {
    // The chariot has checked from a9 and a8 and back; checking from a9 again repeats a position a third time.
    // Red is two chariots down, so a draw would tempt it, but this repetition loses.
    const g = playIccs(fromFen('5k3/9/R8/9/7rr/9/9/9/9/3K5 w - - 0 1'), 'a7-a9 f9-f8 a9-a8 f8-f9 a8-a9 f9-f8 a9-a8 f8-f9');
    for (const seed of [1, 2, 3]) {
      expect(after(g, botTurn(g, seed)).result?.reason).not.toBe('perpetualCheck');
    }
  });

  it('plays a whole game against itself to an end', () => {
    // A small budget keeps the test quick; the search is the same.
    let g = newGame();
    for (let i = 0; i < 1000 && !g.result; i++) g = after(g, botTurn(g, i, 1_500));
    expect(g.result).toBeDefined();
  });
});

describe('Xiangqi bot levels', () => {
  it('a position, a seed and a level always give the same move', () => {
    const g = newGame();
    for (let level = 1; level <= LEVELS.length; level++) expect(botTurnAt(g, 11, level)).toEqual(botTurnAt(g, 11, level));
  });

  it('plays a level as the plain bot plays that level’s budget', () => {
    const g = newGame();
    for (let level = 1; level <= LEVELS.length; level++) expect(botTurnAt(g, 5, level)).toEqual(botTurn(g, 5, LEVELS[level - 1].budget));
  });

  it('has levels that search and rate higher one after another, and starts at one of them', () => {
    const budgets = LEVELS.map((l) => l.budget);
    const ratings = LEVELS.map((l) => l.rating);
    expect(budgets).toEqual([...budgets].sort((a, b) => a - b));
    expect(new Set(budgets).size).toBe(LEVELS.length);
    expect(ratings).toEqual([...ratings].sort((a, b) => a - b));
    expect(DEFAULT_LEVEL).toBeGreaterThanOrEqual(1);
    expect(DEFAULT_LEVEL).toBeLessThanOrEqual(LEVELS.length);
  });

  it('takes the nearest level for one outside the range', () => {
    expect(budgetOf(0)).toBe(LEVELS[0].budget);
    expect(budgetOf(LEVELS.length + 3)).toBe(LEVELS[LEVELS.length - 1].budget);
  });
});
