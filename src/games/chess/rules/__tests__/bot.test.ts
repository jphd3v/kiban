import { DEFAULT_LEVEL, LEVELS, budgetOf } from '../levels';
import { botTurn, botTurnAt } from '../bot';
import { evaluate } from '../evaluate';
import { BLACK, QUEEN, fromFen, legalTurns, newGame, play, squareName, type GameState, type Turn } from '../rules';

const named = (t: Turn) => `${squareName(t.from)}${squareName(t.to)}${t.promotion ?? ''}`;

function after(g: GameState, t: Turn): GameState {
  const r = play(g, t);
  if (!r.ok) throw new Error(r.reason);
  return r.state;
}

describe('Chess evaluation', () => {
  it('scores the start as even and an extra piece as better, for the side to move', () => {
    expect(evaluate(newGame())).toBe(0);
    const up = fromFen('rnbqkb1r/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1');
    expect(evaluate(up)).toBeGreaterThan(250);
    expect(evaluate({ ...up, toPlay: 'black' })).toBe(-evaluate(up));
  });
});

describe('Chess bot', () => {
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
    const g = fromFen('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1');
    expect(named(botTurn(g, 1))).toBe('d1d5');
  });

  it('moves its queen away from a pawn that attacks it', () => {
    const g = fromFen('rnb1kbnr/pppp1ppp/8/4p3/3q4/2P5/PP1PPPPP/RNBQKBNR b KQkq - 0 3');
    for (const seed of [1, 2, 3]) {
      const next = after(g, botTurn(g, seed));
      const queen = next.board.indexOf(QUEEN | BLACK);
      // Only White's queen may take it, as a trade.
      const takers = legalTurns(next).filter((t) => t.to === queen && next.board[t.from] !== QUEEN);
      expect(takers).toEqual([]);
    }
  });

  it('finds mate in one', () => {
    const g = fromFen('6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1');
    expect(named(botTurn(g, 1))).toBe('a1a8');
  });

  it('answers a threat of mate in one', () => {
    const g = fromFen('6k1/5ppp/8/8/8/8/5PPP/R5K1 b - - 0 1');
    for (const seed of [1, 2, 3, 4]) {
      const next = after(g, botTurn(g, seed));
      const mates = legalTurns(next).filter((t) => after(next, t).result?.reason === 'checkmate');
      expect(mates).toEqual([]);
    }
  });

  it('promotes a pawn that can run', () => {
    const g = fromFen('8/4P1k1/8/8/8/8/8/K7 w - - 0 1');
    expect(named(botTurn(g, 1))).toBe('e7e8q');
  });

  it('plays a whole game against itself to an end', () => {
    // A small budget keeps the test quick; the search is the same.
    let g = newGame();
    for (let i = 0; i < 300 && !g.result; i++) g = after(g, botTurn(g, i, 2_000));
    expect(g.result).toBeDefined();
  });
});

describe('Chess bot levels', () => {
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
