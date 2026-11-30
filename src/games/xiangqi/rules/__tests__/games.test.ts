import { newGame, replay } from '../rules';
import { GAMES } from './games/games';
import { playIccs } from './helpers';

describe('Xiangqi rules: real games', () => {
  it.each(GAMES.map((g) => [g.name, g]))('replays %s move for move', (_, game) => {
    const end = playIccs(newGame(), game.moves);
    expect(end.moves).toHaveLength(game.moves.split(' ').length);
    // Each game ended over the board by resignation or agreement, which the moves don't record.
    expect(end.result).toBeUndefined();
    expect(replay(end.moves).history).toEqual(end.history);
  });
});
