import { botTurn } from '../bot';
import { fromFen, newGame, play, type GameState, type Turn } from '../rules';
import { STYLE_NAMES, styleOf, turnOfMove, turnsOf, valueOf } from '../style';

const made = (g: GameState, t: Turn): GameState => {
  const r = play(g, t);
  if (!r.ok) throw new Error(r.reason);
  return r.state;
};
const key = (t: Turn | null) => JSON.stringify(t);

describe('Checkers style numbers', () => {
  it('describe every legal turn with the same count of numbers', () => {
    const game = newGame();
    for (const t of turnsOf(game)) expect(styleOf(game, t)).toHaveLength(STYLE_NAMES.length);
  });

  it('see a capture', () => {
    const game = fromFen('B:W18:B14,1');
    const [turn] = turnsOf(game);
    expect(styleOf(game, turn)[0]).toBeCloseTo(1 / 3);
  });

  it('see a crowning', () => {
    const game = fromFen('B:W1:B27');
    const [turn] = turnsOf(game);
    expect(styleOf(game, turn)[1]).toBe(1);
  });

  it('read a kept move as its turn, and a resignation as none', () => {
    expect(turnOfMove({ color: 'black', path: [8, 12] })).toEqual({ path: [8, 12] });
    expect(turnOfMove({ color: 'black', kind: 'resign' })).toBeNull();
  });

  it('value every turn as a finite number', () => {
    const game = fromFen('B:W18,19:B14,1');
    const values = turnsOf(game).map((t) => valueOf(game, t));
    expect(values.every(Number.isFinite)).toBe(true);
  });

  it('map every move of a bot game back onto a legal turn', () => {
    let game = newGame();
    for (let i = 0; i < 40 && !game.result; i++) game = made(game, botTurn(game, i, 200));
    let at = newGame();
    for (const move of game.moves) {
      expect(turnsOf(at).map(key)).toContain(key(turnOfMove(move)));
      at = made(at, turnOfMove(move)!);
    }
    expect(game.moves.length).toBeGreaterThan(0);
  });
});
