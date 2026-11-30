import { DEFAULT_LEVEL, LEVELS, budgetOf } from '../levels';
import { botTurn, botTurnAt } from '../bot';
import { evaluate } from '../evaluate';
import { KING, fromFen, legalTurns, newGame, play, squareName, type GameState, type Turn } from '../rules';

const named = (t: Turn) => t.path.map(squareName).join('-');

function after(g: GameState, t: Turn): GameState {
  const r = play(g, t);
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}

describe('Checkers evaluation', () => {
  it('scores the start as even and an extra piece as better, for the side to move', () => {
    expect(evaluate(newGame())).toBe(0);
    const up = fromFen('B:W21,22,23,24,25,26,27,28,29,30,31:B1,2,3,4,5,6,7,8,9,10,11,12');
    expect(evaluate(up)).toBeGreaterThan(80);
    expect(evaluate({ ...up, toPlay: 'white' })).toBe(-evaluate(up));
  });

  it('values a king above a man', () => {
    expect(evaluate(fromFen('B:W29:BK14'))).toBeGreaterThan(evaluate(fromFen('B:W29:B14')));
  });

  it('values the same lead more with fewer pieces left, so a side ahead trades down', () => {
    const many = evaluate(fromFen('B:W21,22,23,24,25,26:B1,2,3,4,5,6,7'));
    const few = evaluate(fromFen('B:W21,22:B1,2,3'));
    expect(few).toBeGreaterThan(many);
  });
});

describe('Checkers bot', () => {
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

  it('plays its only move at once', () => {
    expect(named(botTurn(fromFen('B:W14:B9'), 1))).toBe('9-18');
  });

  it('chooses the capture that takes two over the one that takes one', () => {
    const g = fromFen('B:W14,16,23:B9,11');
    for (const seed of [1, 2, 3]) expect(named(botTurn(g, seed))).toBe('9-18-27');
  });

  it('does not step a man where it is jumped for nothing', () => {
    // Black's 14 may go to 17, where White's 21 jumps it onto 14, or to 18, which nothing reaches.
    const g = fromFen('B:W21,32:B14');
    for (const seed of [1, 2, 3]) expect(named(botTurn(g, seed))).toBe('14-18');
  });

  it('crowns a man when it safely can', () => {
    const g = fromFen('B:W5,6:B26');
    for (const seed of [1, 2, 3]) {
      const t = botTurn(g, seed);
      expect(after(g, t).board[t.path[1]]).toBe(KING);
    }
  });

  it('wins by leaving the other side no move', () => {
    // 24-27 shuts White's man on 32 in: 27 and 28 are taken, and 23 behind 27 stops the jump.
    const g = fromFen('B:W32:B23,24,28');
    expect(after(g, botTurn(g, 1)).result).toEqual({ winner: 'black', reason: 'blocked' });
  });

  it('plays a whole game against itself to an end', () => {
    // A small budget keeps the test quick; the search is the same.
    let g = newGame();
    for (let i = 0; i < 1000 && !g.result; i++) g = after(g, botTurn(g, i, 1_500));
    expect(g.result).toBeDefined();
  });
});

describe('Checkers bot levels', () => {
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
