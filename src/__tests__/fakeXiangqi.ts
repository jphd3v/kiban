import { SEATS } from '../games/xiangqi/online/api';
import { newGame, play, resign, type Color, type GameState, type Turn } from '../games/xiangqi/rules/rules';
import { FakeSeated } from './fakeSeated';

export { ME, PEER, gameId } from './fakeSeated';

/** Xiangqi's server in memory, for screen tests. */
export class FakeXiangqi extends FakeSeated<Color, GameState, Turn> {
  constructor() {
    super({ seats: SEATS, newGame, play, resign, event: (turn, color) => ({ ...turn, color }) });
  }
}
