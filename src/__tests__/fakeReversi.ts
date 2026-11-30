import { SEATS } from '../games/reversi/online/api';
import { newGame, play, resign, type Color, type GameState } from '../games/reversi/rules/rules';
import { FakeSeated } from './fakeSeated';

export { ME, PEER, gameId } from './fakeSeated';

/** Reversi's server in memory, for screen tests. */
export class FakeReversi extends FakeSeated<Color, GameState, number> {
  constructor() {
    super({ seats: SEATS, newGame, play, resign, event: (turn, color) => ({ color, square: turn }) });
  }
}
