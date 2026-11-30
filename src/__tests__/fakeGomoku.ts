import { SEATS } from '../games/gomoku/online/api';
import { newGame, play, resign, type Color, type GameState } from '../games/gomoku/rules/rules';
import { FakeSeated } from './fakeSeated';

export { ME, PEER, gameId } from './fakeSeated';

/** Gomoku's server in memory, for screen tests. */
export class FakeGomoku extends FakeSeated<Color, GameState, number> {
  constructor() {
    super({
      seats: SEATS,
      newGame,
      play,
      resign,
      event: (turn, color) => ({ kind: 'play', color, point: turn }),
      refusal: (reason) => (reason === 'occupied' ? 'occupied' : 'bad_point'),
    });
  }
}
