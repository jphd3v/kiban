import { botMove } from '../bot';
import { newGame, play, pointFromName, resign, type GameState } from '../rules';
import { STYLE_NAMES, styleOf, turnOfMove, turnsOf, valueOf } from '../style';

const at = pointFromName;

function playAll(names: string[]): GameState {
  return names.reduce((s, name) => {
    const r = play(s, at(name));
    if (!r.ok) throw new Error(`${name}: ${r.reason}`);
    return r.state;
  }, newGame());
}

describe('Gomoku style numbers', () => {
  it('are the same count for every candidate', () => {
    const game = playAll(['H8', 'J9', 'H9']);
    for (const p of turnsOf(game)) expect(styleOf(game, p)).toHaveLength(STYLE_NAMES.length);
  });

  it('offer the centre alone on an empty board, and few points after', () => {
    expect(turnsOf(newGame())).toEqual([at('H8')]);
    expect(turnsOf(playAll(['H8', 'J9'])).length).toBeLessThan(60);
  });

  it('see an open three and an open four', () => {
    const game = playAll(['H8', 'A1', 'J8', 'A3']);
    expect(styleOf(game, at('K8'))[3]).toBe(1);
    const three = playAll(['H8', 'A1', 'J8', 'A3', 'K8', 'A5']);
    expect(styleOf(three, at('L8'))[1]).toBe(1);
    expect(styleOf(three, at('L8'))[0]).toBe(0);
  });

  it('see a block of the other side’s four', () => {
    const game = playAll(['D8', 'C8', 'E8', 'A1', 'F8', 'A3', 'G8']);
    expect(styleOf(game, at('H8'))[4]).toBe(1);
  });

  it('read a kept move as its point, and a resignation as none', () => {
    expect(turnOfMove({ color: 'black', kind: 'play', point: 112 })).toBe(112);
    expect(turnOfMove(resign(newGame(), 'black').moves[0])).toBeNull();
  });

  it('keep every move of a bot game among the candidates', () => {
    let game = newGame();
    for (let i = 0; game.moves.length < 60 && !game.result; i++) {
      const turns = turnsOf(game);
      expect(turns.length).toBeLessThan(150);
      const move = botMove(game, i + 1);
      expect(turns.map((t) => JSON.stringify(t))).toContain(JSON.stringify(turnOfMove({ kind: 'play', point: move })));
      const r = play(game, move);
      if (!r.ok) throw new Error('refused');
      game = r.state;
    }
  });

  it('value the bot’s own move among the best few', () => {
    const game = playAll(['H8', 'J9', 'H9', 'J10']);
    const values = turnsOf(game)
      .map((p) => valueOf(game, p))
      .sort((x, y) => y - x);
    expect(valueOf(game, botMove(game, 1))).toBeGreaterThanOrEqual(values[7]);
  });
});
