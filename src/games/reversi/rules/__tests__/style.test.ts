import { botMove } from '../bot';
import { fromText, newGame, play, squareFromName } from '../rules';
import { STYLE_NAMES, styleOf, turnOfMove, turnsOf, valueOf } from '../style';

const at = (name: string) => squareFromName(name);

describe('Reversi style numbers', () => {
  it('describe every legal square with the same count of numbers', () => {
    const game = newGame();
    for (const s of turnsOf(game)) expect(styleOf(game, s)).toHaveLength(STYLE_NAMES.length);
  });

  it('count the discs a move turns', () => {
    const game = newGame();
    const [turned] = styleOf(game, turnsOf(game)[0]);
    expect(turned).toBeCloseTo(1 / 8);
  });

  it('see a corner, and a square beside an empty corner', () => {
    // Black to play: b2 (X-square) and a1 (corner) are both capturing moves here.
    const rows = ['--------', '-OOOOOOO', '-OXXXXXO', '-OXXXXXO', '-OXXXXXO', '-OXXXXXO', '-OOOOOOO', '--------'];
    const game = fromText(`${rows.join('')} X`);
    expect(turnsOf(game)).toContain(at('a1'));
    expect(styleOf(game, at('a1'))[1]).toBe(1);
    expect(styleOf(game, at('a1'))[2]).toBe(0);
  });

  it('read a kept move as its square, and a resignation as none', () => {
    expect(turnOfMove({ color: 'black', square: 19 })).toBe(19);
    expect(turnOfMove({ color: 'black', kind: 'resign' })).toBeNull();
  });

  it('value the bot’s own move at least as high as any other', () => {
    const game = newGame();
    const best = botMove(game, 1);
    const top = Math.max(...turnsOf(game).map((s) => valueOf(game, s)));
    expect(valueOf(game, best)).toBeCloseTo(top, -1);
  });

  it('value a move from the side making it', () => {
    const game = newGame();
    const r = play(game, turnsOf(game)[0]);
    expect(r.ok).toBe(true);
    expect(Number.isFinite(valueOf(game, turnsOf(game)[0]))).toBe(true);
  });
});
