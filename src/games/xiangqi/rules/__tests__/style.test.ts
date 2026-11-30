import { botTurn } from '../bot';
import { fromFen, newGame, play, pointFromName, type GameState } from '../rules';
import { STYLE_NAMES, styleOf, turnOfMove, turnsOf, valueOf } from '../style';
import { fromIccs, playIccs } from './helpers';

const at = (g: GameState, m: string) => styleOf(g, fromIccs(m));

describe('Xiangqi style numbers', () => {
  it('describe every legal move with the same count of numbers', () => {
    const game = playIccs(newGame(), 'H2-E2 H9-G7 H0-G2');
    for (const t of turnsOf(game)) expect(styleOf(game, t)).toHaveLength(STYLE_NAMES.length);
  });

  it('see a capture and the piece taken', () => {
    const taken = styleOf(newGame(), fromIccs('H2-H9'));
    expect(taken[1]).toBe(1);
    expect(taken[0]).toBeCloseTo(400 / 900);
  });

  it('see a check', () => {
    const game = fromFen('3k5/9/9/9/9/9/9/9/9/R3K4 w - - 0 1');
    expect(at(game, 'A0-A9')[2]).toBe(1);
    expect(at(game, 'A0-A5')[2]).toBe(0);
  });

  it('read a kept move as its turn, and a resignation as none', () => {
    expect(turnOfMove({ color: 'red', from: 16, to: 13 })).toEqual({ from: 16, to: 13 });
    expect(turnOfMove({ color: 'red', kind: 'resign' })).toBeNull();
  });

  it('value winning a free chariot above an opening move', () => {
    const game = newGame();
    const free = fromFen('3k5/9/9/9/9/9/9/9/r8/R3K4 w - - 0 1');
    expect(valueOf(free, { from: pointFromName('a0'), to: pointFromName('a1') })).toBeGreaterThan(valueOf(game, turnsOf(game)[0]));
  });

  it('map every move of a bot game onto one of the turns of its position', () => {
    let game = newGame();
    for (let i = 0; i < 40 && !game.result; i++) {
      const turn = botTurn(game, i, 300);
      const r = play(game, turn);
      if (!r.ok) throw new Error('illegal');
      const kept = r.state.moves[r.state.moves.length - 1];
      expect(turnsOf(game).map((t) => JSON.stringify(t))).toContain(JSON.stringify(turnOfMove(kept)));
      game = r.state;
    }
  });
});
