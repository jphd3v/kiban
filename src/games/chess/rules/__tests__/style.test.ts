import { botTurn } from '../bot';
import { STYLE_NAMES, styleOf, turnOfMove, turnsOf, valueOf } from '../style';
import { fromFen, newGame, play, squareFromName, type GameState, type Turn } from '../rules';

const at = squareFromName;
const turn = (from: string, to: string, promotion?: Turn['promotion']): Turn => ({
  from: at(from),
  to: at(to),
  ...(promotion && { promotion }),
});
const feature = (name: (typeof STYLE_NAMES)[number]) => STYLE_NAMES.indexOf(name);

describe('Chess style numbers', () => {
  it('describe every legal move with the same count of numbers', () => {
    const game = fromFen('r3k2r/pp3ppp/2n1bn2/3pp3/3PP3/2N1BN2/PP3PPP/R3K2R w KQkq - 0 1');
    const turns = turnsOf(game);
    expect(turns.length).toBeGreaterThan(20);
    for (const t of turns) expect(styleOf(game, t)).toHaveLength(STYLE_NAMES.length);
  });

  it('list castling, en passant and every promotion', () => {
    const castle = fromFen('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
    expect(turnsOf(castle)).toContainEqual(turn('e1', 'g1'));
    expect(styleOf(castle, turn('e1', 'g1'))[feature('castle')]).toBe(1);
    const ep = fromFen('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1');
    expect(turnsOf(ep)).toContainEqual(turn('e5', 'd6'));
    expect(styleOf(ep, turn('e5', 'd6'))[feature('capture')]).toBe(1);
    const promo = fromFen('7k/P7/8/8/8/8/8/4K3 w - - 0 1');
    expect(turnsOf(promo).filter((t) => t.promotion)).toHaveLength(4);
    expect(styleOf(promo, turn('a7', 'a8', 'q'))[feature('promotion')]).toBe(1);
  });

  it('see a capture and its worth, and a check', () => {
    const game = fromFen('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1');
    const take = styleOf(game, turn('d1', 'd5'));
    expect(take[feature('takes')]).toBeCloseTo(1);
    expect(take[feature('check')]).toBe(0);
    const check = fromFen('4k3/8/8/8/8/8/8/3RK3 w - - 0 1');
    expect(styleOf(check, turn('d1', 'd8'))[feature('check')]).toBe(1);
    expect(styleOf(check, turn('d1', 'd2'))[feature('check')]).toBe(0);
  });

  it('see a piece put where it can be taken for nothing', () => {
    const game = fromFen('4k3/8/8/4p3/8/8/8/3QK3 w - - 0 1');
    expect(styleOf(game, turn('d1', 'd4'))[feature('undefended')]).toBe(1);
    expect(styleOf(game, turn('d1', 'd3'))[feature('undefended')]).toBe(0);
  });

  it('read a kept move as its turn, and a resignation as none', () => {
    expect(turnOfMove({ color: 'white', from: 12, to: 28 })).toEqual({ from: 12, to: 28 });
    expect(turnOfMove({ color: 'white', from: 52, to: 60, promotion: 'q' })).toEqual({ from: 52, to: 60, promotion: 'q' });
    expect(turnOfMove({ color: 'black', kind: 'resign' })).toBeNull();
  });

  it('map every move of a bot game onto the turns of its position', () => {
    let game: GameState = newGame();
    for (let i = 0; i < 40 && !game.result; i++) {
      const t = botTurn(game, i + 1, 300);
      const r = play(game, t);
      if (!r.ok) throw new Error(r.reason);
      const kept = turnOfMove(r.state.moves[r.state.moves.length - 1]);
      expect(turnsOf(game).map((x) => JSON.stringify(x))).toContain(JSON.stringify(kept));
      game = r.state;
    }
    expect(game.moves.length).toBeGreaterThan(20);
  });

  it('value a mate above a quiet move, and a hung queen below it', () => {
    const mate = fromFen('6k1/5ppp/8/8/8/8/8/R3K3 w - - 0 1');
    expect(valueOf(mate, turn('a1', 'a8'))).toBeGreaterThan(1000);
    const game = fromFen('4k3/8/8/4p3/8/8/8/3QK3 w - - 0 1');
    expect(valueOf(game, turn('d1', 'd4'))).toBeLessThan(valueOf(game, turn('d1', 'd3')) - 500);
  });

  it('value a move from the side making it', () => {
    const game = fromFen('4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1');
    const flipped = fromFen('3rk3/8/8/8/3Q4/8/8/4K3 b - - 0 1');
    expect(valueOf(game, turn('d1', 'd5'))).toBe(valueOf(flipped, turn('d8', 'd4')));
    expect(valueOf(game, turn('d1', 'd5'))).toBeGreaterThan(valueOf(game, turn('d1', 'd2')));
  });
});
