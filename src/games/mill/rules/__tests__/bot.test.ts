import { DEFAULT_LEVEL, LEVELS, budgetOf } from '../levels';
import { botTurn, botTurnAt } from '../bot';
import { BLACK, EMPTY, WHITE, legalTurns, newGame, play, pointFromName, pointName, type Cell, type Color, type GameState } from '../rules';

const P = pointFromName;

function position(white: string[], black: string[], toPlay: Color, inHand = { white: 0, black: 0 }): GameState {
  const board = Array<Cell>(24).fill(EMPTY);
  for (const n of white) board[P(n)] = WHITE;
  for (const n of black) board[P(n)] = BLACK;
  return { board, toPlay, inHand, quiet: 0, moves: [] };
}

describe('Mill bot', () => {
  it('plays a legal turn, the same one for the same position and seed', () => {
    const g = newGame();
    const t = botTurn(g, 7);
    expect(legalTurns(g)).toContainEqual(t);
    expect(botTurn(g, 7)).toEqual(t);
  });

  it('varies its opening with the seed', () => {
    const openings = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => pointName(botTurn(newGame(), seed).to)));
    expect(openings.size).toBeGreaterThan(1);
  });

  it('closes a mill when it can', () => {
    const g = position(['a7', 'd7', 'b4'], ['a1', 'g1', 'f4'], 'white', { white: 6, black: 6 });
    expect(pointName(botTurn(g, 1).to)).toBe('g7');
  });

  it("blocks the other player's mill when it has none to close", () => {
    const g = position(['a7', 'f4'], ['a1', 'd1', 'b6'], 'white', { white: 7, black: 6 });
    expect(pointName(botTurn(g, 1).to)).toBe('g1');
  });

  it("removes a piece from the other player's open two", () => {
    // White closes a7-d7-g7; Black threatens b2-d2-f2 with d2 empty, so b2 or f2 should go.
    const g = position(['a7', 'd7', 'c4'], ['b2', 'f2', 'e5'], 'white', { white: 6, black: 6 });
    const t = botTurn(g, 1);
    expect(pointName(t.to)).toBe('g7');
    expect(['b2', 'f2']).toContain(pointName(t.remove!));
  });

  it('plays a legal turn while flying, when turns have many choices', () => {
    const g = position(['a7', 'd2', 'g1'], ['d7', 'f4', 'b2', 'e3', 'c5'], 'white');
    expect(legalTurns(g)).toContainEqual(botTurn(g, 3));
  });

  it('plays a whole game against itself to an end', () => {
    let g = newGame();
    for (let i = 0; i < 400 && !g.result; i++) {
      const r = play(g, botTurn(g, i));
      if (!r.ok) throw new Error(r.reason);
      g = r.state;
    }
    expect(g.result).toBeDefined();
  });
});

describe('Mill bot levels', () => {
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
