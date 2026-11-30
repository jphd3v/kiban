import type { GameRow } from '../../games/go/online/api';
import { RULES_VERSION } from '../../games/go/online/log';
import { yourMoveCount } from '../../games/go/onlineMatch';

function game(id: string, fields: Partial<GameRow> = {}): GameRow {
  return {
    id,
    size: 9,
    komi: 7.5,
    black: 'me',
    white: 'other',
    created_by: 'me',
    status: 'playing',
    to_play: 'black',
    move_count: 4,
    result: null,
    rules_version: RULES_VERSION,
    handicap: 0,
    head_hash: null,
    black_accepted: false,
    white_accepted: false,
    dispute: null,
    created_at: '',
    updated_at: '',
    ...fields,
  };
}

describe('yourMoveCount', () => {
  it('counts the games being played where it is the player’s turn, in either colour', () => {
    const games = [game('a'), game('b', { black: 'other', white: 'me', to_play: 'white' }), game('c', { to_play: 'white' })];
    expect(yourMoveCount(games, 'me')).toBe(2);
    expect(yourMoveCount(games, 'other')).toBe(1);
  });

  it('leaves out open, marking and finished games, and games the player isn’t in', () => {
    const games = [
      game('a', { status: 'open', white: null }),
      game('b', { status: 'scoring' }),
      game('c', { status: 'over' }),
      game('d', { black: 'x', white: 'y' }),
    ];
    expect(yourMoveCount(games, 'me')).toBe(0);
  });

  it('leaves out a game this app can’t play, and counts nothing before the player is known', () => {
    expect(yourMoveCount([game('a', { rules_version: RULES_VERSION + 1 })], 'me')).toBe(0);
    expect(yourMoveCount([game('a')], undefined)).toBe(0);
  });
});
