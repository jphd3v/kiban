import { SEATS } from '../games/checkers/online/api';
import { newGame, play, resign, type Color, type GameState, type Turn } from '../games/checkers/rules/rules';
import { FakeSeated } from './fakeSeated';

export { ME, PEER, gameId } from './fakeSeated';

/** Checkers's server in memory, for screen tests. */
export class FakeCheckers extends FakeSeated<Color, GameState, Turn> {
  constructor() {
    super({ seats: SEATS, newGame, play, resign, event: (turn, color) => ({ path: [...turn.path], color }) });
  }
}
