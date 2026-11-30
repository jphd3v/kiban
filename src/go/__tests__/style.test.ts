import type { NetReading } from '../katago';
import { BLACK, EMPTY, newGame, pointFromName, situationKey, WHITE, type Color, type GameState, type Stone } from '../rules';
import { candidates, decisionAt, FEATURES, lastPoint, STYLE_NAMES, styleOf, TOP } from '../style';
import { playAll } from './helpers';

const p = (name: string) => pointFromName(9, name);
/** A position from the points each side holds. */
function stones(black: string[], white: string[], toPlay: Color): GameState {
  const board = new Array<Stone>(81).fill(EMPTY);
  for (const n of black) board[p(n)] = BLACK;
  for (const n of white) board[p(n)] = WHITE;
  return { ...newGame(9), board, toPlay, seen: new Set([situationKey(board, toPlay)]) };
}
const feature = (name: (typeof STYLE_NAMES)[number]) => STYLE_NAMES.indexOf(name);

/** A reading that likes the points in the order given, and passing least. */
function reading(size: number, liked: number[] = []): NetReading {
  const policy = new Float64Array(size * size + 1).fill(0.001);
  liked.forEach((point, i) => (policy[point] = 0.5 / (i + 1)));
  return { policy, win: 0.5, lead: 0, ownership: new Float64Array(size * size) };
}

describe('Go style numbers', () => {
  it('describe a move by its line, nearness to the last move and what it touches', () => {
    const g = playAll(newGame(9), 'E5');
    const edge = styleOf(g, p('A1'), lastPoint(g));
    expect(edge[feature('line1')]).toBe(1);
    expect(edge[feature('near')]).toBe(0);
    const next = styleOf(g, p('E6'), lastPoint(g));
    expect(next[feature('near')]).toBe(1);
    expect(next[feature('enemy')]).toBeCloseTo(0.25);
    expect(styleOf(g, p('C3'), null)[feature('line3')]).toBe(1);
    expect(styleOf(g, null, null)[feature('pass')]).toBe(1);
    expect(styleOf(g, p('B2'), null)).toHaveLength(STYLE_NAMES.length);
  });

  it('see a capture, a move that puts the enemy in atari, and a self-atari', () => {
    const g = stones(['D5', 'F5', 'E4'], ['E5'], 'black');
    expect(styleOf(g, p('E6'), null)[feature('captures')]).toBeCloseTo(0.2);
    const open = stones(['D5', 'F5'], ['E5'], 'black');
    expect(styleOf(open, p('E4'), null)[feature('atari')]).toBe(1);
    expect(styleOf(open, p('E6'), null)[feature('captures')]).toBe(0);
    const corner = stones(['B1'], [], 'white');
    expect(styleOf(corner, p('A1'), null)[feature('selfAtari')]).toBe(1);
    expect(styleOf(corner, p('E5'), null)[feature('selfAtari')]).toBe(0);
  });
});

describe('the candidates', () => {
  it('are the network’s likeliest legal moves, most liked first, and hold a pass', () => {
    const g = newGame(9);
    const list = candidates(g, reading(9, [p('E5'), p('C3'), p('G7')]));
    expect(list.slice(0, 3)).toEqual([p('E5'), p('C3'), p('G7')]);
    expect(list).toHaveLength(TOP);
    expect(candidates(g, reading(9), 100)).toContain(null);
  });

  it('keep the move played as the chosen one, and add it when the network ranked it lower', () => {
    const g = newGame(9);
    const r = reading(9, [p('E5'), p('C3')]);
    const likely = decisionAt(g, r, p('C3'));
    expect(likely.chosen).toBe(1);
    expect(likely.candidates).toHaveLength(TOP);
    const left = [...Array(81).keys()].find((x) => !candidates(g, r).includes(x))!;
    const unlikely = decisionAt(g, r, left);
    expect(unlikely.candidates).toHaveLength(TOP + 1);
    expect(unlikely.chosen).toBe(TOP);
    for (const c of unlikely.candidates) expect(c).toHaveLength(FEATURES);
  });

  it('end each candidate with the log of the network’s probability', () => {
    const g = newGame(9);
    const d = decisionAt(g, reading(9, [p('E5')]), p('E5'));
    expect(d.candidates[0][FEATURES - 1]).toBeCloseTo(Math.log(0.5));
  });

  it('offer a pass as a played move', () => {
    const g: GameState = playAll(newGame(9), 'E5');
    const d = decisionAt(g, reading(9, [p('E6')]), null);
    expect(d.candidates[d.chosen][feature('pass')]).toBe(1);
  });
});
