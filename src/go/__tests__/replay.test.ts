import { isNewer, readFinished, replayFinished } from '../finished';
import { positionAt } from '../replay';
import { BLACK, EMPTY, GameState, handicapPoints, newGame, pass, pointFromName, resign } from '../rules';
import { playAll } from './helpers';
import { readable } from './records';

const replayed = (file: string, x: unknown): GameState => {
  const f = readFinished(x);
  if (!f || isNewer(f)) throw new Error(`${file} is not a readable record`);
  const r = replayFinished(f);
  if (!r.ok) throw new Error(`${file}: ${r.problem}`);
  return r.game;
};

describe('the position after the first moves of a game', () => {
  it.each(readable())('every prefix of %s replays, and the last one is the game', (file, x) => {
    const game = replayed(file, x);
    for (let n = 0; n <= game.moves.length; n++) {
      const at = positionAt(game, n);
      expect(at.moves).toEqual(game.moves.slice(0, n));
    }
    const end = positionAt(game, game.moves.length);
    expect(end.board).toEqual(game.board);
    expect(end.captures).toEqual(game.captures);
    expect(end.toPlay).toBe(game.toPlay);
  });

  it('starts from the handicap stones, with White to play', () => {
    const start = positionAt(playAll(newGame(9, undefined, 3), 'E5', 'D4'), 0);
    expect(handicapPoints(9, 3).every((p) => start.board[p] === BLACK)).toBe(true);
    expect(start.board.filter((s) => s !== EMPTY)).toHaveLength(3);
    expect(start.toPlay).toBe('white');
    expect(start.moves).toEqual([]);
  });

  it('brings back captured stones and counts captures as they were', () => {
    // White's stone on A1 is taken by B1 after A2.
    const game = playAll(newGame(9), 'A2', 'A1', 'B1', 'E5');
    const before = positionAt(game, 2);
    expect(before.board[pointFromName(9, 'A1')]).not.toBe(EMPTY);
    expect(before.captures).toEqual({ black: 0, white: 0 });
    const after = positionAt(game, 3);
    expect(after.board[pointFromName(9, 'A1')]).toBe(EMPTY);
    expect(after.captures).toEqual({ black: 1, white: 0 });
    expect(after.toPlay).toBe('white');
  });

  it('passes and a resignation are moves too', () => {
    const game = resign(pass(playAll(newGame(9), 'E5')), 'black');
    expect(positionAt(game, 2).toPlay).toBe('black');
    expect(positionAt(game, 2).phase).toBe('playing');
    expect(positionAt(game, 3).result).toEqual({ winner: 'white', reason: 'resignation' });
  });
});
