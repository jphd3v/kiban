import { finishedRecord, keepFinished, type LocalGame } from '../finished';
import { lessonsOf, ownBotOn, ownBotOptions, setOwnBot } from '../ownBot';

const you = { name: 'Aino' };
const keep = (id: string, over: Partial<LocalGame> = {}, rules = 1) =>
  keepFinished(
    finishedRecord({
      game: 'reversi',
      rules,
      colors: ['black', 'white'],
      saved: { id, opponent: 'bot', you: 'black', seed: 1, moves: [{ color: 'black', square: 19 }], moveTimes: [0], ...over },
      result: null,
      final: '',
      you,
    }),
  );

beforeEach(() => localStorage.clear());

describe('the switch', () => {
  it('is off until turned on, per game, and turning it off removes it', () => {
    expect(ownBotOn('reversi')).toBe(false);
    setOwnBot('reversi', true);
    expect(ownBotOn('reversi')).toBe(true);
    expect(ownBotOn('chess')).toBe(false);
    setOwnBot('reversi', false);
    expect(ownBotOn('reversi')).toBe(false);
    expect(localStorage.getItem('reversi.ownBot')).toBeNull();
  });

  it('keeps the player’s choices with it: varied and at the bot’s own speed unless they chose otherwise', () => {
    expect(ownBotOptions('reversi')).toBeNull();
    setOwnBot('reversi', true);
    expect(ownBotOptions('reversi')).toEqual({ steady: false, paced: false });
    expect(localStorage.getItem('reversi.ownBot')).toBe('on');
    setOwnBot('reversi', true, { steady: true, paced: false });
    expect(ownBotOptions('reversi')).toEqual({ steady: true, paced: false });
    expect(localStorage.getItem('reversi.ownBot')).toBe('on:steady');
    setOwnBot('reversi', true, { steady: true, paced: true });
    expect(ownBotOptions('reversi')).toEqual({ steady: true, paced: true });
    expect(localStorage.getItem('reversi.ownBot')).toBe('on:steady,paced');
    setOwnBot('reversi', false);
    expect(localStorage.getItem('reversi.ownBot')).toBeNull();
  });

  it('leaves the finished games alone when turned off', () => {
    keep('a');
    setOwnBot('reversi', true);
    setOwnBot('reversi', false);
    expect(lessonsOf('reversi', 1)).toHaveLength(1);
  });
});

describe('lessons', () => {
  it('are the player’s games against the bot, unfinished ones too', () => {
    keep('a');
    expect(lessonsOf('reversi', 1)).toEqual([{ you: 'black', moves: [{ color: 'black', square: 19 }], moveTimes: [0] }]);
  });

  it('leave out face to face games and games under other rules', () => {
    keep('a', { opponent: 'human' });
    keep('b', {}, 2);
    expect(lessonsOf('reversi', 1)).toEqual([]);
  });
});
