import { DEFAULT_LEVEL, LEVELS, budgetOf } from '../levels';
import { botMove, botMoveAt } from '../bot';
import { evaluate } from '../evaluate';
import {
  advance,
  countResult,
  flips,
  fromText,
  fromTranscript,
  legalSquares,
  newGame,
  play,
  squareFromName,
  squareName,
  type Color,
  type GameState,
  type Position,
} from '../rules';
import { GAMES } from './games/games';

const S = squareFromName;

function after(g: GameState, square: number): GameState {
  const r = play(g, square);
  if (!r.ok) throw new Error(`${squareName(square)}: ${r.reason}`);
  return r.state;
}

/** A position from rows written top to bottom, X for Black and O for White. */
const board = (rows: string[], toPlay: 'X' | 'O' = 'X') => fromText(rows.join('').replace(/\./g, '-') + ' ' + toPlay);

/** The final margin for the player to move with perfect play by both, by plain minimax to the end. */
function solve(p: Position): number {
  let best = -Infinity;
  for (const s of legalSquares(p)) best = Math.max(best, marginAfter(p, s));
  return best;
}

function marginAfter(p: Position, square: number): number {
  const next = advance(p, square);
  if (next.over) {
    const r = countResult(next.position.board);
    if (r.reason !== 'count') throw new Error('Not counted');
    return p.toPlay === 'black' ? r.black - r.white : r.white - r.black;
  }
  return next.position.toPlay === p.toPlay ? solve(next.position) : -solve(next.position);
}

describe('Reversi evaluation', () => {
  it('scores the start as even, for either side to move', () => {
    expect(evaluate(newGame())).toBe(0);
    expect(Math.abs(evaluate({ ...newGame(), toPlay: 'white' }))).toBe(0);
  });

  it('values a corner, and gives the same score from the other side negated', () => {
    const corner = board(['X.......', '........', '........', '...OX...', '...XO...', '........', '........', '........']);
    const edge = board(['..X.....', '........', '........', '...OX...', '...XO...', '........', '........', '........']);
    expect(evaluate(corner)).toBeGreaterThan(evaluate(edge) + 20);
    expect(evaluate({ ...corner, toPlay: 'white' })).toBe(-evaluate(corner));
  });

  it('counts against a disc beside an empty corner', () => {
    const x = board(['........', '.X......', '........', '...OX...', '...XO...', '........', '........', '........']);
    const centre = board(['........', '........', '..X.....', '...OX...', '...XO...', '........', '........', '........']);
    expect(evaluate(x)).toBeLessThan(evaluate(centre));
  });
});

describe('Reversi bot', () => {
  it('plays a legal move, the same one for the same position and seed', () => {
    const g = newGame();
    const s = botMove(g, 7);
    expect(legalSquares(g)).toContain(s);
    expect(botMove(g, 7)).toBe(s);
  });

  it('varies its opening with the seed', () => {
    const openings = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => botMove(newGame(), seed)));
    expect(openings.size).toBeGreaterThan(1);
  });

  it('plays its only move at once', () => {
    const g = board(['XO......', ...Array(7).fill('........')]);
    expect(squareName(botMove(g, 1))).toBe('c1');
  });

  it('takes a corner when it can', () => {
    const g = board(['.OOX....', '........', '...OX...', '........', '........', '........', '........', '........']);
    expect(legalSquares(g).length).toBeGreaterThan(1);
    for (const seed of [1, 2, 3]) expect(squareName(botMove(g, seed))).toBe('a1');
  });

  it('does not play beside an empty corner where the other side takes it', () => {
    // b2 turns c3, but then White's a1 runs through b2, c3 and d4 to e5.
    const g = board(['........', '........', '..O.....', '...X....', '....OX..', '........', '........', '........']);
    expect(flips(g.board, 'black', S('b2'))).toEqual([S('c3')]);
    for (const seed of [1, 2, 3]) expect(squareName(botMove(g, seed))).not.toBe('b2');
  });

  it('plays the end perfectly: its move keeps the best final score', () => {
    // Positions from real games with ten squares left, solved by plain minimax.
    for (const game of GAMES.slice(0, 4)) {
      const text = game.transcript.slice(0, 100);
      const g = fromTranscript(text);
      if (g.result) continue;
      const best = solve(g);
      const s = botMove(g, 1, 1_000_000);
      expect([text, marginAfter(g, s)]).toEqual([text, best]);
    }
  });

  it('plays a whole game against itself to an end', () => {
    // A small budget keeps the test quick; the search is the same.
    let g = newGame();
    for (let i = 0; i < 100 && !g.result; i++) g = after(g, botMove(g, i, 1_000));
    expect(g.result?.reason).toBe('count');
  });

  it('beats a player who always turns the most discs', () => {
    const greedy = (g: GameState) =>
      legalSquares(g).reduce((best, s) => (flips(g.board, g.toPlay, s).length > flips(g.board, g.toPlay, best).length ? s : best));
    for (const [bot, seed] of [
      ['black', 1],
      ['white', 2],
      ['black', 3],
      ['white', 4],
    ] as [Color, number][]) {
      let g = newGame();
      while (!g.result) g = after(g, g.toPlay === bot ? botMove(g, seed, 2_000) : greedy(g));
      expect(g.result).toMatchObject({ winner: bot });
    }
  });
});

describe('Reversi bot levels', () => {
  it('a position, a seed and a level always give the same move', () => {
    const g = newGame();
    for (let level = 1; level <= LEVELS.length; level++) expect(botMoveAt(g, 11, level)).toEqual(botMoveAt(g, 11, level));
  });

  it('plays a level as the plain bot plays that level’s budget', () => {
    const g = newGame();
    for (let level = 1; level <= LEVELS.length; level++) expect(botMoveAt(g, 5, level)).toEqual(botMove(g, 5, LEVELS[level - 1].budget));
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
