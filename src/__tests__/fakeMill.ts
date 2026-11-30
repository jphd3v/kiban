import { SEATS } from '../games/mill/online/api';
import { newGame, play, resign, type Color, type GameState, type Turn } from '../games/mill/rules/rules';
import { FakeSeated } from './fakeSeated';

export { ME, PEER, gameId } from './fakeSeated';

/** Mill's server in memory, for screen tests. */
export class FakeMill extends FakeSeated<Color, GameState, Turn> {
  constructor() {
    super({ seats: SEATS, newGame, play, resign, event: (turn, color) => ({ ...turn, color }) });
  }
}
