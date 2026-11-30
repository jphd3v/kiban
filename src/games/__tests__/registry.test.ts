import GAME_IDS from '../ids.json';
import { ALL_GAMES, chooseGames, destinationOf } from '../registry';
import type { GameEntry, GameId } from '../types';

const Screen = () => null;
const summary = () => ({ inProgress: false });
const all: GameEntry[] = [
  { id: 'go', name: 'Go', Screen, summary },
  { id: 'chess', name: 'Chess', Screen, summary },
];

describe('destinationOf', () => {
  const id = '00000000-0000-4000-9000-000000000001';
  it('leads to the online game a link names, or to the game a shortcut names', () => {
    expect(destinationOf({ game: 'go', id })).toEqual({ to: 'match', game: 'go', id });
    expect(destinationOf({ game: 'go' })).toEqual({ to: 'game', game: 'go' });
  });

  it('leads nowhere for a game this build lacks', () => {
    expect(destinationOf({ game: 'shogi' as GameId })).toBeNull();
  });
});

describe('chooseGames', () => {
  it('keeps the order a build lists', () => {
    expect(chooseGames(all, ['chess', 'go']).map((g) => g.id)).toEqual(['chess', 'go']);
    expect(chooseGames(all, ['go']).map((g) => g.id)).toEqual(['go']);
  });

  it('refuses a build with no known game', () => {
    expect(() => chooseGames(all, ['xiangqi'])).toThrow('xiangqi');
  });
});

describe('the game list', () => {
  it('has one registry entry per listed game', () => {
    expect(ALL_GAMES.map((g) => g.id)).toEqual(GAME_IDS);
  });

  it('gives every game a launcher shortcut picture of its own', () => {
    const icons = ALL_GAMES.map((g) => JSON.stringify(g.icon));
    expect(icons.filter((i) => i === undefined)).toEqual([]);
    expect(new Set(icons).size).toBe(ALL_GAMES.length);
  });
});
