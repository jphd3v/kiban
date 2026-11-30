import { botTurn } from '../bot';
import { BLACK, EMPTY, WHITE, newGame, play, pointFromName, type Cell, type Color, type GameState } from '../rules';
import { STYLE_NAMES, styleOf, turnOfMove, turnsOf, valueOf } from '../style';

const P = pointFromName;

function position(white: string[], black: string[], toPlay: Color, inHand = { white: 0, black: 0 }): GameState {
  const board = Array<Cell>(24).fill(EMPTY);
  for (const n of white) board[P(n)] = WHITE;
  for (const n of black) board[P(n)] = BLACK;
  return { board, toPlay, inHand, quiet: 0, moves: [] };
}

describe('Mill style numbers', () => {
  it('describe every legal turn with the same count of numbers', () => {
    const game = newGame();
    for (const turn of turnsOf(game)) expect(styleOf(game, turn)).toHaveLength(STYLE_NAMES.length);
  });

  it('see a turn that closes a mill and one that blocks a pair', () => {
    const game = position(['a7', 'd7', 'b4'], ['a1', 'g1', 'f4'], 'white', { white: 6, black: 6 });
    const closing = turnsOf(game).find((t) => t.to === P('g7') && t.remove === P('a1'))!;
    expect(styleOf(game, closing)[0]).toBe(1);
    const blocking = turnsOf(position(['a7'], ['a1', 'd1'], 'white', { white: 8, black: 7 })).find((t) => t.to === P('g1'))!;
    expect(styleOf(position(['a7'], ['a1', 'd1'], 'white', { white: 8, black: 7 }), blocking)[2]).toBe(1);
  });

  it('read a kept move as its turn, and a resignation as none', () => {
    expect(turnOfMove({ color: 'white', kind: 'place', to: 3, remove: 5 })).toEqual({ kind: 'place', to: 3, remove: 5 });
    expect(turnOfMove({ color: 'white', kind: 'resign' })).toBeNull();
  });

  it('value a turn that takes a piece above one that does not', () => {
    const game = position(['a7', 'd7', 'b4'], ['a1', 'g1', 'f4'], 'white', { white: 6, black: 6 });
    const turn = turnsOf(game).find((t) => t.to === P('g7') && t.remove === P('a1'))!;
    expect(valueOf(game, turn)).toBeGreaterThan(
      valueOf(
        game,
        turnsOf(game).find((t) => t.remove === undefined)!,
      ),
    );
  });

  it('map every move of a bot game onto one of the position’s turns', () => {
    let game = newGame();
    for (let i = 0; i < 60 && !game.result; i++) {
      const r = play(game, botTurn(game, i + 1));
      if (!r.ok) throw new Error('bot move refused');
      game = r.state;
    }
    let walk = newGame();
    for (const move of game.moves) {
      const turn = turnOfMove(move);
      expect(turnsOf(walk).map((t) => JSON.stringify(t))).toContain(JSON.stringify(turn));
      const r = play(walk, turn!);
      if (!r.ok) throw new Error('replay refused');
      walk = r.state;
    }
  });
});
