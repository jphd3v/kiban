import { SEATS } from '../games/chess/online/api';
import { newGame, play, resign, type Color, type GameState, type Turn } from '../games/chess/rules/rules';
import { FakeSeated } from './fakeSeated';

export { ME, PEER, gameId } from './fakeSeated';

/** Chess's server in memory, for screen tests. */
export class FakeChess extends FakeSeated<Color, GameState, Turn> {
  constructor() {
    super({ seats: SEATS, newGame, play, resign, event: (turn, color) => ({ ...turn, color }) });
  }
}
