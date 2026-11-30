import { newGame, replay } from '../rules';
import { GAMES } from './games/games';
import { playSan } from './helpers';

describe('Chess rules: real games', () => {
  it.each(GAMES.map((g) => [g.name, g]))('replays %s to its result', (_, game) => {
    const end = playSan(newGame(), game.moves);
    expect(end.result).toEqual(game.result);
    expect(replay(end.moves).result).toEqual(game.result);
  });
});
