import { reduce, startSession } from '../../../go/session';
import { savedGame } from '../../../go/saved';
import { saveGame, saveOnlineGame } from '../prefs';
import { goSummary } from '../summary';

afterEach(() => {
  saveGame(null);
  saveOnlineGame('a', null);
});

describe('goSummary', () => {
  it('has nothing in progress before a game is played', () => {
    expect(goSummary(null)).toEqual({ inProgress: false });
  });

  it('is in progress once a game on this phone has a move', () => {
    saveGame(savedGame(reduce(startSession(), { type: 'tap', point: 0 })));
    expect(goSummary(null)).toEqual({ inProgress: true, opponent: 'bot' });
  });

  it('is in progress while an online game is left open for the account', () => {
    saveOnlineGame('a', 'game-1');
    expect(goSummary({ id: 'a' } as never)).toEqual({ inProgress: true, opponent: 'online' });
    expect(goSummary({ id: 'b' } as never)).toEqual({ inProgress: false });
  });
});
